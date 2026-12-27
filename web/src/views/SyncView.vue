<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { apiMessage, currentQueueOwner, hasToken } from '@/api/client';
import { deleteOperation, listOperations, onQueueChange, type OfflineOperation } from '@/offlineQueue';
import { synchronizeQueue } from '@/queueSync';
import { requiresConnection } from '@/connectionState';
import { useAuthStore } from '@/stores/auth';
import ConflictComparison from '@/components/ConflictComparison.vue';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout,usesWebWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
const auth = useAuthStore();

const desk = computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/sync'));
const starSync = provideStarboundFields(() => usesWebPilotLayout('/sync') || usesAndroidPilotLayout('/sync'));
const rows = ref<OfflineOperation[]>([]);
const readState = ref<'loading' | 'ready' | 'failed'>('loading');
const busy = ref(false);
const online = ref(navigator.onLine);
const notice = ref('');
const error = ref('');
const comparing=ref<OfflineOperation|null>(null);
const pendingCount = computed(() => rows.value.filter((row) => row.status === 'PENDING').length);
const unsyncedCount = computed(() => rows.value.filter((row) => row.status === 'PENDING' || row.status === 'FAILED').length);
const conflictCount = computed(() => rows.value.filter((row) => row.status === 'CONFLICT').length);
const rowsVisible = computed(() => !desk.value || readState.value === 'ready');
const currentPage=ref(0),pageSize=6;
const pageCount=computed(()=>Math.max(1,Math.ceil(rows.value.length/pageSize)));
const visibleRows=computed(()=>!rowsVisible.value?[]:desk.value?rows.value.slice(currentPage.value*pageSize,(currentPage.value+1)*pageSize):rows.value);
watch(pageCount,count=>{currentPage.value=Math.min(currentPage.value,count-1);});
let stopQueueListener: (() => void) | undefined;
let loadId = 0;

async function load(): Promise<void> {
  const id = ++loadId;
  const ownerId = currentQueueOwner();
  if (readState.value === 'failed') readState.value = 'loading';
  try {
    const result = ownerId ? await listOperations(ownerId) : [];
    if (id !== loadId) return;
    if (!ownerId || ownerId !== currentQueueOwner()) {
      rows.value = [];
      readState.value = 'failed';
      return;
    }
    rows.value = result;
    readState.value = 'ready';
  } catch {
    if (id === loadId) readState.value = 'failed';
  }
}

async function retryAll(limit = Infinity): Promise<void> {
  const ownerId = currentQueueOwner();
  if (!online.value || busy.value || !ownerId) return;
  busy.value = true;
  error.value = ''; notice.value = '';
  try {
    if (requiresConnection()) await auth.bootstrap();
    if (!hasToken() || currentQueueOwner() !== ownerId) throw new Error('请恢复连接并验证当前账号后再同步。');
    const result = await synchronizeQueue(ownerId, limit);
    notice.value = result.synced ? `${result.synced} 项操作已同步。` : '';
    if (result.stopped === 'CONFLICT') error.value = '同步已暂停：请先处理队首冲突，后续操作仍保留在本机。';
    else if (result.stopped === 'FAILED') error.value = result.message ?? '同步失败，后续操作未提交。';
    else if (result.stopped === 'BUSY') error.value = '另一个窗口正在同步，请稍后刷新。';
    else if (result.stopped === 'IDENTITY') error.value = '账号或服务器已变化，同步已停止。';
    else if (result.stopped === 'OFFLINE') error.value = '网络已断开，同步已暂停。';
  } catch (failure) {
    error.value = apiMessage(failure);
  } finally {
    busy.value = false;
    await load();
  }
}

async function discard(row: OfflineOperation): Promise<void> {
  if(busy.value)return;
  if (!window.confirm(`放弃本地操作“${operationName(row)}”？此操作无法恢复。`)) return;
  busy.value=true;error.value='';
  try {
    await deleteOperation(row.id);
    if(comparing.value?.id===row.id)comparing.value=null;
    notice.value='本地操作已放弃，服务器数据未被改动。';
    await load();
  }catch(reason){error.value=apiMessage(reason);comparing.value=null;}
  finally{busy.value=false;}
}

