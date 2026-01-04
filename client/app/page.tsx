'use client';
import { useEffect, useState } from "react";

// 定义消息类型
interface Message {
    role: 'user' | 'assistant';
    content: string;
    isLoading?: boolean;
}

const BasicChatComponent = () => {
    const [messages, setMessages] = useState<Message[]>([
        {
            role: 'assistant',
            content: '您好！我是规范文档QA代理，可以帮助您解答关于规范文档的问题。请告诉我您想了解什么内容？'
        }
    ]);
    const [input, setInput] = useState('');
    const [isSending, setIsSending] = useState(false);

    // 自动滚动到底部
    useEffect(() => {
        const chatContainer = document.getElementById('chat-container');
        if (chatContainer) {
            chatContainer.scrollTop = chatContainer.scrollHeight;
        }
    }, [messages]);

    const handleSend = async () => {
        const userMessage = input.trim();
        if (!userMessage || isSending) return;

        // 添加用户消息
        setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
        setInput('');
        setIsSending(true);

        try {
            // 显示加载状态
            setMessages(prev => [...prev, {
                role: 'assistant',
                content: '正在处理...',
                isLoading: true
            }]);

            // 这里替换为实际接口调用（保持原有逻辑）
            const response = await fetch('/api/tasks', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: userMessage, wikiUrl: userMessage }) // 假设输入的是Wiki URL
            });
            const data = await response.json();

            // 替换加载状态为真实回复
            setMessages(prev => {
                const withoutLoading = prev.filter(m => !m.isLoading);
                return [...withoutLoading, {
                    role: 'assistant',
                    content: `✅ 任务已创建（ID：${data.data.taskId}）\n🔗 关联文档：${data.data.docUrl}`
                }];
            });
        } catch (error) {
            setMessages(prev => {
                const withoutLoading = prev.filter(m => !m.isLoading);
                return [...withoutLoading, {
                    role: 'assistant',
                    content: '抱歉，处理失败，请稍后再试'
                }];
            });
        } finally {
            setIsSending(false);
        }
    };

    return (
        <div className="w-full h-full border border-gray-200 bg-white">
            {/* 顶部标题栏 */}

            {/* 聊天内容区域 */}

            {/* 底部输入区域（修改文字颜色） */}
        </div>
    );
};

function App() {
    return (
        <div className="min-h-screen bg-gray-50">
            <BasicChatComponent />
        </div>
    );
}

export default App;