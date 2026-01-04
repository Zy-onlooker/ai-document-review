import axios, {
    AxiosError,
    AxiosResponse,
    CreateAxiosDefaults, InternalAxiosRequestConfig
} from "axios";

/**
 * API错误响应数据结构（后端统一错误格式）
 */
interface ApiErrorResponse {
    status: string;
    message?: string;
    [key: string]: unknown; // 允许其他自定义字段
}

/**
 * 后端统一响应格式泛型接口（核心适配类型）
 */
interface ApiResponse<T = unknown> {
    status: "success" | "error" | string; // 兼容后端可能返回的其他status值
    message?: string;
    data: T; // 业务数据存储在data字段中
}

/**
 * 任务数据结构（与后端接口返回格式严格对齐，统一id为string类型）
 */
export interface Task {
    id: string; // 统一为string类型（兼容前后端交互）
    doc_url: string;
    doc_title?: string;
    status: "pending" | "processing" | "completed" | "failed";
    report_content: string | null; // 存储新格式的JSON字符串
    created_at: string;
    completed_at: string | null;
    upvotes: number;
    downvotes: number;
    error_message: string | null;
    score?: number; // 新增字段（可选）
    compliant_count?: number; // 新增字段（可选）
    non_compliant_count?: number; // 新增字段（可选）
}

/**
 * 审查分类统计（合规/违规数量）
 */
interface ReviewCategory {
    compliant: number;
    non_compliant: number;
}

/**
 * 单个审查项详情
 */
export interface ReviewDetail {
    rule_id: string;
    rule_name: string;
    status: "合规✅" | "违规❌";
    evidence: string;
    suggestion: string;
}

/**
 * 新格式的审查报告数据结构
 */
export interface AiDesignReview {
    status: "success" | "error";
    message: string;
    data: {
        score: number;
        review_count: number;
        review_category: ReviewCategory;
        details: ReviewDetail[];
    };
}

/**
 * 反馈值类型定义（明确格式约束，替代宽泛string）
 */
export type FeedbackValue = "accept" | `reject|${string}`;

/**
 * 审查项反馈记录类型
 */
export interface ReportItemFeedback {
    itemType: "detail";
    ruleId: string;
    feedback: FeedbackValue;
}

/**
 * 基础 Axios 配置（全局复用）
 */
const axiosConfig: CreateAxiosDefaults = {
    baseURL: "",
    headers: {
        "Content-Type": "application/json",
    },
    timeout: 30000, // 统一设置30秒超时，解决15秒超时问题
};

/**
 * 主 API 请求实例（类型化配置，全局复用）
 */
const sdosApi = axios.create(axiosConfig);

/**
 * 重试任务专用实例（复用基础配置，避免重复创建）
 */
const retryApi = axios.create({
    ...axiosConfig,
    baseURL: "/api", // 重试接口的基础路径
});

/**
 * 请求拦截器：处理请求发送前的统一逻辑
 */
sdosApi.interceptors.request.use(
    (config: InternalAxiosRequestConfig) => {
        return config;
    },
    (error: AxiosError<ApiErrorResponse>) => Promise.reject(error)
);

/**
 * 响应拦截器：统一处理接口响应与错误（适配{status, message, data}格式）
 */
sdosApi.interceptors.response.use(
    (response: AxiosResponse<ApiResponse>) => response,
    (error: AxiosError<ApiErrorResponse>) => {
        console.log("[API 错误详情] 完整响应:", error.response);
        console.log("[API 错误详情] 响应状态码:", error.response?.status);
        console.log("[API 错误详情] 响应数据:", error.response?.data);

        const errorMessage =
            error.response?.data?.message ||
            error.message ||
            "请求失败，请稍后重试";

        console.error("API请求错误:", errorMessage);
        return Promise.reject(new Error(errorMessage));
    }
);

/**
 * 工具函数：安全获取错误信息（兼容不同错误类型）
 */
const getErrorMessage = (error: unknown): string => {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error);
};

/**
 * 工具函数：校验taskId格式
 */
