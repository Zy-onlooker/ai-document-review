'use client';

import { useParams, useRouter } from 'next/navigation';
import ReportContent from '../../components/ReportContent';

// 添加索引签名，满足 Next.js 15 useParams 类型约束
interface Params {
    id: string;
    // 索引签名：兼容动态路由中可能的其他参数
    [key: string]: string | string[] | undefined;
}

export default function ReportDetailPage() {
    const params = useParams<Params>();
    const router = useRouter();

    // 打印 params 实际值
    console.log('ReportDetailPage - 路由参数 params:', params);
    console.log('ReportDetailPage - 提取的 params.id:', params?.id);

    // 1. 提取并转换 taskId
    const taskIdStr = params?.id; // 可选链避免 params 为 undefined
    const taskId = taskIdStr ? Number(taskIdStr) : NaN;

    //  调试：打印转换后的 taskId
    console.log('ReportDetailPage - 转换后 taskId:', taskId);

    // 2. 强化有效性校验（覆盖 params 为 undefined、id 为空字符串、非数字等情况）
    if (!taskIdStr || isNaN(taskId) || taskId <= 0) {
        return (
            <div className="min-h-screen bg-gray-50 flex items-center justify-center">
                <div className="bg-white rounded-lg shadow-sm p-8 max-w-md text-center">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mx-auto text-red-500 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <h3 className="text-xl font-semibold text-gray-800 mb-2">无效的任务ID</h3>
                    <p className="text-gray-600 mb-6">
                        当前路由参数：{JSON.stringify(params)}<br />
                        任务ID必须是正整数，请检查链接是否正确
                    </p>
                    <button
                        onClick={() => router.push('/tech-review')}
                        className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                    >
                        返回任务列表
                    </button>
                </div>
            </div>
        );
    }

    const handleBack = () => {
        router.push('/tech-review');
    };

    console.log('ReportDetailPage - 传递给 ReportContent 的 taskId:', taskId);

    return (
        <div className="min-h-screen bg-gray-50">
            {/* 头部导航（不变） */}
            <div className="bg-white border-b border-gray-200 sticky top-0 z-10 shadow-sm">
                <div className="max-w-6xl mx-auto px-4 py-4">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                            <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 transition-colors">
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                                </svg>
                                返回任务列表
                            </button>
                            <div className="h-6 w-px bg-gray-300"></div>
                            <h1 className="text-xl font-semibold text-gray-800">
                                技术审查报告 · ID: {taskId}
                            </h1>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => {
                                    navigator.clipboard.writeText(window.location.href);
                                    alert('报告链接已复制到剪贴板！');
                                }}
                                className="text-gray-500 hover:text-gray-700 hover:bg-gray-100 p-2 rounded-full transition-colors"
                                title="复制报告链接"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* 传递前再次确认 taskId 有效 */}
            <div className="max-w-6xl mx-auto px-4 py-8">
                <ReportContent taskId={taskId} />
            </div>
        </div>
    );
}