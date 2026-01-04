import mysql from 'mysql2/promise';
import { z } from 'zod';

/**
 * 任务表数据结构接口定义
 */
export interface TaskRow {
    id: number;
    doc_url: string;
    doc_title: string;
    status: string;
    report_content?: string;
    created_at: string;
    completed_at?: string;
    upvotes: number;
    downvotes: number;
    error_message?: string;
    score: number; // 新增：存储报告总分
    compliant_count: number; // 新增：存储合规项数量
    non_compliant_count: number; // 新增：存储违规项数量
    workflow_run_id?: string; // 新增：Dify工作流ID
}

/**
 * 反馈表数据结构接口（对应 report_feedback 表）
 */
export interface FeedbackRow {
    id: number;
    task_id: number;
    item_type: string;
    rule_id: string; // 审查项唯一标识
    feedback: string;
    created_at: string;
}

/**
 * 日期格式化工具：将日期转换为 MySQL 兼容格式（本地时间）
 * @param date 输入日期（Date对象或字符串）
 * @returns 格式化后的日期字符串（YYYY-MM-DD HH:mm:ss）
 */
export function formatDateTimeForMySQL(date: Date | string): string {
    const d = typeof date === 'string' ? new Date(date) : date;

    // 使用本地时间进行格式化
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const seconds = String(d.getSeconds()).padStart(2, '0');

    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

/**
 * 获取当前时间的 MySQL 格式字符串
 * @returns 格式化后的当前时间字符串
 */
export function getCurrentMySQLDateTime(): string {
    return formatDateTimeForMySQL(new Date());
}

// 数据库连接池实例（单例）
let pool: mysql.Pool | null = null;

/**
 * 获取数据库连接池（单例模式，增加长连接/心跳配置）
 * @returns MySQL连接池实例
 * @throws 当缺少必要环境变量时抛出错误
 */
export function getDatabase(): mysql.Pool {
    if (pool) {
        return pool;
    }

    // 从环境变量读取数据库配置
    const config: {
        keepAliveInitialDelay: number;
        timeout: number;
        queueLimit: number;
        password: any;
        database: any;
        enableKeepAlive: boolean;
        waitForConnections: boolean;
        connectionLimit: number;
        port: number;
        acquireTimeout: number;
        host: string;
        connectTimeout: number;
        user: any
    } = {
        host: process.env.MYSQL_HOST || 'localhost',
        port: Number(process.env.MYSQL_PORT) || 3306,
        user: process.env.MYSQL_USER,
        password: process.env.MYSQL_PASSWORD,
        database: process.env.MYSQL_DATABASE,
        waitForConnections: true, // 支持：等待空闲连接（默认 true）
        connectionLimit: 10, // 支持：最大连接数
        queueLimit: 0, // 支持：连接请求队列限制（0 表示无限制）
        // 新增：解决ECONNRESET核心配置
        enableKeepAlive: true, // 开启长连接
        keepAliveInitialDelay: 30000, // 30秒发送一次心跳
        connectTimeout: 10000, // 连接超时10秒
        acquireTimeout: 10000, // 获取连接超时10秒
        timeout: 60000, // 操作超时60秒
    };

    // 验证必要的配置项
    if (!config.user || !config.password || !config.database) {
        throw new Error('缺少必需的 MySQL 环境变量: MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE');
    }

    pool = mysql.createPool(config);

    (pool as any).on('error', (err: Error & { code?: string }) => {
        console.error('MySQL连接池错误:', err);
        // 现在可以安全访问code属性
        if (err.code === 'ECONNRESET' || err.code === 'PROTOCOL_CONNECTION_LOST') {
            pool = null; // 重置连接池，下次获取时重建
        }
    });

    console.log('✅ MySQL 连接池创建成功（已开启长连接+心跳）');
    return pool;
}

/**
 * 检查表中是否存在指定字段（兼容低版本 MySQL）
 * @param tableName 表名
 * @param columnName 字段名
 * @returns 存在返回 true，不存在返回 false
 */
async function columnExists(database: mysql.Pool, tableName: string, columnName: string): Promise<boolean> {
    try {
        // 查询 INFORMATION_SCHEMA 确认字段是否存在
        const [rows] = await database.execute(
            `SELECT COLUMN_NAME
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = ?
               AND COLUMN_NAME = ?`,
            [tableName, columnName]
        );
        // 若查询结果长度 > 0，说明字段已存在
        return Array.isArray(rows) && rows.length > 0;
    } catch (error) {
        console.error(`检查字段 ${columnName} 是否存在失败:`, error);
        return false;
    }
}

/**
 * 检查索引是否存在
 * @param tableName 表名
 * @param indexName 索引名
 * @returns 存在返回 true，不存在返回 false
 */
async function indexExists(database: mysql.Pool, tableName: string, indexName: string): Promise<boolean> {
    try {
        const [rows] = await database.execute(
            `SELECT INDEX_NAME
             FROM INFORMATION_SCHEMA.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = ?
               AND INDEX_NAME = ?`,
            [tableName, indexName]
        );
        return Array.isArray(rows) && rows.length > 0;
    } catch (error) {
        console.error(`检查索引 ${indexName} 是否存在失败:`, error);
        return false;
    }
}

/**
 * 处理重复的 TEMP_RULE_ID 数据（避免唯一索引冲突）
 */
async function fixDuplicateTempRuleId(database: mysql.Pool, tableName: string): Promise<void> {
    try {
        // 1. 查询存在重复 TEMP_RULE_ID 的记录（task_id + rule_id = TEMP_RULE_ID 重复）
        const [duplicateRows] = await database.execute(
            `SELECT task_id, COUNT(*) as duplicate_count
             FROM ${tableName}
             WHERE rule_id = 'TEMP_RULE_ID'
             GROUP BY task_id
             HAVING COUNT(*) > 1`
        );

        if (Array.isArray(duplicateRows) && duplicateRows.length > 0) {
            console.log(`ℹ️  发现 ${duplicateRows.length} 个任务存在重复的 TEMP_RULE_ID 记录，开始修复`);

            // 2. 给每个重复的 TEMP_RULE_ID 记录生成唯一 rule_id（拼接 id 字段）
            for (const row of duplicateRows as { task_id: number }[]) {
                const taskId = row.task_id;
                // 给该任务下所有 TEMP_RULE_ID 记录的 rule_id 拼接 id（确保唯一）
                await database.execute(
                    `UPDATE ${tableName}
                     SET rule_id = CONCAT('TEMP_RULE_ID_', id)
                     WHERE task_id = ? AND rule_id = 'TEMP_RULE_ID'`,
                    [taskId]
                );
            }
        }

        // 3. （可选）清理单个 TEMP_RULE_ID 记录
        await database.execute(
            `UPDATE ${tableName}
             SET rule_id = CONCAT('TEMP_RULE_ID_', id)
             WHERE rule_id = 'TEMP_RULE_ID'`
        );
    } catch (error) {
        console.error(`处理重复 TEMP_RULE_ID 数据失败:`, error);
        throw error;
    }
}

/**
 * 初始化数据库表结构（兼容低版本 MySQL，添加缺失字段和索引）
 */
export async function initializeDatabase(): Promise<void> {
    try {
        const database = getDatabase();

        // 1. 创建任务表（新增 workflow_run_id 字段）
        const createTaskTableQuery = `
            CREATE TABLE IF NOT EXISTS review_tasks (
                                                        id INT PRIMARY KEY AUTO_INCREMENT,
                                                        doc_url TEXT NOT NULL,
                                                        doc_title TEXT,
                                                        status VARCHAR(50) NOT NULL DEFAULT 'pending',
                report_content LONGTEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                completed_at DATETIME,
                upvotes INT DEFAULT 0,
                downvotes INT DEFAULT 0,
                error_message TEXT,
                score INT DEFAULT 0 COMMENT '审查总分（0-100）',
                compliant_count INT DEFAULT 0 COMMENT '合规项数量',
                non_compliant_count INT DEFAULT 0 COMMENT '违规项数量',
                workflow_run_id VARCHAR(100) COMMENT 'Dify工作流执行ID'
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `;

        // 2. 创建反馈表（新增 rule_id 字段，调整索引）
        const createFeedbackTableQuery = `
            CREATE TABLE IF NOT EXISTS report_feedback (
                                                           id INT PRIMARY KEY AUTO_INCREMENT,
                                                           task_id INT NOT NULL,
                                                           item_type VARCHAR(50) NOT NULL,
                rule_id VARCHAR(100) NOT NULL COMMENT '审查项唯一标识（rule_id）',
                feedback TEXT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (task_id) REFERENCES review_tasks(id) ON DELETE CASCADE,
                UNIQUE INDEX idx_task_rule (task_id, rule_id),
                INDEX idx_task_type (task_id, item_type)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `;

        // 执行创建表语句
        await database.execute(createTaskTableQuery);
        await database.execute(createFeedbackTableQuery);
        console.log('✅ 基础表（review_tasks、report_feedback）验证完成');

        // 3. 兼容处理：为已存在的 report_feedback 表添加缺失字段
        const feedbackTable = 'report_feedback';
        const feedbackColumnsToAdd = [
            {
                name: 'rule_id',
                definition: 'rule_id VARCHAR(100) NOT NULL COMMENT \'审查项唯一标识（rule_id）\''
            }
        ];

        // 逐个添加反馈表缺失字段
        for (const column of feedbackColumnsToAdd) {
            const exists = await columnExists(database, feedbackTable, column.name);
            if (!exists) {
                // 给现有数据设置默认值（避免非空约束报错）
                const addColumnQuery = `ALTER TABLE ${feedbackTable} ADD COLUMN ${column.definition} DEFAULT 'TEMP_RULE_ID'`;
                await database.execute(addColumnQuery);

                // 处理重复的 TEMP_RULE_ID 数据（避免添加唯一索引时冲突）
                await fixDuplicateTempRuleId(database, feedbackTable);

                // 移除默认值（确保后续插入必须传 rule_id）
                await database.execute(`ALTER TABLE ${feedbackTable} ALTER COLUMN ${column.name} DROP DEFAULT`);
            } else {
                // 额外检查：如果字段已存在但有 TEMP_RULE_ID 重复数据，仍需修复
                await fixDuplicateTempRuleId(database, feedbackTable);
            }
        }

        // 4. 调整反馈表索引：添加 task_id + rule_id 唯一索引
        const targetIndex = 'idx_task_rule';
        const indexExistsFlag = await indexExists(database, feedbackTable, targetIndex);
        if (!indexExistsFlag) {
            await database.execute(
                `ALTER TABLE ${feedbackTable} ADD UNIQUE INDEX ${targetIndex} (task_id, rule_id)`
            );
        }

        // 5. 删除废弃的 item_index 字段
        const deleteItemIndex = true;
        if (deleteItemIndex) {
            // 先检查字段是否存在（复用已有的 columnExists 函数，兼容所有版本）
            const itemIndexExists = await columnExists(database, feedbackTable, 'item_index');
            if (itemIndexExists) {
                // 字段存在时才执行删除（不带 IF EXISTS，低版本 MySQL 支持）
                await database.execute(`ALTER TABLE ${feedbackTable} DROP COLUMN item_index`);
            }
        }

        // 6. 任务表字段兼容（新增 workflow_run_id 字段）
        const taskTable = 'review_tasks';
        const taskColumnsToAdd = [
            {
                name: 'score',
                definition: 'score INT DEFAULT 0 COMMENT \'审查总分（0-100）\''
            },
            {
                name: 'compliant_count',
                definition: 'compliant_count INT DEFAULT 0 COMMENT \'合规项数量\''
            },
            {
                name: 'non_compliant_count',
                definition: 'non_compliant_count INT DEFAULT 0 COMMENT \'违规项数量\''
            },
            {
                name: 'workflow_run_id',
                definition: 'workflow_run_id VARCHAR(100) COMMENT \'Dify工作流执行ID\''
            }
        ];

        for (const column of taskColumnsToAdd) {
            const exists = await columnExists(database, taskTable, column.name);
            if (!exists) {
                const addColumnQuery = `ALTER TABLE ${taskTable} ADD COLUMN ${column.definition}`;
                await database.execute(addColumnQuery);
            }
        }

        console.log('✅ MySQL 数据库初始化完成（含Dify工作流ID字段）');
    } catch (error) {
        console.error('创建数据库表失败:', error);
        throw error;
    }
}

/**
 * 带重试的数据库查询
 * @param query SQL查询语句
 * @param params 查询参数
 * @param retryTimes 重试次数
 * @returns 单条记录（T类型）或null（无结果时）
 */
export async function dbGetWithRetry<T = TaskRow>(query: string, params: any[] = [], retryTimes = 3): Promise<T | null> {
    let lastError: Error | null = null;
    for (let i = 0; i < retryTimes; i++) {
        try {
            const database = getDatabase();
            const [rows] = await database.execute(query, params);

            if (Array.isArray(rows) && rows.length > 0) {
                return rows[0] as T;
            }
            return null;
        } catch (err) {
            lastError = err as Error;
            console.warn(`MySQL查询重试(${i+1}/${retryTimes})失败:`, err);
            if (i < retryTimes - 1) {
                await new Promise(resolve => setTimeout(resolve, 1000 * (i+1))); // 指数退避
            }
        }
    }
    console.error(`MySQL查询最终失败:`, lastError);
    throw lastError!;
}

/**
 * 执行查询并返回单条记录
 * @param query SQL查询语句
 * @param params 查询参数
 * @returns 单条记录（T类型）或null（无结果时）
 */
export async function dbGet<T = TaskRow>(query: string, params: any[] = []): Promise<T | null> {
    return dbGetWithRetry<T>(query, params);
}

/**
 * 带重试的数据库修改操作
 * @param query SQL操作语句
 * @param params 操作参数
 * @param retryTimes 重试次数
 * @returns 操作结果（影响行数和自增ID）
 */
export async function dbRunWithRetry(
    query: string,
    params: any[] = [],
    retryTimes = 3
): Promise<{ changes: number; lastID?: number }> {
    let lastError: Error | null = null;
    for (let i = 0; i < retryTimes; i++) {
        try {
            const database = getDatabase();
            const [result] = await database.execute(query, params);
            const mysqlResult = result as mysql.ResultSetHeader;

            return {
                changes: mysqlResult.affectedRows,
                lastID: mysqlResult.insertId,
            };
        } catch (err) {
            lastError = err as Error;
            console.warn(`MySQL执行重试(${i+1}/${retryTimes})失败:`, err);
            if (i < retryTimes - 1) {
                await new Promise(resolve => setTimeout(resolve, 1000 * (i+1)));
            }
        }
    }
    console.error(`MySQL执行最终失败:`, lastError);
    throw lastError!;
}

/**
 * 执行数据库修改操作（INSERT/UPDATE/DELETE）（兼容原有调用）
 * @param query SQL操作语句
 * @param params 操作参数
 * @returns 操作结果（影响行数和自增ID）
 */
export async function dbRun(
    query: string,
    params: any[] = []
): Promise<{ changes: number; lastID?: number }> {
    return dbRunWithRetry(query, params);
}

/**
 * 执行查询并返回多条记录
 * @param query SQL查询语句
 * @param params 查询参数
 * @returns 记录数组（T类型）
 */
export async function dbAll<T = TaskRow>(query: string, params: any[] = []): Promise<T[]> {
    try {
        const database = getDatabase();
        const [rows] = await database.execute(query, params);

        if (Array.isArray(rows)) {
            return rows as T[];
        }
        return [];
    } catch (error) {
        console.error('数据库查询（多条）失败:', error);
        throw error;
    }
}

/**
 * 关闭数据库连接池
 */
export async function closeDatabase(): Promise<void> {
    if (pool) {
        await pool.end();
        console.log('MySQL 连接池已关闭');
        pool = null;
    }
}

// 数据库初始化状态标记
let isInitialized = false;

/**
 * 确保数据库已初始化（防止重复初始化）
 */
export async function ensureDbInitialized(): Promise<void> {
    if (!isInitialized) {
        await initializeDatabase();
        isInitialized = true;
    }
}

// ===================== 新增：报告保存公共函数 =====================
/**
 * 新格式审查报告的Zod Schema（复用原有校验逻辑）
 */
export const ReviewDetailItemSchema = z.object({
    rule_id: z.string().describe("规则ID（如BACKEND_DOC_001）"),
    rule_name: z.string().describe("规则名称（如检查文档修订历史）"),
    status: z.enum(["合规✅", "违规❌","其它"]).describe("检查结果状态"),
    evidence: z.string().describe("检查依据/原文内容"),
    suggestion: z.string().describe("改进建议（N/A表示无）")
});

export const ReviewReportSchema = z.object({
    score: z.number().int().min(0).max(100).describe("最终评分（0-100分）"),
    review_count: z.number().int().min(0).describe("总检查项数量"),
    review_category: z.object({
        compliant: z.number().int().min(0).describe("合规项数量"),
        non_compliant: z.number().int().min(0).describe("违规项数量")
    }).describe("检查结果分类统计"),
    details: z.array(ReviewDetailItemSchema).describe("所有检查项详情列表")
});

/**
 * 公共函数：保存审查报告到数据库
 * 可被 API 路由和任务执行器（task-executor）调用
 * @param taskId 任务ID
 * @param report 符合ReviewReportSchema的报告数据
 * @returns 保存结果
 */
export async function saveReviewReportToDb(
    taskId: number,
    report: z.infer<typeof ReviewReportSchema>
): Promise<{
    success: boolean;
    data?: {
        taskId: number;
        completedAt: string;
        score: number;
        reviewCount: number;
        compliantCount: number;
        nonCompliantCount: number;
        detailCount: number;
    };
    error?: string;
}> {
    try {
        await ensureDbInitialized();
        const requestId = Math.random().toString(36).slice(2, 10);

        // 1. 校验报告数据格式
        const validReport = ReviewReportSchema.parse(report);
        console.log(`[${requestId}] 报告数据校验通过 -> 任务ID: ${taskId}，总检查项: ${validReport.review_count}`);

        // 2. 校验任务是否存在
        const task = await dbGetWithRetry<TaskRow>('SELECT id, status FROM review_tasks WHERE id = ?', [taskId], 2);
        if (!task) {
            const errorMsg = `任务ID ${taskId} 不存在，请先创建任务`;
            console.warn(`[${requestId}] ${errorMsg}`);
            return { success: false, error: errorMsg };
        }

        // 3. 原子化更新任务（使用重试）
        const reportJson = JSON.stringify(validReport);
        const completedAt = getCurrentMySQLDateTime();
        const result = await dbRunWithRetry(
            `UPDATE review_tasks
             SET report_content = ?,
                 status = 'completed',
                 completed_at = ?,
                 error_message = NULL,
                 score = ?,
                 compliant_count = ?,
                 non_compliant_count = ?
             WHERE id = ?`,
            [
                reportJson,
                completedAt,
                validReport.score,
                validReport.review_category.compliant,
                validReport.review_category.non_compliant,
                taskId
            ],
            2
        );

        if (result.changes === 0) {
            const errorMsg = `任务 ${taskId} 未更新（可能已被删除或状态异常）`;
            console.warn(`[${requestId}] ${errorMsg}`);
            return { success: false, error: errorMsg };
        }

        // 4. 打印首个违规项预览
        const firstViolation = validReport.details.find(item => item.status === "违规❌");
        if (firstViolation) {
            const evidencePreview = firstViolation.evidence.length > 100
                ? firstViolation.evidence.slice(0, 100) + "..."
                : firstViolation.evidence;
            console.log(`[${requestId}] 首个违规项预览 -> 规则ID: ${firstViolation.rule_id}，证据: ${evidencePreview}`);
        }

        console.log(`[${requestId}] 新格式报告保存成功 -> 任务ID: ${taskId}，完成时间: ${completedAt}，最终得分: ${validReport.score}`);
        return {
            success: true,
            data: {
                taskId,
                completedAt,
                score: validReport.score,
                reviewCount: validReport.review_count,
                compliantCount: validReport.review_category.compliant,
                nonCompliantCount: validReport.review_category.non_compliant,
                detailCount: validReport.details.length
            }
        };
    } catch (error) {
        const errMsg = error instanceof Error ? error.message : "未知错误";
        console.error(`[saveReviewReportToDb] 报告保存失败 -> 原因: ${errMsg}`, error);
        return { success: false, error: errMsg };
    }
}