# 项目文档索引

按使用场景查找公开资料。正式 Windows、Web/API 与受邀 Android 的当前范围见 [0.1.33 发布说明](release-0133.md)。

## 开始使用与开发

- [开发入门](getting-started.md)：环境要求、本地启动、测试、桌面与 Android 开发构建、Compose 体验。
- [学习路线](learning-guide.md)：熟悉项目模块与阅读顺序。
- [贡献指南](../CONTRIBUTING.md)：提交和协作约定。

## 产品功能与边界

- [工作区模式](workspace-modes.md)：周期计划、目标路线和今日待办的职责。
- [路线阶段](route-stages.md)：阶段、推进方式与前置依赖。
- [日常体验](daily-experience.md)：任务执行、统计及复盘边界。
- [离线同步](offline-sync.md) 与 [离线体验](offline-experience.md)：本地队列、同步顺序及冲突处理。
- [AI 工作台](ai-workbench.md)、[AI 对话](ai-conversations.md) 与 [额度基础](ai-foundation.md)：草稿、调整确认和服务端调用规则。
- [个人模板库](personal-template-library.md)：模板保存和确认应用。
- [系统提醒](native-reminders.md)：设备提醒支持范围。
- [编排与长期历史](orchestration-and-history.md)：结构复制、批量调整、历史查询及回收。
- [管理员运行与成员治理](operations-and-governance.md)和[反馈与诊断](feedback-and-diagnostics.md)：角色权限、成员管理、告警与反馈。

## 架构、安全与数据

- [系统架构](architecture.md)：客户端、API、数据库和一致性设计。
- [账号安全](account-security.md)：登录、会话与个人数据边界。
- [核心 API](core-api.md)和[当前 OpenAPI 契约](openapi-current.json)：接口、鉴权和请求边界。
- [个人数据中心](personal-data-center.md)、[旧版迁移](legacy-migration.md)：备份、恢复和旧数据导入。

## 构建、部署与发布

- [部署清单](deployment-checklist.md)：生产安全配置和升级注意事项。
- [Windows 客户端](windows-desktop.md) 与 [Android 客户端](android-client.md)：平台构建和运行说明。
- [客户端更新](client-updates.md) 与 [受邀 Android 更新](invited-android-updates.md)：渠道与更新边界。
- [最新正式发布](release-0133.md)与 [GitHub Releases](https://github.com/oyts/plan-platform/releases)：已发布版本和下载。
- [发布流程](release-process.md)：备份、兼容、验证和回退原则。
- [CHANGELOG.md](../CHANGELOG.md) 与逐版 `release-*.md`：公开版本历史。历史证据不是当前状态说明。

## 验证与历史资料

当前自动化结果见 [GitHub Actions](https://github.com/oyts/plan-platform/actions)。历史测试数字只适用于记录所列的版本和环境。

- [PWA 与跨端测试](pwa-and-cross-client-testing.md)、[跨客户端验收](cross-client-acceptance.md)。
- [性能基线](performance-baseline.md)：测量条件与结论适用范围。
- `release-*.md`、`*-progress.md`、`*-acceptance.md`：版本或专题历史记录；文件日期与版本须结合查看。

- [早期 UI 规划](ui-design/ui-rebuild-plan.md)、[核心冻结记录](stable-handoff.md)、[旧版 OpenAPI 示例](openapi.yaml)和[协作启用快照](collaboration/README.md)供历史查阅。
