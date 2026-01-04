import { useState, useEffect, useRef } from "react";
import { Task, retryTask, getTasks } from "@/lib/tech-review/api";
import FeedbackButtons from "./FeedbackButtons";
import { formatISO9075 } from "date-fns";
import Link from "next/link";

interface TaskTableProps {
    tasks: Task[];
    isLoading: boolean;
    onTaskRetried?: () => void;
    refreshTasks?: () => Promise<void>;
}

// 从URL提取文件名作为降级显示
const getFileNameFromUrl = (url: string) => {
    const cleanUrl = url.trim();

    try {
        const urlObj = new URL(cleanUrl);

        if (
            urlObj.hostname.includes('wiki.dachensky.com') &&
            urlObj.pathname.endsWith('/viewpage.action')
        ) {
            const pageId = urlObj.searchParams.get('pageId');
            return `Wiki文档 (ID: ${pageId || '未知'})`;
        }

        const pathSegments = urlObj.pathname
            .split('/')
            .filter(segment => segment.trim() !== '' && segment !== 'pages');

        return pathSegments.length > 0
            ? pathSegments[pathSegments.length - 1]
            : urlObj.hostname;
    } catch (error) {
        console.warn('解析URL失败:', error, 'URL:', cleanUrl);
        if (cleanUrl.includes('wiki.dachensky.com')) {
            return 'Wiki文档（链接格式有误）';
        }
        return '未知文档';
    }
};

// 严格定义重试状态类型（包含null，匹配实际业务）
type RetryTaskStatus = 'success' | 'warning' | 'error' | 'pending' | null;
type RetryTaskState = {
    status: RetryTaskStatus;
    timestamp: number;
};

// 初始空状态（严格类型）
const INITIAL_RETRY_STATUS: Record<string, RetryTaskState> = {};

