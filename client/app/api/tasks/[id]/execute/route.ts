import { NextRequest, NextResponse } from 'next/server';
import { ensureDbInitialized, dbGet, dbRun, TaskRow } from '@/lib/db/mysql';
import { executeTaskInBackground } from '@/lib/task-executor';

/**
 * POST /api/tasks/[id]/execute - 手动触发任务执行（异步版本）
 * 用于重试失败的任务或手动执行特定任务
 */
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        await ensureDbInitialized();
        const { id } = await params;
        const taskId = Number(id);

        // 1. 校验任务ID有效性
        if (isNaN(taskId) || taskId <= 0) {
            return NextResponse.json(
                { status: "error", message: "任务ID必须为正整数" },
                { status: 400 }
            );
        }

        console.log(`[ExecuteAPI] 收到重试请求 -> taskId: ${taskId}`);

        // 2. 解析请求参数（获取force参数）
        const body = await request.json().catch(() => ({ force: false }));
        const { force = false } = body;

        // 3. 查询任务信息
        const task = await dbGet<TaskRow>(
            'SELECT id, doc_url, doc_title, status, created_at FROM review_tasks WHERE id = ?',
            [taskId]
        );
        if (!task) {
            return NextResponse.json(
                { status: "error", message: `任务ID ${taskId} 不存在` },
                { status: 404 }
            );
        }

        // 4. 状态校验：仅当非强制重试时，才拦截「正在处理中」的任务
        if (!force && task.status === "processing") {
            // 检查任务是否超时（超过30分钟）
            const now = new Date();
            const startTime = new Date(task.created_at);
            const diffInMinutes = (now.getTime() - startTime.getTime()) / (1000 * 60);

            if (diffInMinutes <= 30) {
                return NextResponse.json(
                    { status: "error", message: `任务 ${taskId} 正在处理中，请勿重复执行` },
                    { status: 400 }
                );
            }
        }

        // 5. 强制更新任务状态为processing（确保任务可执行）
        await dbRun(
            `UPDATE review_tasks SET status = 'processing', error_message = NULL, completed_at = NULL WHERE id = ?`,
            [taskId]
        );

        // 6. 异步触发任务执行（确保任务真正被调用）
        console.log(`[ExecuteAPI] 强制触发任务执行 -> taskId: ${taskId}, force: ${force}`);
        executeTaskInBackground({
            taskId: String(taskId),
            docUrl: task.doc_url,
            maxRetries: 2,
            timeoutMs: 1800000 // 30分钟超时
        }).catch(error => {
            // 捕获任务触发瞬间的错误，打印日志便于调试
            console.error(`[ExecuteAPI] 触发任务 ${taskId} 失败:`, error);
        });

        // 7. 返回成功响应
        return NextResponse.json({
            status: "success",
            message: `任务 ${taskId} 重试请求已接收，后台开始处理`,
            data: { taskId, force }
        }, { status: 200 });

    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "服务器内部错误";
        console.error(`[ExecuteAPI] 处理重试请求失败:`, errorMessage);
        return NextResponse.json(
            { status: "error", message: errorMessage },
            { status: 500 }
        );
    }
}