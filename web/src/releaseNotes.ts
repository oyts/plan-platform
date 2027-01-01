import type { DesktopInfo, DesktopUpdate } from './desktop';
export interface ReleaseNote {
    version: string;
    date: string;
    androidCode: number | null;
    channel?: '本地体验' | '正式发布';
    highlights: string[];
    cautions: string[];
}
// Authored, bundled plain text. Server versions and remote HTML never populate history.
export const releaseHistory: ReleaseNote[] = [
    { version: '0.1.36', date: '2027-01-01', androidCode: 40, channel: '正式发布', highlights: [
        'AI 规划可按自然对话梳理需求，并把已明确的条件带入确认表单。',
        '较长的计划可先核对大纲，再按预算分批细化。草稿预览可查看阶段目标、完成标准和事项明细。',
        '改善回复定位、未读与完成提示，修复本机草稿刷新后可能恢复到空白内容的问题。'
    ], cautions: ['生成真实计划仍需预览并确认。Android 的后台通知受系统省电策略影响，回到应用会同步结果。', 'Windows 和受邀 Android 更新保持可选。'] },
    { version: '0.1.35', date: '2026-12-30', androidCode: 39, channel: '正式发布', highlights: [
        '任务和提醒时刻统一为时分，小时与分钟可分别循环。手机横屏下仍可完整使用时刻滚轮和确认按钮。',
        '手机网页和 Android 可在原表单内选择标签及路线颜色，支持色板、色相和 HEX/RGB。',
        '保存标签或任务后立即重开可读取新值。Windows 窄窗的工作区名称和退出操作完整可见。',
        '整理对话操作、下拉选项和重复说明，改善窄屏操作。'
    ], cautions: ['Windows、网页及受邀 Android 同版更新，更新保持可选。', '旧任务在下次明确保存时按分钟记录时刻，历史记录原样保留。'] },
    { version: '0.1.34', date: '2026-12-29', androidCode: 38, channel: '正式发布', highlights: [
        'Android 和网页统一简约、星下同路两套主题的导航、工作区页面和常用控件。',
        '手机待办在键盘打开时保持输入及提交按钮可达，短横屏的操作区留出更多空间。',
        '离线提示默认折叠，可展开查看缓存时间、恢复连接和同步入口。'
    ], cautions: ['受邀 Android 更新保持可选，自动下载默认关闭。', '本次更新网页和 Android，沿用现有 AI 和服务器 API。Windows 安装包保持 0.1.33。'] },
    { version: '0.1.33', date: '2026-12-19', androidCode: 37, channel: '正式发布', highlights: [
        'Windows 星下同路统一工作区、常用工具和管理页的主题样式。',
        '优化日期、时间、下拉和表单控件；短窗口中的日程下拉会按可用空间展开。',
        'Windows、Android、网页和服务器 API 同步更新，Android 继续沿用现有界面和受邀更新方式。'
    ], cautions: ['更新可选，自动下载默认关闭。桌宠尚未开放。'] },
    { version: '0.1.32', date: '2026-12-11', androidCode: null, channel: '正式发布', highlights: [
        '跨工作区复盘的事项明细保留结果总数，只有多页才显示翻页。其他常用列表也收起了用不到的分页按钮。',
        '拉开复盘分页、AI 草稿箱和同步页的操作间距，窄窗口中也更容易辨认。',
        '整理本机草稿恢复提示；从本版更新亮点可以直接定位到版本历史。'
    ], cautions: ['本次更新 Windows 和网页，Android 继续使用 0.1.31。Windows 更新可选，自动下载默认关闭。'] },
    { version: '0.1.31', date: '2026-12-10', androidCode: 36, channel: '正式发布', highlights: [
        '简约主题整理了 Windows 工作区，桌面网页与手机网页可使用新版导航、日程和常用工具布局。',
        '随手待办可以不填日期，未完成事项可集中查看；完成后保留记录，也可重新打开。',
        '可预加载一周日程，断网时查看已缓存内容；重连后待同步改动仍由你确认提交。'
    ], cautions: ['三端同版更新；Android 继续通过受邀账号获取。更新可选，自动下载默认关闭。'] },
    { version: '0.1.30', date: '2026-11-19', androidCode: 35, channel: '正式发布', highlights: [
        '累计更新：简约与星下同路主题、新版桌面侧栏和手机导航，以及独立的双灵显示偏好。',
        '累计更新：设置分为外观、账号安全和数据管理；三种工作模式保留各自上次停留的位置。',
        '本版修复：今日页的 Windows 时长数字与 Android 竖屏日期保持完整显示。'
    ], cautions: ['此次发布覆盖 Windows 与 Android 客户端；网页应用与 API 保持原版本。'] },
    { version: '0.1.29', date: '2026-11-18', androidCode: 34, channel: '本地体验', highlights: [
        '桌面侧栏使用各功能独立图标，三种工作模式共用选择面板并保留各自上次停留的位置。',
        '调整窄屏日期表单与短窗口抽屉，计划工作台表单按需展开。',
        '星下同路加入棠露、澄翎和双心扣，双灵显示可关闭。'
    ], cautions: ['此版仅安排了本地体验。'] },
    { version: '0.1.28', date: '2026-11-16', androidCode: 33, channel: '本地体验', highlights: [
        '调整星下同路配色，更新桌面侧栏与手机导航。',
        '设置分为外观偏好、账号与安全、数据管理。',
        '新建周期计划使用抽屉，取消时不保存；沿用原离线缓存和同步规则。'
    ], cautions: ['此版仅安排了本地体验。'] },
    { version: '0.1.27', date: '2026-11-10', androidCode: 32, channel: '本地体验', highlights: [
        '新增星下同路主题，可在设置中切换为简约。',
        '主题与双灵显示独立选择，本机偏好按账号与服务器保存。',
        '统一手机主题选择、状态图标与管理和安全页面的显示。'
    ], cautions: ['此版仅安排了本地体验。'] },
    { version: '0.1.26', date: '2026-10-28', androidCode: 31, highlights: ['查看往周复盘后，刷新或离线重开仍保留所选周次。', '切换复盘周次时保留未保存修改确认，本机草稿不自动覆盖云端。', '完成核心链路冻结前综合核对，帮助与版本继续可回看既有能力边界。'], cautions: ['离线草稿只在当前设备与账号保存，联网后仍需核对并明确保存。', '自动下载默认关闭，安装前仍需本人确认。'] },
    { version: '0.1.25', date: '2026-10-27', androidCode: 30, highlights: ['更新提醒支持稍后处理和忽略此版本，重开后仍保留选择。', '启动、登录和回到前台时有限检查，失败后退避，手动检查不受冷却限制。', '本版亮点首次进入展示一次，可在帮助中回看版本说明。'], cautions: ['Android需联网登录受邀账号后检查更新。', '自动下载默认关闭，安装仍需本人确认；必更不能被忽略。'] },
    { version: '0.1.24', date: '2026-10-26', androidCode: 29, highlights: ['管理员可查看北京时间注册增长和官网自愿参与的PV及按日访客估算。', '运行页提供有新鲜度的资源采样、请求分类及同源表格。', 'AI用量补充上游尝试、修复及等待口径，未知不记作零。'], cautions: ['官网访客分析默认不参与，新增指标告警邮件保持关闭。'] },
    { version: '0.1.23', date: '2026-10-25', androidCode: 28, highlights: ['独立管理中心与个人工作区分开。', '邀请支持行内重新发送和防重复操作。', '管理员可预览并确认AI并发、排队和资源参数，保存后热生效。'], cautions: ['管理员不能通过管理中心查看成员私人计划或AI对话。'] },
    { version: '0.1.22', date: '2026-10-24', androidCode: 27, highlights: ['长规划可先确认总纲，再按明确批次细化。', '草稿可准备外部AI协作材料，导回后先预检和展示差异。', '改善长内容滚动和手机输入时的操作可达性。'], cautions: ['外部协作材料可能包含选中的私人内容，外发前需本人核对。'] },
    { version: '0.1.21', date: '2026-10-24', androidCode: 26, highlights: ['区分需求讨论、生成和修订，保留需求笔记。', '已知格式失败可在预算内最多修复一次。', '完善失败分类、用量与原草稿保护。'], cautions: ['超时或结果未知不自动重复调用AI。'] },
];
export function compareVersions(a: string, b: string): number { const aa = a.split('.').map(Number), bb = b.split('.').map(Number); for (let i = 0; i < 3; i++) {
    if (aa[i] !== bb[i])
        return aa[i] - bb[i];
} return 0; }
export function installedRelease(version: string, info?: DesktopInfo | null): ReleaseNote | null {
    const release = releaseHistory.find(r => r.version === version);
    return release && (info?.versionCode === undefined || release.androidCode === info.versionCode) ? release : null;
}
export function visibleHistory(version: string, info?: DesktopInfo | null): ReleaseNote[] {
    if (!/^\d+\.\d+\.\d+$/.test(version))
        return [];
    return releaseHistory.filter(r => compareVersions(r.version, version) <= 0 && (info?.versionCode === undefined || (r.androidCode !== null && (r.version !== version || r.androidCode === info.versionCode))));
}
export function targetHighlights(update: DesktopUpdate): string[] {
    const release = targetRelease(update);
    if (release)
        return release.highlights;
    return typeof update.notes === 'string' ? update.notes.slice(0, 4000).split(/\r?\n/).map(s => s.trim().replace(/^[-*]\s+/, '')).filter(Boolean).slice(0, 5).map(s => s.slice(0, 400)) : [];
}
export function targetRelease(update: DesktopUpdate): ReleaseNote | null {
    return installedRelease(update.version, update.versionCode ? { version: update.version, serverUrl: '', updatesEnabled: false, versionCode: update.versionCode } : null);
}
