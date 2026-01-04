import { NextRequest, NextResponse } from 'next/server';
import { ensureDbInitialized, dbAll, dbRun, TaskRow, getCurrentMySQLDateTime } from '@/lib/db/mysql';
import { executeTaskInBackground } from '@/lib/task-executor';

/**
 * 提取CheckSuccess节点的title更新数据库
 * @param taskId 任务ID
 * @param reportData CheckSuccess节点的输出（包含title）
 * @param docUrl 文档URL（兜底用）
 */
export async function updateDocTitleFromDifyResult(taskId: string, reportData: any, docUrl: string) {
    if (!taskId) {
        console.warn(`[TitleUpdate] 任务ID为空，跳过标题更新`);
        return;
    }

    try {
        await ensureDbInitialized();
        // 直接取CheckSuccess节点输出的title字段（该节点是最后节点，包含title）
        let docTitle = reportData?.title?.trim() || null;

        // 无title则用文档ID兜底
        if (!docTitle) {
            const docId = extractDocumentId(docUrl);
            docTitle = `Wiki文档_${docId}_未知标题`;
            console.warn(`[TitleUpdate] 任务${taskId}无title字段，使用兜底标题 → ${docTitle}`);
        }

        // 更新数据库
        await dbRun(
            `UPDATE review_tasks SET doc_title = ? WHERE id = ?`,
            [docTitle, taskId]
        );
        console.log(`[TitleUpdate] 任务${taskId}标题更新成功 → ${docTitle}`);
    } catch (error) {
        console.error(`[TitleUpdate] 任务${taskId}标题更新失败:`, error);
    }
}

/**
 * 提取文档ID
 */
const extractDocumentId = (docUrl: string): string => {
    if (!docUrl) return "";
    try {
        const urlObj = new URL(docUrl);
        return urlObj.searchParams.get("pageId") || "";
    } catch (e) {
        return "";
    }
};

/**
 * 生成初始降级标题
 */
function getFallbackTitle(docUrl: string): string {
    try {
        const docId = extractDocumentId(docUrl);
        return `Wiki文档_${docId}（${new URL(docUrl).hostname}）`;
    } catch (e) {
        return `技术文档_${Date.now().toString().slice(-6)}`;
    }
}

/**
 * 验证Wiki URL格式
 */
function isValidWikiUrl(url: string): boolean {
    try {
        const urlObj = new URL(url);
        return urlObj.hostname === 'wiki.dachensky.com' && urlObj.pathname === '/pages/viewpage.action' && !!urlObj.searchParams.get('pageId');
    } catch (e) {
        return false;
    }
}

/**
 * GET /api/tasks - 获取任务列表
 */
export async function GET(request: NextRequest) {
    try {
        await ensureDbInitialized();
        const { searchParams } = new URL(request.url);
        const limit = parseInt(searchParams.get('limit') || '50');
        const offset = parseInt(searchParams.get('offset') || '0');
        const validLimit = isNaN(limit) || limit < 1 || limit > 100 ? 50 : limit;
        const validOffset = isNaN(offset) || offset < 0 ? 0 : offset;

        const tasks = await dbAll<TaskRow>(
            `SELECT id, doc_url, doc_title, status, created_at, completed_at, workflow_run_id FROM review_tasks ORDER BY created_at DESC LIMIT ? OFFSET ?`,
            [validLimit, validOffset]
        );

        return NextResponse.json({ status: "success", data: { tasks, limit: validLimit, offset: validOffset } });
    } catch (error) {
        console.error(`[GET/tasks] 查询失败:`, error);
        return NextResponse.json({ status: "error", message: "查询任务列表失败" }, { status: 500 });
    }
}

/**
 * POST /api/tasks - 创建任务
 */
export async function POST(request: NextRequest) {
    try {
        await ensureDbInitialized();
        const body = await request.json();
        const doc_url = body.wikiUrl || body.doc_url || "";
        let { message } = body;

        if (!message || message.trim() === "") {
            message = `解析文档：${doc_url}`;
        }

        if (!doc_url.trim()) {
            return NextResponse.json({ status: "error", message: "Wiki文档URL不能为空" }, { status: 400 });
        }

        // 生成初始降级标题
        const doc_title = getFallbackTitle(doc_url);
        const createdAt = getCurrentMySQLDateTime();
        const result = await dbRun(
            `INSERT INTO review_tasks (doc_url, doc_title, status, created_at) VALUES (?, ?, ?, ?)`,
            [doc_url.trim(), doc_title.trim(), 'pending', createdAt]
        );

        const taskId = result.lastID;
        if (!taskId) {
            return NextResponse.json({ status: "error", message: "获取任务ID失败" }, { status: 500 });
        }

        console.log(`[POST/tasks] 任务${taskId}创建成功，初始标题: ${doc_title}`);

        // 触发异步任务执行
        if (isValidWikiUrl(doc_url)) {
            executeTaskInBackground({ taskId: String(taskId), docUrl: doc_url.trim() }).catch(err => {
                console.error(`[POST/tasks] 异步任务${taskId}启动失败:`, err);
            });
        }

        return NextResponse.json({
            status: "success",
            message: "任务创建成功，标题将在解析完成后更新",
            data: { taskId: String(taskId), docUrl: doc_url.trim(), docTitle: doc_title, createdAt }
        }, { status: 201 });

    } catch (error) {
        console.error(`[POST/tasks] 创建失败:`, error);
        return NextResponse.json({
            status: "error",
            message: error instanceof Error ? error.message : "服务器错误"
        }, { status: 500 });
    }
}