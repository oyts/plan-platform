# 版本记录

## 当前开发分支

- 航天蓝切角舱门 Logo 已同步到客户端和 Web/PWA 源码。星下同路的双轨作为独立页首纹样。

## 0.1.35 — 2026-12-30

- Windows、网页与受邀 Android 同批更新，Android 构建号为 39。API 继续使用 0.1.33。
- 时刻控件统一到时分，手机自定义取色，修正窄窗布局和保存后立即重开的显示。
- [发布说明](docs/release-0135.md) · [GitHub Release](https://github.com/oyts/plan-platform/releases/tag/v0.1.35)

## 0.1.33 — 2026-12-19

- Windows 星下同路主题更新工作区与管理面板，统一控件、选中态和窄窗交互。
- Web、Windows、服务器 API 及受邀 Android 同步至 0.1.33，Android 构建号为 37。继续使用 Flyway V35 和 API 协议 1。
- [发布说明](docs/release-0133.md) · [GitHub Release](https://github.com/oyts/plan-platform/releases/tag/v0.1.33)

## 0.1.32 — 2026-12-11

- Windows 与网页简约主题更新跨工作区复盘、单页分页和草稿恢复提示。
- [发布说明](docs/release-0132.md)

## 0.1.31

- 无日期待办、全部未完成、完成记录及重新打开进入正式版本。Web 简约主题补齐桌面与手机浏览器适配。
- [发布说明](docs/release-0131.md)

完整版本档案见 [GitHub Releases](https://github.com/oyts/plan-platform/releases)。

## 0.1.5 — 2026-10-13

- 注册页增加确认密码；不一致时阻止请求，确认值不传入后端。
- 修复手机今日待办的日期、搜索框布局，保留桌面布局。
- 三端共享成员邀请页的手机卡片和底部编辑面板。
- Web、API、Windows、Android 版本统一为 0.1.5，Android 构建号 9。
- 发布工具从元数据读取版本；新发布保留旧 Windows 安装包的不可变下载地址。
- 清理过时的功能清单和发布说明。公开注册、公开 APK 继续关闭。

实际验收、安装和部署进度见 [0.1.5 发布记录](docs/release-015.md)。

Web/API 与 Windows 官网下载和可选更新源已上线；PC、Android 已保留数据覆盖安装验收。Android 仍仅私测，本轮未重跑正式应用内跨版本安装及非空队列专项，不把覆盖安装冒充该项证据。

## 0.1.4

新版 Spring Boot/MySQL 云端、产品官网、三模式与正式客户端云端联测上线；Windows 官网下载及可选更新源启用，Android 仅受邀私测。详见 [Windows 发布记录](docs/windows-public-release.md)。
