<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { forgetScope } from '@/offlineCache';
import { serverScope } from '@/api/client';
import { getDesktopInfo, isNativeClient as isDesktop, isAndroid, probeDesktopServer, saveDesktopServer, type DesktopInfo } from '@/desktop';
import ClientUpdatePanel from '@/components/ClientUpdatePanel.vue';
import { usesAndroidPilotLayout, usesDesktopWorkspaceLayout, usesWebPilotLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
const auth = useAuthStore();
const info = ref<DesktopInfo | null>(null);
const serverUrl = ref('');
const action=ref<'probe'|'saved-probe'|'save'|''>(''),busy=computed(()=>action.value!==''),desk=computed(() => usesDesktopWorkspaceLayout() || usesAndroidPilotLayout('/desktop'));
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout('/desktop') || usesWebPilotLayout('/desktop'));
const reading=ref(false),readError=ref('');
const message = ref('');
const error = ref('');
const savedMessage=ref(''),savedError=ref('');
const editing=ref(false), editButton=ref<HTMLButtonElement|null>(null), editInput=ref<HTMLInputElement|null>(null);
function clearDraftFeedback(){message.value='';error.value='';}
async function openEditor(){
  if(busy.value||reading.value||readError.value||!info.value)return;
  serverUrl.value=info.value.serverUrl;
  clearDraftFeedback();editing.value=true;
  await nextTick();editInput.value?.focus();
}
async function cancelEdit(){
  if(busy.value)return;
  editing.value=false;serverUrl.value=info.value?.serverUrl??'';
  clearDraftFeedback();
  await nextTick();editButton.value?.focus();
}
function explain(reason: unknown): string { return reason instanceof Error ? reason.message : String(reason); }
async function probeSaved(){
  const savedUrl=info.value?.serverUrl;
  if(busy.value||reading.value||readError.value||!savedUrl?.trim())return;
  action.value='saved-probe';savedError.value='';savedMessage.value='';
  try{savedMessage.value=await probeDesktopServer(savedUrl);}
  catch(reason){savedError.value=explain(reason);}
  finally{action.value='';}
}
async function probe(): Promise<void> {
  if(busy.value)return;action.value='probe'; error.value = ''; message.value = '';
  try { message.value = await probeDesktopServer(serverUrl.value); } catch (reason) { error.value = explain(reason); }
  finally { action.value=''; }
}
async function save(): Promise<void> {
  if(busy.value)return; action.value='save'; error.value = ''; message.value = '';
  try {
    await probeDesktopServer(serverUrl.value);
    await forgetScope(serverScope());
    await forgetScope(serverUrl.value.trim().replace(/\/+$/, ''));
    await saveDesktopServer(serverUrl.value);
    window.location.hash = '/login'; window.location.reload();
  } catch (reason) { error.value = explain(reason); }
  finally { action.value=''; }
}
async function loadAddress(){
  if(!isDesktop()||reading.value)return;reading.value=true;readError.value='';
  savedMessage.value='';savedError.value='';
  try{info.value=await getDesktopInfo();serverUrl.value=info.value.serverUrl;}
  catch(reason){readError.value=explain(reason);if(!desk.value)error.value=readError.value;}
  finally{reading.value=false;}
}
watch(serverUrl,()=>{if(desk.value&&!busy.value){error.value='';message.value='';}});
onMounted(loadAddress);
</script>
<template>
  <div class="page desktop-page" :class="{'pc-client-page':desk,'pc-client-page--star':starSurfaces}">
    <header class="page-head"><div><h1>{{ isAndroid() ? '手机客户端' : '桌面客户端' }}</h1><p v-if="!desk">连接自己的计划舱服务器，管理安装版本。</p></div><router-link class="btn" :to="auth.user ? '/settings' : '/login'">{{ auth.user ? '返回设置' : '返回登录' }}</router-link></header>
    <p v-if="!isDesktop()" class="error-text">此页面仅在已安装的客户端中使用。</p>
    <template v-else-if="desk">
      <ClientUpdatePanel compact :info-error="readError"/>
      <section class="pc-client-card pc-client-server" aria-labelledby="server-connection-title">
        <h2 id="server-connection-title">服务器连接</h2>
        <dl class="pc-server-saved">
          <dt>当前已保存地址</dt>
          <dd v-if="reading" role="status">正在读取地址…</dd>
          <dd v-else-if="readError"><p class="error-text" role="alert">{{readError}}</p><button class="btn" type="button" @click="loadAddress">重新读取地址</button></dd>
          <dd v-else><code v-if="info?.serverUrl" class="pc-server-address">{{info.serverUrl}}</code><span v-else>未读取到已保存地址</span></dd>
        </dl>
        <div v-if="info&&!readError&&!reading" class="button-row">
          <button class="btn" type="button" :disabled="busy||!info.serverUrl.trim()" @click="probeSaved">{{action==='saved-probe'?'正在测试当前地址…':'测试连接'}}</button>
          <button v-show="!editing" ref="editButton" class="btn" type="button" :disabled="busy" :aria-expanded="editing" aria-controls="pc-server-edit" @click="openEditor">更改地址</button>
        </div>
        <p v-if="savedError" class="error-text" role="alert">当前地址：{{savedError}}</p>
        <p v-if="savedMessage" class="success-text" role="status">当前地址：{{savedMessage}}</p>
        <form v-show="editing" id="pc-server-edit" @submit.prevent="save">
          <label for="pc-server-url">服务器根地址</label>
          <input id="pc-server-url" ref="editInput" v-model="serverUrl" type="url" placeholder="https://plan.example.cn" required :disabled="busy||reading" aria-describedby="pc-server-help"/>
          <p id="pc-server-help" class="helper-text">云端用 HTTPS，只填服务器根地址。请先测试连接；保存切换后需要重新登录。</p>
          <div class="button-row">
            <button class="btn" type="button" :disabled="busy||reading||!serverUrl.trim()" @click="probe">{{action==='probe'?'正在测试新地址…':'测试新地址'}}</button>
            <button class="btn primary" type="submit" :disabled="busy||reading||!serverUrl.trim()">{{action==='save'?'正在保存并重新连接…':'保存并重新连接'}}</button>
            <button class="btn" type="button" :disabled="busy" @click="cancelEdit">取消更改</button>
          </div>
          <p v-if="error" class="error-text" role="alert">新地址：{{error}}</p>
          <p v-if="message" class="success-text" role="status">新地址：{{message}}</p>
        </form>
        <details class="pc-server-details"><summary>连接、会话和本机缓存说明</summary>
          <p>保存前会检查新版账号接口。地址不含 /api 或登录页面路径。{{isAndroid()?(info?.debug?'回归包可通过 USB 端口转发连接测试服务。':'正式包仅支持 HTTPS。'):'本机开发可用 http://127.0.0.1:8080。'}}</p>
          <p>{{isAndroid()?'登录会话由 Android Keystore 加密保护。':'登录会话保存在 Windows 凭据管理器。'}}页面缓存按服务器和账号隔离，最近联网验证后的 24 小时内可离线重开。退出会清除会话与页面缓存，待同步操作按服务器与账号分别保留。</p>
        </details>
      </section>
    </template>
    <template v-else>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="message" class="success-text" role="status">{{ message }}</p>
      <div class="desktop-grid">
        <form class="desktop-panel" @submit.prevent="save">
          <header><span class="panel-number">01</span><h2>服务器连接</h2></header>
          <label>服务器根地址<input v-model="serverUrl" type="url" placeholder="https://plan.example.cn" required :disabled="busy" /></label>
          <p class="helper-text">云端使用 HTTPS；请勿填写 /api 或登录页面路径。{{ isAndroid() ? (info?.debug ? '测试包可通过 USB 端口转发连接 http://127.0.0.1:43129。' : '正式包仅支持 HTTPS。') : '本机开发可填写 http://127.0.0.1:8080。' }}</p>
          <div class="button-row"><button class="btn" type="button" :disabled="busy" @click="probe">测试连接</button><button class="btn primary" :disabled="busy">保存并重新连接</button></div>
          <p class="helper-text">保存前会检查新版账号接口。切换服务器会重新登录，离线队列按服务器与账号分别保存。</p>
        </form>
        <ClientUpdatePanel />
      </div>
      <section class="desktop-note"><strong>{{ isAndroid() ? '登录会话由 Android Keystore 加密保护' : '登录会话保存在 Windows 凭据管理器中' }}</strong><p>核心页面另有按服务器和账号隔离的本地缓存，并非加密存储。最近联网验证后的 24 小时内可离线重开；退出会清除会话与页面缓存，但保留该账号未同步的操作。请仅在自己的设备使用。</p></section>
    </template>
  </div>
