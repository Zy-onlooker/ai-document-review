import { useState } from "react";
import { submitFeedback } from "@/lib/tech-review/api";

// 反馈按钮组件属性类型定义
interface FeedbackButtonsProps {
    taskId: string;
    initialUpvotes: number;
    initialDownvotes: number;
}

/**
 * 任务反馈按钮组件
 * 提供点赞/点踩功能，包含确认弹窗和加载状态管理
 */
export default function FeedbackButtons({
                                            taskId,
                                            initialUpvotes,
                                            initialDownvotes,
                                        }: FeedbackButtonsProps) {
    // 状态管理
    const [upvotes, setUpvotes] = useState(initialUpvotes);
    const [downvotes, setDownvotes] = useState(initialDownvotes);
    const [isLoading, setIsLoading] = useState(false);
    const [showConfirmation, setShowConfirmation] = useState(false);
    const [pendingAction, setPendingAction] = useState<"upvote" | "downvote" | null>(null);

    // 样式类复用
    const baseButtonClasses = "flex items-center gap-1 px-3 py-1.5 rounded-md disabled:opacity-50 transition-colors duration-200";
    const confirmButtonClasses = "px-4 py-2 rounded-md transition-colors duration-200";

    /**
     * 打开确认弹窗
     * @param type 反馈类型（点赞/点踩）
     */
    const openConfirmation = (type: "upvote" | "downvote") => {
        setPendingAction(type);
        setShowConfirmation(true);
    };

    /** 关闭确认弹窗并重置 pending 状态 */
    const closeConfirmation = () => {
        setShowConfirmation(false);
        setPendingAction(null);
    };

    /** 提交确认后的反馈 */
    const submitConfirmedFeedback = async () => {
        if (!pendingAction || isLoading) return;

        setIsLoading(true);
        setShowConfirmation(false);

        try {
            // 调用API提交反馈
            await submitFeedback(taskId, pendingAction);
            // 更新本地票数状态
            pendingAction === "upvote"
                ? setUpvotes(prev => prev + 1)
                : setDownvotes(prev => prev + 1);
        } catch (error) {
            alert("提交反馈失败，请重试");
            console.error("反馈提交失败:", error);
        } finally {
            setIsLoading(false);
            setPendingAction(null);
        }
    };

    return (
        <>
            {/* 点赞/点踩按钮组 */}
            <div className="flex gap-2 items-center">
                <button
                    onClick={() => openConfirmation("upvote")}
                    disabled={isLoading}
                    className={`${baseButtonClasses} bg-green-100 text-green-700 hover:bg-green-200`}
                    aria-label="点赞"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                    </svg>
                    {upvotes}
                </button>

                <button
                    onClick={() => openConfirmation("downvote")}
                    disabled={isLoading}
                    className={`${baseButtonClasses} bg-red-100 text-red-700 hover:bg-red-200`}
                    aria-label="点踩"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                    {downvotes}
                </button>
            </div>

            {/* 确认弹窗 */}
            {showConfirmation && (
                <div className="fixed inset-0 flex items-center justify-center z-50 bg-black/50 backdrop-blur-sm animate-fade-in">
                    <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4 overflow-hidden transform transition-all animate-scale-in">
                        <div className="p-6">
                            <h3 className="text-lg font-medium text-gray-900 mb-2">
                                {pendingAction === "upvote" ? "确认点赞" : "确认点踩"}
                            </h3>
                            <p className="text-gray-600 mb-6">
                                您确定要{pendingAction === "upvote" ? "点赞" : "点踩"}这个内容吗？
                            </p>

                            <div className="flex justify-end gap-3">
                                <button
                                    onClick={closeConfirmation}
                                    className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50 transition-colors duration-200"
                                >
                                    取消
                                </button>

                                <button
                                    onClick={submitConfirmedFeedback}
                                    disabled={isLoading}
                                    className={`${confirmButtonClasses} ${
                                        pendingAction === "upvote"
                                            ? "bg-green-600 text-white hover:bg-green-700"
                                            : "bg-red-600 text-white hover:bg-red-700"
                                    } ${isLoading ? "opacity-70 cursor-not-allowed" : ""}`}
                                >
                                    {isLoading ? (
                                        <span className="flex items-center gap-1">
                      <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      处理中...
                    </span>
                                    ) : "确认"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}