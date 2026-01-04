import { useState, useEffect, useRef } from "react";
import { getTaskDetail, getTaskFeedbacks, Task, ReportItemFeedback } from "@/lib/tech-review/api";
import { Alert, CircularProgress } from "@mui/material";
import ItemFeedbackButtons from "./ItemFeedbackButtons";
import { calculateReportScore, ScoreResult } from "../../tech-review/components/reportUtils";

// 定义 FeedbackType 类型（与 ItemFeedbackButtons 组件保持一致）
type FeedbackType = 'accept' | 'reject' | undefined;

// 评审详情项类型
interface ReviewItem {
    rule_id: string;
    rule_name: string;
    status: "合规✅" | "违规❌";
    evidence: string;
    suggestion: string;
}

// 评审报告类型
interface ReviewReport {
    score: number;
    review_count: number;
    review_category: {
        compliant: number;
        non_compliant: number;
    };
    details: ReviewItem[];
}

// 完整的API响应类型
interface ApiResponse {
    status: "success" | string;
    message: string;
    data: ReviewReport;
}

interface ReportModalProps {
    isOpen: boolean;
    onClose: () => void;
    taskId: string;
}

export default function ReportModal({ isOpen, onClose, taskId }: ReportModalProps) {
    const [task, setTask] = useState<Task | null>(null);
    const [report, setReport] = useState<ReviewReport | null>(null);
    const [feedbacks, setFeedbacks] = useState<ReportItemFeedback[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [feedbackLoading, setFeedbackLoading] = useState(false);
    const escKeyHandlerRef = useRef<((e: KeyboardEvent) => void) | null>(null);
    const [expandedItems, setExpandedItems] = useState<Record<number, boolean>>({});
    const [scoreResult, setScoreResult] = useState<ScoreResult | null>(null);

    // 计算已接受和已拒绝的违规项数量
    const calculateFeedbackStats = () => {
        if (!report || !feedbacks.length) {
            return { accepted: 0, rejected: 0 };
        }

        let accepted = 0;
        let rejected = 0;

        // 遍历所有违规项，统计反馈状态
        report.details.forEach(item => {
            if (item.status === "违规❌") {
                const feedback = feedbacks.find(f => f.ruleId === item.rule_id);
                if (feedback) {
                    if (feedback.feedback.startsWith('accept')) {
                        accepted++;
                    } else if (feedback.feedback.startsWith('reject')) {
                        rejected++;
                    }
                }
            }
        });

        return { accepted, rejected };
    };

    // ESC键关闭逻辑
    useEffect(() => {
        escKeyHandlerRef.current = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                onClose();
            }
        };
        if (isOpen) {
            document.addEventListener("keydown", escKeyHandlerRef.current);
        }
        return () => {
            if (escKeyHandlerRef.current) {
                document.removeEventListener("keydown", escKeyHandlerRef.current);
            }
        };
    }, [isOpen, onClose]);

    // 评分计算逻辑
    const calculateCurrentScore = () => {
        if (!report) {
            console.log("[评分计算] report为空，跳过计算");
            return;
        }

        console.log("[评分计算] 开始计算评分");
        console.log("[评分计算] 当前反馈列表:", feedbacks);
        console.log("[评分计算] 报告违规项:", report.details.filter(item => item.status === "违规❌"));

        // 正确构建反馈映射 - 使用ruleId作为键
        const feedbackMap: Record<string, "accept" | "reject"> = {};

        // 遍历所有违规项，构建索引到ruleId的映射
        const ruleIdToIndexMap: Record<string, number> = {};
        report.details.forEach((item, index) => {
            if (item.status === "违规❌") {
                ruleIdToIndexMap[item.rule_id] = index;
            }
        });

        // 根据反馈的ruleId找到对应的索引，构建正确的反馈映射
        feedbacks.forEach(feedback => {
            const index = ruleIdToIndexMap[feedback.ruleId];
            if (index !== undefined) {
                const feedbackKey = `detail-${index}`;
                feedbackMap[feedbackKey] = feedback.feedback.startsWith('reject') ? 'reject' : 'accept';
                console.log(`[评分计算] ruleId=${feedback.ruleId} → index=${index} → ${feedbackKey}=${feedbackMap[feedbackKey]}`);
            }
        });

        console.log("[评分计算] 构建的反馈映射:", feedbackMap);

        // 使用工具函数计算最终评分
        const result = calculateReportScore(report, feedbackMap);
        console.log("[评分计算] 计算结果:", result);
        setScoreResult(result);
    };

    // 加载任务详情和反馈记录
    const fetchTaskDetail = async () => {
        setIsLoading(true);
        setFetchError(null);
        try {
            // 1. 获取任务详情
            const taskData = await getTaskDetail(taskId);
            setTask(taskData);
            console.log(`任务${taskId}：返回的taskData.report_content（前800字）：`, taskData.report_content?.slice(0, 800));

            if (!taskData.report_content) {
                setReport(null);
                setIsLoading(false);
                return;
            }

            // 2. 解析报告
            let apiResponse: ApiResponse;
            try {
                apiResponse = JSON.parse(taskData.report_content) as ApiResponse;

                if (apiResponse.status !== "success") {
                    setFetchError(`报告获取失败: ${apiResponse.message}`);
                    setReport(null);
                    setIsLoading(false);
                    return;
                }

                setReport(apiResponse.data);
                // 初始化展开状态
                setExpandedItems(
                    apiResponse.data.details.reduce((acc, _, i) => ({ ...acc, [i]: false }), {})
                );
            } catch (parseErr) {
                console.error("报告JSON解析失败:", parseErr);
                setFetchError("报告格式异常，无法显示");
                setReport(null);
                setIsLoading(false);
                return;
            }

            // 3. 获取历史反馈记录（解析报告后再获取）
            await fetchFeedbacks();

        } catch (fetchErr) {
            const errMsg = fetchErr instanceof Error
                ? `获取失败：${fetchErr.message}`
                : "获取任务详情失败，请重试";
            setFetchError(errMsg);
            console.error("任务详情获取异常:", fetchErr);
        } finally {
            setIsLoading(false);
        }
    };

    // 加载历史反馈记录
    const fetchFeedbacks = async () => {
        if (!taskId || !report) return;
        setFeedbackLoading(true);
        try {
            console.log(`[fetchFeedbacks] 开始获取任务 ${taskId} 的反馈记录`);
            const feedbackData = await getTaskFeedbacks(taskId);
            setFeedbacks(feedbackData);

            console.log(`[fetchFeedbacks] 实际获取到的反馈:`, feedbackData);

            if (feedbackData.length === 0) {
                console.log(`[fetchFeedbacks] 没有获取到反馈记录`);
            }

            console.log(`[加载反馈] 任务${taskId}，反馈数量：${feedbackData.length}`, feedbackData);

            // 立即计算评分
            calculateCurrentScore();

        } catch (err) {
            console.error("获取反馈记录失败:", err);
        } finally {
            setFeedbackLoading(false);
        }
    };

    // 反馈提交后的回调
    const handleFeedbackSubmit = async () => {
        console.log("[反馈提交] 开始重新加载反馈");
        await fetchFeedbacks();
        console.log("[反馈提交] 评分已重新计算");
    };

    // 监听变化，自动计算评分
    useEffect(() => {
        if (report && feedbacks) {
            console.log("[Effect] report或feedbacks变化，重新计算评分");
            calculateCurrentScore();
        }
    }, [report, feedbacks]);

    // 初始加载和状态更新
    useEffect(() => {
        if (!isOpen || !taskId) return;

        let pollInterval: NodeJS.Timeout | null = null;

        fetchTaskDetail();

        const startPolling = () => {
            if (task?.status === "processing" && isOpen) {
                pollInterval = setInterval(() => {
                    console.log(`[轮询] 任务 ${taskId} 状态更新`);
                    fetchTaskDetail();
                }, 5000);
            }
        };
        const taskStatusTimer = setTimeout(startPolling, 1000);

        return () => {
            if (pollInterval) clearInterval(pollInterval);
            clearTimeout(taskStatusTimer);
        };
    }, [isOpen, taskId]);

    // 关闭模态框重置状态
    useEffect(() => {
        if (!isOpen) {
            setTask(null);
            setReport(null);
            setFeedbacks([]);
            setScoreResult(null);
            setFetchError(null);
            setExpandedItems({});
        }
    }, [isOpen]);

    // 切换折叠状态
    const toggleItemExpand = (index: number) => {
        setExpandedItems((prev) => ({
            ...prev,
            [index]: !prev[index]
        }));
    };

    // 格式化证据文本
    const formatEvidence = (evidence: string) => {
        if (evidence.includes('|') && evidence.includes('---')) {
            return evidence.split('\n').map((line, i) => (
                <div key={i} className="whitespace-pre-wrap">
                    {line}
                </div>
            ));
        }
        return evidence.split('\n').map((line, i) => (
            <p key={i} className="mb-1 last:mb-0">{line}</p>
        ));
    };

    // 根据ruleId获取历史反馈状态和原因
    const getFeedbackInfo = (ruleId: string): { status: FeedbackType, reason: string } => {
        if (!ruleId) return { status: undefined, reason: '' };

        const feedback = feedbacks.find(f => f.ruleId === ruleId);
        if (feedback) {
            const isReject = feedback.feedback.startsWith('reject');
            const isAccept = feedback.feedback.startsWith('accept');
            const status: FeedbackType = isReject ? 'reject' : isAccept ? 'accept' : undefined;
            const reason = feedback.feedback.split('|').slice(1).join('|').trim() || '';
            console.log(`getFeedbackInfo: ruleId=${ruleId}, status=${status}, reason=${reason}`);
            return { status, reason };
        }

        return { status: undefined, reason: '' };
    };

    if (!isOpen) return null;

    // 计算反馈统计信息
    const feedbackStats = calculateFeedbackStats();

    // 渲染部分
    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg w-full max-w-4xl max-h-[80vh] overflow-hidden shadow-2xl">
                {/* 顶部固定栏 */}
                <div className="flex justify-between items-center p-4 border-b border-gray-200 bg-white sticky top-0 z-10">
                    <h3 className="text-xl font-semibold text-gray-800 truncate">
                        设计评审报告 · ID: {taskId}
                    </h3>
                    <button
                        onClick={onClose}
                        className="text-gray-500 hover:text-gray-700 hover:bg-gray-100 p-1.5 rounded-full transition-colors"
                        aria-label="关闭报告"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* 可滚动内容区 */}
                <div className="p-6 overflow-y-auto max-h-[calc(80vh-64px)]">
                    {isLoading && (
                        <div className="flex flex-col items-center justify-center py-8">
                            <CircularProgress size={24} color="primary" className="mb-3" />
                            <p className="text-gray-600">加载报告中，请稍候...</p>
                        </div>
                    )}

                    {!isLoading && fetchError && (
                        <Alert severity="error" className="mb-4">
                            {fetchError}
                            <button onClick={() => setIsLoading(true)} className="ml-2 text-blue-600 hover:underline text-sm">
                                重试
                            </button>
                        </Alert>
                    )}

                    {!isLoading && !fetchError && task && ["pending", "processing"].includes(task.status) && (
                        <div className="bg-blue-50 rounded-lg p-6 text-center">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mx-auto text-blue-500 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <h4 className="text-lg font-medium text-blue-700 mb-2">任务处理中</h4>
                            <p className="text-gray-600">当前状态：{task.status === "pending" ? "待处理" : "审查中"}</p>
                        </div>
                    )}

                    {!isLoading && !fetchError && task && task.status === "failed" && (
                        <Alert severity="error" className="mb-4">
                            <div className="flex items-center gap-2">
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                <span>任务执行失败</span>
                            </div>
                        </Alert>
                    )}

                    {!isLoading && !fetchError && task && task.status === "completed" && report && (
                        <div className="space-y-6">
                            {/* 实时评分卡片 */}
                            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-6 rounded-lg shadow-lg">
                                <div className="flex flex-col md:flex-row justify-between items-center">
                                    <div>
                                        <h3 className="text-xl font-bold mb-2">实时评分</h3>
                                        <p className="text-blue-100">拒绝违规项后评分自动增加（每项+2分）</p>
                                    </div>
                                    <div className="mt-4 md:mt-0 text-center">
                                        <div className="text-5xl font-bold">{scoreResult?.score || report.score}</div>
                                        <div className="text-blue-100">/ 100</div>
                                    </div>
                                </div>

                                {/* 评分明细 */}
                                {scoreResult && (
                                    <div className="mt-4 bg-white bg-opacity-10 p-4 rounded-lg">
                                        <h4 className="font-medium mb-2">评分明细：</h4>
                                        <ul className="list-disc list-inside text-sm space-y-1">
                                            {scoreResult.scoreDetails.map((detail, index) => (
                                                <li key={index}>{detail}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>

                            {/* 显示反馈调试信息 */}
                            {feedbacks.length > 0 && (
                                <div className="bg-gray-50 p-3 rounded-md text-sm text-gray-600">
                                    <p>已加载 {feedbacks.length} 条反馈记录</p>
                                </div>
                            )}

                            {/* 评分概览 */}
                            <section className="space-y-2">
                                <h4 className="text-lg font-medium text-blue-700 flex items-center gap-2">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                    </svg>
                                    1. 评审概览
                                </h4>
                                <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        <div className="text-center">
                                            <p className="text-sm text-gray-600">总体评分</p>
                                            <p className="text-3xl font-bold text-blue-600 mt-1">{scoreResult?.score || report.score}</p>
                                        </div>
                                        <div className="text-center">
                                            <p className="text-sm text-gray-600">合规项</p>
                                            <p className="text-3xl font-bold text-green-600 mt-1">{report.review_category.compliant}</p>
                                        </div>
                                        <div className="text-center">
                                            <p className="text-sm text-gray-600">违规项</p>
                                            <p className="text-3xl font-bold text-red-600 mt-1">{report.review_category.non_compliant}</p>
                                        </div>
                                    </div>
                                    <p className="text-gray-700 mt-4">
                                        共检查 {report.review_count} 项设计规范，其中 {report.review_category.compliant} 项合规，{report.review_category.non_compliant} 项违规。
                                        {feedbackStats.rejected > 0 || feedbackStats.accepted > 0 && (
                                            <span className="text-blue-700 font-medium ml-2">
                                                （已拒绝 {feedbackStats.rejected} 项违规，已接受 {feedbackStats.accepted} 项违规，加 {feedbackStats.rejected * 2} 分）
                                            </span>
                                        )}
                                    </p>
                                </div>
                            </section>

                            {/* 详细检查项 */}
                            <section className="space-y-2">
                                <h4 className="text-lg font-medium text-purple-700 flex items-center gap-2">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                                    </svg>
                                    2. 详细检查项（{report.review_count}）
                                </h4>

                                <div className="space-y-3">
                                    {report.details.map((item, index) => {
                                        const { status: feedbackStatus, reason: feedbackReason } = getFeedbackInfo(item.rule_id);
                                        const isRejected = feedbackStatus === 'reject';
                                        const isAccepted = feedbackStatus === 'accept';
                                        console.log(`规则${item.rule_id}: feedbackStatus=${feedbackStatus}, isRejected=${isRejected}, isAccepted=${isAccepted}, item.status=${item.status}`);

                                        return (
                                            <div
                                                key={`${item.rule_id}-${index}`}
                                                className={`p-4 rounded-lg border-l-4 ${
                                                    item.status === "合规✅" ? "bg-green-50 border-green-400" :
                                                        isRejected ? "bg-yellow-50 border-yellow-400" :
                                                            isAccepted ? "bg-blue-50 border-blue-400" :
                                                                item.status === "违规❌" ? "bg-red-50 border-red-400" :
                                                                    "bg-gray-50 border-gray-400"
                                                }`}
                                            >
                                                <div className="flex justify-between items-start">
                                                    <div>
                                                        <p className="font-medium flex items-center gap-2 flex-wrap">
                                                            <span>{item.rule_name}</span>
                                                            <span className={`text-sm px-2 py-0.5 rounded-full ${
                                                                item.status === "合规✅" ? "bg-green-100 text-green-800" :
                                                                    isRejected ? "bg-yellow-100 text-yellow-800" :
                                                                        isAccepted ? "bg-blue-100 text-blue-800" :
                                                                            item.status === "违规❌" ? "bg-red-100 text-red-800" :
                                                                                "bg-gray-100 text-gray-800"
                                                            }`}>
                                                                {isRejected ? "已拒绝✅" : isAccepted ? "已接受✅" : item.status}
                                                            </span>
                                                        </p>
                                                        <p className="text-sm text-gray-500 mt-1">规则ID: {item.rule_id}</p>
                                                    </div>
                                                </div>

                                                {/* 证据信息 */}
                                                <div className="mt-3">
                                                    <button
                                                        onClick={() => toggleItemExpand(index)}
                                                        className="flex items-center justify-between w-full px-3 py-2 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg transition-all duration-200 group text-left"
                                                    >
                                                        <span className="text-sm font-medium text-gray-700 group-hover:text-gray-900">
                                                            证据详情
                                                        </span>
                                                        <svg
                                                            xmlns="http://www.w3.org/2000/svg"
                                                            className={`h-4 w-4 text-gray-400 transition-transform duration-200 ${
                                                                expandedItems[index] ? "rotate-180" : ""
                                                            }`}
                                                            fill="none"
                                                            viewBox="0 0 24 24"
                                                            stroke="currentColor"
                                                        >
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                                        </svg>
                                                    </button>

                                                    <div
                                                        className={`overflow-hidden transition-all duration-300 ease-in-out ${
                                                            expandedItems[index] ? "mt-3" : ""
                                                        }`}
                                                        style={{
                                                            maxHeight: expandedItems[index] ? "600px" : "0",
                                                            opacity: expandedItems[index] ? 1 : 0,
                                                        }}
                                                    >
                                                        <div className="p-4 bg-gray-50 border border-gray-100 rounded-lg text-sm text-gray-700">
                                                            {formatEvidence(item.evidence || "无证据信息")}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* 建议信息 */}
                                                {item.suggestion && item.suggestion !== "N/A" && (
                                                    <div className="mt-3">
                                                        <p className="text-sm font-medium text-gray-700 mb-1">改进建议：</p>
                                                        <div className="p-3 bg-white border border-gray-100 rounded-lg text-sm text-gray-600">
                                                            {item.suggestion.split('\n').map((line, i) => (
                                                                <p key={i} className="mb-1 last:mb-0">{line}</p>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* 只有违规且未处理的项才显示按钮 */}
                                                {item.status === "违规❌" && !isRejected && !isAccepted && (
                                                    <div className="mt-4">
                                                        <ItemFeedbackButtons
                                                            taskId={taskId}
                                                            itemType="detail"
                                                            ruleId={item.rule_id}
                                                            initialFeedback={feedbackStatus}
                                                            isParentLoading={isLoading || feedbackLoading}
                                                            onFeedbackSubmit={handleFeedbackSubmit}
                                                        />
                                                    </div>
                                                )}

                                                {/* 被拒绝的项显示拒绝原因 */}
                                                {isRejected && feedbackReason && (
                                                    <div className="mt-4 text-left" style={{ clear: 'both' }}>
                                                        <div className="inline-flex items-center gap-2 bg-yellow-100 text-yellow-800 text-sm px-3 py-2 rounded-lg border border-yellow-200">
                                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                            </svg>
                                                            <span><strong>已拒绝，原因：</strong>{feedbackReason}</span>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* 已接受的项显示接受标记 */}
                                                {isAccepted && (
                                                    <div className="mt-4 text-left" style={{ clear: 'both' }}>
                                                        <div className="inline-flex items-center gap-2 bg-blue-100 text-blue-800 text-sm px-3 py-2 rounded-lg border border-blue-200">
                                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                                            </svg>
                                                            <span>该违规项已确认接受</span>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}