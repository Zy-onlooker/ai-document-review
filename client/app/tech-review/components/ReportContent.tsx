import { useState, useEffect } from "react";
import { getTaskDetail, Task, getTaskFeedbacks, ReportItemFeedback } from "@/lib/tech-review/api";
import { Alert, CircularProgress } from "@mui/material";
import ItemFeedbackButtons from './ItemFeedbackButtons';

// 新格式类型定义
interface ReviewDetail {
    rule_id: string;
    rule_name: string;
    status: "合规✅" | "违规❌";
    evidence: string;
    suggestion: string;
}

interface ReviewData {
    score: number;
    review_count: number;
    review_category: {
        compliant: number;
        non_compliant: number;
    };
    details: ReviewDetail[];
}

interface ReviewReport {
    status: string;
    message: string;
    data: ReviewData;
}

// 新增：反馈项类型（包含类型和拒绝原因）
interface FeedbackItem {
    type: 'accept' | 'reject';
    reason?: string; // 拒绝原因
}

// Props 保持 number 类型
interface ReportContentProps {
    taskId: number;
}

export default function ReportContent({ taskId }: ReportContentProps) {
    console.log('ReportContent - 接收的 taskId:', taskId, '类型:', typeof taskId);

    const [task, setTask] = useState<Task | null>(null);
    const [report, setReport] = useState<ReviewReport | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
    const [feedbacks, setFeedbacks] = useState<Record<string, FeedbackItem>>({});
    const [isFeedbackLoading, setIsFeedbackLoading] = useState(true);
    const [scoreInfo, setScoreInfo] = useState<{
        score: number;
        details: string[]; // 评分详情文案
        rules: {
            totalCount: number;
            compliantCount: number;
            nonCompliantCount: number;
            rejectedNonCompliantCount: number;
            acceptedNonCompliantCount: number;
            unhandledNonCompliantCount: number;
        }
    } | null>(null);

    // 加载任务详情
    useEffect(() => {
        // 前置校验：避免无效数字
        if (typeof taskId !== 'number' || isNaN(taskId) || taskId <= 0) {
            setFetchError(`无效的任务ID：${taskId}（必须为正整数）`);
            setIsLoading(false);
            return;
        }

        // 将number转为string（兼容API要求）
        const taskIdStr = taskId.toString();
        console.log('ReportContent - 转换后的 taskIdStr:', taskIdStr, '类型:', typeof taskIdStr);

        // 加载历史反馈
        const fetchFeedbacks = async () => {
            setIsFeedbackLoading(true);
            try {
                const feedbackList = await getTaskFeedbacks(taskIdStr);
                console.log(`[加载反馈] 任务${taskIdStr}，反馈数量：${feedbackList.length}`, feedbackList);

                const feedbackMap: Record<string, FeedbackItem> = {};
                feedbackList.forEach(item => {
                    // 用 itemType-ruleId 生成唯一key
                    const key = `${item.itemType}-${item.ruleId}`;
                    // 拆分反馈内容（格式：reject|原因 或 accept）
                    const [feedbackType, ...reasonParts] = item.feedback.split('|');
                    const reason = reasonParts.join('|').trim() || undefined;

                    feedbackMap[key] = {
                        type: feedbackType.startsWith('reject') ? 'reject' : 'accept',
                        reason: reason
                    };
                    console.log(`[反馈映射] key=${key}，类型=${feedbackMap[key].type}，原因=${feedbackMap[key].reason}`);
                });
                setFeedbacks(feedbackMap);
            } catch (error) {
                console.error("加载反馈失败:", error);
                setFeedbacks({});
            } finally {
                setIsFeedbackLoading(false);
            }
        };

        let pollInterval: NodeJS.Timeout | null = null;

        // 加载任务详情
        const fetchTaskDetail = async () => {
            setIsLoading(true);
            setFetchError(null);
            try {
                console.log('ReportContent - 调用 getTaskDetail，参数:', taskIdStr);
                const taskData = await getTaskDetail(taskIdStr);
                setTask(taskData);
                console.log(`ReportContent - 任务${taskId}详情加载成功，report_content是否存在:`, !!taskData.report_content);
                console.log(`ReportContent - 任务标题:`, taskData.doc_title); // 打印任务标题

                if (!taskData.report_content) {
                    // 报告内容为空时，设置兜底报告结构
                    setReport({
                        status: "warning",
                        message: "任务已完成，但暂无报告内容",
                        data: {
                            score: 0,
                            review_count: 0,
                            review_category: { compliant: 0, non_compliant: 0 },
                            details: [] // 兜底空数组
                        }
                    });
                    setIsLoading(false);
                    return;
                }

                // 解析报告
                let parsedReport: ReviewReport;
                try {
                    const rawParsed = JSON.parse(taskData.report_content);
                    console.log(`ReportContent - 解析后的原始报告结构:`, rawParsed);

                    // 仅保留违规项，过滤所有合规项
                    const validDetails = (rawParsed.details || []).filter(
                        (d: any) => d.status === "违规❌" // 只保留违规项
                    ) as ReviewDetail[];

                    // 重新计算统计数
                    const compliantCount = (rawParsed.details || []).filter((d: any) => d.status === "合规✅").length;
                    const nonCompliantCount = validDetails.length;
                    const totalValidCount = nonCompliantCount; // 仅统计违规项

                    // 结构校验 + 兜底
                    parsedReport = {
                        status: rawParsed.status || "success",
                        message: rawParsed.message || "报告解析成功",
                        data: {
                            score: rawParsed.score || 0,
                            review_count: totalValidCount, // 仅统计违规项
                            review_category: {
                                compliant: compliantCount, // 保留真实合规项数量
                                non_compliant: nonCompliantCount
                            },
                            details: validDetails // 仅违规项（渲染用）
                        }
                    };

                    console.log(`ReportContent - 过滤后违规项: ${nonCompliantCount}，合规项（隐藏）: ${compliantCount}`);
                } catch (parseErr) {
                    console.error("报告JSON解析失败:", parseErr);
                    setFetchError("报告格式异常，无法显示");
                    // 解析失败时，设置兜底报告结构
                    setReport({
                        status: "error",
                        message: "报告格式异常",
                        data: {
                            score: 0,
                            review_count: 0,
                            review_category: { compliant: 0, non_compliant: 0 },
                            details: []
                        }
                    });
                    setIsLoading(false);
                    return;
                }

                setReport(parsedReport);
                // 仅初始化违规项的展开状态
                const initialExpanded: Record<string, boolean> = {};
                parsedReport.data.details.forEach(detail => {
                    initialExpanded[detail.rule_id] = false;
                });
                setExpandedDetails(initialExpanded);

            } catch (fetchErr) {
                const errMsg = fetchErr instanceof Error
                    ? `获取失败：${fetchErr.message}`
                    : "获取任务详情失败，请重试";
                setFetchError(errMsg);
                console.error("任务详情获取异常:", fetchErr);
                // 请求失败时，设置兜底报告结构
                setReport({
                    status: "error",
                    message: errMsg,
                    data: {
                        score: 0,
                        review_count: 0,
                        review_category: { compliant: 0, non_compliant: 0 },
                        details: []
                    }
                });
            } finally {
                setIsLoading(false);
            }
            fetchFeedbacks(); // 加载反馈
        };

        fetchTaskDetail();
        const startPolling = () => {
            if (task?.status === "processing") {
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
    }, [taskId, task?.status]);

    // 计算评分（考虑用户反馈）
    // 在评分计算useEffect中替换为以下逻辑
    useEffect(() => {
        if (!report || !report.data) {
            setScoreInfo({
                score: 0,
                details: ["暂无评分数据"],
                rules: {
                    totalCount: 0,
                    compliantCount: 0,
                    nonCompliantCount: 0,
                    rejectedNonCompliantCount: 0,
                    acceptedNonCompliantCount: 0,
                    unhandledNonCompliantCount: 0
                }
            });
            return;
        }

        const { details } = report.data;
        const compliantCount = (report.data.review_category.compliant || 0);
        const nonCompliantCount = details.length;
        const totalCount = compliantCount + nonCompliantCount;

        // 计算被用户拒绝、接受和未处理的违规项数量
        let rejectedNonCompliantCount = 0;
        let acceptedNonCompliantCount = 0;
        let unhandledNonCompliantCount = 0;

        details.forEach(detail => {
            const feedbackKey = `detail-${detail.rule_id}`;
            const feedbackType = feedbacks[feedbackKey]?.type;

            if (feedbackType === 'reject') {
                rejectedNonCompliantCount++;
            } else if (feedbackType === 'accept') {
                acceptedNonCompliantCount++;
            } else {
                // 无反馈的视为未处理
                unhandledNonCompliantCount++;
            }
        });

        // 评分规则：基础分100分，每个违规项扣2分，拒绝的加回2分
        const baseScore = 100;
        const totalViolationDeduction = nonCompliantCount * 2; // 所有违规项先扣2分
        const rejectedAddition = rejectedNonCompliantCount * 2; // 拒绝的加回2分
        const finalScore = Math.max(baseScore - totalViolationDeduction + rejectedAddition, 0);

        // 评分详情文案
        const scoreDetails = [
            `基础分：${baseScore}分，每个违规项扣两分`,
            `总违规项${nonCompliantCount}个，已拒绝违规项${rejectedNonCompliantCount}个，最终得分：${finalScore}分`,
        ];

        setScoreInfo({
            score: finalScore,
            details: scoreDetails,
            rules: {
                totalCount,
                compliantCount,
                nonCompliantCount,
                rejectedNonCompliantCount,
                acceptedNonCompliantCount,
                unhandledNonCompliantCount
            }
        });

        console.log(`[评分计算] 总违规项${nonCompliantCount}个，已拒绝${rejectedNonCompliantCount}个，已接受${acceptedNonCompliantCount}个，未处理${unhandledNonCompliantCount}个，最终得分${finalScore}`);

    }, [report, feedbacks]);

    // 刷新反馈
    const refreshFeedbacks = async () => {
        setIsFeedbackLoading(true);
        const taskIdStr = taskId.toString();
        try {
            const feedbackList = await getTaskFeedbacks(taskIdStr);
            const feedbackMap: Record<string, FeedbackItem> = {};
            feedbackList.forEach(item => {
                const key = `${item.itemType}-${item.ruleId}`;
                // 拆分反馈内容（格式：reject|原因 或 accept）
                const [feedbackType, ...reasonParts] = item.feedback.split('|');
                const reason = reasonParts.join('|').trim() || undefined;

                feedbackMap[key] = {
                    type: feedbackType.startsWith('reject') ? 'reject' : 'accept',
                    reason: reason
                };
            });
            setFeedbacks(feedbackMap);
            console.log(`[刷新反馈] 任务${taskIdStr}，反馈映射：`, feedbackMap);
        } catch (error) {
            console.error("刷新反馈失败:", error);
        } finally {
            setIsFeedbackLoading(false);
        }
    };

    // 明确函数参数类型为 string（匹配 rule_id 和 expandedDetails 键类型）
    const toggleDetailExpand = (ruleId: string) => {
        setExpandedDetails((prev) => ({
            ...prev,
            [ruleId]: !prev[ruleId] // 用 string 类型的 ruleId 作为键，类型完全匹配
        }));
    };

    // 加载中状态
    if (isLoading) return (
        <div className="flex flex-col items-center justify-center py-12">
            <CircularProgress size={32} color="primary" className="mb-4" />
            <p className="text-gray-600 text-lg">加载报告中，请稍候...</p>
        </div>
    );

    // 错误状态
    if (fetchError) return (
        <Alert severity="error" className="mb-6">
            {fetchError}
            <button
                onClick={() => setIsLoading(true)}
                className="ml-2 text-blue-600 hover:underline text-sm"
            >
                重试
            </button>
        </Alert>
    );

    // 任务不存在
    if (!task) return (
        <Alert severity="error" className="mb-6">任务不存在或加载失败</Alert>
    );

    // 任务处理中
    if (["pending", "processing"].includes(task.status)) return (
        <div className="bg-white rounded-lg shadow-sm p-8 text-center">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-16 w-16 mx-auto text-blue-500 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <h3 className="text-2xl font-medium text-blue-700 mb-3">任务处理中</h3>
            <p className="text-gray-600 text-lg">当前状态：{task.status === "pending" ? "待处理" : "审查中"}</p>
            <p className="text-gray-500 text-sm mt-2">页面将自动刷新显示最新进度</p>
        </div>
    );

    // 任务失败
    if (task.status === "failed") return (
        <Alert severity="error" className="mb-6">
            <div className="flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>任务执行失败</span>
            </div>
            {task.error_message && <div className="mt-2 text-sm">错误原因：{task.error_message}</div>}
        </Alert>
    );

    // 正常渲染报告（仅显示违规项）
    return (
        <div className="bg-white rounded-lg shadow-sm">
            <div className="p-8 space-y-8">
                {/* 审查概述 + 任务标题 + 评分规则说明 */}
                <section className="space-y-3">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <h3 className="text-2xl font-medium text-blue-700 flex items-center gap-3 flex-wrap">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24"
                                 stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                      d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                            </svg>
                            审查概述
                            <span className="ml-4 bg-blue-50 border border-blue-100 rounded-lg px-3 py-1 text-sm flex items-center">
                            <span className="text-gray-600 mr-1">文档：</span>
                            <span className="font-medium text-blue-800 truncate max-w-xs">
                             {task.doc_title || "未设置标题"}
                             </span>
                          </span>
                        </h3>
                    </div>

                    {!report?.data && (
                        <Alert severity="warning" className="mb-4">
                            报告数据格式异常，部分信息无法显示
                        </Alert>
                    )}
                    <div className="bg-blue-50 p-6 rounded-lg border border-blue-100">
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-6">
                            <div>
                                <p className="text-gray-600 mb-1">综合评分</p>
                                <p className="text-3xl font-bold text-blue-600">{scoreInfo?.score || 0}分</p>
                            </div>
                            <div>
                                <p className="text-gray-600 mb-1">总审查项（含隐藏合规项）</p>
                                <p className="text-2xl font-semibold text-gray-800">{scoreInfo?.rules?.totalCount || 0}项</p>
                            </div>
                            <div>
                                <p className="text-gray-600 mb-1">违规项</p>
                                <p className="text-2xl font-semibold text-red-600">
                                    {scoreInfo?.rules?.nonCompliantCount || 0} 项
                                </p>
                            </div>
                            <div>
                                <p className="text-gray-600 mb-1">已拒绝违规项</p>
                                <p className="text-2xl font-semibold text-purple-600">
                                    {((scoreInfo?.rules?.rejectedNonCompliantCount || 0) + (scoreInfo?.rules?.acceptedNonCompliantCount || 0))} 项
                                </p>
                            </div>
                        </div>


                        {/* 评分规则说明 */}
                        <div className="bg-white p-4 rounded-lg border border-blue-100">
                            <p className="text-gray-700 font-medium mb-2">评分规则：</p>
                            <ul className="text-gray-600 space-y-1 list-disc list-inside">
                                {scoreInfo?.details?.map((detail, index) => (
                                    <li key={index}>{detail}</li>
                                ))}
                            </ul>
                        </div>
                        <p className="mt-4 text-gray-700">任务状态：{report?.status || '未知'} - {report?.message || '无描述'}</p>
                    </div>
                </section>

                {/* 审查详情列表（仅显示违规项） */}
                <section className="space-y-3">
                    <h3 className="text-2xl font-medium text-purple-700 flex items-center gap-3">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24"
                             stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                  d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
                        </svg>
                        违规项详情（共{scoreInfo?.rules?.nonCompliantCount || 0}项）
                    </h3>

                    {scoreInfo?.rules?.nonCompliantCount === 0 ? (
                        <div className="bg-gray-50 p-6 rounded-lg text-gray-500 italic text-lg">
                            暂无违规项详情
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {report?.data?.details
                                ?.map((detail) => {
                                    // 获取反馈信息（包含原因）
                                    const feedbackKey = `detail-${detail.rule_id}`;
                                    const feedbackItem = feedbacks[feedbackKey];
                                    const isRejected = feedbackItem?.type === 'reject';
                                    const isAccepted = feedbackItem?.type === 'accept';
                                    const rejectReason = feedbackItem?.reason;

                                    console.log(`ReportContent - 规则${detail.rule_id}: isRejected=${isRejected}, isAccepted=${isAccepted}, rejectReason=${rejectReason}`);

                                    return (
                                        <div
                                            key={detail.rule_id}
                                            className={`p-6 rounded-lg border-l-4 shadow-sm ${
                                                isRejected ? "bg-yellow-50 border-yellow-600 bg-opacity-90" :
                                                    isAccepted ? "bg-blue-50 border-blue-600 bg-opacity-90" :
                                                        "bg-red-50 border-red-600 bg-opacity-90"
                                            }`}
                                        >
                                            <div className="flex justify-between items-start mb-4">
                                                <div>
                                                    <p className="font-bold text-lg mb-1 text-gray-800">
                                                        {detail.rule_name}
                                                    </p>
                                                    <p className="text-sm text-gray-600 font-medium">
                                                        规则ID: {detail.rule_id}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="mt-3">
                                                <button
                                                    onClick={() => toggleDetailExpand(detail.rule_id)}
                                                    className="flex items-center justify-between w-full px-4 py-3 bg-white hover:bg-gray-100 border border-gray-200 rounded-lg transition-all duration-200 group shadow-sm"
                                                >
                                                    <span className="text-base font-medium text-gray-800 group-hover:text-gray-900">
                                                        证据详情
                                                    </span>
                                                    <svg
                                                        xmlns="http://www.w3.org/2000/svg"
                                                        className={`h-5 w-5 text-gray-600 transition-transform duration-200 ${
                                                            !!expandedDetails[detail.rule_id] ? "rotate-180" : ""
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
                                                        !!expandedDetails[detail.rule_id] ? "mt-3" : ""
                                                    }`}
                                                    style={{
                                                        maxHeight: !!expandedDetails[detail.rule_id] ? "500px" : "0",
                                                        opacity: !!expandedDetails[detail.rule_id] ? 1 : 0,
                                                    }}
                                                >
                                                    <div className="p-5 bg-white border border-gray-200 rounded-lg shadow-sm">
                                                        <p className="text-base text-gray-800 whitespace-pre-wrap break-words leading-relaxed">
                                                            {detail.evidence || "暂无证据详情"}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>

                                            {detail.suggestion && detail.suggestion !== "N/A" && (
                                                <div className="mt-4">
                                                    <p className="text-sm font-bold text-gray-800 mb-2">改进建议：</p>
                                                    <p className="text-base text-gray-700 bg-gray-50 p-3 rounded border border-gray-200">{detail.suggestion}</p>
                                                </div>
                                            )}

                                            {/* 只有未处理的违规项才显示按钮 */}
                                            {!isRejected && !isAccepted && (
                                                <div className="mt-4">
                                                    <ItemFeedbackButtons
                                                        taskId={taskId.toString()}
                                                        itemType="detail"
                                                        ruleId={detail.rule_id}
                                                        initialFeedback={feedbackItem?.type}
                                                        isParentLoading={isFeedbackLoading}
                                                        onFeedbackSubmit={refreshFeedbacks}
                                                    />
                                                </div>
                                            )}

                                            {/* 被拒绝的项显示拒绝原因 */}
                                            {isRejected && rejectReason && (
                                                <div className="mt-4" style={{ display: 'flex', justifyContent: 'flex-start' }}>
                                                    <div className="inline-flex items-center gap-2 bg-yellow-100 text-yellow-800 text-sm px-4 py-2 rounded-lg border border-yellow-200">
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                                        </svg>
                                                        <span><strong>已拒绝，原因：</strong>{rejectReason}</span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}