const validateTaskId = (taskId: number | string): number => {
    console.log("[validateTaskId] 接收的taskId:", taskId, "类型:", typeof taskId);

    const taskIdNum = typeof taskId === "string" ? Number(taskId) : taskId;

    if (isNaN(taskIdNum) || taskIdNum <= 0) {
        throw new Error(`任务ID ${taskId} 格式无效（必须为正整数）`);
    }
    return taskIdNum;
};

/**
 * 获取任务列表
 */
export const getTasks = async (): Promise<Task[]> => {
    try {
        const response: AxiosResponse<ApiResponse<{ tasks?: Task[] }>> = await sdosApi.get("/api/tasks");
        const { status, message, data } = response.data;

        if (status !== "success") {
            throw new Error(`接口请求失败: ${message || "未知错误"}，后端状态：${status}`);
        }

        const tasks = data?.tasks || [];
        if (!Array.isArray(tasks)) {
            throw new Error("任务列表格式不正确（非数组）");
        }

        return tasks.map(task => ({
            id: String(task.id || `task_${Date.now()}`),
            doc_url: task.doc_url || "",
            doc_title: task.doc_title || "未命名文档",
            status: (task.status as "pending" | "processing" | "completed" | "failed") || "pending",
            report_content: task.report_content || null,
            created_at: task.created_at || new Date().toISOString(),
            completed_at: task.completed_at || null,
            upvotes: task.upvotes || 0,
            downvotes: task.downvotes || 0,
            error_message: task.error_message || null,
            score: task.score || 0,
            compliant_count: task.compliant_count || 0,
            non_compliant_count: task.non_compliant_count || 0
        }));
    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error("获取任务列表失败:", errMsg);
        throw new Error(errMsg);
    }
};

/**
 * 获取单个任务详情
 */
export const getTaskDetail = async (taskId: number | string): Promise<Task> => {
    console.log("[getTaskDetail] 接收的原始taskId:", taskId, "类型:", typeof taskId);
    try {
        const taskIdNum = validateTaskId(taskId);
        console.log("[getTaskDetail] 验证后的taskId:", taskIdNum);

        const response: AxiosResponse<ApiResponse<{ task?: Task }>> = await sdosApi.get(`/api/tasks/${taskIdNum}`);
        const responseData = response.data;
        console.log("[getTaskDetail] 后端原始响应:", {
            status: responseData.status,
            message: responseData.message,
            data: responseData.data,
            rawResponse: JSON.stringify(responseData)
        });

        if (responseData.status === undefined) {
            throw new Error(`后端响应格式不规范：缺少 status 字段，原始响应：${JSON.stringify(responseData)}`);
        }

        const successStatus = ["success", "ok", "SUCCESS", "OK"];
        if (successStatus.includes(responseData.status)) {
            const task = responseData.data?.task;
            if (!task) {
                throw new Error(`未查询到任务详情（taskId: ${taskIdNum}），后端返回data：${JSON.stringify(responseData.data)}`);
            }

            const requiredTaskFields = ["id", "doc_url", "status", "created_at"];
            const missingFields = requiredTaskFields.filter(field => !(field in task));
            if (missingFields.length > 0) {
                console.warn(`任务${taskIdNum}缺少部分字段：${missingFields.join(", ")}，已自动兜底`);
            }

            return {
                id: String(task.id || taskIdNum),
                doc_url: task.doc_url || "",
                doc_title: task.doc_title || "未命名文档",
                status: (task.status as "pending" | "processing" | "completed" | "failed") || "completed",
                report_content: task.report_content || null,
                created_at: task.created_at || new Date().toISOString(),
                completed_at: task.completed_at || null,
                upvotes: task.upvotes || 0,
                downvotes: task.downvotes || 0,
                error_message: task.error_message || null,
                score: task.score || 0,
                compliant_count: task.compliant_count || 0,
                non_compliant_count: task.non_compliant_count || 0
            };
        }

        throw new Error(`后端查询失败：${responseData.message || "未知错误"}（状态：${responseData.status}）`);

    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error(`[getTaskDetail] 异常捕获 - taskId: ${taskId}`, errMsg);
        throw new Error(`获取任务详情失败：${errMsg}`);
    }
};

/**
 * 创建新任务
 */
