<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { api, apiMessage } from '@/api/client';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import type { SessionInfo, User } from '@/types';
import EmailVerificationPanel from '@/components/EmailVerificationPanel.vue';
import LegacyRecyclingPanel from '@/components/LegacyRecyclingPanel.vue';
import EmailChangePanel from '@/components/EmailChangePanel.vue';
import PcSettingsAppearance from '@/components/PcSettingsAppearance.vue';
import PcBackupOverview from '@/components/PcBackupOverview.vue';
import AiJsonFile from '@/components/AiJsonFile.vue';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import ThemePreferences from '@/ui-foundation/ThemePreferences.vue';
import { changeUiPreference, uiPreferences, uiPreferenceStatus } from '@/uiPreferences';

interface MigrationPreview { checksum:string; sourceVersion:string; ready:boolean; plans:number; tasks:number; mainlines:number; mainlineItems:number; reflections:number; timeEntries:number; preservedOnly:number; warnings:string[]; errors:string[] }
interface MigrationHistory { importId:string; sourceVersion:string; checksum:string; status:string; createdAt:string; completedAt:string|null; rolledBackAt:string|null }

const settingsTabs = [{id:'appearance',label:'外观偏好'},{id:'security',label:'账号与安全'},{id:'data',label:'数据管理'}];
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/settings'));
const starSurfaces=provideStarboundFields(() => usesWebPilotLayout('/settings') || usesAndroidPilotLayout('/settings'));
const activeTab = ref('appearance');
function moveSettingTab(event: KeyboardEvent) {
  const index = settingsTabs.findIndex(tab => tab.id === activeTab.value);
  const next = event.key === 'ArrowRight' ? (index+1)%3 : event.key === 'ArrowLeft' ? (index+2)%3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : -1;
  if (next < 0) return;
  event.preventDefault(); activeTab.value = settingsTabs[next].id;
  document.getElementById('settings-tab-'+activeTab.value)?.focus();
}
const auth=useAuthStore(); const router=useRouter(); const route=useRoute(); const sessions=ref<SessionInfo[]>([]);
const profile=reactive({displayName:''}); const password=reactive({currentPassword:'',newPassword:'',confirmPassword:''}); const accountBusy=ref(false);
const fileName=ref(''); const payload=ref<unknown>(null); const preview=ref<MigrationPreview|null>(null); const history=ref<MigrationHistory[]>([]); const busy=ref(false); const message=ref(''); const error=ref('');
const pcSettingsTabs=[{id:'appearance',label:'外观偏好'},{id:'security',label:'账号与安全'},{id:'data',label:'数据管理'}] as const;
const pcTab=ref<typeof pcSettingsTabs[number]['id']>('appearance'),readingFile=ref(false);
const migrationError=ref('');
watch(()=>route.query.tab,value=>{const tab=pcSettingsTabs.find(item=>item.id===value);pcTab.value=tab?.id??'appearance';},{immediate:true});
const legacyVisited=ref(false);
function movePcTab(event:KeyboardEvent){
  const index=pcSettingsTabs.findIndex(tab=>tab.id===pcTab.value),last=pcSettingsTabs.length-1;
  const next=event.key==='ArrowRight'?(index+1)%pcSettingsTabs.length:event.key==='ArrowLeft'?(index+last)%pcSettingsTabs.length:event.key==='Home'?0:event.key==='End'?last:-1;
  if(next<0)return;
  event.preventDefault();pcTab.value=pcSettingsTabs[next].id;document.getElementById('pc-settings-tab-'+pcTab.value)?.focus();
}
const reads=reactive({profile:{state:'loading',error:''},sessions:{state:'loading',error:''},history:{state:'loading',error:''}});
async function readSetting(key:keyof typeof reads,fetch:()=>Promise<void>){
 const s=reads[key];s.state='loading';s.error='';
 try{await fetch();s.state='done';}catch(reason){s.state='error';s.error=apiMessage(reason);throw reason;}
}
const tryRead=(read:()=>Promise<void>)=>void read().catch(()=>{});
function visitLegacy(event:Event){
 if(legacyVisited.value||!(event.currentTarget as HTMLDetailsElement).open)return;
 legacyVisited.value=true;tryRead(loadHistory);
}
const migrationStatus=(value:string)=>({COMPLETED:'已完成',ROLLED_BACK:'已回滚',SNAPSHOT:'仅保存快照'} as Record<string,string>)[value]??'状态未知';
const migrationDate=new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short'});
function timeline(item:MigrationHistory){
 const timestamp=item.status==='ROLLED_BACK'?item.rolledBackAt:item.status==='COMPLETED'?item.completedAt:item.createdAt;
 const label=timestamp&&item.status==='ROLLED_BACK'?'回滚于':timestamp&&item.status==='COMPLETED'?'完成于':'记录于';
 const date=timestamp??item.createdAt;
 return Number.isFinite(Date.parse(date))?`${label} ${migrationDate.format(new Date(date))}`:'时间不可用';
}
async function loadSessions(){await readSetting('sessions',async()=>{sessions.value=(await api.get<SessionInfo[]>('/auth/sessions')).data;});}
async function revokeSession(item:SessionInfo){busy.value=true;try{await api.delete(`/auth/sessions/${item.id}`);if(item.current){await auth.logout();await router.push('/login');}else await loadSessions();}catch(reason){error.value=apiMessage(reason);}finally{busy.value=false;}}
async function logoutEverywhere(){if(!confirm('将退出包括当前设备在内的全部登录会话。确认继续吗？'))return;busy.value=true;try{await auth.logoutAll();await router.push('/login');}catch(reason){error.value=apiMessage(reason);}finally{busy.value=false;}}
async function loadProfile(){await readSetting('profile',async()=>{const {data}=await api.get<User>('/auth/me');profile.displayName=data.displayName;auth.updateProfile(data);});}
async function saveProfile(){accountBusy.value=true;error.value='';try{const {data}=await api.patch<User>('/auth/me',{displayName:profile.displayName});auth.updateProfile(data);message.value='个人资料已保存。';}catch(reason){error.value=apiMessage(reason);}finally{accountBusy.value=false;}}
async function changePassword(){if(password.newPassword!==password.confirmPassword){error.value='两次输入的新密码不一致。';return;}accountBusy.value=true;error.value='';try{await api.post('/auth/password',{currentPassword:password.currentPassword,newPassword:password.newPassword});await auth.logout();await router.push('/login');}catch(reason){error.value=apiMessage(reason);}finally{accountBusy.value=false;}}
async function loadHistory(){await readSetting('history',async()=>{history.value=(await api.get<MigrationHistory[]>('/migrations/legacy')).data;});}
async function choose(event:Event){const file=(event.target as HTMLInputElement).files?.[0];if(file)await previewFile(file);}
async function previewFile(file:File,issue=error){fileName.value=file.name;preview.value=null;message.value='';issue.value='';try{payload.value=JSON.parse(await file.text());preview.value=(await api.post<MigrationPreview>('/migrations/legacy/preview',payload.value)).data;issue.value=preview.value.errors.join('；');}catch(reason){payload.value=null;issue.value=reason instanceof SyntaxError?'JSON 文件无法解析。':apiMessage(reason);}}
async function runMigration(issue=error){if(!payload.value||!preview.value?.ready)return;busy.value=true;issue.value='';try{const{data}=await api.post('/migrations/legacy/import',payload.value);message.value=`迁移完成：${data.tasks} 个计划任务、${data.mainlineItems} 个路线步骤、${data.timeEntries} 条计时流水。`;await loadHistory();}catch(reason){issue.value=apiMessage(reason);}finally{busy.value=false;}}
const migrate=()=>runMigration(),migratePc=()=>runMigration(migrationError);
async function rollback(item:MigrationHistory){if(!confirm('将删除这一批迁移创建的周期计划和目标路线，原始 JSON 快照仍会保留。确认继续吗？'))return;busy.value=true;try{await api.post(`/migrations/legacy/${item.importId}/rollback`);message.value='迁移已回滚，原始快照仍保存在服务器。';error.value='';await loadHistory();}catch(reason){error.value=apiMessage(reason);}finally{busy.value=false;}}
async function choosePc(file:File){if(readingFile.value||busy.value)return;readingFile.value=true;try{await previewFile(file,migrationError);}finally{readingFile.value=false;}}
onMounted(()=>{
 const work=[loadSessions(),loadProfile()];
 if(desk.value)void Promise.allSettled(work);
 else Promise.all([loadHistory(),...work]).catch(reason=>{error.value=apiMessage(reason);});
});
</script>
<template>
<div v-if="desk" class="page pc-settings" :class="{'pc-settings--star':starSurfaces}">
  <header class="page-head"><div><h1>设置</h1><p>调整外观，管理账号与数据。</p></div></header>
  <div class="pc-settings-tabs" role="tablist" aria-label="设置分类" @keydown="movePcTab">
    <button v-for="tab in pcSettingsTabs" :id="'pc-settings-tab-'+tab.id" :key="tab.id" type="button" role="tab" :aria-selected="pcTab===tab.id" :aria-controls="'pc-settings-panel-'+tab.id" :tabindex="pcTab===tab.id?0:-1" @click="pcTab=tab.id">{{tab.label}}</button>
  </div>
  <p v-if="message" class="success-text" role="status">{{message}}</p>
  <p v-if="error" class="error-text" role="alert">{{error}}</p>
  <div id="pc-settings-panel-appearance" v-show="pcTab==='appearance'" role="tabpanel" aria-labelledby="pc-settings-tab-appearance">
    <PcSettingsAppearance show-preview workspace-art/>
  </div>
  <div id="pc-settings-panel-security" v-show="pcTab==='security'" role="tabpanel" aria-labelledby="pc-settings-tab-security">
    <div class="pc-security-stack">
        <section class="pc-settings-card" aria-labelledby="pc-profile-title">
          <h2 id="pc-profile-title">个人资料</h2><p>显示名称会出现在客户端。</p>
          <p v-if="reads.profile.state==='loading'" role="status">正在读取个人资料…</p>
          <div v-else-if="reads.profile.state==='error'"><p role="alert" class="error-text">{{reads.profile.error}}</p><button class="btn" type="button" @click="tryRead(loadProfile)">重新读取资料</button></div>
          <form v-else class="pc-settings-form pc-profile-form" @submit.prevent="saveProfile">
            <label>显示名称<input v-model="profile.displayName" maxlength="80" required/></label>
            <button class="btn primary" :disabled="accountBusy">保存资料</button>
          </form>
        </section>
        <section class="pc-settings-card pc-security-login" aria-labelledby="pc-login-title">
          <h2 id="pc-login-title">登录与验证</h2>
          <dl class="pc-login-address"><dt>登录邮箱</dt><dd>{{auth.user?.email||'暂无法读取'}}</dd></dl>
          <EmailVerificationPanel/>
          <details class="pc-security-details">
            <summary id="pc-email-change-summary">更改登录邮箱</summary>
            <EmailChangePanel labelled-by="pc-email-change-summary"/>
          </details>
          <details class="pc-security-details">
            <summary>修改密码</summary>
            <p>保存后所有设备都要用新密码重新登录。</p>
            <form class="pc-settings-form pc-password-form" @submit.prevent="changePassword">
              <label>当前密码<input v-model="password.currentPassword" type="password" autocomplete="current-password" required/></label>
              <label>新密码<input v-model="password.newPassword" type="password" minlength="10" pattern="(?=.*[A-Za-z])(?=.*\d).+" autocomplete="new-password" required/></label>
              <label>确认新密码<input v-model="password.confirmPassword" type="password" autocomplete="new-password" required/></label>
              <button class="btn danger" :disabled="accountBusy">更新密码并退出</button>
            </form>
          </details>
        </section>
        <section class="pc-settings-card pc-security-devices" aria-labelledby="pc-sessions-title">
          <h2 id="pc-sessions-title">已登录设备</h2>
          <p>查看登录记录，或退出不再使用的设备。</p>
          <p v-if="reads.sessions.state==='loading'" role="status">正在读取登录会话…</p>
          <div v-else-if="reads.sessions.state==='error'"><p role="alert" class="error-text">{{reads.sessions.error}}</p><button class="btn" type="button" @click="tryRead(loadSessions)">重新读取会话</button></div>
          <p v-else-if="!sessions.length">没有可用的登录会话。</p>
          <ul v-else class="pc-settings-list" aria-label="登录设备列表">
            <li v-for="item in sessions" :key="item.id">
              <div><strong :class="{'pc-current-device':item.current}">{{item.current?'当前设备':'其他设备'}}</strong><p>登录于 {{new Date(item.createdAt).toLocaleString()}} · 到期 {{new Date(item.expiresAt).toLocaleString()}}</p></div>
              <button class="btn" :class="{danger:item.current}" type="button" :disabled="busy" @click="revokeSession(item)">{{item.current?'退出当前设备':'退出这台设备'}}</button>
            </li>
          </ul>
          <footer class="pc-session-footer">
            <p>退出全部设备也会退出当前设备，需要重新登录。</p>
            <button class="btn danger" type="button" :disabled="busy||reads.sessions.state!=='done'||!sessions.length" @click="logoutEverywhere">退出全部设备</button>
          </footer>
        </section>
    </div>
  </div>
  <div id="pc-settings-panel-data" v-show="pcTab==='data'" role="tabpanel" aria-labelledby="pc-settings-tab-data">
    <PcBackupOverview v-if="pcTab==='data'"/>
    <details class="pc-settings-card pc-settings-legacy" @toggle="visitLegacy">
      <summary>旧版迁移工具</summary>
      <p>仅在处理旧版 JSON 或补迁旧版回收站时使用。</p>
      <div v-if="legacyVisited" class="pc-settings-legacy-body">
        <div class="pc-settings-columns pc-settings-data-columns">
      <section class="pc-settings-card" aria-labelledby="pc-migration-title">
        <h2 id="pc-migration-title">旧版备份迁移</h2><p>选择旧版导出的 JSON。先预检，确认后才会导入。</p>
        <div class="pc-migration-flow">
          <AiJsonFile label="选择旧版备份文件" :name="fileName" :disabled="busy||readingFile" @selected="choosePc"/>
          <p v-if="readingFile" role="status">正在预检文件…</p>
          <div v-if="preview" class="pc-migration-preview">
            <h3>预检结果</h3>
            <dl class="pc-migration-metrics"><div v-for="[title,value] in [['计划',preview.plans],['任务',preview.tasks],['路线',preview.mainlines],['步骤',preview.mainlineItems],['复盘',preview.reflections],['计时',preview.timeEntries]]" :key="title"><dt>{{title}}</dt><dd>{{value}}</dd></div></dl>
            <ul v-if="preview.warnings.length" class="warning-list"><li v-for="item in preview.warnings" :key="item">{{item}}</li></ul>
          </div>
          <p v-if="migrationError" class="error-text" role="alert">{{migrationError}}</p>
          <button class="btn primary" type="button" :disabled="!preview?.ready||busy||readingFile" @click="migratePc">{{busy?'处理中…':'确认迁移'}}</button>
        </div>
      </section>
      <section class="pc-settings-card" aria-labelledby="pc-history-title">
        <h2 id="pc-history-title">迁移历史</h2>
        <p v-if="reads.history.state==='loading'" role="status">正在读取迁移历史…</p>
        <div v-else-if="reads.history.state==='error'"><p role="alert" class="error-text">{{reads.history.error}}</p><button class="btn" type="button" @click="tryRead(loadHistory)">重新读取历史</button></div>
        <p v-else-if="!history.length">还没有迁移记录。</p>
        <ul v-else class="pc-settings-list pc-migration-history">
          <li v-for="item in history" :key="item.importId">
            <div><strong>{{item.sourceVersion}}</strong> <span :data-status="item.status" class="pc-migration-status">{{migrationStatus(item.status)}}</span>
              <p>{{timeline(item)}}</p>
              <details class="pc-migration-id"><summary>批次编号</summary><code>{{item.importId}}</code></details>
            </div>
            <button v-if="item.status==='COMPLETED'" class="btn danger" type="button" :disabled="busy" @click="rollback(item)">回滚本批</button>
          </li>
        </ul>
      </section>
        </div>
        <div class="pc-settings-recycling"><LegacyRecyclingPanel show-load-status/></div>
      </div>
    </details>
  </div>
