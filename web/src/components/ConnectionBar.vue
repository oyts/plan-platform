<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import ThemeStatusIcon from '@/ui-foundation/ThemeStatusIcon.vue';
import { connectionState, requiresConnection } from '@/connectionState';
import { currentQueueOwner } from '@/api/client';
import { listOperations, onQueueChange, queueCount } from '@/offlineQueue';
import PcWorkNotice from '@/components/PcWorkNotice.vue';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
const props=defineProps<{ busy: boolean; workspaceNotice?: boolean; compact?: boolean }>();
defineEmits<{ reconnect: [] }>();
const queued = ref(0);
const conflicts = ref(0);
const failed = ref(0);
const queueUnavailable = ref(false);
const offline = computed(requiresConnection);
const reconnectFailed=ref(false);
watch([()=>props.busy,offline],([busy,isOffline],[wasBusy])=>{
  if(busy||!isOffline)reconnectFailed.value=false;
  else if(wasBusy)reconnectFailed.value=true;
});
let stop: (() => void) | undefined;
let read = 0;
async function refresh() {
  const owner = currentQueueOwner();
  if (!props.compact) {
    queued.value = owner ? await queueCount(owner) : 0;
    return;
  }
  const request = ++read;
  try {
    const rows = owner ? await listOperations(owner) : [];
    if (request !== read || owner !== currentQueueOwner()) return;
    queued.value = rows.length;
    conflicts.value = rows.filter(row => row.status === 'CONFLICT').length;
    failed.value = rows.filter(row => row.status === 'FAILED').length;
    queueUnavailable.value = false;
  } catch {
    if (request === read && owner === currentQueueOwner()) queueUnavailable.value = true;
  }
}
onMounted(() => { stop = onQueueChange(() => { void refresh(); }); void refresh(); });
onUnmounted(() => { ++read; stop?.(); });
</script>
<template>
  <aside v-if="compact && (offline || queued || !connectionState.cacheAvailable || queueUnavailable)" class="compact-connection" aria-label="连接状态">
    <details>
      <summary>
        <ThemeStatusIcon :name="offline ? 'offline' : 'sync'"/>
        <span>{{ offline ? (connectionState.cacheAvailable ? '离线 · 当前显示缓存' : '离线 · 缓存不可用') : queued ? `待同步 ${queued} 项` : '已连接服务器' }}</span>
        <svg class="compact-connection-caret" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
      </summary>
      <div class="compact-connection-body">
        <p v-if="offline">仅已缓存的内容可用。离线操作保存在本机，计时等操作需联网。</p>
        <p v-else-if="queued">本机改动需在同步中心手动提交。</p>
        <small v-if="connectionState.cacheReadAt">最近读取的缓存保存于 {{ new Date(connectionState.cacheReadAt).toLocaleString('zh-CN') }} · 统计与进度为历史快照</small>
        <div class="button-row">
          <button v-if="offline" type="button" class="btn primary" :disabled="busy" @click="$emit('reconnect')">{{busy?'检查连接中…':'恢复连接'}}</button>
          <router-link v-if="queued || queueUnavailable" class="btn" to="/sync">{{queued ? `待同步 ${queued}` : '查看同步队列'}}</router-link>
          <router-link class="btn" to="/feedback">反馈与诊断</router-link>
        </div>
      </div>
    </details>
    <p v-if="!connectionState.cacheAvailable" class="compact-connection-warning" role="alert">缓存不可用。请检查设备存储空间，先别关闭尚未保存的编辑。</p>
    <p v-if="offline && reconnectFailed" class="compact-connection-warning" role="status">未能恢复连接，请检查网络后重试。</p>
    <div v-if="conflicts || failed || queueUnavailable" class="compact-connection-warning compact-connection-queue" role="status">
      <span v-if="queueUnavailable">无法读取本机同步队列。</span>
      <span v-else><template v-if="conflicts">{{conflicts}} 项冲突</template><template v-if="conflicts && failed"> · </template><template v-if="failed">{{failed}} 项提交失败</template></span>
      <router-link class="btn" to="/sync">查看同步</router-link>
    </div>
  </aside>
  <PcWorkNotice v-else-if="!compact && (workspaceNotice || usesDesktopWorkspaceLayout()) && (offline || queued || !connectionState.cacheAvailable)" :kind="offline?'offline':'connection'" :title="offline?'离线工作区':'已连接服务器'" :message="offline?'可查看已缓存的内容，待办勾选会保存在本机。计时等操作需联网。':queued?'本机改动需手动同步。':undefined">
    <template #detail>
      <small v-if="connectionState.cacheReadAt" class="connection-detail">最近读取的缓存保存于 {{ new Date(connectionState.cacheReadAt).toLocaleString('zh-CN') }} · 统计与进度为历史快照</small>
      <small v-if="!connectionState.cacheAvailable" class="connection-detail connection-cache-warning">本地缓存不可用。请检查存储空间，先别关闭尚未保存的编辑。</small>
      <small v-if="offline&&reconnectFailed" class="connection-detail connection-cache-warning" role="status">未能恢复连接，请检查网络后重试。</small>
    </template>
    <button v-if="offline" type="button" class="btn primary" :disabled="busy" @click="$emit('reconnect')">{{busy?'检查连接中…':'恢复连接'}}</button>
    <router-link v-if="queued" class="btn" :class="offline?'notice-quiet':'primary'" to="/sync">待同步 {{ queued }}</router-link>
    <router-link class="btn notice-quiet" to="/feedback">反馈与诊断</router-link>
  </PcWorkNotice>
  <aside v-else-if="!compact && (offline || queued || !connectionState.cacheAvailable)" class="connection-bar" aria-label="连接状态">
    <div><strong><ThemeStatusIcon :name="offline ? 'offline' : 'sync'"/>{{ offline ? '离线工作区' : '已连接服务器' }}</strong><p v-if="offline">正在使用本机缓存；仅已加载的内容可用。计时等操作需联网，待办勾选可离线保存。</p><p v-else>本地修改仍需在同步中心提交，不会自动覆盖服务器。</p><small v-if="connectionState.cacheReadAt">最近读取的缓存保存于 {{ new Date(connectionState.cacheReadAt).toLocaleString('zh-CN') }} · 统计与进度为历史快照</small><small v-if="!connectionState.cacheAvailable">本地缓存不可用，请检查浏览器存储空间；不要关闭尚未保存的编辑。</small></div>
    <div class="button-row"><router-link v-if="queued" class="btn" to="/sync">待同步 {{ queued }}</router-link><router-link class="btn" to="/feedback">反馈与诊断</router-link><button v-if="offline" class="btn primary" :disabled="busy" @click="$emit('reconnect')">{{ busy ? '检查连接中…' : '恢复连接' }}</button></div>
  </aside>
