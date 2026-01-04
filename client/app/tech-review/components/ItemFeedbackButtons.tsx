import { useEffect, useState } from 'react';
import {
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    FormControlLabel,
    Radio,
    RadioGroup,
    TextField
} from '@mui/material';

import { submitReportItemFeedback, FeedbackValue } from '@/lib/tech-review/api';

// 前端业务类型：区分不同类型的审查项
type ItemType = 'detail' | 'compliant' | 'non_compliant';
// 反馈类型：接受/拒绝
type FeedbackType = 'accept' | 'reject';
// 拒绝原因类型
type RejectReason = 'inaccurate' | 'irrelevant' | 'custom';

/**
 * 组件属性接口
 */
interface ItemFeedbackButtonsProps {
    taskId: string; // 任务ID
    itemType: ItemType; // 前端业务类型
    ruleId: string; // 审查项唯一标识（传给接口）
    initialFeedback?: FeedbackType; // 初始反馈状态（历史反馈）
    isParentLoading: boolean; // 父组件加载状态
    onFeedbackSubmit: () => Promise<void>; // 反馈提交后的回调
}

// 拒绝原因文本映射
const REJECT_REASON_MAP = {
    inaccurate: '内容审查有误，我已遵循规范',
    irrelevant: '规范需更新，文档使用最新技术',
    custom: '其他原因'
} as const;

export default function ItemFeedbackButtons({
                                                taskId,
                                                itemType,
                                                ruleId,
                                                initialFeedback,
                                                isParentLoading,
                                                onFeedbackSubmit,
                                            }: ItemFeedbackButtonsProps) {
    // 初始状态优先使用历史反馈
    const [feedback, setFeedback] = useState<FeedbackType | null>(initialFeedback || null);
    const [loading, setLoading] = useState(false);
    const [showRejectDialog, setShowRejectDialog] = useState(false);
    const [selectedReason, setSelectedReason] = useState<RejectReason>('inaccurate');
    const [customReason, setCustomReason] = useState('');

    // 按钮禁用逻辑：父组件加载中/当前提交中/已有反馈
    const isButtonDisabled = isParentLoading || loading || feedback !== null;

    // 同步历史反馈状态
    useEffect(() => {
        if (initialFeedback !== undefined) {
            setFeedback(initialFeedback);
            console.log(`[历史反馈同步] ruleId=${ruleId} | 初始反馈：${initialFeedback}`);
        }
    }, [initialFeedback, ruleId]);

    // 提交接受反馈
    const handleAccept = async () => {
        if (isButtonDisabled) return;
        try {
            setLoading(true);
            console.log(`[提交接受反馈] taskId=${taskId}, ruleId=${ruleId}`);

            await submitReportItemFeedback(
                Number(taskId),
                "detail",
                ruleId,
                'accept' as FeedbackValue
            );

            setFeedback('accept');
            // 触发父组件的刷新逻辑
            await onFeedbackSubmit();

            console.log(`[接受反馈成功] ruleId=${ruleId}`);
        } catch (error) {
            console.error(`[接受反馈失败] ruleId=${ruleId}`, error);
            alert('提交接受反馈失败，请重试');
        } finally {
            setLoading(false);
        }
    };

    // 提交拒绝反馈（核心：拒绝后触发刷新+评分增加）
    const handleRejectSubmit = async () => {
        if (isButtonDisabled) return;

        if (selectedReason === 'custom' && !customReason.trim()) {
            alert('请输入自定义拒绝原因');
            return;
        }

        try {
            setLoading(true);
            setShowRejectDialog(false);

            const reasonText = selectedReason === 'custom'
                ? `其他：${customReason.trim()}`
                : REJECT_REASON_MAP[selectedReason];
            const feedbackValue = `reject|${reasonText}` as FeedbackValue;

            console.log(`[提交拒绝反馈] taskId=${taskId}, ruleId=${ruleId}, reason=${reasonText}`);

            await submitReportItemFeedback(
                Number(taskId),
                "detail",
                ruleId,
                feedbackValue
            );

            setFeedback('reject');
            // 触发父组件的刷新逻辑（重新加载反馈+计算评分）
            await onFeedbackSubmit();

            console.log(`[拒绝反馈成功] ruleId=${ruleId}，评分已更新`);
        } catch (error) {
            console.error(`[拒绝反馈失败] ruleId=${ruleId}`, error);
            alert('提交拒绝反馈失败，请重试');
            setShowRejectDialog(true);
        } finally {
            setLoading(false);
        }
    };

    // 重置弹窗状态
    const resetRejectDialog = () => {
        setShowRejectDialog(false);
        setSelectedReason('inaccurate');
        setCustomReason('');
    };

    return (
        <>
            <div className="flex gap-2 mt-2">
                <Button
                    variant={feedback === 'reject' ? 'contained' : 'outlined'}
                    color="error"
                    size="small"
                    onClick={() => setShowRejectDialog(true)}
                    disabled={isButtonDisabled}
                    startIcon={loading ? <CircularProgress size={16} color="inherit" /> : null}
                    sx={{
                        opacity: feedback ? 0.9 : 1,
                        textTransform: 'none',
                        '&.Mui-disabled': { opacity: 0.7 }
                    }}
                >
                    拒绝
                </Button>
            </div>

            {/* 拒绝原因弹窗 */}
            <Dialog
                open={showRejectDialog}
                onClose={resetRejectDialog}
                maxWidth="sm"
                fullWidth
                disableEscapeKeyDown={loading}
            >
                <DialogTitle>选择拒绝原因</DialogTitle>
                <DialogContent>
                    <FormControl fullWidth>
                        <RadioGroup
                            value={selectedReason}
                            onChange={(e) => setSelectedReason(e.target.value as RejectReason)}
                            sx={{ mt: 2, gap: 2 }}
                        >
                            <FormControlLabel
                                value="inaccurate"
                                control={<Radio />}
                                label={REJECT_REASON_MAP.inaccurate}
                                disabled={isButtonDisabled}
                            />
                            <FormControlLabel
                                value="irrelevant"
                                control={<Radio />}
                                label={REJECT_REASON_MAP.irrelevant}
                                disabled={isButtonDisabled}
                            />
                            <FormControlLabel
                                value="custom"
                                control={<Radio />}
                                label={REJECT_REASON_MAP.custom}
                                disabled={isButtonDisabled}
                            />
                            {selectedReason === 'custom' && (
                                <TextField
                                    label="请输入拒绝原因（必填）"
                                    variant="outlined"
                                    fullWidth
                                    multiline
                                    rows={3}
                                    value={customReason}
                                    onChange={(e) => setCustomReason(e.target.value)}
                                    sx={{ mt: 2 }}
                                    disabled={isButtonDisabled}
                                    helperText={`已输入 ${new TextEncoder().encode(customReason).length} 字节`}
                                    error={selectedReason === 'custom' && !customReason.trim()}
                                />
                            )}
                        </RadioGroup>
                    </FormControl>
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={resetRejectDialog}
                        disabled={loading}
                        sx={{ textTransform: 'none' }}
                    >
                        取消
                    </Button>
                    <Button
                        onClick={handleRejectSubmit}
                        color="error"
                        disabled={isButtonDisabled || (selectedReason === 'custom' && !customReason.trim())}
                        sx={{ textTransform: 'none' }}
                    >
                        确认拒绝
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}