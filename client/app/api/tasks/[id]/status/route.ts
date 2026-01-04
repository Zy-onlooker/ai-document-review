import { NextRequest, NextResponse } from 'next/server';
import { ensureDbInitialized, dbGet, dbRun, TaskRow, getCurrentMySQLDateTime } from '@/lib/db/mysql';
import { v4 as uuidv4 } from 'uuid';

// PUT /api/tasks/[id]/status - 更新任务状态
export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        await ensureDbInitialized();

        const { id } = await params;
        const taskId = Number(id);
        const body = await request.json();
        const { status, errorMessage } = body;
        const requestId = uuidv4().slice(0, 8);

        console.log(`[${requestId}] 收到状态更新请求 -> 任务ID: ${taskId}，目标状态: ${status}`);

        // 1. 校验参数
        const validStatus = ["pending", "processing", "completed", "failed"];
        if (!status || !validStatus.includes(status)) {
            return NextResponse.json(
                {
                    status: "error",
                    message: `状态必须为以下合法值：${validStatus.join(", ")}`
                },
                { status: 400 }
            );
        }

        if (isNaN(taskId)) {
            return NextResponse.json(
                {
                    status: "error",
                    message: '任务ID必须为数字'
                },
                { status: 400 }
            );
        }

        // 2. 校验任务是否存在
        const task = await dbGet<TaskRow>('SELECT id FROM review_tasks WHERE id = ?', [taskId]);
        if (!task) {
            return NextResponse.json(
                {
                    status: "error",
                    message: `任务ID ${taskId} 不存在`
                },
                { status: 404 }
            );
        }

        // 3. 构建更新参数
        const updateData: Record<string, any> = { status };
        const updateFields: string[] = ['status = ?'];
        const updateValues: any[] = [status];

        // 状态为 completed 时，自动设置完成时间
        if (status === "completed") {
            updateData.completed_at = getCurrentMySQLDateTime();
            updateData.error_message = null;
            updateFields.push('completed_at = ?', 'error_message = ?');
            updateValues.push(updateData.completed_at, null);
        }

        // 状态为 failed 时，记录错误信息
        if (status === "failed") {
            updateData.error_message = errorMessage || "任务执行失败（未提供具体原因）";
            updateData.completed_at = getCurrentMySQLDateTime();
            updateFields.push('error_message = ?', 'completed_at = ?');
            updateValues.push(updateData.error_message, updateData.completed_at);
        }

        // 4. 执行数据库更新
        updateValues.push(taskId);
        const result = await dbRun(
            `UPDATE review_tasks SET ${updateFields.join(', ')} WHERE id = ?`,
            updateValues
        );

        if (result.changes === 0) {
            return NextResponse.json(
                {
                    status: "error",
                    message: "任务状态未变更（可能状态已相同）"
                },
                { status: 400 }
            );
        }

        // 5. 成功响应
        console.log(`[${requestId}] 任务状态更新成功 -> 任务ID: ${taskId}，当前状态: ${status}`);
        return NextResponse.json({
            status: "success",
            message: `任务状态已更新为【${status}】`,
            data: { taskId, status, errorMessage: updateData.error_message }
        });

    } catch (error) {
        const errMsg = error instanceof Error ? error.message : "未知错误";
        console.error(`[状态更新失败] 任务ID: ${(await params).id}，原因: ${errMsg}`);
        return NextResponse.json(
            {
                status: "error",
                message: `更新任务状态失败: ${errMsg}`
            },
            { status: 500 }
        );
    }
}