// import {
//   CopilotRuntime,
//   ExperimentalEmptyAdapter,
//   copilotRuntimeNextJSAppRouterEndpoint,
// } from "@copilotkit/runtime";
// import { NextRequest } from "next/server";
// import axios from "axios";
//
// // 从环境变量获取Dify配置
// const DIFY_BASE_URL = process.env.DIFY_API_URL || "http://localhost:3000";
// const DIFY_API_KEY = process.env.DIFY_API_KEY || "";
//
// // 自定义Dify代理获取逻辑
// async function getDifyAgents() {
//   try {
//     // 调用Dify API获取应用（代理）列表
//     const response = await axios.get(`${DIFY_BASE_URL}/v1/applications`, {
//       headers: {
//         "Authorization": `Bearer ${DIFY_API_KEY}`,
//         "Content-Type": "application/json",
//       },
//     });
//
//     // 转换Dify应用结构为CopilotRuntime所需格式
//     return response.data.data.map((app: any) => ({
//       name: app.name,
//       id: app.id,
//       // 提取应用关联的工具定义
//       tools: app.tools?.map((tool: any) => ({
//         name: tool.name,
//         description: tool.description || "无描述",
//         parameters: tool.parameters || {},
//       })) || [],
//     }));
//   } catch (error) {
//     console.error("获取Dify代理失败:", error);
//     return [];
//   }
// }
//
// export const POST = async (req: NextRequest) => {
//   const runtime = new CopilotRuntime({
//     // 从Dify获取代理列表
//     agents: await getDifyAgents(),
//     // 配置工具调用适配器（转发到Dify）
//     // actions: {
//     //   async executeTool({ tool, parameters, agent }) {
//     //     try {
//     //       // 调用Dify的工具执行接口
//     //       const response = await axios.post(
//     //           `${DIFY_BASE_URL}/v1/tools/execute`,
//     //           {
//     //             tool_name: tool.name,
//     //             parameters,
//     //             app_id: agent.id,
//     //           },
//     //           {
//     //             headers: {
//     //               "Authorization": `Bearer ${DIFY_API_KEY}`,
//     //               "Content-Type": "application/json",
//     //             },
//     //           }
//     //       );
//     //       return response.data.data;
//     //     } catch (error) {
//     //       console.error(`Dify工具调用失败 [${tool.name}]:`, error);
//     //       throw new Error(`工具调用失败: ${(error as Error).message}`);
//     //     }
//     //   },
//     // },
//   });
//
//   const serviceAdapter = new ExperimentalEmptyAdapter();
//
//   const { handleRequest } = copilotRuntimeNextJSAppRouterEndpoint({
//     runtime,
//     serviceAdapter,
//     endpoint: "/api/copilotkit",
//   });
//
//   return handleRequest(req);
// };

import { NextResponse } from 'next/server';

// 导出一个空的 GET 方法（无实际功能，仅满足构建要求）
export async function GET() {
    return NextResponse.json({ message: 'This API route is deprecated' }, { status: 410 });
}