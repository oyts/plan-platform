<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import ThemeStatusIcon from '@/ui-foundation/ThemeStatusIcon.vue';
import { connectionState, requiresConnection } from '@/connectionState';
import { currentQueueOwner } from '@/api/client';
import { onQueueChange, queueCount } from '@/offlineQueue';
import PcWorkNotice from '@/components/PcWorkNotice.vue';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
const props=defineProps<{ busy: boolean }>();
defineEmits<{ reconnect: [] }>();
const queued = ref(0);
const offline = computed(requiresConnection);
const reconnectFailed=ref(false);
watch([()=>props.busy,offline],([busy,isOffline],[wasBusy])=>{
  if(busy||!isOffline)reconnectFailed.value=false;
  else if(wasBusy)reconnectFailed.value=true;
});
let stop: (() => void) | undefined;
async function refresh() { const owner = currentQueueOwner(); queued.value = owner ? await queueCount(owner) : 0; }
onMounted(() => { stop = onQueueChange(() => { void refresh(); }); void refresh(); });
onUnmounted(() => stop?.());
</script>
<template>
  <PcWorkNotice v-if="usesDesktopWorkspaceLayout() && (offline || queued || !connectionState.cacheAvailable)" :kind="offline?'offline':'connection'" :title="offline?'离线工作区':'已连接服务器'" :message="offline?'可查看已缓存的内容，待办勾选会保存在本机。计时等操作需联网。':queued?'本机改动需手动同步。':undefined">
    <template #detail>
      <small v-if="connectionState.cacheReadAt" class="connection-detail">最近读取的缓存保存于 {{ new Date(connectionState.cacheReadAt).toLocaleString('zh-CN') }} · 统计与进度为历史快照</small>
      <small v-if="!connectionState.cacheAvailable" class="connection-detail connection-cache-warning">本地缓存不可用。请检查存储空间，先别关闭尚未保存的编辑。</small>
      <small v-if="offline&&reconnectFailed" class="connection-detail connection-cache-warning" role="status">未能恢复连接，请检查网络后重试。</small>
    </template>
    <button v-if="offline" type="button" class="btn primary" :disabled="busy" @click="$emit('reconnect')">{{busy?'检查连接中…':'恢复连接'}}</button>
    <router-link v-if="queued" class="btn" :class="offline?'notice-quiet':'primary'" to="/sync">待同步 {{ queued }}</router-link>
    <router-link class="btn notice-quiet" to="/feedback">反馈与诊断</router-link>
  </PcWorkNotice>
  <aside v-else-if="offline || queued || !connectionState.cacheAvailable" class="connection-bar" aria-label="连接状态">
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
</style>
