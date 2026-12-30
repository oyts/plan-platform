# 计划舱 Plan Cabin

![计划舱航天蓝 Logo](web/public/icon-180.png)

Plan Cabin（计划舱）是一个开源多用户计划与时间管理应用，支持周期计划、目标路线、今日待办、任务计时和个人复盘。Web/PWA、Windows 与受邀 Android 客户端使用同一套业务 API。

[产品官网与网页版](https://plan.zijun701.cn/welcome) · [Windows 发布下载](https://github.com/oyts/plan-platform/releases/latest) · [开发入门](docs/getting-started.md) · [系统架构](docs/architecture.md) · [完整文档索引](docs/index.md)

## 主要功能

- **周期计划**：按日期组织任务和里程碑，使用标签、模板、重复任务及执行记录管理阶段性安排。
- **目标路线**：按阶段推进目标，可自由推进或设置顺序与前置依赖。
- **今日待办**：独立管理临时事项，日期可选，不混入周期计划或路线统计。
- **执行与复盘**：任务计时、暂停、完成、补录和验收；提供日期范围统计及日周复盘。
- **跨端与离线**：支持范围内的普通编辑可离线排队。联网后，从「同步」页确认按序提交。版本冲突保留待用户处理，计时类操作要求在线。
- **AI 辅助规划**：生成可编辑草稿和已有事项的调整建议。后端校验草稿与对象状态，用户预览并确认后才应用业务变更。
- **个人数据**：提供个人模板、备份预检与恢复、旧版数据导入、提醒及反馈等能力。
- **管理员面板**：支持成员与邀请、操作记录、统计、AI 配额、运行状态和反馈处理。管理权限与个人工作区权限分开。

## 技术架构

前端使用 Vue 3、TypeScript、Pinia、Vue Router 和 Vite。后端使用 Java 21、Spring Boot、Spring Security 与 Spring Data JPA，采用模块化单体并通过 REST API 提供服务。Flyway 管理数据库迁移；H2 用于开发和测试，MySQL 8.4 用于部署。Windows 使用 Tauri，Android 使用 Capacitor。详见[架构说明](docs/architecture.md)。

## 版本与客户端渠道

**当前正式版为 [0.1.35](https://github.com/oyts/plan-platform/releases/tag/v0.1.35)**。Windows、网页和受邀 Android 提供简约与「星下同路」主题，采用航天蓝 Logo。Android 构建号为 39，服务端 API 为 0.1.33（协议 1）。桌宠仍在计划中。

| 平台 | 获取方式 |
| --- | --- |
| Web/PWA | 从[产品官网](https://plan.zijun701.cn/welcome)进入网页版 |
| Windows | 从官网或 [GitHub Releases](https://github.com/oyts/plan-platform/releases)下载安装，已安装用户可在客户端检查更新 |
| Android | 当前构建号为 37，首次安装由维护者提供。受邀用户登录后可在应用内检查更新 |

## 开发、运行与验证

从[开发入门](docs/getting-started.md)查看完整命令。仓库根目录的 `backend/` 提供 API，`web/` 包含网页与两个原生客户端，`scripts/` 包含构建、测试和发布工具。

本地开发需要 Java 21、Maven 3.9+ 和 Node.js 22。用两个终端从仓库根目录分别启动。

```bash
# 终端一，API 和开发 H2 数据库
mvn -f backend/pom.xml spring-boot:run "-Dspring-boot.run.arguments=--server.address=127.0.0.1"

# 终端二，Vue 开发服务器
cd web
npm ci
npm exec -- vite --config vite.config.ts --host 127.0.0.1
```

打开[本地网页](http://127.0.0.1:43128)。原生构建、Docker Compose 和测试步骤见[开发入门](docs/getting-started.md)，生产环境见[部署清单](docs/deployment-checklist.md)。接口由[当前 OpenAPI 契约](docs/openapi-current.json)索引。贡献前请阅读[贡献指南](CONTRIBUTING.md)。

## 获取源码

```bash
git clone https://github.com/oyts/plan-platform.git
cd plan-platform
```

项目采用 [MIT License](LICENSE)。安全问题请使用 [SECURITY.md](SECURITY.md) 中的渠道报告。
