import axios, {
    AxiosRequestConfig,
    AxiosResponse,
    AxiosError,
    AxiosHeaders
} from "axios";

type DifyAxiosRequestConfig = AxiosRequestConfig & {
    url: string; // 强制url必填
};

// DifyClient 类型定义
interface DifyClient {
    baseUrl: string;
    apiKey: string;
    getReviewAgent(): Promise<{ id: string; name: string }>;
    streamAgent(input: {
        appId: string;
        docUrl: string;
        instruction: string;
        streamHandler: (data: any) => Promise<void>;
        errorHandler: (error: any) => void;
        endHandler?: (hasValidResult: boolean, finalWorkflowRunId?: string) => Promise<void>;
    }): Promise<AxiosResponse>;
    request<T = any>(config: DifyAxiosRequestConfig): Promise<AxiosResponse<T>>;
}

// 定义 Dify 响应错误的结构
interface DifyErrorResponse {
    error?: string;
    message?: string;
    status?: number;
}

// 工具函数：安全转换headers为普通键值对对象（兼容所有Axios版本）
const convertToPlainHeaders = (headers: any): Record<string, string> => {
    if (!headers) return {};
    // 如果是AxiosHeaders实例，转为普通对象
    if (headers instanceof AxiosHeaders) {
        return Object.fromEntries(headers.entries());
    }
    // 如果是对象，直接返回（过滤非字符串值）
    if (typeof headers === "object" && headers !== null) {
        return Object.entries(headers).reduce((acc, [key, value]) => {
            acc[key] = String(value);
            return acc;
        }, {} as Record<string, string>);
    }
    // 如果是字符串（如"Content-Type: application/json"），解析为对象
    if (typeof headers === "string") {
        return headers.split(";").reduce((acc, part) => {
            const [key, value] = part.split(":").map(item => item.trim());
            if (key && value) acc[key] = value;
            return acc;
        }, {} as Record<string, string>);
    }
    return {};
};

