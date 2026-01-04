'use client';

import { useState, useRef, useEffect } from "react";
import MarkdownPreview from '@uiw/react-markdown-preview';
import axios from "axios";

// 定义 Dify 流式响应的类型
interface DifyStreamEvent {
  event: string;
  data: any;
}

// 定义聊天消息的类型
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  // 新增一个字段用于存储原始的 Dify 事件数据，方便渲染
  rawData?: any;
}

export function DifyChatComponent({ title, initial }: { title: string, initial: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: '1', role: 'assistant', content: initial }
  ]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // 自动滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // 处理发送消息
  const handleSendMessage = async () => {
    if (!input.trim()) return;

    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: input,
    };

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsThinking(true);

    // 准备发送给 Dify 的历史消息
    const historyForDify = messages
        .filter(msg => msg.role === 'user' || msg.role === 'assistant')
        .map(msg => ({
          role: msg.role,
          content: msg.content,
        }));

    historyForDify.push({ role: 'user', content: input });

    try {
      const response = await axios.post(
          `${process.env.NEXT_PUBLIC_DIFY_API_URL}/v1/chat-messages`,
          {
            app_id: process.env.NEXT_PUBLIC_DIFY_APP_ID,
            messages: historyForDify,
            stream: true,
          },
          {
            headers: {
              'Authorization': `Bearer ${process.env.NEXT_PUBLIC_DIFY_API_KEY}`,
              'Content-Type': 'application/json',
              'Accept': 'text/event-stream',
            },
            responseType: 'stream',
          }
      );

      const assistantMessageId = Date.now().toString();
      let assistantContent = '';

      // 创建一个空的助手消息占位符
      setMessages(prev => [...prev, {
        id: assistantMessageId,
        role: 'assistant',
        content: '', // 初始为空
      }]);

      // 处理流式响应
      response.data.on('data', (chunk: Buffer) => {
        const chunkStr = chunk.toString('utf8');
        // Dify 的流式响应可能会一次性返回多个事件，需要分割处理
        const events = chunkStr.split('\n\n').filter(Boolean);

        for (const eventStr of events) {
          try {
            // 解析事件数据，格式类似: data: { "event": "...", "data": ... }
            const jsonStr = eventStr.replace(/^data: /, '');
            if (jsonStr === '[DONE]') {
              setIsThinking(false);
              return;
            }

            const eventData = JSON.parse(jsonStr) as DifyStreamEvent;

            switch (eventData.event) {
              case 'message':
                // 普通文本消息
                assistantContent += eventData.data.content;
                setMessages(prev => prev.map(msg =>
                    msg.id === assistantMessageId
                        ? { ...msg, content: assistantContent }
                        : msg
                ));
                break;
              case 'tool_calling':
                // 工具调用开始，可以在这里显示工具调用的信息
                console.log('Tool Calling:', eventData.data);
                // 你可以创建一个新的系统消息来显示工具调用
                const toolMessage: ChatMessage = {
                  id: Date.now().toString(),
                  role: 'system',
                  content: renderToolCall(eventData.data),
                  rawData: eventData.data,
                };
                // 将工具消息插入到助手消息之前
                setMessages(prev => {
                  const newMessages = [...prev];
                  const assistantIndex = newMessages.findIndex(m => m.id === assistantMessageId);
                  if (assistantIndex !== -1) {
                    newMessages.splice(assistantIndex, 0, toolMessage);
                  } else {
                    newMessages.push(toolMessage);
                  }
                  return newMessages;
                });
                break;
              case 'tool_response':
                // 工具调用返回结果，可以在这里更新工具调用的状态
                console.log('Tool Response:', eventData.data);
                // 你可以选择更新之前的工具消息，或者忽略它，因为结果通常会被 assistant 汇总
                break;
                // 其他事件可以根据需要处理
              default:
                console.log('Unhandled event:', eventData.event);
            }
          } catch (e) {
            // 如果解析失败，可能是普通文本，直接追加
            console.warn('Failed to parse stream chunk, appending as text:', chunkStr);
            // 这种情况在 Dify 中较少见，通常流式响应都是严格的 JSON 事件
          }
        }
      });

      response.data.on('end', () => {
        setIsThinking(false);
      });

      response.data.on('error', (err: any) => {
        console.error('Stream error:', err);
        setIsThinking(false);
        setMessages(prev => prev.map(msg =>
            msg.id === assistantMessageId
                ? { ...msg, content: `${assistantContent}\n\n**发生错误：${err.message}**` }
                : msg
        ));
      });

    } catch (error) {
      console.error('Error sending message:', error);
      setIsThinking(false);
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: 'assistant',
        content: `很抱歉，发生了错误: ${error instanceof Error ? error.message : String(error)}`,
      }]);
    }
  };

  // 根据工具调用数据生成显示内容
  const renderToolCall = (toolCallData: any): string => {
    const toolName = toolCallData.tool.name;
    const args = toolCallData.tool.parameters;

    switch (toolName) {
      case 'dify_sequential_thinking':
        return `💭 思考步骤 ${args.step}/${args.totalThoughts}: ${args.thought}`;
      case 'confluence_get_page':
        return `🔍 获取 Confluence 文档 (ID: ${args.page_id})...`;
      case 'read_file_from_gitlab':
        return `📂 读取 GitLab 文件 (项目: ${args.project_id}, 路径: ${args.file_path})...`;
      case 'getAllGuidelinesTool':
        return `📋 获取规范文档清单...`;
      case 'readDocumentTool':
        return `📖 读取文档 (ID: ${args.pageId})...`;
      case 'getSectionOfDocumentTool':
        return `📖 读取文档 (ID: ${args.pageId}) 的章节: *${args.sectionTitle}*...`;
      case 'getSectionsMapOfDocumentTool':
        return `🗺️ 读取文档 (ID: ${args.pageId}) 的章节地图...`;
      default:
        return `🔧 调用工具: ${toolName}`;
    }
  };

  return (
      <div className="flex flex-col h-full max-h-[80vh] border border-gray-200 rounded-2xl overflow-hidden shadow-lg">
        <div className="p-4 bg-gray-50 border-b border-gray-200">
          <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((message) => (
              <div
                  key={message.id}
                  className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                    className={`rounded-lg px-4 py-2 max-w-[80%] ${
                        message.role === 'user'
                            ? 'bg-blue-600 text-white'
                            : message.role === 'assistant'
                                ? 'bg-gray-100 text-gray-800'
                                : 'bg-purple-50 text-purple-800 border border-purple-100' // system/tool messages
                    }`}
                >
                  {/* 如果是系统消息且包含原始工具调用数据，使用专门的渲染逻辑 */}
                  {message.role === 'system' && message.rawData?.tool && (
                      <MarkdownPreview source={renderToolCall(message.rawData)} />
                  )}
                  {/* 否则，默认渲染 Markdown */}
                  {!(message.role === 'system' && message.rawData?.tool) && (
                      <MarkdownPreview source={message.content} />
                  )}
                </div>
              </div>
          ))}
          {isThinking && (
              <div className="flex justify-start">
                <div className="rounded-lg px-4 py-2 bg-gray-100 text-gray-800">
                  <div className="flex space-x-2">
                    <div className="w-2 h-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '0ms' }}></div>
                    <div className="w-2 h-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '150ms' }}></div>
                    <div className="w-2 h-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '300ms' }}></div>
                  </div>
                </div>
              </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="p-4 border-t border-gray-200">
          <div className="flex gap-2">
            <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="请输入你的查询..."
            />
            <button
                onClick={handleSendMessage}
                disabled={isThinking || !input.trim()}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-blue-300"
            >
              发送
            </button>
          </div>
        </div>
      </div>
  );
}

export default DifyChatComponent;