export const createTask = async (docUrl: string): Promise<{ status: string; taskId: string }> => {
    if (!docUrl || !docUrl.trim()) {
        throw new Error("文档URL不能为空");
    }

    try {
        const response: AxiosResponse<ApiResponse<{ taskId: string }>> = await sdosApi.post("/api/tasks", { doc_url: docUrl });
        const { status, message, data } = response.data;

        if (status !== "success") {
            throw new Error(`创建任务失败: ${message || "未知错误"}，后端状态：${status}`);
        }

        if (!data?.taskId) {
            throw new Error("创建任务返回格式不正确（缺少taskId），后端data字段：" + JSON.stringify(data));
        }

        return { status, taskId: String(data.taskId) };
    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error("创建任务失败:", errMsg);
        throw new Error(errMsg);
    }
};

/**
 * 提交任务投票反馈（点赞/点踩）
 */
export const submitFeedback = async (
    taskId: number | string,
    type: "upvote" | "downvote"
): Promise<{ status: string; message: string }> => {
    const taskIdNum = validateTaskId(taskId);

    try {
        const response: AxiosResponse<ApiResponse> = await sdosApi.post(`/api/tasks/${taskIdNum}/feedback`, { type });
        const { status, message } = response.data;

        if (status !== "success") {
            throw new Error(`提交反馈失败: ${message || "未知错误"}，后端状态：${status}`);
        }

        return { status, message: message || "反馈提交成功" };
    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error(`提交任务${taskIdNum}反馈失败:`, errMsg);
        throw new Error(errMsg);
    }
};

/**
 * 查询任务状态
 */
export const getTaskStatus = async (taskId: number | string): Promise<Task> => {
    const taskIdNum = validateTaskId(taskId);

    try {
        console.log(`[getTaskStatus] 轮询查询任务状态 - taskId: ${taskIdNum}`);
        const response: AxiosResponse<ApiResponse<{ task?: Task }>> = await sdosApi.get(`/api/tasks/${taskIdNum}`);
        const { status, message, data } = response.data;

        console.log(`[getTaskStatus] 后端返回完整数据 - taskId: ${taskIdNum}`, {
            status,
            message,
            data: JSON.stringify(data)
        });

        const successStatus = ["success", "ok", "SUCCESS", "OK"];
        if (!successStatus.includes(status)) {
            throw new Error(`查询任务状态失败: 后端状态异常（${status}），消息：${message || "无"}`);
        }

        const task = data?.task;
        if (!task) {
            throw new Error(`未查询到任务数据 - taskId: ${taskIdNum}，后端data字段：${JSON.stringify(data)}`);
        }

        const validTaskStatus = ["pending", "processing", "completed", "failed"];
        if (!("status" in task) || !validTaskStatus.includes(task.status)) {
            throw new Error(`任务状态字段无效 - taskId: ${taskIdNum}，状态值：${task.status || "无"}`);
        }

        return {
            id: String(task.id || taskIdNum),
            doc_url: task.doc_url || "",
            doc_title: task.doc_title || "未命名文档",
            status: task.status as "pending" | "processing" | "completed" | "failed",
            report_content: task.report_content || null,
            created_at: task.created_at || new Date().toISOString(),
            completed_at: task.completed_at || null,
            upvotes: task.upvotes || 0,
            downvotes: task.downvotes || 0,
            error_message: task.error_message || null,
            score: task.score || 0,
            compliant_count: task.compliant_count || 0,
            non_compliant_count: task.non_compliant_count || 0
        };
    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error(`查询任务${taskIdNum}状态失败:`, errMsg);
        return {
            id: String(taskIdNum),
            doc_url: "",
            doc_title: "轮询中...",
            status: "processing",
            report_content: null,
            created_at: new Date().toISOString(),
            completed_at: null,
            upvotes: 0,
            downvotes: 0,
            error_message: errMsg,
            score: 0,
            compliant_count: 0,
            non_compliant_count: 0
        };
    }
};

/**
 * 更新任务状态
 */