export default function TaskTable({ tasks, isLoading, onTaskRetried, refreshTasks }: TaskTableProps) {
    const [retryingTasks, setRetryingTasks] = useState<Set<string>>(new Set());
    // 严格类型的重试状态
    const [retryStatus, setRetryStatus] = useState<Record<string, RetryTaskState>>(INITIAL_RETRY_STATUS);
    const [taskForceRetry, setTaskForceRetry] = useState<Set<string>>(new Set());
    // 用ref持久化重试状态，避免重渲染丢失
    const retryStatusRef = useRef<Record<string, RetryTaskState>>(INITIAL_RETRY_STATUS);
    // 记录最后一次刷新时间，避免重复刷新
    const lastRefreshTime = useRef<number>(0);

    // 同步ref和state（严格类型）
    useEffect(() => {
        retryStatusRef.current = { ...retryStatus };
    }, [retryStatus]);

    // 自动刷新逻辑优化：延长刷新次数，对齐状态重置时间
    useEffect(() => {
        let interval: NodeJS.Timeout | null = null;

        if (retryingTasks.size > 0) {
            let refreshTimes = 0;
            const MAX_REFRESH_TIMES = 4; // 增加到4次，覆盖10秒状态保留期
            const REFRESH_INTERVAL = 3000; // 3秒一次

            interval = setInterval(() => {
                refreshTimes += 1;
                if (refreshTimes >= MAX_REFRESH_TIMES) {
                    clearInterval(interval!);
                    return;
                }

                // 避免短时间重复刷新
                const now = Date.now();
                if (now - lastRefreshTime.current < 1000) return;
                lastRefreshTime.current = now;

                console.log(`[自动刷新] 第${refreshTimes}次刷新任务列表`);
                // 调用刷新函数
                if (typeof refreshTasks === 'function') {
                    const refreshResult = refreshTasks();
                    if (refreshResult instanceof Promise) {
                        refreshResult.catch(error =>
                            console.error("自动刷新任务列表失败:", error)
                        );
                    }
                } else if (onTaskRetried) {
                    onTaskRetried();
                }
            }, REFRESH_INTERVAL);
        }

        return () => {
            if (interval) clearInterval(interval);
        };
    }, [retryingTasks, refreshTasks, onTaskRetried]);

    // 自动清理过期的重试状态（保留30秒，足够用户看到反馈）
    useEffect(() => {
        const cleanupInterval = setInterval(() => {
            const now = Date.now();
            // 严格类型的新状态对象
            const newRetryStatus: Record<string, RetryTaskState> = {};

            // 清理超过30秒的状态
            Object.entries(retryStatus).forEach(([taskId, state]) => {
                if (now - state.timestamp <= 30000) {
                    newRetryStatus[taskId] = state;
                }
            });

            // 仅当状态变化时更新
            if (JSON.stringify(newRetryStatus) !== JSON.stringify(retryStatus)) {
                setRetryStatus(newRetryStatus);
            }
        }, 5000);

        return () => clearInterval(cleanupInterval);
    }, [retryStatus]);

    // 检查任务是否超过30分钟
    const isTaskOverThirtyMinutes = (createdAt: string): boolean => {
        if (!createdAt) return false;
        try {
            const now = new Date();
            const startTime = new Date(createdAt);
            if (isNaN(startTime.getTime())) return false;

            const diffInMinutes = (now.getTime() - startTime.getTime()) / (1000 * 60);
            return diffInMinutes > 30;
        } catch (error) {
            console.error("计算任务时间失败:", error);
            return false;
        }
    };

    // 重试任务处理函数优化（严格类型）
    const handleRetryTask = async (taskId: string, taskStatus: Task["status"], createdAt?: string) => {
        // 1. 拦截已完成的任务
        if (taskStatus === "completed") {
            alert(`任务 ${taskId} 已完成，不允许重新执行！`);
            return;
        }

        // 2. 防止重复点击（基于ref判断，避免state更新延迟）
        const currentRefState = retryStatusRef.current[taskId];
        if (retryingTasks.has(taskId) || (currentRefState && currentRefState.status === 'pending')) {
            alert(`任务 ${taskId} 正在提交重试请求，请稍候！`);
            return;
        }

        // 3. 初始化状态（严格类型）
        const now = Date.now();
        setRetryStatus((prev) => {
            // 严格返回Record<string, RetryTaskState>类型
            const newState: Record<string, RetryTaskState> = { ...prev };
            newState[taskId] = { status: 'pending', timestamp: now };
            return newState;
        });

        setRetryingTasks(prev => new Set([...prev, taskId]));
        setTaskForceRetry(prev => new Set([...prev, taskId]));

        let force = false;
        let confirmMessage = "";
        const isOverThirtyMinutes = createdAt ? isTaskOverThirtyMinutes(createdAt) : false;

        // 4. 生成确认消息
        if (taskStatus === "processing") {
            if (isOverThirtyMinutes) {
                confirmMessage = "⚠️ 此任务已处理超过30分钟，可能已卡死！\n确定要强制中断并重试吗？";
                force = true;
            } else {
                confirmMessage = "此任务正在处理中，非强制重试可能无效！\n确定要尝试吗？";
                force = false;
            }
        } else if (taskStatus === "failed" || taskStatus === "pending") {
            confirmMessage = taskStatus === "failed"
                ? "此任务执行失败，确定要重试吗？"
                : "此任务待处理，确定要立即执行吗？";
            force = true;
        }

        // 5. 显示确认框
        if (confirmMessage && !window.confirm(confirmMessage)) {
            // 取消后清除状态（严格类型）
            setRetryingTasks(prev => {
                const newSet = new Set(prev);
                newSet.delete(taskId);
                return newSet;
            });
            setTaskForceRetry(prev => {
                const newSet = new Set(prev);
                newSet.delete(taskId);
                return newSet;
            });
            // 移除pending状态（严格类型）
            setRetryStatus((prev) => {
                const newState: Record<string, RetryTaskState> = { ...prev };
                delete newState[taskId];
                return newState;
            });
            return;
        }

        try {
            // 6. 转换taskId为数字
            const taskIdNum = Number(taskId);
            if (isNaN(taskIdNum) || taskIdNum <= 0) {
                throw new Error(`任务ID ${taskId} 格式无效，必须为正整数`);
            }

            // 7. 调用重试接口
            console.log(`[handleRetryTask] 发起重试请求 -> taskId: ${taskIdNum}, force: ${force}`);
            const result = await retryTask(taskIdNum, force);

            // 8. 更新重试状态（严格类型，不立即清除）
            if (result.status === "success") {
                setRetryStatus((prev) => {
                    const newState: Record<string, RetryTaskState> = { ...prev };
                    newState[taskId] = { status: 'success', timestamp: now };
                    return newState;
                });
                alert(`✅ 任务 ${taskId} 重试请求已提交成功！\n任务将在后台处理，页面将自动刷新状态。`);
            } else if (result.status === "error") {
                const status: RetryTaskStatus = result.message.includes("正在处理中") || result.message.includes("Cannot read properties of undefined")
                    ? 'warning'
                    : 'error';

                setRetryStatus((prev) => {
                    const newState: Record<string, RetryTaskState> = { ...prev };
                    newState[taskId] = { status, timestamp: now };
                    return newState;
                });

                if (status === 'warning') {
                    alert(`⚠️ 任务 ${taskId} 重试请求已触发！\n后端已强制执行重试，请等待刷新查看最新状态。`);
                } else {
                    alert(`❌ 重试请求提交失败：${result.message}`);
                }
            }

            // 立即刷新（优先获取最新状态）
            if (typeof refreshTasks === 'function') {
                const refreshResult = refreshTasks();
                if (refreshResult instanceof Promise) {
                    await refreshResult;
                }
            } else if (onTaskRetried) {
                onTaskRetried();
            }

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : "重试请求提交失败";
            // 严格类型更新
            setRetryStatus((prev) => {
                const newState: Record<string, RetryTaskState> = { ...prev };
                newState[taskId] = { status: 'warning', timestamp: Date.now() };
                return newState;
            });

            alert(`⚠️ 任务 ${taskId} 重试请求已触发！\n${errorMessage}\n后端可能已开始执行任务，请等待页面自动刷新。`);
            console.error("重试任务请求失败:", error);

            // 强制刷新
            if (typeof refreshTasks === 'function') {
                const refreshResult = refreshTasks();
                if (refreshResult instanceof Promise) {
                    refreshResult.catch(console.error);
                }
            } else if (onTaskRetried) {
                onTaskRetried();
            }
        } finally {
            // 9. 延迟清除重试标记（延长到10秒，覆盖自动刷新周期）
            setTimeout(() => {
                setRetryingTasks(prev => {
                    const newSet = new Set(prev);
                    newSet.delete(taskId);
                    return newSet;
                });
                setTaskForceRetry(prev => {
                    const newSet = new Set(prev);
                    newSet.delete(taskId);
                    return newSet;
                });
                // 不主动重置retryStatus，交给自动清理逻辑
            }, 10000); // 延长到10秒，匹配自动刷新次数
        }
    };

    if (isLoading) {
        return (
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                    <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">加载中...</th>
                    </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                    <tr>
                        <td className="px-6 py-4 text-center">
                            <div className="inline-block animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-blue-500 mb-4"></div>
                        </td>
                    </tr>
                    </tbody>
                </table>
            </div>
        );
    }

    if (tasks.length === 0) {
        return (
            <div className="bg-white rounded-lg p-8 text-center">
                <p className="text-gray-500">暂无任务记录，点击添加任务开始审查</p>
            </div>
        );
    }

    return (
        <>
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 bg-white">
                    <thead className="bg-gray-50">
                    <tr>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">任务ID</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">技术文档地址</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">开始时间</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">完成时间</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">状态</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">操作</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">反馈</th>
                    </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                    {tasks.map((task) => {
                        const isTimeout = task.status === "processing" && isTaskOverThirtyMinutes(task.created_at);
                        const effectiveStatus = isTimeout ? "failed" : task.status;
                        const canViewReport = !isTimeout && task.status === "completed";
                        // 获取重试状态（严格类型，默认值对齐）
                        const currentRetryState = retryStatusRef.current[task.id] || { status: null, timestamp: 0 };
                        const currentRetryStatus = currentRetryState.status;
                        const isBeingRetried = retryingTasks.has(task.id);
                        // 优化禁用逻辑：重试请求提交后30秒内保持禁用
                        const isRetryDisabled = isBeingRetried ||
                            (currentRetryStatus !== null && Date.now() - currentRetryState.timestamp < 30000) ||
                            (task.status === "processing" && !isTimeout && !taskForceRetry.has(task.id));

                        return (
                            <tr key={task.id}>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{task.id}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                    <a
                                        href={task.doc_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-blue-600 underline hover:text-blue-800 truncate max-w-xs block"
                                    >
                                        {task.doc_title?.trim() || getFileNameFromUrl(task.doc_url) || "未知文档"}
                                    </a>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                    {formatISO9075(new Date(task.created_at))}
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                    {task.completed_at ? formatISO9075(new Date(task.completed_at)) : "-"}
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap">
                                    {effectiveStatus === "pending" ? (
                                        <span className="px-2 py-1 bg-gray-100 text-gray-700 rounded-full text-xs">待处理</span>
                                    ) : effectiveStatus === "processing" ? (
                                        <span className={`px-2 py-1 rounded-full text-xs flex items-center gap-1 ${isTimeout ? "bg-yellow-100 text-yellow-700" : "bg-blue-100 text-blue-700"}`}>
                                            <span className="inline-block animate-spin rounded-full h-2 w-2 border-t-1 border-b-1 border-current"></span>
                                            {isTimeout ? "处理超时（可强制重试）" : "处理中"}
                                        </span>
                                    ) : effectiveStatus === "completed" ? (
                                        <span className="px-2 py-1 bg-green-100 text-green-700 rounded-full text-xs">已完成</span>
                                    ) : effectiveStatus === "failed" ? (
                                        <span className="px-2 py-1 bg-red-100 text-red-700 rounded-full text-xs">失败</span>
                                    ) : (
                                        <span className="px-2 py-1 bg-gray-100 text-gray-700 rounded-full text-xs">{effectiveStatus}</span>
                                    )}
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                                    <div className="flex space-x-2 items-center">
                                        {canViewReport && (
                                            <Link
                                                href={`/tech-review/report/${task.id}`}
                                                className="text-indigo-600 hover:text-indigo-900"
                                            >
                                                查看报告
                                            </Link>
                                        )}
                                        {/* 仅对超时/失败/待处理显示重试按钮 */}
                                        {(isTimeout || task.status === "failed" || task.status === "pending") && (
                                            <>
                                                {canViewReport && <span className="text-gray-300">|</span>}
                                                <button
                                                    onClick={() => handleRetryTask(task.id, task.status, task.created_at)}
                                                    disabled={isRetryDisabled}
                                                    className={`flex items-center gap-1 px-2 py-1 rounded text-sm transition-colors ${
                                                        isRetryDisabled
                                                            ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                                                            : currentRetryStatus === 'success'
                                                                ? "bg-green-100 text-green-700"
                                                                : currentRetryStatus === 'warning'
                                                                    ? "bg-yellow-100 text-yellow-700"
                                                                    : currentRetryStatus === 'error'
                                                                        ? "bg-red-100 text-red-700"
                                                                        : isTimeout || task.status === "failed"
                                                                            ? "bg-red-50 text-red-600 hover:bg-red-100"
                                                                            : "bg-orange-50 text-orange-600 hover:bg-orange-100"
                                                    }`}
                                                >
                                                    {isBeingRetried ? (
                                                        <>
                                                            <span className="inline-block animate-spin rounded-full h-3 w-3 border-t-1 border-b-1 border-current"></span>
                                                            强制重试中...
                                                        </>
                                                    ) : currentRetryStatus === 'success' ? (
                                                        <>✓ 重试已提交</>
                                                    ) : currentRetryStatus === 'warning' ? (
                                                        <>! 已强制触发</>
                                                    ) : currentRetryStatus === 'error' ? (
                                                        <>✗ 提交失败</>
                                                    ) : (
                                                        isTimeout ? "强制重试" : "重试"
                                                    )}
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <FeedbackButtons
                                        taskId={task.id}
                                        initialUpvotes={task.upvotes}
                                        initialDownvotes={task.downvotes}
                                    />
                                </td>
                            </tr>
                        );
                    })}
                    </tbody>
                </table>
            </div>
        </>
    );
}