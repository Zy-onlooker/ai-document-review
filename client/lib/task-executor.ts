import { getReviewAgent, difyClient } from "@/lib/tech-review/dify-client";
import {
    ensureDbInitialized,
    dbRun,
    dbGet,
    dbGetWithRetry,
    dbRunWithRetry,
    getCurrentMySQLDateTime,
    saveReviewReportToDb
} from "@/lib/db/mysql";
import { updateDocTitleFromDifyResult } from "@/app/api/tasks/route";

/**
 * 更新任务状态
 */
async function updateTaskStatusInDb(
    taskId: string,
    status: "pending" | "processing" | "completed" | "failed",
    errorMessage?: string,
    workflowRunId?: string
): Promise<void> {
    try {
        await ensureDbInitialized();

        // 禁止已完成/失败的任务回退为processing
        if (status === "processing") {
            const currentStatus = await checkTaskStatus(taskId, "completed");
            const isFailed = await checkTaskStatus(taskId, "failed");
            if (currentStatus || isFailed) {
                console.log(`[TaskExecutor] 任务${taskId}当前状态为${currentStatus ? "completed" : "failed"}，拒绝更新为processing`);
                return;
            }
        }

        const updateFields: string[] = ['status = ?'];
        const updateValues: any[] = [status];

        if (workflowRunId) {
            updateFields.push('workflow_run_id = ?');
            updateValues.push(workflowRunId);
        }
        if (status === "completed") {
            updateFields.push('completed_at = ?', 'error_message = ?');
            updateValues.push(getCurrentMySQLDateTime(), null);
        }
        if (status === "failed" && errorMessage) {
            updateFields.push('error_message = ?', 'completed_at = ?');
            updateValues.push(errorMessage, getCurrentMySQLDateTime());
        }
        if (status === "processing") {
            updateFields.push('created_at = ?');
            updateValues.push(getCurrentMySQLDateTime());
        }

        updateValues.push(Number(taskId));
        // 使用带重试的dbRun，解决ECONNRESET
        await dbRunWithRetry(`UPDATE review_tasks SET ${updateFields.join(', ')} WHERE id = ?`, updateValues);

        // 完整输出workflowRunId，避免日志截断
        const workflowLog = workflowRunId ? `(Dify ID: ${workflowRunId})` : '';
        console.log(`[TaskExecutor] 任务${taskId}状态更新为: ${status} ${workflowLog}`);
    } catch (error) {
        console.error(`[TaskExecutor] 更新任务状态失败:`, error);
        throw error;
    }
}

/**
 * 检查任务当前状态
 */
async function checkTaskStatus(taskId: string, targetStatus: string): Promise<boolean> {
    try {
        await ensureDbInitialized();
        const taskRow = await dbGetWithRetry(
            `SELECT status FROM review_tasks WHERE id = ?`,
            [Number(taskId)],
            1
        );
        return taskRow?.status === targetStatus;
    } catch (error) {
        console.warn(`[TaskExecutor] 检查任务${taskId}状态失败:`, error);
        return false;
    }
}

// 补充查询结果的类型定义
interface TaskRow {
    workflow_run_id?: string;
}

interface TaskExecutionContext {
    taskId: string;
    docUrl: string;
    maxRetries?: number;
    timeoutMs?: number;
    pollTimeoutMs?: number; // 超时后轮询的总时长
    pollIntervalMs?: number; // 轮询间隔
}

interface TaskExecutionResult {
    success: boolean;
    error?: string;
    executionTime?: number;
    workflowRunId?: string;
}

/**
 * 安全解析Dify返回的报告数据
 */
function safeParseReportData(rawData: any): any {
    if (!rawData) return null;
    if (typeof rawData === "string") {
        try {
            return JSON.parse(rawData);
        } catch (e) {
            console.warn(`[TaskExecutor] 报告数据解析失败:`, rawData);
            return null;
        }
    }
    if (typeof rawData === "object" && rawData !== null) return rawData;
    return null;
}

/**
 * 提取CheckSuccess节点的输出数据（包含title）
 */
function extractReportDataFromDify(data: any): any {
    const extractPaths = [
        () => data.data?.outputs, // CheckSuccess节点的outputs
        () => data.data?.content,
        () => data.outputs,
        () => data.content,
        () => data
    ];
    for (const extract of extractPaths) {
        try {
            const result = extract();
            if (result) return safeParseReportData(result);
        } catch (e) {
            continue;
        }
    }
    return null;
}