export const updateTaskStatus = async (
    taskId: number | string,
    payload: {
        status: "pending" | "processing" | "completed" | "failed";
        errorMessage?: string;
    }
): Promise<{ status: string; message: string; data?: unknown }> => {
    const taskIdNum = validateTaskId(taskId);

    try {
        console.log(`[API] 调用更新任务状态接口 -> taskId: ${taskIdNum}, payload:`, payload);
        const response: AxiosResponse<ApiResponse> = await sdosApi.put(`/api/tasks/${taskIdNum}/status`, payload);
        const { status, message, data } = response.data;

        if (!["success", "ok", "SUCCESS", "OK"].includes(status)) {
            throw new Error(`后端返回失败: ${message || "未知原因"}，状态：${status}`);
        }

        console.log(`[API] 任务状态更新成功 -> taskId: ${taskIdNum}`);
        return {
            status,
            message: message || "操作成功",
            data
        };
    } catch (error) {
        let errMsg = "更新状态失败";
        if (error instanceof AxiosError) {
            const axiosErr = error as AxiosError<ApiErrorResponse>;
            errMsg = `接口请求失败: ${axiosErr.response?.data?.message || axiosErr.message}`;
        } else if (error instanceof Error) {
            errMsg = error.message;
        }

        console.error(`[API] 任务${taskIdNum}状态更新失败:`, errMsg);
        throw new Error(errMsg);
    }
};

/**
 * 重试任务执行
 */
export async function retryTask(taskId: string | number, force: boolean) {
    try {
        const taskIdNum = typeof taskId === "string" ? Number(taskId) : taskId;
        if (isNaN(taskIdNum) || taskIdNum <= 0) {
            return {
                status: "error" as const,
                message: `任务ID ${taskId} 格式无效，必须为正整数`
            };
        }

        console.log(`[retryTask] 发起重试请求 -> taskId: ${taskIdNum}, force: ${force}`);
        const response: AxiosResponse<ApiResponse> = await retryApi.post(`/tasks/${taskIdNum}/execute`, { force });

        const { status, message, data } = response.data;
        if (status === "success" || status === "ok") {
            return {
                status: "success" as const,
                message: message || "重试请求已提交，任务正在后台处理"
            };
        } else {
            return {
                status: "error" as const,
                message: message || "后端拒绝执行重试请求"
            };
        }
    } catch (error) {
        if (error instanceof AxiosError) {
            const axiosErr = error as AxiosError<ApiErrorResponse>;
            const errMsg = axiosErr.response?.data?.message ||
                `请求失败（状态码：${axiosErr.response?.status}）：${axiosErr.message}`;
            return {
                status: "error" as const,
                message: errMsg
            };
        }
        return {
            status: "error" as const,
            message: error instanceof Error ? error.message : "重试接口调用失败"
        };
    }
}

/**
 * 解析报告内容
 */
export const parseReportContent = (content: string | null): AiDesignReview | null => {
    if (!content) return null;

    try {
        const parsed = JSON.parse(content) as AiDesignReview;

        if (typeof parsed !== "object" || !parsed.status || !parsed.message) {
            throw new Error("报告格式无效：缺少核心状态字段");
        }

        if (!parsed.data || typeof parsed.data !== "object") {
            throw new Error("报告格式无效：缺少data字段");
        }

        const requiredDataFields = ['score', 'review_count', 'review_category', 'details'];
        requiredDataFields.forEach(field => {
            if (!(field in parsed.data)) {
                throw new Error(`报告格式无效：data缺少${field}字段`);
            }
        });

        if (!Array.isArray(parsed.data.details)) {
            throw new Error("报告格式无效：details必须为数组");
        }

        parsed.data.details.forEach((detail, index) => {
            const requiredDetailFields = ['rule_id', 'rule_name', 'status', 'evidence', 'suggestion'];
            requiredDetailFields.forEach(field => {
                if (!(field in detail)) {
                    throw new Error(`报告格式无效：第${index}个检查项缺少${field}字段`);
                }
            });
        });

        return parsed;
    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error("解析报告内容失败:", errMsg);
        return null;
    }
};

/**
 * 获取过滤后的审查项
 */
export const getFilteredDetails = (review: AiDesignReview | null): ReviewDetail[] => {
    if (!review?.data?.details) return [];
    return review.data.details.filter(detail =>
        detail.status === "合规✅" || detail.status === "违规❌"
    );
};

/**
 * 提交报告项目反馈
 */
