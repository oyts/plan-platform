# 计划舱 0.1.36

2027 年 1 月 1 日发布，覆盖网页、API、Windows 和受邀 Android。Android 构建号 40，原受邀渠道保持可选更新。

- AI 规划从自然对话带入需求，可按确认条件生成草稿，长计划支持先看大纲、再按预算分批细化。
- 草稿预览可按阶段查看学习目标、完成标准和事项明细。修复慢速加载时本机草稿恢复到空副本的问题。
- 优化最新回复定位、未读和系统完成提醒。Android 后台投递受系统省电设置影响，回到应用后会同步结果。

## 验收

基于已通过三端独立复验的 R6 81a99c3，发布候选源码为 $(@{source=2c3659d70596b6a907427da80df51e30ef367a82; run=release-0136-20270101T090927Z-973df4c7; jarSHA256=CCA4A2D73A59A826007F22A229E4032E0BF59FBD6096867946CCA1726A3348D1; archiveSHA256=039AD79B176F9FF81DE2E9D51910D878D471B7BD82592C4EFC48DC128683143B; webIndexSHA256=F6DC56CC17E0F25EC8FB27A80E3CE988369B7E5BE07761130552ABF36669B615}.source)。正式 API 56 项、前端单测 60 项、Windows 对应内嵌页面 88 项通过。网页 87 项通过，另有 3 项旧夹具在初始化阶段使用了错误的 Cookie 名称，改在正式 API 的隔离合成环境以双主题验证原业务流程，共 6 项通过。正式 API 的合成模型 9 项通过，真实模型质量不在该次模拟验收范围。

正式 Windows 覆盖安装前备份并核对了 717 个数据文件，重新启动仍为原登录。正式 Android 验签后保留数据覆盖，安装前后包身份和 UID 不变，重开原工作区。没有以非空离线队列验证覆盖保存。

## 工件和回退

- Windows 安装包 SHA-256 $(@{schemaVersion=1; version=0.1.36; status=LOCAL_SIGNED_CANDIDATE; readyForPublicDownload=False; publicRegistrationEnabled=False; requires=System.Object[]; windows=; android=}.windows.sha256)，使用原更新公钥验签。
- 受邀 Android APK SHA-256 $(@{schemaVersion=1; version=0.1.36; status=LOCAL_SIGNED_CANDIDATE; readyForPublicDownload=False; publicRegistrationEnabled=False; requires=System.Object[]; windows=; android=}.android.sha256)，正式签名证书延续。公开 APK 地址保持不可用。
- API JAR SHA-256 $(@{source=2c3659d70596b6a907427da80df51e30ef367a82; run=release-0136-20270101T090927Z-973df4c7; jarSHA256=CCA4A2D73A59A826007F22A229E4032E0BF59FBD6096867946CCA1726A3348D1; archiveSHA256=039AD79B176F9FF81DE2E9D51910D878D471B7BD82592C4EFC48DC128683143B; webIndexSHA256=F6DC56CC17E0F25EC8FB27A80E3CE988369B7E5BE07761130552ABF36669B615}.jarSHA256.ToLowerInvariant())，API 协议 1，Flyway V42。
- 发布事务 $run。生产切换前基于新鲜 MySQL 备份，在断网副本验证 V35 到 V42 迁移，以及 API 0.1.33 在已迁移数据库上的回退启动。61 张原业务表数据投影逐项一致。回退使用前一份网页 0.1.35、API 0.1.33、Windows 0.1.35 和受邀 Android 39 的发布指针，保留生产数据库现有写入。

[官网与 Windows 下载](https://plan.zijun701.cn/welcome)