function operationName(row: OfflineOperation): string {
  const names: Record<string, string> = { POST: '新增', PUT: '更新', PATCH: '调整', DELETE: '删除' };
  return `${names[row.method] ?? row.method} ${row.url}`;
}

function statusName(status: OfflineOperation['status']): string {
  return { PENDING: '等待同步', CONFLICT: '需要处理', FAILED: '同步失败' }[status];
}

function destination(row: OfflineOperation): string {
  if (row.url.startsWith('/todos')) return '/todos';
  if (row.url.startsWith('/mainlines')) return '/mainlines';
  const match = row.url.match(/^\/plans\/([^/]+)/);
  if (match) return `/plans/${match[1]}/studio`;
  if (row.url.startsWith('/tasks')) return '/schedule';
  return '/plans';
}

function payload(row: OfflineOperation): string {
  return JSON.stringify({ params: row.params, data: row.data }, null, 2);
}

function updateOnline(): void { online.value = navigator.onLine; }

onMounted(async () => {
  stopQueueListener = onQueueChange(() => { void load(); });
  window.addEventListener('online', updateOnline); window.addEventListener('offline', updateOnline);
  await load();
});
onUnmounted(() => {
  loadId++;
  stopQueueListener?.(); window.removeEventListener('online', updateOnline); window.removeEventListener('offline', updateOnline);
});
</script>

