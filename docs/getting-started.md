# 开发、运行与部署

## 本地运行

需要 Java 21、Maven 3.9+、Node.js 22 和 npm。从仓库根目录在第一个终端启动 API。

```bash
mvn -f backend/pom.xml spring-boot:run "-Dspring-boot.run.arguments=--server.address=127.0.0.1"
```

默认使用 `dev` 配置和本地 H2 文件。Flyway 自动创建或升级数据库。运行第二个终端的 Web 开发服务。

```bash
cd web
npm ci
npm exec -- vite --config vite.config.ts --host 127.0.0.1
```

打开 [本地网页](http://127.0.0.1:43128)。Vite 将 `/api` 和 `/actuator` 转发给 8080 端口的 API。可以通过 [健康检查](http://127.0.0.1:8080/actuator/health) 和 [API 配置](http://127.0.0.1:8080/api/auth/config) 核对服务状态和版本。`dev` 配置供本地开发，可注册本地测试账号。

## Windows 和 Android

Windows 使用 Tauri 2。准备 Rust stable、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。先从仓库根目录运行 `npm --prefix web ci`，再在有 Windows 构建工具的 PowerShell 中运行以下命令。

```powershell
./scripts/desktop.ps1 -Action check
./scripts/desktop.ps1 -Action dev
```

Android 使用 Capacitor。准备 Java 21、Android SDK Platform 36 和 Build Tools 36.0.0，设置 `ANDROID_HOME`，然后在 Windows PowerShell 中运行以下命令。

```powershell
./scripts/android.ps1 -Action check
./scripts/android.ps1 -Action build
```

该命令构建本地调试 APK。正式 Windows 安装包见 [Releases](https://github.com/oyts/plan-platform/releases/latest)。受邀用户在已安装的正式 Android 应用中登录后检查更新，首次安装由维护者提供。原生配置及正式签名流程见 [Windows 客户端](windows-desktop.md)、[Android 客户端](android-client.md) 和 [正式客户端发布](formal-client-release.md)。

## Docker Compose

从 `.env.example` 复制一份本地的 `.env`。配置独立的 `DB_PASSWORD`、`MYSQL_ROOT_PASSWORD` 和随机 `JWT_SECRET` 后启动。

```bash
docker compose up -d --build
docker compose ps
```

打开 [容器版网页](http://localhost:43127)。Compose 使用 MySQL 8.4 和持久卷，Nginx 提供 Web 并代理 API。数据库结构由 Flyway 管理。面向公网时请按 [部署清单](deployment-checklist.md) 配置 HTTPS、生产参数、备份及回退，再按 [发布流程](release-process.md) 执行。

## 验证

```bash
mvn -f backend/pom.xml test
npm --prefix web test
npm --prefix web run build
node scripts/verify-release.mjs
```

浏览器集成和原生客户端验收入口见 [贡献指南](../CONTRIBUTING.md) 与 [跨客户端测试](pwa-and-cross-client-testing.md)。