export const submitReportItemFeedback = async (
    taskId: number,
    itemType: "detail",
    ruleId: string,
    feedbackValue: FeedbackValue
): Promise<{ status: string; message: string }> => {
    const taskIdNum = validateTaskId(taskId);

    if (!ruleId || ruleId.trim() === "") {
        throw new Error("检查项唯一标识（ruleId）不能为空");
    }

    if (!feedbackValue.startsWith('accept') && !feedbackValue.startsWith('reject|')) {
        throw new Error("反馈格式无效（需以'accept'或'reject|'开头）");
    }

    if (feedbackValue.startsWith('reject|') && feedbackValue.split('|')[1].trim() === "") {
        throw new Error("拒绝反馈必须包含具体原因");
    }

    try {
        const requestBody = {
            itemType,
            ruleId: ruleId.trim(),
            feedbackValue
        };
        console.log(`[submitReportItemFeedback] 提交反馈 - taskId: ${taskIdNum}, 参数:`, requestBody);

        const response: AxiosResponse<ApiResponse> = await sdosApi.post(
            `/api/tasks/${taskIdNum}/report-feedback`,
            requestBody
        );
        const { status, message } = response.data;

        if (!["success", "ok", "SUCCESS", "OK"].includes(status)) {
            throw new Error(`提交反馈失败: ${message || "未知错误"}，状态：${status}`);
        }

        console.log(`[submitReportItemFeedback] 反馈提交成功 - taskId: ${taskIdNum}, ruleId: ${ruleId}`);
        return {
            status,
            message: message || "反馈已提交（重复提交已自动更新）"
        };
    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error(`[submitReportItemFeedback] 失败 - taskId: ${taskIdNum}, ruleId: ${ruleId}`, errMsg);
        throw new Error(`提交反馈失败: ${errMsg}`);
    }
};

/**
 * 获取任务的所有反馈记录
 */
export const getTaskFeedbacks = async (taskId: number | string): Promise<ReportItemFeedback[]> => {
    const taskIdNum = validateTaskId(taskId);
    console.log("[getTaskFeedbacks] 获取反馈记录 - taskId:", taskIdNum);

    try {
        const response = await sdosApi.get(`/api/tasks/${taskIdNum}/feedback`);

        const responseData = response.data;
        console.log("[getTaskFeedbacks] 后端原始响应:", responseData);

        // 兼容两种返回格式：data字段中或顶层
        let feedbacks = [];
        if (responseData.data?.feedbacks) {
            feedbacks = responseData.data.feedbacks;
        } else if (responseData.feedbacks) {
            feedbacks = responseData.feedbacks;
        }

        if (Array.isArray(feedbacks)) {
            console.log("[getTaskFeedbacks] 原始反馈数据详情:", feedbacks);

            feedbacks.forEach((item, index) => {
                console.log(`[getTaskFeedbacks] 第${index}条反馈:`, {
                    item_type: item.item_type,
                    rule_id: item.rule_id,
                    feedback: item.feedback,
                    itemType: item.itemType,
                    ruleId: item.ruleId,
                    keys: Object.keys(item)
                });
            });
        }

        if (!["success", "ok", "SUCCESS", "OK"].includes(responseData.status || 'success')) {
            throw new Error(`获取反馈记录失败: ${responseData.message || "未知错误"}，状态：${responseData.status}`);
        }

        if (!Array.isArray(feedbacks)) {
            console.warn("反馈记录格式不正确（非数组），响应数据：", responseData);
            return [];
        }

        const validFeedbacks = feedbacks
            .filter(item => {
                if (!item) return false;
                return !!item.rule_id && !!item.feedback;
            })
            .map(item => {
                return {
                    itemType: 'detail' as const,
                    ruleId: item.rule_id?.toString().trim() || '',
                    feedback: item.feedback?.toString() as FeedbackValue
                };
            })
            .filter(item => item.ruleId && item.feedback);

        console.log("[getTaskFeedbacks] 处理后的反馈记录:", validFeedbacks);
        return validFeedbacks;
    } catch (error) {
        const errMsg = getErrorMessage(error);
        console.error(`获取任务${taskIdNum}的反馈记录失败:`, errMsg);
        return [];
    }
};