<template>
  <div class="page sync-page" :class="{ 'pc-sync': desk, 'pc-sync--star': starSync }">
    <header v-if="desk" class="page-head pc-sync-head">
      <h1>同步中心</h1>
      <dl class="pc-sync-totals" aria-label="这台设备的同步情况">
        <div><dt>待同步</dt><dd>{{ readState === 'ready' ? unsyncedCount : '—' }}</dd></div>
        <div :class="{ 'has-conflicts': readState === 'ready' && conflictCount }"><dt>待处理冲突</dt><dd>{{ readState === 'ready' ? conflictCount : '—' }}</dd></div>
      </dl>
    </header>
    <header v-else class="page-head sync-head">
      <div><p class="eyebrow">OFFLINE QUEUE / CONFLICT DESK</p><h1>同步中心</h1></div>
      <div class="sync-summary"><strong>{{ rows.length }}</strong><span>本地操作</span><b>{{ conflictCount }}</b><span>待处理冲突</span></div>
    </header>

    <section v-if="desk" class="pc-sync-guide" aria-labelledby="pc-sync-guide-title">
      <header class="pc-sync-guide-head">
        <h2 id="pc-sync-guide-title">同步说明</h2>
        <router-link class="btn pc-sync-offline-link" to="/offline">查看离线范围与预加载</router-link>
      </header>
      <ul class="pc-sync-guide-list">
        <li><strong>没网也能改</strong><p>支持离线编辑的改动会先保存在这台设备。</p></li>
        <li><strong>联网后同步</strong><p>恢复网络后，可以在这里把本机改动同步到云端。</p></li>
        <li><strong>有冲突先比较</strong><p>同一项在别处也改过时，先比较两个版本，再决定保留哪部分。</p></li>
      </ul>
    </section>
    <section v-else class="sync-explainer">
      <div><span>01</span><strong>离线暂存</strong><p>支持离线的计划、任务、标签、路线编辑与今日待办操作会保存在当前设备，不保存登录令牌。</p></div>
      <div><span>02</span><strong>幂等重放</strong><p>每项操作都有唯一键；网络中断后的重复提交不会生成两份数据。</p></div>
      <div><span>03</span><strong>冲突停靠</strong><p>服务器已被其他设备修改时停止覆盖，由你查看最新数据并决定是否重新编辑。</p></div>
    </section>

    <p v-if="!online" class="sync-offline">当前离线。你仍可继续支持离线的编辑，联网后回到这里同步。</p>
    <p v-if="error" class="error-text">{{ error }}</p>
    <p v-if="notice" class="success-text">{{ notice }}</p>
    <router-link v-if="!desk" class="btn" to="/offline">查看离线范围与预加载</router-link>

    <section class="sync-ledger">
      <header class="section-title">
        <div><p v-if="!desk" class="eyebrow">LOCAL OPERATION LEDGER</p><h2>待同步操作</h2></div>
        <div class="button-row"><span v-if="!desk">{{ pendingCount }} 项等待</span><button class="btn primary" :disabled="!online || busy || !rowsVisible || !rows.length" @click="retryAll()">{{ busy ? '同步中…' : '同步等待项' }}</button></div>
      </header>

      <div v-if="desk&&rowsVisible&&pageCount>1" class="button-row pc-sync-pager" role="group" aria-label="同步操作分页"><span>第 {{currentPage+1}} / {{pageCount}} 页</span><button class="btn" :disabled="busy||currentPage===0" @click="currentPage--">上一页</button><button class="btn" :disabled="busy||currentPage+1===pageCount" @click="currentPage++">下一页</button></div>
      <article v-for="row in visibleRows" :key="row.id" class="sync-row" :class="[`sync-row--${row.status.toLowerCase()}`,{'sync-row--comparing':starSync&&comparing?.id===row.id}]">
        <div class="sync-method"><strong>{{ row.method }}</strong><span>{{ row.attempts }} 次尝试</span></div>
        <div class="sync-copy">
          <div><span class="sync-status">{{ statusName(row.status) }}</span><time>{{ new Date(row.createdAt).toLocaleString('zh-CN') }}</time></div>
          <h3>{{ operationName(row) }}</h3>
          <p v-if="row.error">{{ row.error }}</p>
          <p v-else>操作键 {{ row.id }}</p>
          <details><summary>查看本地请求内容</summary><pre>{{ payload(row) }}</pre></details>
        </div>
        <div class="sync-actions">
          <button v-if="row.status==='CONFLICT'" class="btn primary" :disabled="busy||!online" @click="comparing=row">比较并重新提交</button>
          <router-link v-if="!desk&&row.status==='CONFLICT'" class="btn" :to="destination(row)">查看最新数据</router-link>
          <button v-if="!desk||rows[0]?.id===row.id&&row.status!=='CONFLICT'" class="btn primary" :disabled="!online || busy || rows[0]?.id !== row.id || row.status === 'CONFLICT'" @click="retryAll(1)">重试队首</button>
          <button v-if="!desk||row.status!=='CONFLICT'" class="btn danger" :disabled="busy" @click="discard(row)">放弃本地操作</button>
        </div>
      </article>
      <p v-if="desk && readState === 'loading'" class="pc-sync-read-state" role="status">正在读取这台设备的改动…</p>
      <div v-else-if="desk && readState === 'failed'" class="pc-sync-read-state">
        <p role="alert">无法读取这台设备的改动。</p>
        <button class="btn" type="button" @click="load">重新读取</button>
      </div>
      <div v-else-if="!rows.length" class="sync-empty"><strong>队列为空</strong><p>{{ desk ? '这台设备没有待同步的改动。' : '当前设备没有待同步操作；独立保存的本机草稿仍需你主动提交，不代表已经上传。' }}</p></div>
    </section>
    <ConflictComparison :operation="comparing" :compact="desk" :star-surface="starSync" :destination="comparing?destination(comparing):undefined" :discarding="busy" :fit-web-viewport="usesWebWorkspaceLayout() || usesAndroidPilotLayout('/sync')" @close="comparing=null" @discard="discard" @replaced="notice='已保留原修改并生成新的本机操作。请核对后点击同步。';load()"/>
  </div>
</template>

