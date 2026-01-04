import { NextRequest, NextResponse } from 'next/server';
import { ensureDbInitialized, dbRun } from '@/lib/db/mysql';

// POST /api/tasks/[id]/report-feedback - 违规项反馈（接受/拒绝）
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        await ensureDbInitialized();
        const { id } = await params;
        const taskId = Number(id);

        // 验证任务ID格式
        if (isNaN(taskId)) {
            return NextResponse.json(
                { status: "error", message: "任务ID必须为数字" },
                { status: 400 }
            );
        }

        const body = await request.json();
        const { itemType, ruleId, feedbackValue } = body;

        // 1. 验证核心参数
        const errors: string[] = [];
        if (!itemType || itemType !== 'detail') {
            errors.push("itemType必须为'detail'（仅支持审查项详情反馈）");
        }
        if (!ruleId || typeof ruleId !== 'string' ) {
            errors.push("ruleId不能为空（必须为审查项唯一标识字符串）");
        }
        if (!feedbackValue) {
            errors.push("feedbackValue不能为空");
        }

        // 2. 验证反馈格式
        if (feedbackValue && !feedbackValue.startsWith('accept') && !feedbackValue.startsWith('reject|')) {
            errors.push("反馈格式无效，需为'accept'或'reject|原因'");
        }
        // 验证拒绝原因不为空
        if (feedbackValue && feedbackValue.startsWith('reject|') && feedbackValue.split('|')[1].trim() === '') {
            errors.push("拒绝原因不能为空");
        }

        // 批量返回参数错误
        if (errors.length > 0) {
            return NextResponse.json(
                { status: "error", message: errors.join('；') },
                { status: 400 }
            );
        }

        // 3. 存储反馈
        await dbRun(
            `INSERT INTO report_feedback
                 (task_id, item_type, rule_id, feedback, created_at)
             VALUES (?, ?, ?, ?, NOW())
                    -- 唯一索引（task_id + rule_id）确保重复提交时更新反馈
                 ON DUPLICATE KEY UPDATE
                                      feedback = VALUES(feedback),
                                      created_at = NOW()`,
            [taskId, itemType, ruleId.trim(), feedbackValue] // 传递 ruleId，移除 itemIndex
        );

        return NextResponse.json({
            status: "success",
            message: "反馈已提交"
        });

    } catch (error) {
        console.error("提交报告反馈失败:", error);
        return NextResponse.json(
            { status: "error", message: `提交反馈失败: ${(error as Error).message}` },
            { status: 500 }
        );
    }
}