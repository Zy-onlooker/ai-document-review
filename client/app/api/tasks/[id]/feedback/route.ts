import { NextRequest, NextResponse } from 'next/server';
import { ensureDbInitialized, dbRun, dbAll } from '@/lib/db/mysql';

// 定义反馈记录的类型接口
interface FeedbackRecord {
    item_type: string;
    rule_id: string;
    feedback: string;
}

// POST /api/tasks/[id]/feedback - 任务反馈（点赞/点踩）
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        await ensureDbInitialized();

        const { id } = await params;
        const taskId = Number(id);
        const body = await request.json();
        const { type } = body;

        // 1. 验证任务ID格式
        if (isNaN(taskId)) {
            return NextResponse.json(
                { status: "error", message: '任务ID必须为数字' },
                { status: 400 }
            );
        }

        // 2. 验证反馈类型
        if (!['upvote', 'downvote'].includes(type)) {
            return NextResponse.json(
                { status: "error", message: '反馈类型必须是upvote（点赞）或downvote（点踩）' },
                { status: 400 }
            );
        }

        // 3. 更新任务点赞/点踩数
        const column = type === 'upvote' ? 'upvotes' : 'downvotes';
        const result = await dbRun(
            `UPDATE review_tasks SET ${column} = ${column} + 1 WHERE id = ?`,
            [taskId]
        );

        // 4. 验证任务是否存在
        if (result.changes === 0) {
            return NextResponse.json(
                { status: "error", message: '任务不存在，无法提交反馈' },
                { status: 404 }
            );
        }

        return NextResponse.json({
            status: "success",
            message: type === 'upvote' ? '点赞成功' : '点踩成功'
        });

    } catch (error) {
        console.error('更新任务点赞/点踩失败:', error);
        return NextResponse.json(
            { status: "error", message: '更新反馈失败，请稍后重试' },
            { status: 500 }
        );
    }
}

// GET /api/tasks/[id]/feedback - 查询任务反馈
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        await ensureDbInitialized();
        const { id } = await params;
        const taskId = Number(id);

        // 1. 验证任务ID格式
        if (isNaN(taskId)) {
            return NextResponse.json(
                { status: "error", message: "任务ID必须为数字" },
                { status: 400 }
            );
        }

        // 2. 查询该任务的所有反馈记录
        const feedbacks = await dbAll<FeedbackRecord>(
            `SELECT 
                item_type,  -- 与 FeedbackRecord.item_type 对应
                rule_id,    -- 与 FeedbackRecord.rule_id 对应
                feedback    -- 与 FeedbackRecord.feedback 对应
             FROM report_feedback 
             WHERE task_id = ?
             ORDER BY created_at DESC`,
            [taskId]
        );

        // 3. 格式适配
        const formattedFeedbacks = feedbacks.map(item => ({
            item_type: item.item_type,
            rule_id: item.rule_id,
            feedback: item.feedback
        }));

        return NextResponse.json({
            status: "success",
            feedbacks: formattedFeedbacks
        });

    } catch (error) {
        console.error("获取反馈记录失败:", error);
        return NextResponse.json(
            { status: "error", message: "获取反馈记录失败，请稍后重试" },
            { status: 500 }
        );
    }
}