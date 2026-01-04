"use client";
import { useState, useEffect } from "react";
import { getTasks, Task } from "@/lib/tech-review/api";
import TaskTable from "./components/TaskTable";
import AddTaskModal from "./components/AddTaskModal";

export default function TechReviewPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [showWaitModal, setShowWaitModal] = useState(false);

  // 加载任务列表
  const fetchTasks = async () => {
    setIsLoading(true);
    try {
      const data = await getTasks();
      setTasks(data);
    } catch (error) {
      alert("获取任务列表失败，请重试");
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  // 初始化加载
  useEffect(() => {
    fetchTasks();
  }, []);

  // 打开等待弹窗的函数（由 AddTaskModal 提交成功后调用）
  const handleTaskSubmitSuccess = () => {
    setShowWaitModal(true); // 显示等待提示
    setAddModalOpen(false); // 关闭"添加任务"模态框（可选，根据需求）
  };

  // 关闭等待弹窗的函数
  const closeWaitModal = () => {
    setShowWaitModal(false);
  };

  return (
      <div className="min-h-screen bg-gray-50">
        {/* 头部 */}
        <header className="bg-white shadow">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <div className="flex justify-between items-center">
              <h1 className="text-3xl font-bold text-gray-900">AI技术文档审核系统</h1>
              <button
                  onClick={() => setAddModalOpen(true)}
                  className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
              >
                添加任务
              </button>
            </div>
          </div>
        </header>

        {/* 主要内容 */}
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="bg-white shadow rounded-lg p-4">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold text-gray-800">任务列表</h2>
              <button
                  onClick={fetchTasks}
                  className="flex items-center gap-1 px-3 py-1 bg-gray-100 text-gray-700 rounded hover:bg-gray-200"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                刷新
              </button>
            </div>

            {/* 任务表格 */}
            <TaskTable
              tasks={tasks}
              isLoading={isLoading}
              onTaskRetried={fetchTasks}
            />
          </div>
        </main>

        {/* 添加任务模态框 */}
        <AddTaskModal
            isOpen={addModalOpen}
            onClose={() => setAddModalOpen(false)}
            onTaskCreated={fetchTasks} // 任务创建后刷新列表
            onSubmitSuccess={handleTaskSubmitSuccess} // 任务提交成功后触发等待弹窗
        />
        {showWaitModal && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
              <div className="bg-white rounded-lg p-6 w-full max-w-md shadow-2xl">
                {/* 加载动画 */}
                <div className="flex justify-center mb-4">
                  <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
                </div>
                {/* 提示文本 */}
                <h3 className="text-xl font-semibold text-center text-gray-800 mb-2">任务处理中</h3>
                <p className="text-gray-600 text-center mb-6">
                  任务大概需要进行两到三分钟，请耐心等候<br />
                  可关闭此弹窗，通过"刷新"按钮查看任务状态
                </p>
                {/* 关闭按钮 */}
                <div className="flex justify-center">
                  <button
                      onClick={closeWaitModal}
                      className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
                  >
                    我知道了
                  </button>
                </div>
              </div>
            </div>
        )}
      </div>
  );
}