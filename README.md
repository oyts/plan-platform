# 计划舱 Plan Cabin

![计划舱航天蓝 Logo](web/public/icon-180.png)

Plan Cabin（计划舱）是一个开源多用户计划与时间管理应用，支持周期计划、目标路线、今日待办、任务计时和个人复盘。Web/PWA、Windows 与受邀 Android 客户端共享业务 API。

[产品官网与网页版入口](https://plan.zijun701.cn/welcome) · [Windows 下载与发布记录](https://github.com/oyts/plan-platform/releases/latest) · [本地运行](docs/getting-started.md) · [系统架构](docs/architecture.md)

## 功能

- 周期计划按日期组织任务、标签和里程碑；目标路线支持阶段、顺序和前置依赖。
- 独立待办日期可选，不混入周期计划或路线统计。
- 任务计时、完成验收、统计和日周复盘。
- 支持范围内的离线编辑队列、按序同步、幂等重放和人工冲突处理。
- AI 规划先生成可编辑草稿；预览和用户确认后才应用到业务。
- 个人模板、系统提醒、反馈与诊断，以及私有备份导出、预检和恢复。
- 管理员可按权限管理成员与邀请、查看操作记录、处理反馈及管理 AI 运行策略和用量。

## 技术

Vue 3、TypeScript、Pinia、Vue Router 和 Vite；Java 21、Spring Boot、Spring Security、Spring Data JPA；Flyway 管理迁移，H2 用于本地开发，MySQL 8.4 用于部署。Windows 使用 Tauri，Android 使用 Capacitor。

产品客户端正式发布基线为 v0.1.33。后续航天蓝品牌源码更新尚未形成新客户端发布；桌面桌宠及完整 Web/手机 UI 改造属于后续工作。

## 运行

[开发与部署指南](docs/getting-started.md)提供本地环境、Windows 和 Android 构建、Docker Compose 启动及验证命令。接口定义见 [OpenAPI](docs/openapi-current.json)，贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 版本与渠道

源码仓库：[oyts/plan-platform](https://github.com/oyts/plan-platform)。Windows 获取信息见[产品官网](https://plan.zijun701.cn/welcome)。Android 0.1.33（versionCode 37）只通过需要登录的受邀更新渠道提供；官网不公开 APK 或下载二维码。仓库源码更新不代表客户端已重新发布。详见 [CHANGELOG.md](CHANGELOG.md)。

## 许可

项目采用 [MIT License](LICENSE)。安全问题请参阅 [SECURITY.md](SECURITY.md)。
