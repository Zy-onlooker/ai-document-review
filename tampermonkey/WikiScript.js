// ==UserScript==
// @name         兴趣岛AI助手-规范文档QA助理
// @namespace    http://tampermonkey.net/
// @version      1.5
// @description  规范文档工具：一键提交审查、跳转审查系统
// @author       You
// @match        https://wiki.dachensky.com/*
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        GM.openInTab
// @connect      xqd-all-ai-assistant.devops.dachensky.com
// ==/UserScript==

(function() {
    'use strict';

    // --- 配置区 ---
    const REVIEW_SITE_URL='https://xqd-all-ai-assistant.devops.dachensky.com/tech-review';
    const REVIEW_TASK_URL='https://xqd-all-ai-assistant.devops.dachensky.com/api/tasks';

    // 样式定义
    GM_addStyle(`
    /* 主容器：右下角悬浮 */
    #my-chat-widget-container {
        position: fixed;
        bottom: 30px;
        right: 30px;
        z-index: 99999;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
    }

    /* 触发按钮：圆形💬按钮 */
    #my-chat-toggle-btn {
        background-color: #0070f3;
        color: white;
        width: 60px;
        height: 60px;
        border-radius: 50%;
        border: none;
        cursor: pointer;
        display: flex;
        justify-content: center;
        align-items: center;
        font-size: 28px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
        transition: all 0.2s ease;
        position: relative;
        z-index: 2;
    }

    #my-chat-toggle-btn:hover {
        transform: scale(1.1);
        box-shadow: 0 6px 16px rgba(0, 0, 0, 0.25);
    }

    /* 弹出的标题+按钮栏容器 */
    #my-chat-header-wrapper {
        display: flex;
        width: 450px; /* 适配标题+三个按钮宽度 */
        height: 40px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
        background-color: #f9f9f9;
        margin-bottom: 10px; /* 与圆形按钮隔开 */
        opacity: 0;
        transform-origin: bottom right;
        transform: scale(0.5);
        transition: transform 0.2s ease, opacity 0.2s ease;
        pointer-events: none;
        display: none;
    }

    /* 标题+按钮栏内容区 */
    #my-chat-header {
        width: 100%;
        height: 100%;
        background-color: #f0f0f0;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 12px;
    }

    /* 标题样式（居左） */
    #my-chat-title {
        font-size: 14px;
        font-weight: 600;
        color: #333;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 180px;
    }

    /* 按钮组（居右） */
    #my-btn-group {
        display: flex;
        gap: 6px;
        align-items: center;
    }

    /* 功能按钮样式（绿色按钮，匹配效果图） */
    .my-function-btn {
        background-color: #4CAF50;
        color: white;
        padding: 4px 8px;
        border: none;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        white-space: nowrap;
    }

    .my-function-btn:hover {
        background-color: #45a049;
    }

    /* 刷新按钮样式 */
    #my-chat-refresh-btn {
        background: none;
        border: none;
        cursor: pointer;
        font-size: 16px;
        color: #555;
        padding: 2px;
        line-height: 1;
        transition: transform 0.2s ease;
    }

    #my-chat-refresh-btn:hover {
        color: #000;
        transform: rotate(90deg);
    }

    /* 打开状态：显示弹出栏 */
    #my-chat-widget-container.open #my-chat-header-wrapper {
        display: flex;
        opacity: 1;
        transform: scale(1);
        pointer-events: auto;
    }

    /* 触发按钮切换图标 */
    #my-chat-widget-container.open #my-chat-toggle-btn::before { content: '✕'; font-size: 24px; line-height: 1;}
    #my-chat-widget-container.open #my-chat-toggle-btn::after { content: ''; }
    #my-chat-toggle-btn::after { content: '💬'; }
    #my-chat-toggle-btn::before { content: ''; }
    `);

    // --- HTML 结构创建 ---
    const widgetContainer = document.createElement('div');
    widgetContainer.id = 'my-chat-widget-container';
    document.body.appendChild(widgetContainer);

    // 弹出的标题+按钮栏容器
    const headerWrapper = document.createElement('div');
    headerWrapper.id = 'my-chat-header-wrapper';
    widgetContainer.appendChild(headerWrapper);

    // 标题+按钮栏内容区
    const chatHeader = document.createElement('div');
    chatHeader.id = 'my-chat-header';
    headerWrapper.appendChild(chatHeader);

    // 标题（居左）
    const chatTitle = document.createElement('span');
    chatTitle.id = 'my-chat-title';
    chatTitle.textContent = '兴趣岛AI助手-规范文档审核';
    chatHeader.appendChild(chatTitle);

    // 按钮组（居右）
    const btnGroup = document.createElement('div');
    btnGroup.id = 'my-btn-group';
    chatHeader.appendChild(btnGroup);

    // 1. 审查当前文档按钮
    const reviewButton = document.createElement('button');
    reviewButton.className = 'my-function-btn';
    reviewButton.innerHTML = '文档规范审查';
    btnGroup.appendChild(reviewButton);

    // 2. 文档审查系统按钮
    const reviewSiteButton = document.createElement('button');
    reviewSiteButton.className = 'my-function-btn';
    reviewSiteButton.innerHTML = '文档审查系统';
    btnGroup.appendChild(reviewSiteButton);

    // 3. 刷新按钮
    const refreshButton = document.createElement('button');
    refreshButton.id = 'my-chat-refresh-btn';
    refreshButton.innerHTML = '🔄';
    refreshButton.title = '刷新当前页';
    btnGroup.appendChild(refreshButton);

    // 触发按钮
    const toggleButton = document.createElement('button');
    toggleButton.id = 'my-chat-toggle-btn';
    widgetContainer.appendChild(toggleButton);

    // --- 核心逻辑 ---
    // 打开新标签页（跳转审查系统）
    function openNewTab(url) {
        GM.openInTab(url, { active: true, incognito: false });
    }

    // 显示/隐藏标题+按钮栏
    toggleButton.addEventListener('click', () => {
        widgetContainer.classList.toggle('open');
    });

    // 刷新当前Wiki页面
    refreshButton.addEventListener('click', () => {
        window.location.reload();
    });

    // 提交当前文档审查（调用接口后跳转系统）
    reviewButton.addEventListener('click', () => {
        const currentWikiUrl = window.location.href;
        GM_xmlhttpRequest({
            method: 'POST',
            url: REVIEW_TASK_URL,
            headers: { 'Content-Type': 'application/json' },
            data: JSON.stringify({ doc_url: currentWikiUrl }),
            onload: (response) => {
                if ([200, 201].includes(response.status)) {
                    openNewTab(REVIEW_SITE_URL);
                } else {
                    alert('提交审查失败，请稍后重试');
                }
            },
            onerror: (error) => {
                alert('网络错误：' + error.message);
            }
        });
    });

    // 打开文档审查系统
    reviewSiteButton.addEventListener('click', () => {
        openNewTab(REVIEW_SITE_URL);
    });

})();