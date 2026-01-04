"use client";
import { useState, useEffect, useRef } from "react";
import {
    Dialog, DialogTitle, DialogContent, DialogActions,
    Button, TextField, Alert, CircularProgress, Snackbar,
    Typography, Box
} from "@mui/material";
import { createTask, getTaskStatus, Task } from "@/lib/tech-review/api";

// 定义任务状态类型
type TaskStatus = "pending" | "processing" | "completed" | "failed";

// 组件属性接口
interface AddTaskModalProps {
    isOpen: boolean;
    onClose: () => void;
    onTaskCreated: (taskId: string) => void;
    onTaskCompleted?: () => void;
    onSubmitSuccess?: () => void;
}

export default function AddTaskModal({
                                         isOpen,
                                         onClose,
                                         onTaskCreated,
                                         onTaskCompleted,
                                         onSubmitSuccess
                                     }: AddTaskModalProps) {
    // 状态管理
    const [docUrl, setDocUrl] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [taskId, setTaskId] = useState<string | null>(null);
    const [taskStatus, setTaskStatus] = useState<TaskStatus>("pending");
    const [isMounted, setIsMounted] = useState(true);
    const [notification, setNotification] = useState({
        open: false,
        message: "",
        severity: "success" as "success" | "error"
    });
    const [showWaitModal, setShowWaitModal] = useState(false);
    const [userClosedWaitModal, setUserClosedWaitModal] = useState(false);
    const [shouldPoll, setShouldPoll] = useState(false); // 改为状态，用于触发useEffect

    // 引用管理
    const userClosedRef = useRef(userClosedWaitModal);
    const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const timeoutTimerRef = useRef<NodeJS.Timeout | null>(null);

    // 同步用户关闭状态到ref
    useEffect(() => {
        userClosedRef.current = userClosedWaitModal;
    }, [userClosedWaitModal]);

    // 组件卸载清理
    useEffect(() => {
        setIsMounted(true);
        return () => {
            setIsMounted(false);
            stopAllTimers();
        };
    }, []);

    // 弹窗关闭时重置状态
    useEffect(() => {
        if (!isOpen) {
            setDocUrl("");
            setError("");
            setLoading(false);
            // 保留taskId以便继续轮询
        }
    }, [isOpen]);

    // 轮询任务状态逻辑
    useEffect(() => {
        // 只有在满足所有条件时才启动轮询
        if (!isMounted || !taskId || !shouldPoll) {
            stopAllTimers();
            return;
        }

        // 任务已完成或失败时停止轮询
        if (taskStatus === "completed" || taskStatus === "failed") {
            stopAllTimers();
            return;
        }

        console.log(`[轮询初始化] taskId=${taskId}，启动轮询`);

        // 立即执行一次检查
        checkTaskStatus()

        // 设置轮询定时器
        pollIntervalRef.current = setInterval(checkTaskStatus, 5000);

        // 30分钟超时兜底（30 * 60 * 1000 = 1800000毫秒）
        timeoutTimerRef.current = setTimeout(async () => {
            if (!taskId) return;
            try {
                const taskFromBackend = await getTaskStatus(taskId);
                if (taskFromBackend.status === "completed") {
                    console.log(`[超时检查] 任务 ${taskId} 已完成，跳过超时标记`);
                    return;
                }
                const timeoutMsg = "任务处理超时（超过30分钟），请检查文档或重试";
                handleTaskFailure(timeoutMsg);
            } catch (err) {
                console.error(`[超时检查] 查询任务状态失败:`, err);
                const timeoutMsg = "任务处理超时（超过30分钟，且状态查询失败）";
                handleTaskFailure(timeoutMsg);
            }
        }, 1800000);

        return () => stopAllTimers();
    }, [taskId, taskStatus, shouldPoll, isMounted]); // 依赖包含shouldPoll

    // 独立的任务状态检查函数
    const checkTaskStatus = async () => {
        if (!taskId) return;

        try {
            console.log(`[轮询执行] 查询任务 ${taskId} 后端状态`);
            const taskFromBackend = await getTaskStatus(taskId);

            // 更新任务状态
            if (taskFromBackend.status !== taskStatus) {
                setTaskStatus(taskFromBackend.status as TaskStatus);
            }

            // 根据后端状态处理
            switch (taskFromBackend.status) {
                case "completed":
                    stopAllTimers();
                    setShouldPoll(false); // 停止轮询
                    setShowWaitModal(false);
                    setUserClosedWaitModal(false);
                    showNotification("任务处理完成！", "success");
                    onTaskCompleted?.();
                    onTaskCreated(taskId);
                    break;
                case "failed":
                    stopAllTimers();
                    setShouldPoll(false); // 停止轮询
                    setShowWaitModal(false);
                    setUserClosedWaitModal(false);
                    const errMsg = taskFromBackend.error_message || "任务执行失败";
                    showNotification(`任务失败: ${errMsg}`, "error");
                    break;
                default:
                    // 用户未关闭时保持弹窗显示
                    if (!userClosedRef.current) {
                        setShowWaitModal(true);
                    }
                    console.log(`[轮询继续] 任务 ${taskId} 仍在处理（状态: ${taskFromBackend.status}）`);
            }
        } catch (pollErr) {
            console.error(`[轮询错误] 任务 ${taskId} 状态查询失败:`, pollErr);
            showNotification("轮询任务状态失败，将继续尝试...", "error");
            if (!userClosedRef.current) {
                setShowWaitModal(true);
            }
        }
    };

    // 安全更新任务状态
    const safeSetTaskStatus = (status: TaskStatus) => {
        if (isMounted) {
            setTaskStatus(status);
            console.log(`[前端状态] 任务 ${taskId || "未初始化"} 状态更新为: ${status}`);
        }
    };

    // 通知相关方法
    const handleCloseNotification = () => {
        setNotification(prev => ({...prev, open: false}));
    };

    const showNotification = (message: string, severity: "success" | "error") => {
        if (isMounted) {
            setNotification({open: true, message, severity});
        }
    };

    // 关闭等待弹窗
    const handleCloseWaitModal = () => {
        setShowWaitModal(false);
        setUserClosedWaitModal(true);
        console.log("[用户操作] 手动关闭等待弹窗");
    };

    // 停止所有定时器
    const stopAllTimers = () => {
        if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
            console.log(`[定时器] 轮询已停止（任务ID: ${taskId}）`);
        }
        if (timeoutTimerRef.current) {
            clearTimeout(timeoutTimerRef.current);
            timeoutTimerRef.current = null;
            console.log(`[定时器] 超时兜底已停止（任务ID: ${taskId}）`);
        }
    };

    // 处理任务提交
    const handleSubmit = async () => {
        console.log("=== handleSubmit 开始执行 ===");
        if (!docUrl.trim()) {
            setError("请输入文档URL");
            return;
        }

        // 重置状态并准备提交
        setLoading(true);
        setError("");
        safeSetTaskStatus("pending");
        stopAllTimers();
        setShouldPoll(true); // 启用轮询
        setUserClosedWaitModal(false);
        setShowWaitModal(true);

        try {
            console.log("=== 调用createTask创建任务（异步执行模式）===");
            const {taskId: newTaskId} = await createTask(docUrl);
            if (!newTaskId) throw new Error("任务创建失败，未返回taskId");

            console.log(`=== createTask成功，taskId: ${newTaskId}，任务已在后台异步执行 ===`);
            setTaskId(newTaskId);
            onTaskCreated(newTaskId);
            onClose(); // 关闭添加任务弹窗
            safeSetTaskStatus("processing");
            showNotification("任务已提交，正在后台处理中...", "success");

            // 立即触发一次状态检查
            setTimeout(() => checkTaskStatus(), 1000);

        } catch (err) {
            const errMsg = err instanceof Error ? `任务创建失败: ${err.message}` : "任务创建失败";
            console.error(`=== handleSubmit异常: ${errMsg} ===`, err);

            // 错误状态处理
            setShowWaitModal(false);
            setUserClosedWaitModal(false);
            setShouldPoll(false); // 停止轮询
            showNotification(errMsg, "error");
            safeSetTaskStatus("failed");
        } finally {
            setLoading(false);
        }
    };

    // 处理任务失败
    const handleTaskFailure = (errorMsg: string) => {
        console.log(`[TaskFailure] 处理任务失败，taskId: ${taskId}, 错误: ${errorMsg}`);

        stopAllTimers();
        safeSetTaskStatus("failed");
        setShowWaitModal(false);
        setUserClosedWaitModal(false);
        setShouldPoll(false); // 停止轮询
        setLoading(false);
        showNotification(errorMsg, "error");
    };

    return (
        <>
            {/* 添加任务模态框 */}
            <Dialog open={isOpen} onClose={onClose} maxWidth="sm" fullWidth>
                <DialogTitle>添加技术方案审查任务</DialogTitle>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                    {taskStatus === "processing" && isOpen && (
                        <Alert severity="info" sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                            <CircularProgress size={20} color="inherit" />
                            任务正在初始化...
                        </Alert>
                    )}

                    <TextField
                        autoFocus
                        margin="dense"
                        label="文档URL"
                        fullWidth
                        value={docUrl}
                        onChange={(e) => setDocUrl(e.target.value)}
                        placeholder="例如: https://wiki.dachensky.com/pages/viewpage.action?pageId=12345"
                        disabled={loading}
                        variant="outlined"
                        error={!!error}
                    />

                    {taskId && taskStatus !== "pending" && (
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                            任务ID: {taskId}（可用于查询进度）
                        </Typography>
                    )}
                </DialogContent>

                <DialogActions>
                    <Button onClick={onClose} disabled={loading} variant="outlined">
                        取消
                    </Button>
                    <Button onClick={handleSubmit} disabled={loading} variant="contained">
                        {loading ? (
                            <>
                                <CircularProgress size={20} color="inherit" sx={{ mr: 1 }} />
                                提交中...
                            </>
                        ) : "提交审查"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 等待弹窗 */}
            <Dialog
                open={showWaitModal}
                onClose={handleCloseWaitModal}
                maxWidth="sm"
                fullWidth
                PaperProps={{ sx: { borderRadius: 2, boxShadow: 6 } }}
                disableEscapeKeyDown={false}
            >
                <DialogContent sx={{ py: 4, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <Box sx={{ mb: 3 }}>
                        <CircularProgress size={48} color="primary" />
                    </Box>
                    <Typography variant="h6" component="h2" align="center" sx={{ mb: 2 }}>
                        任务已在后台处理，请耐心等候
                    </Typography>
                    <Typography variant="body1" color="text.secondary" align="center" sx={{ mb: 4 }}>
                        您的审查任务预计需要 <strong>2-3分钟</strong>（含文档读取、规范校验）<br />
                        任务在后台异步执行，不受页面状态影响。您可以关闭此弹窗，通过"刷新"按钮查看最新状态
                    </Typography>
                    <Button
                        onClick={handleCloseWaitModal}
                        variant="contained"
                        sx={{ minWidth: 120 }}
                    >
                        我知道了
                    </Button>
                </DialogContent>
            </Dialog>

            {/* 通知提示 */}
            <Snackbar
                open={notification.open}
                autoHideDuration={6000}
                onClose={handleCloseNotification}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            >
                <Alert
                    onClose={handleCloseNotification}
                    severity={notification.severity}
                    variant="filled"
                    sx={{ width: '100%' }}
                >
                    {notification.message}
                </Alert>
            </Snackbar>
        </>
    );
}