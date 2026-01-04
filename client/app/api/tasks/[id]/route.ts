import { NextRequest, NextResponse } from 'next/server';
import { ensureDbInitialized, dbGet, TaskRow } from '@/lib/db/mysql';

// GET /api/tasks/[id] - 获取单个任务详情
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id?: string }> }
) {
    try {
        await ensureDbInitialized();

        const { id } = await params;
        const taskId = id;

        if (!taskId) {
            console.error("任务ID参数缺失：params 为", await params);
            return NextResponse.json(
                {
                    status: "error",
                    message: "任务ID参数缺失（URL路径应为 /api/tasks/[数字]）",
                    data: {}
                },
                { status: 400 }
            );
        }

        // 校验任务ID格式
        if (isNaN(Number(taskId))) {
            return NextResponse.json(
                {
                    status: "error",
                    message: `任务ID ${taskId} 格式无效（必须为数字）`,
                    data: {}
                },
                { status: 400 }
            );
        }
        const taskIdNum = Number(taskId);

        // 查询任务
        const task = await dbGet<TaskRow>(
            `SELECT 
                id, doc_url, doc_title, status, report_content, 
                created_at, completed_at, upvotes, downvotes, error_message,
                score, compliant_count, non_compliant_count
             FROM review_tasks 
             WHERE id = ?`,
            [taskIdNum]
        );

        // 处理查询结果
        if (!task) {
            return NextResponse.json(
                {
                    status: "error",
                    message: `任务ID ${taskId} 不存在`,
                    data: {}
                },
                { status: 404 }
            );
        }

        // 成功响应
        return NextResponse.json({
            status: "success",
            message: "查询任务详情成功",
            data: { task }
        });

    } catch (error) {
        const errMsg = error instanceof Error ? error.message : "未知错误";
        const currentTaskId = (await params)?.id || "undefined";
        console.error(`查询任务${currentTaskId}详情失败:`, error);
        return NextResponse.json(
            {
                status: "error",
                message: `查询任务详情失败：${errMsg}`,
                data: {}
            },
            { status: 500 }
        );
    }
}