<style scoped>
.pc-sync-pager{justify-content:flex-end;gap:8px;flex-wrap:wrap;padding:12px 12px 10px}
.pc-sync .pc-sync-head { justify-content:flex-start; align-items:center; gap:10px 24px; padding-bottom:0; }
.pc-sync-totals { display:flex; flex-wrap:wrap; align-items:stretch; gap:8px; margin:0; font-variant-numeric:tabular-nums; }
.pc-sync-totals > div { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:6px 12px; border:1px solid var(--line); border-radius:8px; background:var(--paper); }
.pc-sync-totals dt { color:var(--muted); font-size:.8125rem; }
.pc-sync-totals dd { margin:0; color:var(--blue); font-size:1.125rem; font-weight:750; }
.pc-sync-totals .has-conflicts dd { color:#93370d; }
.pc-sync-guide { margin-top:16px; border:1px solid var(--line); border-radius:12px; background:var(--paper); }
.pc-sync-guide-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px 16px; padding:12px 16px; border-bottom:1px solid var(--line); }
.pc-sync-guide-head h2 { margin:0; font-size:1rem; }
.pc-sync .pc-sync-offline-link { display:inline-flex; align-items:center; justify-content:center; min-height:38px; text-align:center; text-decoration:none; }
.pc-sync-guide-list { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); margin:0; padding:0; list-style:none; }
.pc-sync-guide-list li { padding:12px 16px; }
.pc-sync-guide-list li + li { border-left:1px solid var(--line); }
.pc-sync-guide-list strong { font-size:.875rem; }
.pc-sync-guide-list p { margin:4px 0 0; color:var(--muted); font-size:.8125rem; line-height:1.55; }
.pc-sync .sync-ledger { margin-top:16px; }
.pc-sync .sync-ledger > .section-title { display:flex; flex-wrap:wrap; gap:8px 16px; padding:12px 16px; }
.pc-sync .sync-empty { min-height:0; display:block; padding:28px 16px; }
.pc-sync .sync-empty strong { font-size:1.125rem; }
.pc-sync-read-state { display:flex; align-items:center; flex-wrap:wrap; gap:8px 16px; margin:0; padding:18px 16px; }
.pc-sync-read-state p { margin:0; }
@media (min-width: 701px) and (max-width: 1000px) {
  :global(.app-shell:has(.pc-sync) .site-header .workspace-toggle) { grid-template-columns:16px minmax(0,1fr) 11px; gap:5px; padding-inline:7px; }
  :global(.app-shell:has(.pc-sync) .site-header .workspace-toggle > span) { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
}
@media (max-width: 620px) {
  .pc-sync-guide-list { grid-template-columns:1fr; }
  .pc-sync-guide-list li + li { border-left:0; border-top:1px solid var(--line); }
}
.pc-sync--star{
  --sync-star-band:#f5edf8;--sync-star-border:#d6c6e4;--sync-star-ink:#513280;--sync-star-accent:#533487;
}
.pc-sync--star .pc-sync-head{
  padding:14px 16px;border:1px solid var(--sync-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--sync-star-band));
}
.pc-sync--star :is(.pc-sync-head h1,.pc-sync-guide-head h2,.sync-ledger>.section-title h2,.sync-method strong,.sync-empty strong){color:var(--sync-star-ink)}
.pc-sync--star :is(.pc-sync-totals>div,.pc-sync-guide,.sync-ledger){border-color:var(--sync-star-border);background:var(--paper)}
.pc-sync--star :is(.pc-sync-guide,.sync-ledger){border-radius:10px}
.pc-sync--star .pc-sync-totals>div.has-conflicts{background:#fffaeb;border-color:#edca90}
.pc-sync--star .pc-sync-totals>div:not(.has-conflicts) dd{color:var(--sync-star-ink)}
.pc-sync--star :is(.pc-sync-guide-head,.sync-ledger>.section-title){
  background:var(--sync-star-band);border-color:var(--sync-star-border);
  border-start-start-radius:inherit;border-start-end-radius:inherit;
}
.pc-sync--star .sync-row{border-color:var(--sync-star-border)}
.pc-sync--star .sync-row--comparing{background:#eee3f7}
.pc-sync--star .sync-method{background:var(--sync-star-band);border-color:var(--sync-star-border)}
.pc-sync--star .sync-row:is(.sync-row--conflict,.sync-row--failed) .sync-method{margin-inline-start:5px;padding-inline-start:17px}
.pc-sync--star .sync-row--pending .sync-status{color:var(--sync-star-ink);border-color:var(--sync-star-border);background:var(--sync-star-band)}
.pc-sync--star .sync-row--conflict .sync-status{color:#93370d;background:#fffaeb}
.pc-sync--star .sync-row--failed .sync-status{color:var(--danger);background:#fff1f0}
.pc-sync--star .sync-status{border-radius:5px}
.pc-sync--star .btn:not(.primary,.danger):not(:disabled){color:var(--sync-star-ink);border-color:var(--sync-star-border)}
.pc-sync--star .btn:not(.primary,.danger):hover:not(:disabled){background:var(--sync-star-band);border-color:var(--sync-star-ink)}
.pc-sync--star .btn.primary:not(:disabled){background:var(--sync-star-accent);border-color:var(--sync-star-accent);color:#fff}
.pc-sync--star .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-sync--star :is(.btn,summary):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
</style>
