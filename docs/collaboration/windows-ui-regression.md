# Windows UI 回归候选交付

PC UI 每完成一页并通过本次改动的定向验收，就在本地单独提交该页、必要的共用组件和对应测试，并记下提交号。关联页面仍可按批次集中测试；不将其他聊天未提交的改动一起暂存。开发候选与正式客户端的安装、推送和发布分别处理。

## 换版时只保留一个回归环境

每次打开新的 Windows 回归候选前，先正常关闭当前打开的 Plan Cabin Regression 窗口。遇到未保存提示时先处理草稿，再核对旧窗口和回归进程已退出。接着停止该回归环境的 43192 模拟服务，优先使用原启动终端的中断操作。需要按进程收尾时，核对本机 127.0.0.1 监听、验收用 Java 命令及其 `fixture_service.py serve next` 启动进程，确认旧服务完全退出。正式 Plan Cabin、Update Probe 和其他服务继续运行。

使用同一份模拟数据库重新启动 43192，核对健康状态后，用更新后的快捷方式打开本次候选。最终只留本次回归窗口，在交付页核对显示。既有数据原样复用。

## 更新桌面入口

交付新版时，由负责桌面入口的聊天使用已核验的候选**绝对路径和 SHA-256**，更新当前用户桌面上已有的 `Plan Cabin Regression.lnk`。不按文件时间选包，不改 `Plan Cabin` 或 `Plan Cabin Update Probe`。在仓库根目录的 PowerShell 7 中运行：

```powershell
.\scripts\update-regression-shortcut.ps1 -Candidate '<已验收候选的绝对路径>' -Sha256 '<已记录的 SHA-256>'
```

脚本只接收本仓库 `acceptance-results` 中名称为 `Plan-Cabin-Regression-*.exe` 的明确路径，核对文件哈希后才写入快捷方式。已有快捷方式必须是无启动参数的 EXE 入口；缺失不新建。更新目标、工作目录，以及仍指向原目标 EXE 的图标路径（保留图标索引）；独立的自定义图标保持不变。检查输出的 `Target`、`WorkingDirectory` 和 `Icon` 后，再由负责人双击并核对实际打开的进程。脚本本身不启动应用。

脚本改动可用 `./scripts/test-regression-shortcut.ps1` 验证。它只写 `acceptance-results/regression-shortcut-smoke/` 下的独立夹具，不读取或改动桌面快捷方式。

## 断线时恢复已有模拟服务

Windows 回归客户端沿用 `http://127.0.0.1:43192` 和原测试账号。服务停止时，从仓库根目录启动目前已验收的日程后端（保留部分完成能力），等待 `READY` 并保持该终端运行：

```powershell
python -B acceptance-results/ui-pc-schedule-followup-001/fixture_service.py serve next
```

在另一个终端运行 `Invoke-RestMethod http://127.0.0.1:43192/api/health`，核对 `ok` 和 `capabilities.acceptanceAwareCompletion` 均为 `true`。服务沿用 `acceptance-results/ui-pc-fixture-001/review-only.mv.db`。若文件不在，或端口已被占用，先排查，不重新 `prepare`、不重新种入样例，也不停止未确认的进程。不要切换正式客户端的服务器。
