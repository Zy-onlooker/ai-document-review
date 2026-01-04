import { NextRequest, NextResponse } from 'next/server';
import { ensureDbInitialized, ReviewReportSchema, saveReviewReportToDb } from '@/lib/db/mysql';
import { z } from 'zod';

// 定义请求体Schema
const ReportSaveRequestSchema = z.object({
    taskId: z.number().int().positive().describe("任务ID（自增整型）"),
    report: ReviewReportSchema.describe("新格式审查报告数据")
});

// POST /api/dify/reports - 专为Dify Agent设计的报告保存接口
export async function POST(request: NextRequest) {
    try {
        await ensureDbInitialized();

        const requestId = Math.random().toString(36).slice(2, 10);
        console.log(`[${requestId}] 收到新格式报告保存请求`);

        // 1. 解析并校验请求体
        const body = await request.json();
        const validationResult = ReportSaveRequestSchema.safeParse(body);

        if (!validationResult.success) {
            const errorDetails = JSON.stringify(validationResult.error.format(), null, 2);
            console.error(`[${requestId}] 请求体格式校验失败 -> 详情: ${errorDetails}`);
            return NextResponse.json(
                {
                    status: "error",
                    message: "请求体格式不符合规范",
                    details: validationResult.error.format()
                },
                { status: 400 }
            );
        }

        const { taskId, report: validReport } = validationResult.data;
        console.log(`[${requestId}] 校验通过 -> 任务ID: ${taskId}，总检查项: ${validReport.review_count}，合规项: ${validReport.review_category.compliant}，违规项: ${validReport.review_category.non_compliant}`);

        // 2. 调用公共保存函数
        const saveResult = await saveReviewReportToDb(taskId, validReport);

        if (!saveResult.success) {
            return NextResponse.json(
                {
                    status: "error",
                    message: saveResult.error || "报告保存失败"
                },
                { status: saveResult.error?.includes("不存在") ? 404 : 400 }
            );
        }

        // 3. 成功响应
        return NextResponse.json({
            status: "success",
            message: "新格式报告已保存，任务状态更新为【已完成】",
            data: saveResult.data
        });

    } catch (error) {
        const errMsg = error instanceof Error ? error.message : "未知错误";
        console.error(`[${Math.random().toString(36).slice(2, 10)}] 报告保存失败 -> 原因: ${errMsg}`, error);
        return NextResponse.json(
            {
                status: "error",
                message: `新格式报告保存失败: ${errMsg}`,
                details: process.env.NODE_ENV === "development" ? (error as Error).stack : undefined
            },
            { status: 500 }
        );
    }
}