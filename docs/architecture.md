# 架构说明

## 系统结构

```mermaid
flowchart LR
  Web[Vue Web 与 PWA] --> Proxy[Nginx 与 HTTPS]
  Win[Tauri Windows 客户端] --> Proxy
  Android[Capacitor Android 客户端] --> Proxy
  Proxy --> API[Spring Boot 模块化单体 REST API]
  API --> DB[(MySQL 8.4)]
  API --> AI[可选 AI 服务]
  API --> Mail[可选 SMTP 邮件]
```

三个客户端复用 Vue 业务页面，经统一 API 访问服务端。Windows Rust 层与 Android Java 层负责各自的平台请求、会话存储及设备集成。后端按认证、计划、路线、待办、AI 等业务模块组织为模块化单体，核心业务没有拆成微服务。

## 数据与同步

生产数据库采用 MySQL 8.4，Flyway 负责结构迁移；H2 用于开发和测试。业务读取和写入会检查账号或父对象归属。支持版本控制的可编辑对象用乐观锁处理并发；旧版本写入返回冲突。普通离线写入使用账号范围幂等键，降低网络重试造成重复写入的风险。

Service Worker 缓存应用页面壳。受支持的私有快照与操作队列由 IndexedDB 按服务器和账号隔离。重连后由用户从同步页确认提交，队列按序重放。HTTP 409 会保留本机草稿并停在冲突项。计时操作要求在线。

### 主要数据库关系

```mermaid
erDiagram
  users ||--o{ plans : owns
  plans ||--o{ plan_tags : defines
  plans ||--o{ plan_tasks : schedules
  plan_tasks ||--o| task_progress : tracks
  task_progress ||--o{ time_entries : records
  users ||--o{ mainlines : owns
  mainlines ||--o{ mainline_stages : groups
  mainlines ||--o{ mainline_items : contains
  mainline_stages o|--o{ mainline_items : groups
  users ||--o{ todos : owns
  users ||--o{ daily_reviews : writes
  users ||--o{ weekly_reviews : writes
  users ||--o{ personal_templates : saves
  users ||--o{ ai_sessions : owns
  ai_sessions ||--o{ ai_jobs : queues
  users ||--o{ feedback_tickets : submits
  feedback_tickets ||--o{ feedback_messages : contains
```

公共迁移位于 `backend/src/main/resources/db/migration/`，H2 和 MySQL 专用迁移位于 `db/vendor/`。0.1.33 的最新结构是 V35，待办到期日期允许为空。完整实体、索引和外键以迁移脚本为准。

普通排队写入由请求幂等键防重。复制、批量调整、AI 应用和备份恢复还使用持久化业务操作记录。预览与确认分开执行，确认时重新核对所有权、版本及摘要，再在事务内写入。备份恢复建立副本。

## AI 请求

AI 请求进入服务端的持久任务和有界工作池。服务端管理额度、任务状态和结构化草稿校验。用户可编辑草稿并预览；确认后再次核对归属和版本，再写入业务。AI 密钥只配置在服务端，不放入前端构建变量或 Git。

## 代码目录

| 路径 | 说明 |
| --- | --- |
| backend/ | Java API、认证和业务模块、Flyway 迁移 |
| web/ | Vue/TypeScript、PWA、Tauri 与 Capacitor 客户端 |
| docs/ | 项目架构、功能、运行与部署文档 |
| docker-compose.yml | 本地 Docker Compose 体验配置 |
| docker-compose.production.yml | 生产部署模板，需独立审查和配置 |

正式客户端基线为 [v0.1.33](release-0133.md)。接口、离线和业务边界可继续查看 [核心接口](core-api.md)、[离线体验](offline-experience.md)、[运行与治理](operations-and-governance.md)和 [AI 对话](ai-conversations.md)。