// 初始化 Dify 客户端配置
export const difyClient: DifyClient = {
    baseUrl: process.env.DIFY_API_URL || "",
    apiKey: process.env.DIFY_API_KEY || "",

    /**
     * 通用请求方法（仅使用Axios公开类型，消除内部类型冲突）
     */
    async request<T = any>(config: DifyAxiosRequestConfig): Promise<AxiosResponse<T>> {
        try {
            // 验证基础配置
            if (!this.apiKey) {
                throw new Error("DIFY_API_KEY 环境变量未配置");
            }
            if (!this.baseUrl) {
                throw new Error("DIFY_API_URL 环境变量未配置");
            }

            // 1. 处理URL拼接（保证URL合法性）
            const fullUrl = config.url.startsWith("http")
                ? config.url
                : `${this.baseUrl}${config.url.startsWith("/") ? "" : "/"}${config.url}`;

            // 2. 构造默认headers（普通对象）
            const defaultPlainHeaders: Record<string, string> = {
                "Authorization": `Bearer ${this.apiKey}`,
                "Content-Type": "application/json",
            };

            // 完全绕过Axios内部类型，用普通对象合并
            // 转换用户传入的headers为普通键值对
            const userPlainHeaders = convertToPlainHeaders(config.headers);
            // 合并headers（用户优先级 > 默认值）
            const mergedPlainHeaders = { ...defaultPlainHeaders, ...userPlainHeaders };
            // 转为AxiosHeaders实例（确保类型合法）
            const mergedHeaders = AxiosHeaders.from(mergedPlainHeaders);

            // 3. 构造完全符合AxiosRequestConfig的配置（无冗余属性）
            const requestConfig: AxiosRequestConfig<T> = {
                ...config, // 扩展用户配置，覆盖默认值
                url: fullUrl,
                headers: mergedHeaders, // 最终合法的AxiosHeaders实例
                method: config.method ?? "GET", // 兜底默认方法
                timeout: config.timeout ?? 180000,
                data: config.data,
                params: config.params,
                responseType: config.responseType,
                withCredentials: config.withCredentials,
            };

            console.log(`[Dify Client] 发起通用请求: ${requestConfig.method?.toUpperCase()} ${requestConfig.url}`);
            return await axios.request<T>(requestConfig);
        } catch (error) {
            // 精准类型断言
            const axiosError = error as AxiosError<DifyErrorResponse>;
            const errorMsg = axiosError.response
                ? `[${axiosError.response.status}] ${axiosError.response.data?.error || axiosError.response.data?.message || "请求失败"}`
                : axiosError.message || "通用请求失败";
            console.error(`[Dify Client] 通用请求错误: ${errorMsg}`);
            throw new Error(`Dify通用请求失败: ${errorMsg}`);
        }
    },

    /**
     * 获取审查 Agent
     */
    async getReviewAgent() {
        try {
            console.log("=== 初始化 Dify 审查工作流 ===");

            if (!this.apiKey) throw new Error("DIFY_API_KEY 环境变量未配置");
            if (!this.baseUrl) throw new Error("DIFY_API_URL 环境变量未配置");

            console.log("=== Dify 审查工作流初始化成功 ===");
            return {
                id: "tech-document-review-workflow",
                name: "techDocumentReviewAgent"
            };
        } catch (error) {
            console.error("Dify 审查工作流初始化失败:", error);
            const errorMessage = error instanceof Error ? error.message : "未知错误";
            throw new Error(`Dify Agent获取失败: ${errorMessage}`);
        }
    },

    /**
     * 执行审查任务（兼容async回调）
     */
    async streamAgent(input: {
        appId: string;
        docUrl: string;
        instruction: string;
        streamHandler: (data: any) => Promise<void>;
        errorHandler: (error: any) => void;
        endHandler?: (hasValidResult: boolean, finalWorkflowRunId?: string) => Promise<void>;
    }) {
        try {
            if (!input.docUrl || !input.docUrl.trim()) {
                throw new Error("文档URL不能为空");
            }
            const documentUrl = input.docUrl.trim();
            console.log(`[Dify Client] 提交审查任务，纯文档URL: ${documentUrl}`);
            console.log(`[Dify Client] Agent执行指令: ${input.instruction}`);

            const requestUrl = `${this.baseUrl}/workflows/run`;
            console.log(`[Dify Client] 提交审查任务到 Dify API: ${requestUrl}`);

            let finalWorkflowRunId: string | undefined = undefined;
            let hasValidResult = false;

            // 构造标准Axios配置（无类型冲突）
            const axiosConfig: AxiosRequestConfig = {
                url: requestUrl,
                method: "POST",
                headers: AxiosHeaders.from({
                    "Authorization": `Bearer ${this.apiKey}`,
                    "Content-Type": "application/json"
                }),
                data: {
                    inputs: {
                        design_doc_url: documentUrl,
                        instruction: input.instruction
                    },
                    response_mode: "streaming",
                    user: "system"
                },
                timeout: 1800000,
                responseType: "stream"
            };

            const response = await axios(axiosConfig);

            let buffer = "";
            response.data.on("data", async (chunk: Buffer) => {
                try {
                    buffer += chunk.toString();
                    const lines = buffer.split("\n");
                    buffer = lines.pop() || "";

                    for (const line of lines) {
                        if (line.startsWith("data: ")) {
                            try {
                                const jsonStr = line.slice(6).trim();
                                if (jsonStr && jsonStr !== "[DONE]") {
                                    const data = JSON.parse(jsonStr);
                                    await input.streamHandler(data);

                                    if (data.workflow_run_id && !finalWorkflowRunId) {
                                        finalWorkflowRunId = data.workflow_run_id;
                                        console.log(`[Dify Client] 确定最终任务ID: ${finalWorkflowRunId}`);
                                    }

                                    if (data.event === "node_finished" &&
                                        (data.data?.title?.toUpperCase() === "CHECKSUCCESS" ||
                                            data.data?.node_id?.includes("CHECKSUCCESS")) &&
                                        data.data?.outputs) {
                                        hasValidResult = true;
                                        console.log(`[Dify Client] 确认拿到CHECKSUCCESS有效结果`);
                                    }
                                }
                            } catch (err) {
                                console.warn("[Dify Client] 忽略无法解析的流式数据:", line);
                            }
                        }
                    }
                } catch (error) {
                    console.error("[Dify Client] 流式数据处理出错:", error);
                    input.errorHandler(error);
                }
            });

            response.data.on("end", async () => {
                try {
                    console.log("[Dify Client] 任务提交流已结束，开始等待1秒确认最终结果");
                    await new Promise(resolve => setTimeout(resolve, 1000));

                    console.log("[Dify Client] 最终确认 - 是否拿到有效结果:", hasValidResult, "最终Workflow ID:", finalWorkflowRunId);
                    await input.streamHandler({ event: "end", hasValidResult, finalWorkflowRunId });

                    if (input.endHandler) {
                        await input.endHandler(hasValidResult, finalWorkflowRunId);
                    }
                } catch (error) {
                    console.error("[Dify Client] 流结束处理出错:", error);
                    input.errorHandler(error);
                }
            });

            response.data.on("error", (error: Error) => {
                console.error("[Dify Client] 流式响应错误:", error);
                input.errorHandler(error);
            });

            return response;
        } catch (error) {
            console.error("[Dify Client] 提交任务失败:", error);
            const errorMessage = error instanceof Error ? error.message : "未知错误";
            const errorObj = new Error(`任务执行失败: ${errorMessage}`);
            input.errorHandler(errorObj);
            throw errorObj;
        }
    }
};

/**
 * 导出getReviewAgent，保持兼容
 */
export const getReviewAgent = async (): Promise<{ id: string; name: string }> => {
    return difyClient.getReviewAgent();
};