// 定义Dify工作流返回数据的类型接口
interface DifyWorkflowRunData {
    status: string;
    outputs?: any;
    error?: {
        message?: string;
    };
}

/**
 * 工具函数：安全获取错误信息（处理unknown类型的error）
 */
function getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }
    if (typeof error === "string") {
        return error;
    }
    try {
        return JSON.stringify(error);
    } catch {
        return `未知错误: ${String(error)}`;
    }
}

/**
 * 查询Dify工作流执行结果（增加请求重试+404精准处理）
 */
async function queryDifyWorkflowResult(workflowRunId: string): Promise<{
    success: boolean;
    data?: any;
    error?: string;
}> {
    try {
        if (!workflowRunId) {
            return { success: false, error: "workflowRunId为空" };
        }

        console.log(`[TaskExecutor] 查询Dify工作流结果: ${workflowRunId}`);
        // 增加请求重试，应对Dify临时网络问题
        // 显式声明response类型，并初始化为undefined
        let response: Awaited<ReturnType<typeof difyClient.request>> | undefined;
        for (let i = 0; i < 2; i++) {
            try {
                response = await difyClient.request({
                    method: "GET",
                    url: `/workflows/runs/${workflowRunId}`,
                    headers: {
                        "Authorization": `Bearer ${difyClient.apiKey}`,
                        "Content-Type": "application/json"
                    },
                    timeout: 15000
                });
                break;
            } catch (e) {
                if (i === 1) throw e; // 最后一次重试失败，抛出错误
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }

        // 检查response是否为undefined，避免TS报错
        if (!response) {
            console.error(`[TaskExecutor] 查询Dify工作流${workflowRunId}时response为空`);
            return { success: false, error: "查询Dify工作流结果为空" };
        }

        // 类型断言+类型收窄，解决runData为unknown的问题
        const runData = response.data as DifyWorkflowRunData;

        // 额外安全检查：确保runData是合法对象且包含status字段
        if (typeof runData !== 'object' || runData === null || !('status' in runData)) {
            console.error(`[TaskExecutor] Dify返回数据格式异常:`, runData);
            return { success: false, error: "Dify返回数据格式异常，缺少status字段" };
        }

        if (runData.status === "succeeded") {
            return {
                success: true,
                data: extractReportDataFromDify({ data: runData.outputs })
            };
        } else {
            return {
                success: false,
                error: `Dify工作流状态: ${runData.status}, 错误: ${runData.error?.message || '未知错误'}`
            };
        }
    } catch (error) {
        const errMsg = getErrorMessage(error);
        if (errMsg.includes("[404]")) {
            console.error(`[TaskExecutor] workflowRunId ${workflowRunId} 不存在（404），该ID已失效`);
            return { success: false, error: `workflowRunId失效: ${workflowRunId}` };
        }
        console.error(`[TaskExecutor] 查询Dify工作流失败:`, errMsg);
        return { success: false, error: errMsg };
    }
}

/**
 * 流结束无结果时触发重试/失败（增加最终ID参数）
 */
async function retryOnStreamEndWithoutResult(
    taskId: string,
    remainingRetries: number,
    docUrl: string,
    finalWorkflowRunId?: string
): Promise<{ success: boolean; error?: string; workflowRunId?: string; reportData?: any }> {
    if (remainingRetries <= 0) {
        // 无重试次数，标记失败
        const errorMsg = `任务${taskId}流结束未获取有效结果，重试次数已用尽`;
        await updateTaskStatusInDb(taskId, "failed", errorMsg, finalWorkflowRunId);
        console.error(`[TaskExecutor] ${errorMsg}`);
        return { success: false, error: errorMsg, workflowRunId: finalWorkflowRunId };
    }

    // 还有重试次数，执行重试
    console.log(`[TaskExecutor] 任务${taskId}流结束无结果，开始重试（剩余次数: ${remainingRetries - 1}）`);
    await new Promise(resolve => setTimeout(resolve, 3000)); // 重试间隔3秒

    // 重新执行Agent
    const agentResult = await executeAgentWithSmartTimeout(
        taskId,
        docUrl,
        1800000, // 30分钟超时
        1800000,
        30000,
        remainingRetries - 1 // 传递剩余重试次数
    );
    return agentResult;
}

/**
 * 带智能超时+流结束处理的Agent执行
 */
async function executeAgentWithSmartTimeout(
    taskId: string,
    docUrl: string,
    timeoutMs: number,
    pollTimeoutMs: number = 1800000, // 30分钟
    pollIntervalMs: number = 30000, // 轮询间隔
    remainingRetries: number = 1 // 新增：剩余重试次数
): Promise<{ success: boolean; error?: string; workflowRunId?: string; reportData?: any }> {

    return new Promise(async (resolve) => {
        let isResolved = false;
        let finalWorkflowRunId: string | undefined = undefined;
        let reportData: any = null;

        // 强制更新成功状态的函数（覆盖失败，强化锁定）
        const forceUpdateSuccessStatus = async () => {
            // 双重锁定：isResolved + 状态检查
            if (!finalWorkflowRunId || !reportData || isResolved) return;

            // 先标记为已完成，再更新状态
            isResolved = true;
            console.log(`[TaskExecutor] 强制更新任务${taskId}为成功状态（覆盖之前的失败）`);

            await updateTaskStatusInDb(taskId, "completed", undefined, finalWorkflowRunId).catch(err => {
                console.error(`[TaskExecutor] 强制更新成功状态失败:`, getErrorMessage(err));
            });
        };

        // 超时处理函数
        const handleTimeout = async () => {
            if (isResolved) return;

            // 1. 如果已经拿到CheckSuccess节点数据，直接返回成功
            if (reportData) {
                console.log(`[TaskExecutor] 任务${taskId}超时但已拿到CheckSuccess数据，直接返回成功`);
                isResolved = true;
                await forceUpdateSuccessStatus();
                resolve({
                    success: true,
                    workflowRunId: finalWorkflowRunId,
                    reportData
                });
                return;
            }

            // 2. 有workflowRunId则轮询Dify获取结果
            if (finalWorkflowRunId) {
                console.log(`[TaskExecutor] 任务${taskId}超时，开始轮询Dify结果（workflowId: ${finalWorkflowRunId}）`);
                const pollEndTime = Date.now() + pollTimeoutMs;
                let pollCount = 0;
                const MAX_POLL_COUNT = 5; // 减少轮询次数，快速失败

                // 轮询逻辑
                const poll = async () => {
                    pollCount++;
                    // 轮询超时/次数超限
                    if (isResolved || Date.now() > pollEndTime || pollCount > MAX_POLL_COUNT) {
                        if (!isResolved) {
                            isResolved = true;
                            // 超时无结果，触发重试/失败
                            const retryResult = await retryOnStreamEndWithoutResult(
                                taskId,
                                remainingRetries,
                                docUrl,
                                finalWorkflowRunId
                            );
                            resolve(retryResult);
                        }
                        return;
                    }

                    const queryResult = await queryDifyWorkflowResult(finalWorkflowRunId!);
                    // 404/ID失效时，返回"需要重试"，触发任务重试流程
                    if (queryResult.error?.includes("workflowRunId失效")) {
                        isResolved = true;
                        resolve({
                            success: false,
                            error: `需要重试：旧workflowRunId已失效`,
                            workflowRunId: finalWorkflowRunId
                        });
                        return;
                    }

                    if (queryResult.success && queryResult.data) {
                        reportData = queryResult.data;
                        isResolved = true;
                        await forceUpdateSuccessStatus();
                        resolve({
                            success: true,
                            workflowRunId: finalWorkflowRunId,
                            reportData
                        });
                    } else if (queryResult.error?.includes("succeeded") || queryResult.error?.includes("completed")) {
                        // 兼容Dify状态描述不一致的情况
                        isResolved = true;
                        resolve({
                            success: false,
                            error: queryResult.error,
                            workflowRunId: finalWorkflowRunId
                        });
                    } else {
                        // 继续轮询
                        setTimeout(poll, pollIntervalMs);
                    }
                };

                // 启动第一轮询
                await poll();
            } else {
                // 无workflowRunId，纯超时
                isResolved = true;
                const retryResult = await retryOnStreamEndWithoutResult(
                    taskId,
                    remainingRetries,
                    docUrl,
                    finalWorkflowRunId
                );
                resolve(retryResult);
            }
        };

        // 设置基础超时
        const timeoutId = setTimeout(handleTimeout, timeoutMs);

        try {
            const agentInstance = await getReviewAgent();
            const agentInstruction = `请严格按以下流程执行：
1. 通过readDocumentTool读取文档: ${docUrl}；
2. 提取文档顶部的标题（仅纯文本，无多余内容）；
3. 完成技术审查后，执行COMBINERESULT节点合并所有审查结果；
4. 最后执行CHECKSUCCESS节点：
   - 将提取的标题存入该节点的「title」字段；
   - 将COMBINERESULT的审查结果存入「data」字段；
   - 确保输出包含status、message、data、title四个字段；
5. 只有CHECKSUCCESS节点执行完成，才算任务完成。`;

            console.log(`[TaskExecutor] 调用Dify处理任务${taskId}，指令: ${agentInstruction}`);
            await difyClient.streamAgent({
                appId: agentInstance.id,
                docUrl,
                instruction: agentInstruction,
                streamHandler: async (data: any) => {
                    try {
                        // 任务已完成，直接返回，不执行任何逻辑
                        if (isResolved) {
                            console.log(`[TaskExecutor] 任务${taskId}已完成（isResolved=true），跳过流数据处理`);
                            return;
                        }

                        // 1. 仅赋值finalWorkflowRunId，不触发状态更新
                        if (data.finalWorkflowRunId && !finalWorkflowRunId) {
                            finalWorkflowRunId = data.finalWorkflowRunId;
                            console.log(`[TaskExecutor] 任务${taskId}赋值finalWorkflowRunId: ${finalWorkflowRunId}（仅赋值，不更新状态）`);
                        }

                        // 2. 仅在「非end事件 + 未拿到CHECKSUCCESS结果」时，才更新为processing
                        if (data.event !== "end" && !reportData && finalWorkflowRunId) {
                            // 仅初始化时更新一次processing，避免重复更新
                            const isFirstProcessing = !await checkTaskStatus(taskId, "processing");
                            if (isFirstProcessing) {
                                await updateTaskStatusInDb(taskId, "processing", undefined, finalWorkflowRunId);
                            }
                        }

                        // 检测CheckSuccess节点完成（立即返回，不等workflow_completed）
                        if (data.event === "node_finished" &&
                            (data.data?.title?.toUpperCase() === "CHECKSUCCESS" ||
                                data.data?.node_id?.includes("CHECKSUCCESS"))) {
                            reportData = extractReportDataFromDify(data);
                            console.log(`[Dify Agent] CheckSuccess节点输出（含title）:`, JSON.stringify(reportData, null, 2));

                            // 立即标记成功，锁定状态
                            isResolved = true;
                            clearTimeout(timeoutId);
                            await forceUpdateSuccessStatus();
                            resolve({
                                success: true,
                                workflowRunId: finalWorkflowRunId,
                                reportData
                            });
                            return;
                        }

                        // 处理流结束事件（使用finalWorkflowRunId和hasValidResult）
                        if (data.event === "end") {
                            clearTimeout(timeoutId); // 清除超时定时器

                            // 仅赋值，不更新状态
                            if (data.finalWorkflowRunId && !finalWorkflowRunId) {
                                finalWorkflowRunId = data.finalWorkflowRunId;
                                console.log(`[TaskExecutor] 任务${taskId}流结束，补全finalWorkflowRunId: ${finalWorkflowRunId}`);
                            }

                            // 任务已完成则直接返回
                            if (isResolved) return;

                            // 有有效结果则返回成功（强制覆盖失败状态）
                            if (data.hasValidResult && reportData) {
                                isResolved = true;
                                await forceUpdateSuccessStatus();
                                resolve({
                                    success: true,
                                    workflowRunId: finalWorkflowRunId,
                                    reportData
                                });
                            } else if (data.hasValidResult && !reportData) {
                                // 有有效结果标记但无数据，尝试查询Dify
                                if (finalWorkflowRunId) {
                                    const queryResult = await queryDifyWorkflowResult(finalWorkflowRunId);
                                    if (queryResult.success && queryResult.data) {
                                        reportData = queryResult.data;
                                        isResolved = true;
                                        await forceUpdateSuccessStatus();
                                        resolve({
                                            success: true,
                                            workflowRunId: finalWorkflowRunId,
                                            reportData
                                        });
                                    } else {
                                        // 查询失败，触发重试
                                        const retryResult = await retryOnStreamEndWithoutResult(
                                            taskId,
                                            remainingRetries,
                                            docUrl,
                                            finalWorkflowRunId
                                        );
                                        isResolved = true;
                                        resolve(retryResult);
                                    }
                                } else {
                                    // 无ID，触发重试
                                    const retryResult = await retryOnStreamEndWithoutResult(
                                        taskId,
                                        remainingRetries,
                                        docUrl,
                                        finalWorkflowRunId
                                    );
                                    isResolved = true;
                                    resolve(retryResult);
                                }
                            } else {
                                // 流结束无结果，立即触发重试/失败
                                const retryResult = await retryOnStreamEndWithoutResult(
                                    taskId,
                                    remainingRetries,
                                    docUrl,
                                    finalWorkflowRunId
                                );
                                if (!isResolved) {
                                    isResolved = true;
                                    resolve(retryResult);
                                }
                            }
                        }

                        // 兼容workflow_completed事件
                        if (["workflow_completed"].includes(data.event) && !isResolved) {
                            // 如果还没解析，但已有reportData，直接返回
                            if (reportData) {
                                isResolved = true;
                                clearTimeout(timeoutId);
                                await forceUpdateSuccessStatus();
                                resolve({
                                    success: true,
                                    workflowRunId: finalWorkflowRunId,
                                    reportData
                                });
                            }
                        }
                    } catch (error) {
                        console.error(`[TaskExecutor] streamHandler执行出错:`, error);
                        if (!isResolved) {
                            isResolved = true;
                            clearTimeout(timeoutId);
                            // 使用工具函数处理unknown类型的error
                            resolve({
                                success: false,
                                error: `streamHandler执行错误: ${getErrorMessage(error)}`,
                                workflowRunId: finalWorkflowRunId,
                                reportData
                            });
                        }
                    }
                },
                // 修复3：将endHandler声明为async函数
                endHandler: async (hasValidResult, workflowRunId) => {
                    try {
                        if (isResolved) return;
                        clearTimeout(timeoutId);

                        // 更新最终ID
                        if (workflowRunId && !finalWorkflowRunId) {
                            finalWorkflowRunId = workflowRunId;
                        }

                        // 流结束有有效结果，强制返回成功
                        if (hasValidResult) {
                            // 尝试查询结果（兜底）
                            if (finalWorkflowRunId && !reportData) {
                                const queryResult = await queryDifyWorkflowResult(finalWorkflowRunId);
                                if (queryResult.success && queryResult.data) {
                                    reportData = queryResult.data;
                                }
                            }

                            isResolved = true;
                            await forceUpdateSuccessStatus();
                            resolve({
                                success: true,
                                workflowRunId: finalWorkflowRunId,
                                reportData
                            });
                        } else {
                            // 流结束无结果，触发重试/失败
                            const retryResult = await retryOnStreamEndWithoutResult(
                                taskId,
                                remainingRetries,
                                docUrl,
                                finalWorkflowRunId
                            );
                            if (!isResolved) {
                                isResolved = true;
                                resolve(retryResult);
                            }
                        }
                    } catch (error) {
                        console.error(`[TaskExecutor] endHandler执行出错:`, error);
                        if (!isResolved) {
                            isResolved = true;
                            clearTimeout(timeoutId);
                            // 使用工具函数处理unknown类型的error
                            resolve({
                                success: false,
                                error: `endHandler执行错误: ${getErrorMessage(error)}`,
                                workflowRunId: finalWorkflowRunId,
                                reportData
                            });
                        }
                    }
                },
                errorHandler: (error: any) => {
                    if (!isResolved) {
                        isResolved = true;
                        clearTimeout(timeoutId);
                        // 使用工具函数处理unknown类型的error
                        resolve({
                            success: false,
                            error: `Agent调用出错: ${getErrorMessage(error)}`,
                            workflowRunId: finalWorkflowRunId,
                            reportData
                        });
                    }
                }
            });
        } catch (error) {
            if (!isResolved) {
                isResolved = true;
                clearTimeout(timeoutId);
                // 使用工具函数处理unknown类型的error
                resolve({
                    success: false,
                    error: `Agent调用异常: ${getErrorMessage(error)}`,
                    workflowRunId: finalWorkflowRunId,
                    reportData
                });
            }
        }
    });
}

/**
 * 执行单个任务（最终兜底：确保成功结果覆盖失败）
 */
export async function executeTask(context: TaskExecutionContext): Promise<TaskExecutionResult> {
    const DEFAULT_TIMEOUT_MS = 1800000; // 30分钟
    const DEFAULT_POLL_TIMEOUT_MS = 1800000; // 30分钟
    const DEFAULT_POLL_INTERVAL_MS = 30000; // 30秒

    const {
        taskId,
        docUrl,
        maxRetries = 1,
        timeoutMs = DEFAULT_TIMEOUT_MS,
        pollTimeoutMs = DEFAULT_POLL_TIMEOUT_MS,
        pollIntervalMs = DEFAULT_POLL_INTERVAL_MS
    } = context;
    const startTime = Date.now();

    try {
        // 初始化为processing（仅首次）
        const isFirstProcessing = !await checkTaskStatus(taskId, "processing");
        if (isFirstProcessing) {
            await updateTaskStatusInDb(taskId, "processing");
        }

        // 先检查是否已有完成的workflowRunId（重试时复用）
        let existingWorkflowRunId: string | null = null;
        try {
            const taskRow = await dbGetWithRetry<TaskRow>(
                `SELECT workflow_run_id FROM review_tasks WHERE id = ? AND workflow_run_id IS NOT NULL`,
                [Number(taskId)],
                2 // 减少重试次数，避免阻塞
            );
            existingWorkflowRunId = taskRow?.workflow_run_id || null;
        } catch (e) {
            console.warn(`[TaskExecutor] 查询已有workflowRunId失败:`, getErrorMessage(e));
            existingWorkflowRunId = null; // 数据库失败时，直接跳过复用逻辑
        }

        // 如果有已存在的workflowRunId，先尝试查询结果
        if (existingWorkflowRunId) {
            console.log(`[TaskExecutor] 任务${taskId}存在已有workflowRunId，尝试直接查询结果: ${existingWorkflowRunId}`);
            const queryResult = await queryDifyWorkflowResult(existingWorkflowRunId);

            // 404/ID失效，清空数据库旧ID并跳过复用（使用带重试的dbRun）
            if (queryResult.error?.includes("workflowRunId失效")) {
                try {
                    await dbRunWithRetry(`UPDATE review_tasks SET workflow_run_id = NULL WHERE id = ?`, [Number(taskId)]);
                } catch (e) {
                    console.error(`[TaskExecutor] 清空旧workflowRunId失败:`, getErrorMessage(e));
                }
                console.log(`[TaskExecutor] 任务${taskId}的旧workflowRunId已失效，跳过复用，重新执行任务`);
                existingWorkflowRunId = null;
            }
            // 有有效结果，直接复用
            else if (queryResult.success && queryResult.data) {
                const rawReportData = queryResult.data;
                const realReportData = rawReportData.data || rawReportData;

                // 校验核心字段
                const requiredFields = ["score", "review_count", "review_category", "details"];
                const missingFields = requiredFields.filter(field => !(field in realReportData));
                if (missingFields.length === 0) {
                    // 保存报告
                    const saveResult = await saveReviewReportToDb(Number(taskId), realReportData);
                    if (saveResult.success) {
                        await updateDocTitleFromDifyResult(taskId, rawReportData, docUrl);
                        await updateTaskStatusInDb(taskId, "completed", undefined, existingWorkflowRunId);
                        console.log(`[TaskExecutor] 任务${taskId}复用已有workflow结果成功`);
                        return {
                            success: true,
                            executionTime: Date.now() - startTime,
                            workflowRunId: existingWorkflowRunId
                        };
                    }
                }
                console.log(`[TaskExecutor] 任务${taskId}旧结果字段不全，跳过复用`);
                existingWorkflowRunId = null;
            }
        }

        // 执行Agent（传递重试次数）
        console.log(`[TaskExecutor] 开始执行Agent - 任务${taskId}，执行超时: ${timeoutMs}ms，轮询超时: ${pollTimeoutMs}ms，轮询间隔: ${pollIntervalMs}ms，最大重试次数: ${maxRetries}`);
        const agentResult = await executeAgentWithSmartTimeout(
            taskId,
            docUrl,
            timeoutMs,
            pollTimeoutMs,
            pollIntervalMs,
            maxRetries // 传递最大重试次数
        );

        if (agentResult.success) {
            const rawReportData = safeParseReportData(agentResult.reportData);
            if (!rawReportData) throw new Error("未获取到有效报告数据");

            const realReportData = rawReportData.data || rawReportData;
            // 校验核心审查字段
            const requiredFields = ["score", "review_count", "review_category", "details"];
            const missingFields = requiredFields.filter(field => !(field in realReportData));
            if (missingFields.length > 0) throw new Error(`报告缺少核心审查字段: ${missingFields.join(", ")}`);

            // 保存审查报告到数据库
            const saveResult = await saveReviewReportToDb(Number(taskId), realReportData);
            if (!saveResult.success) throw new Error(`报告保存失败: ${saveResult.error}`);
            console.log(`[TaskExecutor] 任务${taskId}报告保存成功，得分: ${saveResult.data?.score}`);

            // 更新文档标题
            await updateDocTitleFromDifyResult(taskId, agentResult.reportData, docUrl);

            // 最终兜底：强制更新为completed（覆盖可能的failed状态）
            await updateTaskStatusInDb(taskId, "completed", undefined, agentResult.workflowRunId);

            return {
                success: true,
                executionTime: Date.now() - startTime,
                workflowRunId: agentResult.workflowRunId
            };
        } else {
            // 触发失败逻辑
            throw new Error(agentResult.error || "Agent执行失败");
        }

    } catch (error) {
        const errorMessage = getErrorMessage(error);
        console.error(`[TaskExecutor] 任务${taskId}执行失败:`, errorMessage);

        // 最终兜底：标记失败（防止重试逻辑遗漏）
        await updateTaskStatusInDb(taskId, "failed", `任务执行失败: ${errorMessage}`).catch(err =>
            console.error(`[TaskExecutor] 更新失败状态失败:`, getErrorMessage(err))
        );

        return {
            success: false,
            error: errorMessage,
            executionTime: Date.now() - startTime
        };
    }

    // 终极兜底返回（防止TS静态分析误判）
    return {
        success: false,
        error: "任务执行流程异常，未走到任何分支",
        executionTime: Date.now() - startTime
    };
}

/**
 * 后台执行任务
 */
export async function executeTaskInBackground(context: TaskExecutionContext): Promise<void> {
    try {
        await executeTask({
            ...context,
            maxRetries: 1, // 默认重试1次
            timeoutMs: 1800000, // 30分钟
            pollTimeoutMs: 1800000, // 30分钟
            pollIntervalMs: 30000
        });
    } catch (error) {
        console.error(`[TaskExecutor] 后台任务${context.taskId}失败:`, getErrorMessage(error));
        throw error;
    }
}

/**
 * 批量执行任务
 */
export async function executeBatchTasks(
    contexts: TaskExecutionContext[],
    concurrency: number = 2
): Promise<TaskExecutionResult[]> {
    console.log(`[TaskExecutor] 批量执行${contexts.length}个任务，并发数: ${concurrency}`);
    const results: TaskExecutionResult[] = [];
    const executing: Promise<void>[] = [];

    for (const context of contexts) {
        if (executing.length >= concurrency) await Promise.race(executing);

        const taskPromise = executeTask({
            ...context,
            maxRetries: 1,
            timeoutMs: 1800000,
            pollTimeoutMs: 1800000,
            pollIntervalMs: 30000
        })
            .then(res => {
                results.push(res);
                executing.splice(executing.indexOf(taskPromise), 1);
            })
            .catch(err => {
                results.push({ success: false, error: getErrorMessage(err) });
                executing.splice(executing.indexOf(taskPromise), 1);
            });

        executing.push(taskPromise);
    }

    await Promise.all(executing);
    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;
    console.log(`[TaskExecutor] 批量完成：成功${successCount}，失败${failCount}`);
    return results;
}