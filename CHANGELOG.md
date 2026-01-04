## [1.1.6](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/compare/v1.1.5...v1.1.6) (2025-12-03)


### Bug Fixes

* 更改油猴插件页面的QA页面逻辑 ([c528063](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/commit/c528063818a608ff7ce00863f077076f08afd2fc))

## [1.1.5](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/compare/v1.1.4...v1.1.5) (2025-12-03)


### Bug Fixes

* 修改了评分规则以及前端展示页面 ([51f7d51](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/commit/51f7d513a52f78b7c243c87fd45c755f7d49a99c))

## [1.1.4](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/compare/v1.1.3...v1.1.4) (2025-12-03)


### Bug Fixes

* 修改了前端报告样式及一些交互功能 ([ed36ef3](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/commit/ed36ef38e0f37ad7195643cbc465f04fcb8be311))
* 修改了前端报告样式及一些交互功能 ([9fe6584](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/commit/9fe658422f4ef9f9a546c682974fbaa73ff2d717))
* 修改了前端报告样式及一些交互功能 ([d05f97e](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/commit/d05f97e1bfdc690c700b694dbcd7eb58dd9a17f0))
* 修改了前端报告样式及一些交互功能 ([fe69326](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/commit/fe6932609a6d662a196e54341780d5852fb95baa))

## [1.1.3](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/compare/v1.1.2...v1.1.3) (2025-12-01)


### Bug Fixes

* 修复了违规项反馈失败、查询历史反馈无效以及反馈动态更改评分功能 ([166be7f](https://git.corp.qlchat.com/xqd-appi/xqd-all-ai-assistant/commit/166be7f254c0fbfa855298b84b1830099540a7f0))

## [1.1.2](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/compare/v1.1.1...v1.1.2) (2025-11-28)


### Bug Fixes

* 删除package.json中未使用的依赖，同步清理相关代码 ([a74e065](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/a74e065f9e8b184a4a7615ee4204c6a0f317933a))

## [1.1.1](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/compare/v1.1.0...v1.1.1) (2025-11-28)


### Bug Fixes

* 解决参数类型不匹配问题，在本地成功打包 ([a072a57](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/a072a57bec672324043840b35dc3207233407712))

# [1.1.0](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/compare/v1.0.2...v1.1.0) (2025-11-27)


### Bug Fixes

* **config:** 修正 REVIEW_SITE_URL 的路径拼接 ([84d8640](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/84d8640d23f33c9471a8b33db1db6451925ae0ce))
* **database:** 移除 MySQL 连接配置中的 timezone 字段 ([4d9c9b1](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/4d9c9b16b4f5d7fc38efccb476408f86a47174ce))
* **database:** 设置 MySQL 时区为 Asia/Shanghai ([d061ccf](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/d061ccfb5943f22e97b83ad6fba374f743b67187))
* **tech-review:** 使用真实 taskId 替换随机 ID ([2d6c8cb](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/2d6c8cb170583fe12b9b9f2df53722a0e4545502))
* **util:** 修正日期格式化为本地时间 ([b714b52](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/b714b522d976fa504bf15fedfb82c99af18f4bfc))


### Features

* **database:** 切换任务相关接口到 MySQL 实现 ([46e0026](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/46e0026beb600a447b8ad560823a157702785d1c))
* **task:** 支持对运行超20分钟的任务强制重试 ([fbc3328](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/fbc33280946076e69e9d2de69270e2709b0f92ac))
* **tech-review:** 支持任务异步执行与重试 ([93756ac](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/93756ac658fe7f36cc6b27ac91c0c1bae24fd41a))
* **tech-review:** 新增报告详情页及内容组件 ([7badbc5](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/7badbc5645fb04088dbaf936795bc8a47e70ce85))

## [1.0.2](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/compare/v1.0.1...v1.0.2) (2025-11-27)


### Bug Fixes

* **client:** 修正Dockerfile中的COPY路径 ([d67423e](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/d67423ef3fcf613a7c56fdea5249c8fd6400074b))

## [1.0.1](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/compare/v1.0.0...v1.0.1) (2025-11-27)


### Bug Fixes

* **ci:** 注释掉部署阶段配置 ([5386c3b](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/5386c3ba58a1cc9ed3bd487d8bf89b385c06bb5c))
* init ci ([e77d525](https://git.corp.qlchat.com/xqd-server/xqd-all-ai-assistant/commit/e77d525370a58bafe7017563823ccedfe9ea3740))