</div>
<div v-else class="page settings-page"><section class="page-head"><div><h1>设置</h1><p>界面偏好、账号安全与数据，各就其位。</p></div></section><div class="settings-tabs" role="tablist" aria-label="设置分类" @keydown="moveSettingTab"><button v-for="tab in settingsTabs" :id="'settings-tab-'+tab.id" :key="tab.id" type="button" role="tab" :aria-selected="activeTab===tab.id" :aria-controls="'settings-panel-'+tab.id" :tabindex="activeTab===tab.id?0:-1" @click="activeTab=tab.id">{{tab.label}}</button></div><p v-if="message" class="success-text">{{message}}</p><p v-if="error" class="error-text">{{error}}</p><div id="settings-panel-appearance" role="tabpanel" aria-labelledby="settings-tab-appearance" v-show="activeTab==='appearance'"><section class="section"><ThemePreferences :theme="uiPreferences.theme" @update:theme="changeUiPreference({ theme: $event })"/><p v-if="!uiPreferenceStatus.persistent" role="status">当前设备无法保存偏好，本次显示已调整，重开可能恢复默认。</p></section></div><div id="settings-panel-security" role="tabpanel" aria-labelledby="settings-tab-security" v-show="activeTab==='security'"><section class="settings-grid account-grid"><form class="editor-card account-panel" @submit.prevent="saveProfile"><div><strong class="panel-number small">01</strong><h2>个人资料</h2><p>显示名称用于客户端顶部与后续协作界面，邮箱作为登录标识，不能在此处直接修改。</p></div><label>显示名称<input v-model="profile.displayName" maxlength="80" required/></label><label>登录邮箱<input :value="auth.user?.email" disabled/></label><button class="btn primary" :disabled="accountBusy">保存资料</button></form><form class="editor-card account-panel" @submit.prevent="changePassword"><div><strong class="panel-number small">02</strong><h2>修改密码</h2><p>修改成功后，所有设备都会退出，需使用新密码重新登录。</p></div><label>当前密码<input v-model="password.currentPassword" type="password" autocomplete="current-password" required/></label><label>新密码<input v-model="password.newPassword" type="password" minlength="10" pattern="(?=.*[A-Za-z])(?=.*\d).+" autocomplete="new-password" required/></label><label>确认新密码<input v-model="password.confirmPassword" type="password" autocomplete="new-password" required/></label><button class="btn danger" :disabled="accountBusy">更新密码并退出</button></form></section><EmailVerificationPanel/><EmailChangePanel/><section class="section"><div class="section-title"><div><strong class="panel-number small">03</strong><h2>登录会话</h2></div><button class="btn danger" :disabled="busy||!sessions.length" @click="logoutEverywhere">退出全部设备</button></div><div v-if="!sessions.length" class="empty">没有可用的刷新会话。</div><div v-for="item in sessions" :key="item.id" class="migration-row"><div><strong>{{item.current?'当前设备':'其他设备'}}</strong><p>登录于 {{new Date(item.createdAt).toLocaleString()}} · 到期 {{new Date(item.expiresAt).toLocaleString()}}</p></div><span class="migration-status">{{item.current?'CURRENT':'ACTIVE'}}</span><button class="btn danger" :disabled="busy" @click="revokeSession(item)">退出此设备</button></div></section></div><div id="settings-panel-data" role="tabpanel" aria-labelledby="settings-tab-data" v-show="activeTab==='data'"><LegacyRecyclingPanel/><section class="section settings-grid"><div><strong class="panel-number">04</strong><h2>选择旧版 JSON</h2><p>请从旧版计划控制台重新导出备份。新版导出会携带暑假计划、吉他和项目升级路线的任务目录。</p><p>较早的备份仍可上传，但预检会明确列出只能保存在原始快照中的数据。</p></div><div class="upload-box"><label class="file-button">选择 JSON<input type="file" accept="application/json,.json" @change="choose"/></label><strong>{{fileName||'尚未选择文件'}}</strong><template v-if="preview"><div class="migration-metrics"><span>计划 <b>{{preview.plans}}</b></span><span>任务 <b>{{preview.tasks}}</b></span><span>目标路线 <b>{{preview.mainlines}}</b></span><span>步骤 <b>{{preview.mainlineItems}}</b></span><span>复盘 <b>{{preview.reflections}}</b></span><span>计时 <b>{{preview.timeEntries}}</b></span></div><ul v-if="preview.warnings.length" class="warning-list"><li v-for="item in preview.warnings" :key="item">{{item}}</li></ul></template><button class="btn primary" :disabled="!preview?.ready||busy" @click="migrate">{{busy?'处理中…':'确认迁移'}}</button></div></section><section class="section"><div class="section-title"><div><strong class="panel-number small">05</strong><h2>迁移历史</h2></div><span>{{history.length}}</span></div><div v-if="!history.length" class="empty">还没有迁移记录。</div><div v-for="item in history" :key="item.importId" class="migration-row"><div><strong>{{item.sourceVersion}}</strong><p>{{item.importId}} · {{new Date(item.createdAt).toLocaleString()}}</p></div><span class="migration-status">{{item.status}}</span><button v-if="item.status==='COMPLETED'" class="btn danger" :disabled="busy" @click="rollback(item)">回滚本批</button></div></section><details class="client-roadmap"><summary>客户端支持</summary><section class="section"><strong class="panel-number">06</strong><h2>客户端路线</h2><div class="roadmap"><article><strong>Web</strong><p>Vue 3 当前实现，作为所有客户端的业务基准。</p></article><article><strong>Windows</strong><p>Tauri 客户端已提供，复用相同账号与业务 API。macOS 暂未提供安装包。</p></article><article><strong>Android</strong><p>Capacitor 客户端已提供给受邀成员测试，使用同一云端账号同步数据；官网 APK 下载暂未开放。</p></article><article><strong>微信小程序</strong><p>使用独立 UI 层复用账号和业务 API。</p></article></div></section></details></div></div></template>
<style scoped>
.pc-settings{--settings-space:12px}
.pc-settings .page-head{padding-block:12px 16px;border:0}
.pc-settings h1,.pc-settings h2,.pc-settings h3{margin:0}
.pc-settings h2{font-size:1.125rem}
.pc-settings p{margin:6px 0;color:var(--muted);overflow-wrap:anywhere}
.pc-settings .success-text{color:var(--success)}
.pc-settings .error-text{color:var(--danger)}
.pc-settings-tabs{display:flex;flex-wrap:wrap;gap:4px 8px;margin-bottom:12px;border-bottom:1px solid var(--line)}
.pc-settings-tabs button{background:transparent;border:0;border-block-end:2px solid transparent;padding:9px 12px;min-height:42px;color:var(--muted);cursor:pointer;text-align:left}
.pc-settings-tabs button[aria-selected=true]{color:var(--blue);border-color:var(--blue);font-weight:700}
.pc-settings :is(button,a,input):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-settings .pc-settings-card,.pc-settings-recycling :deep(.recycling-panel){
 min-width:0;margin:0;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--paper)
}
.pc-settings-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--settings-space);align-items:start}
.pc-security-stack{display:grid;gap:var(--settings-space)}
.pc-settings-data-columns,.pc-settings-recycling{margin-top:var(--settings-space);scroll-margin-top:84px}
.pc-settings .pc-settings-legacy{margin-top:var(--settings-space)}
.pc-settings-legacy>summary{font-weight:700;font-size:1.0625rem;cursor:pointer}
.pc-settings-legacy>summary:focus-visible{outline:2px solid var(--blue);outline-offset:3px}
.pc-settings-legacy-body .pc-settings-card,.pc-settings-recycling :deep(.recycling-panel){border-radius:8px}
.pc-migration-status{display:inline-block;padding:2px 6px;border:1px solid var(--line);border-radius:5px;color:var(--muted);font-size:.75rem}
.pc-migration-status[data-status=COMPLETED]{color:var(--success)}
.pc-migration-id{font-size:.8125rem;color:var(--muted)}
.pc-migration-id summary{cursor:pointer}
.pc-migration-id code{overflow-wrap:anywhere}
.pc-session-footer,.pc-settings-list li{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;flex-wrap:wrap}
.pc-settings-list{margin:8px 0 0;padding:0;list-style:none}
.pc-settings-list li{padding:8px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
.pc-settings-list li p{font-size:.8125rem}
.pc-settings .button-row{flex-wrap:wrap}
.pc-settings a.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
.pc-settings-form,.pc-settings-file{display:grid;gap:7px;margin-top:9px}
.pc-settings-form label{display:grid;gap:4px}
.pc-settings-form button{justify-self:start}
.pc-profile-form{grid-template-columns:minmax(0,340px) auto;justify-content:start;align-items:end}
.pc-password-form{grid-template-columns:repeat(3,minmax(0,1fr));max-width:750px}
.pc-password-form .btn{grid-column:1/-1}
.pc-login-address{margin:8px 0 0;display:flex;flex-wrap:wrap;gap:4px 9px;overflow-wrap:anywhere}
.pc-login-address dt{color:var(--muted)}.pc-login-address dd{min-width:0;margin:0;font-weight:600}
.pc-security-login :deep(.email-verification),.pc-security-details{
  margin:10px 0 0;padding:10px 0 0;border:0;border-top:1px solid var(--line);border-radius:0;background:transparent;box-shadow:none
}
.pc-security-login :deep(.email-verification h2){font-size:1rem;margin:0}
.pc-security-login :deep(.email-verification header){flex-wrap:wrap;gap:4px 12px}
.pc-security-login :deep(.email-verification p){margin:4px 0;color:var(--muted)}
.pc-security-login :deep(.email-verification .error-text){color:var(--danger)}
.pc-security-login :deep(.verification-state){border:0;padding:0;font-size:.875rem}
.pc-security-details>summary{font-weight:650;cursor:pointer;padding-block:4px}
.pc-security-details>summary:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-security-details :deep(.email-change-panel){margin:0;padding:0;border:0;box-shadow:none;background:transparent}
.pc-security-details :deep(.email-change-panel p){margin:5px 0 8px}
.pc-security-details :deep(.email-change-form){grid-template-columns:repeat(3,minmax(0,1fr));max-width:750px;gap:7px}
.pc-security-details :deep(.email-change-form label){display:grid;gap:4px}
.pc-security-details :deep(.email-change-form button){grid-column:1/-1;justify-self:start}
.pc-session-footer{padding-top:8px;border-top:1px solid var(--line)}
.pc-current-device{color:var(--blue)}
.pc-settings-file{margin-bottom:10px}
.pc-settings-file input{max-width:100%;min-width:0;padding:5px}
.pc-settings-file input::file-selector-button{min-height:30px;cursor:pointer;margin-right:9px;border:1px solid var(--line);border-radius:5px;background:var(--blue-soft);color:var(--blue);font:inherit}
.pc-migration-metrics{display:flex;flex-wrap:wrap;gap:6px 12px;margin:8px 0}
.pc-migration-metrics div{display:flex;gap:4px}.pc-migration-metrics dd{margin:0;font-weight:700}
.pc-migration-flow{display:grid;gap:12px;margin-top:12px;min-width:0}
.pc-migration-flow>p,.pc-migration-preview :is(h3,ul){margin:0}
.pc-migration-flow>.btn{justify-self:start}
.pc-settings :deep(.btn){max-width:100%;white-space:normal}
@media(max-width:850px){.pc-settings-columns{grid-template-columns:minmax(0,1fr)}}
@media(max-width:680px){
 .pc-profile-form,.pc-password-form,.pc-security-details :deep(.email-change-form){grid-template-columns:minmax(0,1fr)}
 .pc-profile-form{justify-content:stretch}
 .pc-security-login :deep(.email-verification header){display:flex}
 .pc-security-login :deep(.email-verification .btn),.pc-security-details :deep(.email-change-panel .btn){width:auto;flex:0 1 auto}
}
@media(max-width:430px){.pc-settings-tabs{column-gap:2px}.pc-settings-tabs button{padding-inline:8px}}
.pc-settings--star{
 --settings-star-band:#f5edf8;--settings-star-border:#d6c6e4;--settings-star-ink:#513280;--settings-star-accent:#533487;
}
.pc-settings--star .page-head{
 margin-bottom:12px;padding:14px 16px;border:1px solid var(--settings-star-border);border-inline-start:3px solid #bc465b;
 border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--settings-star-band));
}
.pc-settings--star :is(.page-head h1,.pc-settings-card>h2,.pc-settings-legacy>summary),
.pc-settings--star :deep(:is(.appearance-options>legend,.appearance-pet>h2,.pc-backup-overview h2)){color:var(--settings-star-ink)}
.pc-settings--star .pc-settings-tabs{
 padding:4px;border:1px solid var(--settings-star-border);border-radius:9px;background:var(--settings-star-band);
}
.pc-settings--star .pc-settings-tabs button{border:1px solid transparent;border-radius:6px;color:var(--settings-star-ink)}
.pc-settings--star .pc-settings-tabs button[aria-selected=false]:hover{background:var(--paper);border-color:var(--settings-star-border)}
.pc-settings--star .pc-settings-tabs button[aria-selected=true]{color:#fff;background:var(--settings-star-accent);border-color:var(--settings-star-accent)}
.pc-settings--star .pc-settings-tabs button[aria-selected=true]:hover{background:#43276f;border-color:#43276f}
.pc-settings--star .pc-settings-card,
.pc-settings--star :deep(:is(.appearance-options,.appearance-pet,.pc-backup-overview,.recycling-panel)){border-color:var(--settings-star-border)}
.pc-settings--star :deep(.appearance-choice){border-color:var(--settings-star-border)}
.pc-settings--star :deep(.appearance-choice:not(:has(input:checked)):hover){background:var(--settings-star-band)}
.pc-settings--star :deep(.appearance-choice:has(input:checked)){
 border-color:var(--settings-star-accent);background:#eee3f7;box-shadow:inset 2px 0 var(--settings-star-accent);
}
.pc-settings--star :deep(.appearance-choice-label strong){color:var(--settings-star-ink)}
.pc-settings--star :is(.pc-security-details,.pc-session-footer,.pc-settings-list li){border-color:var(--settings-star-border)}
.pc-settings--star :deep(.backup-tools){border-color:var(--settings-star-border)}
.pc-settings--star .pc-settings-legacy[open]>summary{background:var(--settings-star-band);border-radius:6px;padding:4px 6px}
.pc-settings--star :deep(.btn:not(.primary,.danger,[aria-pressed=true],[aria-current=true]):not(:disabled)){color:var(--settings-star-ink);border-color:var(--settings-star-border)}
.pc-settings--star :deep(.btn:not(.primary,.danger,[aria-pressed=true],[aria-current=true]):hover:not(:disabled)){background:var(--settings-star-band);border-color:var(--settings-star-ink)}
.pc-settings--star :deep(.btn.primary:not(.danger):not(:disabled)){color:#fff;background:var(--settings-star-accent);border-color:var(--settings-star-accent)}
.pc-settings--star :deep(.btn.primary:not(.danger):hover:not(:disabled)){background:#43276f;border-color:#43276f}
.pc-settings--star :deep(:is(button,a,input,summary):focus-visible),
.pc-settings--star :deep(.appearance-choice:has(input:focus-visible)){outline:2px solid #2557bd;outline-offset:2px}
</style>