</template>
<style scoped>
.pc-client-page .page-head{padding-block:12px}
.pc-client-page .page-head h1{font-size:clamp(1.35rem,3vw,1.9rem)}
.pc-client-page .btn{text-decoration:none}
.pc-client-page .page-head>a.btn,.pc-client-page :deep(.pc-update-actions>a.btn){display:inline-flex;align-items:center;justify-content:center;line-height:1.35;text-align:center}
.pc-client-card{min-width:0;background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin:0 0 12px}
.pc-client-card h2{margin:0}
.pc-server-saved{display:grid;grid-template-columns:minmax(7em,auto) minmax(0,1fr);gap:4px 12px;margin:8px 0 10px;padding:8px 0;border-block:1px solid var(--line);align-items:baseline}
.pc-server-saved dt{color:var(--muted);font-size:.84rem}.pc-server-saved dd{margin:0}
.pc-server-address{display:block;padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:var(--blue-soft);color:var(--ink);font:inherit;font-weight:650;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;user-select:text}
.pc-client-server form{display:grid;gap:5px;max-width:52rem;min-width:0;margin-top:10px;padding-top:10px;border-top:1px solid var(--line)}
.pc-client-server label{color:var(--muted);font-size:.84rem;font-weight:650}
.pc-client-server input{min-width:0;width:100%}
.pc-client-server .helper-text,.pc-client-server :is(.success-text,.error-text){margin:4px 0}
.pc-client-server .button-row{margin:4px 0;flex-wrap:wrap;gap:8px}
.pc-server-details{margin-top:8px;padding-top:8px;border-top:1px solid var(--line)}
.pc-server-details summary{cursor:pointer;color:var(--blue);font-weight:650}
.pc-client-page :is(button,a,summary):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-client-page--star{
  --client-star-band:#f5edf8;--client-star-border:#d6c6e4;--client-star-ink:#513280;--client-star-accent:#533487;
}
.pc-client-page--star .page-head{
  margin-bottom:12px;padding:14px 16px;border:1px solid var(--client-star-border);
  border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--client-star-band));
}
.pc-client-page--star :is(h1,h2,.pc-server-details summary){color:var(--client-star-ink)}
.pc-client-page--star :deep(.pc-client-update :is(h2,.pc-update-facts>div:first-child dd,summary)){color:var(--client-star-ink)}
.pc-client-page--star .pc-client-card,
.pc-client-page--star :deep(.pc-client-update){border-color:var(--client-star-border);border-radius:10px}
.pc-client-page--star .pc-server-address,
.pc-client-page--star :deep(.pc-update-facts){background:var(--client-star-band);border:1px solid var(--client-star-border);border-radius:8px}
.pc-client-page--star :deep(.pc-update-facts){padding:8px 10px}
.pc-client-page--star :is(.pc-server-saved,.pc-server-details,.pc-client-server form),
.pc-client-page--star :deep(.pc-client-update :is(.desktop-update,.pc-update-preference,.pc-update-history)){border-color:var(--client-star-border)}
.pc-client-page--star .pc-client-server form{
  padding:10px 12px;border:1px solid var(--client-star-border);border-radius:8px;background:var(--client-star-band);
}
.pc-client-page--star .pc-client-server input{background:var(--paper);border-color:var(--client-star-border);color:var(--ink)}
.pc-client-page--star .pc-server-details summary,
.pc-client-page--star :deep(.pc-client-update summary){padding:4px 6px;border-radius:5px}
.pc-client-page--star .pc-server-details:is([open],:hover)>summary,
.pc-client-page--star :deep(.pc-client-update details:is([open],:hover)>summary){background:var(--client-star-band)}
.pc-client-page--star :deep(.pc-update-preference input){accent-color:var(--client-star-accent)}
.pc-client-page--star :deep(.btn:not(.primary,.danger,:disabled)){color:var(--client-star-ink);background:var(--paper);border-color:var(--client-star-border)}
.pc-client-page--star :deep(.btn:not(.primary,.danger,:disabled):hover){background:var(--client-star-band);border-color:var(--client-star-ink)}
.pc-client-page--star :deep(.btn.primary:not(.danger,:disabled)){color:#fff;background:var(--client-star-accent);border-color:var(--client-star-accent)}
.pc-client-page--star :deep(.btn.primary:not(.danger,:disabled):hover){background:#43276f;border-color:#43276f}
.pc-client-page--star :deep(:is(button,a,summary,input):focus-visible){outline:2px solid #2557bd;outline-offset:2px}
@media(max-width:600px){.pc-client-card{padding:12px}.pc-server-saved{grid-template-columns:minmax(0,1fr)}}
</style>
