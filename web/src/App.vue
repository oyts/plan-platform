<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import PwaControl from '@/components/PwaControl.vue';
import BrandMark from '@/components/BrandMark.vue';
import workspaceDuoTrails from '@/ui-foundation/motifs/workspace-duo-trails.svg';
import ConnectionBar from '@/components/ConnectionBar.vue';
import ClientUpdateNotice from '@/components/ClientUpdateNotice.vue';
import InstalledReleaseNotice from '@/components/InstalledReleaseNotice.vue';
import MobileNavigation from '@/components/MobileNavigation.vue';
import WorkspaceSwitcher from '@/components/WorkspaceSwitcher.vue';
import LearningPrompt from '@/components/LearningPrompt.vue';
import CompactWorkspaceNotices from '@/components/CompactWorkspaceNotices.vue';
import InAppReminder from '@/components/InAppReminder.vue';
import PcWorkNotice from '@/components/PcWorkNotice.vue';
import { useCompactWorkspacePilot, usesDesktopWorkspaceLayout, usesWebPilotLayout } from '@/workspaceLayout';
import { useCompactWorkspaceViewport } from '@/useCompactWorkspaceViewport';
import ReflectionGuide from '@/components/ReflectionGuide.vue';
import OperationsNotice from '@/components/OperationsNotice.vue';
import DesktopNavigation from '@/components/DesktopNavigation.vue';
import ThemePreferences from '@/ui-foundation/ThemePreferences.vue';
import CharacterScene from '@/ui-foundation/CharacterScene.vue';
import PageTrail from '@/components/PageTrail.vue';
import { bindUiPreference, changeUiPreference, uiPreferences } from '@/uiPreferences';
import { serverScope } from '@/api/client';
import { resetLearning } from '@/learning';
import { workspace, bindWorkspaceContext, resetWorkspaceContext } from '@/workspace';
import { workspaceHome } from '@/workspaceModel';
import { checkClientUpdate, requiredClientUpdate, updateRouteAllowed } from '@/clientUpdates';
import { isAndroid, isNativeClient } from '@/desktop';
import { aiActivityText, bindAiActivity, latestAiUnread, startAiActivity, stopAiActivity, wake } from '@/aiActivity';
import { requiresConnection } from '@/connectionState';
const auth = useAuthStore(); const router = useRouter();
const productPage = computed(() => router.currentRoute.value.meta.landing || (router.currentRoute.value.path === '/' && !auth.user));
const adminPage = computed(()=>router.currentRoute.value.meta.admin===true);
const currentPath = () => router.currentRoute.value.path;
watch(() => [auth.user?.id, serverScope()] as const, ([id, server]) => {
  bindAiActivity(server, id ?? null, () => currentPath() === '/ai' ? router.currentRoute.value.query.session : null, () => !requiresConnection());
}, { immediate: true });
watch(currentPath, wake);
onMounted(startAiActivity);
onUnmounted(stopAiActivity);
const compactLayout = useCompactWorkspacePilot(currentPath);
const compactWorkspace = computed(() => !!auth.user && compactLayout.value);
const touchWorkspace = computed(() => compactWorkspace.value && (isAndroid() || window.matchMedia('(pointer: coarse)').matches) && !requiredClientUpdate());
const { shortViewport, quickKeyboardOpen, keyboardInset } = useCompactWorkspaceViewport(touchWorkspace);
const webPilot = computed(() => !!auth.user && usesWebPilotLayout(currentPath()));
const desktopNotices = computed(() => usesDesktopWorkspaceLayout() || (webPilot.value && !compactWorkspace.value));
const showWorkspaceDuoTrails = computed(()=>uiPreferences.theme==='stars'&&(!router.currentRoute.value.meta.public||['/','/desktop','/help','/help/demo'].includes(router.currentRoute.value.path)));
watch(() => [auth.user?.id, serverScope()] as const, ([id, scope]) => bindUiPreference(scope, id ?? null), { immediate: true });
const offerTheme = computed(() => auth.ready && auth.user && !uiPreferences.chosen && !requiredClientUpdate() && !productPage.value && !adminPage.value && (!router.currentRoute.value.meta.public || router.currentRoute.value.path === '/') && !['/desktop','/sync','/exports','/settings','/login'].includes(router.currentRoute.value.path));
watch(() => auth.user?.id, id => { if (id) bindWorkspaceContext(); else { resetWorkspaceContext(); resetLearning(); } }, { immediate: true });
const queueNotice = ref('');
const reconnecting = ref(false); const pageRevision = ref(0);
async function reconnect() { reconnecting.value = true; try { await auth.bootstrap(); pageRevision.value++; } finally { reconnecting.value = false; } }
let noticeTimer: number | undefined;
let updateTimer: number | undefined;
function checkUpdates() { if(document.visibilityState!=='hidden')void checkClientUpdate('automatic'); }
function focusMain(){document.getElementById('main-content')?.focus();}
async function logout() {
  try { await auth.logout(); }
  catch { window.alert('服务端退出或本地凭据清理未完全成功，请检查网络后重试；当前页面已退出登录。'); }
  finally { await router.replace('/login'); }
}
watch(() => auth.user, (user, previous) => { if (previous && !user && !router.currentRoute.value.meta.public) void router.replace('/login'); });
watch(() => auth.user?.id, id => { if (id && isNativeClient()) checkUpdates(); });
function showQueueNotice(): void {
  queueNotice.value = '操作已安全保存到当前设备。联网后可在同步中心继续。';
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { queueNotice.value = ''; }, 5000);
}
function invalidated() { auth.user = null; if (!router.currentRoute.value.meta.public) void router.replace('/login'); }
onMounted(() => { window.addEventListener('plan-platform:offline-queued', showQueueNotice); window.addEventListener('plan-platform:session-invalidated', invalidated); window.addEventListener('online', checkUpdates);document.addEventListener('visibilitychange',checkUpdates);window.addEventListener('focus',checkUpdates); updateTimer = window.setInterval(checkUpdates, 60 * 1000); });
onUnmounted(() => { window.removeEventListener('plan-platform:offline-queued', showQueueNotice); window.removeEventListener('plan-platform:session-invalidated', invalidated); window.removeEventListener('online', checkUpdates);document.removeEventListener('visibilitychange',checkUpdates);window.removeEventListener('focus',checkUpdates); window.clearTimeout(noticeTimer); window.clearInterval(updateTimer); });
</script>
<template>
  <div class="app-shell" :class="{ 'workspace-shell': auth.user && !productPage && !adminPage, 'pc-simple-landmark': desktopNotices, 'compact-workspace-shell': compactWorkspace, 'web-workspace-pilot': webPilot, 'compact-workspace--short': touchWorkspace && shortViewport, 'compact-workspace--quick-keyboard': touchWorkspace && quickKeyboardOpen }" :style="quickKeyboardOpen?{'--workspace-keyboard-inset':`${keyboardInset}px`}:undefined">
    <a class="skip-content" href="#main-content" @click.prevent="focusMain">跳到主要内容</a>
    <CharacterScene v-if="auth.user && !productPage" :workspace-art="compactWorkspace || webPilot"/>
    <header v-if="auth.user && !productPage && !adminPage" class="site-header">
      <router-link class="brand" :to="workspaceHome(workspace.mode)"><strong><BrandMark/>计划舱</strong><span>{{ workspace.mode === 'plan' ? '按时间安排任务' : workspace.mode === 'route' ? '按路径推进目标' : '随手记，逐项完成' }}</span></router-link>
      <WorkspaceSwitcher/>
      <DesktopNavigation v-if="!compactWorkspace"/>
      <div class="workspace-location">{{ workspace.mode === 'plan' ? '周期计划' : workspace.mode === 'route' ? '目标路线' : '今日待办' }}<span>我的工作台</span><img v-if="showWorkspaceDuoTrails" class="workspace-duo-trails" :src="workspaceDuoTrails" alt="" aria-hidden="true" width="144" height="38"/></div>
      <div class="account-tools"><PwaControl/><button class="account-button" :title="`${auth.user.displayName} · 退出`" type="button" @click="logout"><span class="account-name">{{ auth.user.displayName }}</span><span> · 退出</span></button></div>
    </header>
    <div v-if="queueNotice&&!desktopNotices" class="queue-toast" role="status"><strong>已加入离线队列</strong><span>{{ queueNotice }}</span><router-link to="/sync">查看队列</router-link></div>
    <ConnectionBar v-if="auth.user && !productPage && !touchWorkspace" :key="auth.user.id" :busy="reconnecting" :workspace-notice="desktopNotices" @reconnect="reconnect" />
    <ClientUpdateNotice v-if="!productPage" />
    <div class="workspace-notice-group" :class="{'touch-workspace-notices':touchWorkspace}">
      <InstalledReleaseNotice v-if="auth.user&&!productPage&&!requiredClientUpdate()"/>
      <PcWorkNotice v-if="queueNotice&&desktopNotices&&auth.user&&!productPage&&!requiredClientUpdate()" kind="queue" title="已存到这台设备" message="联网后可在同步中心继续。"><router-link class="btn" to="/sync">查看队列</router-link></PcWorkNotice>
      <ConnectionBar v-if="touchWorkspace" :key="`connection:${auth.user?.id}:${serverScope()}:${currentPath()}`" compact :busy="reconnecting" @reconnect="reconnect"/>
      <CompactWorkspaceNotices v-if="compactWorkspace && !requiredClientUpdate()" :key="`${auth.user?.id}:${serverScope()}:${currentPath()}`"/>
      <InAppReminder v-else-if="auth.user && !productPage && !adminPage" :key="`${auth.user.id}:${serverScope()}`" :workspace-notice="desktopNotices"/>
    </div>
    <ReflectionGuide v-if="auth.user && !productPage && !adminPage" :key="`reflection:${auth.user.id}:${serverScope()}`"/>
    <OperationsNotice v-if="auth.user?.role==='ADMIN'&&auth.operationsAvailable&&adminPage" :key="`${auth.user.id}:${serverScope()}`"/>
    <LearningPrompt v-if="auth.user && !productPage && !adminPage && !compactWorkspace" :workspace-notice="desktopNotices"/>
    <aside v-if="auth.user && !productPage && currentPath() !== '/ai' && latestAiUnread && !requiredClientUpdate()" class="ai-activity-notice" role="status">
      <strong>{{ aiActivityText(latestAiUnread) }}</strong>
      <router-link class="btn" :to="{ path: '/ai', query: { session: latestAiUnread.sessionId, turnId: latestAiUnread.turnId } }">查看回复</router-link>
    </aside>
    <aside v-if="offerTheme" class="theme-welcome" aria-label="首次主题选择">
      <h2>选择适合你的界面</h2><p>不影响计划和数据，可随时在设置中修改。</p>
      <ThemePreferences :theme="uiPreferences.theme" @update:theme="changeUiPreference({ theme: $event })"/>
      <button type="button" class="btn" @click="changeUiPreference({})">稍后，使用简约</button>
    </aside>
    <main id="main-content" tabindex="-1" :inert="requiredClientUpdate() && !updateRouteAllowed(router.currentRoute.value.path)"><PageTrail v-if="auth.user && !adminPage"/><router-view :key="`${['/ai','/verify-email','/change-email'].includes(router.currentRoute.value.path) ? router.currentRoute.value.path : router.currentRoute.value.fullPath}:${pageRevision}`" /></main>
    <MobileNavigation v-if="auth.user && !productPage && !adminPage" @logout="logout"/>
  </div>
</template>
<style>
.theme-welcome{margin:16px auto;padding:20px;max-width:960px;width:calc(100% - 32px);border:1px solid var(--line);background:var(--paper);color:var(--ink)}
.skip-content{position:fixed;z-index:100;left:12px;top:8px;transform:translateY(-150%);padding:12px 18px;background:var(--paper);border:2px solid var(--blue);font-weight:700}.skip-content:focus{transform:none}.account-button{max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:10px 18px}.site-header{grid-template-columns:148px 136px minmax(0,1fr) auto}@media(min-width:701px) and (max-width:1000px){.site-header{grid-template-columns:110px 130px minmax(0,1fr) auto}.site-header .brand{padding:0 14px}.site-header .brand span{display:none}.account-button{max-width:126px;padding:8px}.site-header .pwa-control{display:none}}
</style>
<style scoped>
:is(.pc-simple-landmark,.compact-workspace-shell) > #main-content[tabindex="-1"]:focus-visible{outline:none}
.workspace-duo-trails{display:block;width:clamp(96px,11vw,144px);height:auto;flex:none;pointer-events:none}
.ai-activity-notice{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px clamp(12px,2vw,24px);padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font-size:.875rem}
</style>