</template>
<style scoped>
.connection-bar{display:flex;justify-content:space-between;align-items:center;gap:20px;margin:0 auto;padding:18px 4%;border-bottom:1px solid var(--blue);background:var(--canvas);color:var(--blue)}.connection-bar strong{font-size:18px}.connection-bar p{margin:6px 0;color:#343840}.connection-bar small{display:block;color:#5c6470;line-height:1.6}@media(max-width:700px){.connection-bar{align-items:stretch;flex-direction:column;gap:12px}.button-row{justify-content:flex-start}}
</style>
<style scoped>
.connection-detail{display:block;margin-top:3px;color:var(--muted);font-size:.8rem;line-height:1.4}
.connection-cache-warning{color:var(--ink)}
.compact-connection{min-width:0;border:1px solid var(--line);border-radius:10px;background:var(--paper)}
.compact-connection summary{display:flex;align-items:center;gap:6px;min-height:44px;padding:5px 10px;list-style:none;color:var(--blue);font-size:.82rem;font-weight:650;cursor:pointer}
.compact-connection summary::-webkit-details-marker{display:none}
.compact-connection summary svg{width:16px;height:16px;flex:none}
.compact-connection-caret{margin-inline-start:auto;fill:none;stroke:currentColor;stroke-width:1.5}
.compact-connection details[open] .compact-connection-caret{transform:rotate(180deg)}
.compact-connection-body,.compact-connection-warning{padding:8px 10px;border-top:1px solid var(--line);font-size:.8rem}
.compact-connection-body p,.compact-connection-warning{margin:0}
.compact-connection-body small{display:block;color:var(--muted);line-height:1.5}
.compact-connection-body .button-row{margin-top:8px;gap:6px}
.compact-connection .btn{min-height:44px;padding:5px 9px;text-decoration:none}
.compact-connection-warning{color:var(--danger)}
.compact-connection-queue{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px}
</style>
