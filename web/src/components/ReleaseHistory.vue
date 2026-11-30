<script setup lang="ts">
import {computed,ref} from 'vue';
import {version} from '../../package.json';
import {clientUpdates} from '@/clientUpdates';
import {isNativeClient} from '@/desktop';
import {visibleHistory} from '@/releaseNotes';
const props=defineProps<{compact?:boolean}>();
const installed=computed(()=>isNativeClient()?clientUpdates.info?.version??'':version);
const entries=computed(()=>visibleHistory(installed.value,isNativeClient()?clientUpdates.info:null));
const olderOpen=ref(false);
const older=computed(()=>props.compact?entries.value.slice(3):[]);
const displayRows=computed(()=>props.compact?[
  ...entries.value.slice(0,3).map(entry=>({key:entry.version,entry})),
  ...(older.value.length?[{key:'older',entry:null}]:[]),
  ...(olderOpen.value?older.value.map(entry=>({key:entry.version,entry})):[]),
]:entries.value.map(entry=>({key:entry.version,entry})));
function toggleOlder(){
  olderOpen.value=!olderOpen.value;
}
</script>
<template>
  <section id="release-history" class="release-history section" :class="{'compact-release-history':compact}" aria-label="版本说明与历史" :tabindex="compact?-1:undefined">
    <h2>版本说明与历史</h2>
    <p v-if="compact">随包提供，按本机安装版本展示。展开任意版本可查看说明。</p>
    <p v-else>{{isNativeClient()?'按本机安装版本／构建展示，不把服务器版本当作已安装。':'按当前已加载的网页界面版本展示，不代表后台已更新或网页壳已刷新。'}} 说明来自随包文本；缺少旧版本说明不会阻止安全更新。</p>
    <p v-if="!entries.length">{{compact?'当前安装版本暂无随包说明。':'本机版本暂没有随包说明，请核对安装版本；未知不等于更新成功。'}}</p>
    <template v-for="{key,entry} in displayRows" :key="key">
      <details v-if="entry" :open="entry.version===installed">
        <summary>{{entry.version}} · {{entry.date}}<template v-if="entry.channel"> · {{entry.channel}}</template><span v-if="compact&&entry.version===installed" class="release-current">当前安装</span></summary>
        <ul><li v-for="item in entry.highlights" :key="item">{{item}}</li></ul>
        <p v-for="item in entry.cautions" :key="item" class="helper-text">{{item}}</p>
      </details>
      <div v-else class="release-expand"><button class="btn" type="button" :aria-expanded="olderOpen" @click="toggleOlder">{{olderOpen?'收起更早版本':'查看更多版本'}}</button></div>
    </template>
  </section>
</template>
<style scoped>.release-history{padding:24px;scroll-margin-top:24px}.release-history>p{color:var(--muted);line-height:1.7}.release-history details{padding:18px 0;border-top:1px solid var(--line)}summary{font-weight:700;cursor:pointer}li{margin:10px 0;overflow-wrap:anywhere}@media(max-width:700px){.release-history{padding:18px}}</style>
<style scoped>
.compact-release-history{padding:16px;scroll-margin-top:84px}
.compact-release-history details{padding:10px 0}
.compact-release-history summary{overflow-wrap:anywhere}
.compact-release-history :is(summary,button):focus-visible{outline:2px solid var(--blue);outline-offset:3px}
.release-expand{padding:8px 0;border-top:1px solid var(--line)}
.compact-release-history li{margin:5px 0}
.compact-release-history .helper-text{margin-bottom:0}
.release-current{display:inline-block;margin-inline-start:9px;padding:2px 6px;border-radius:4px;background:var(--blue-soft);color:var(--blue);font-size:.75rem}
</style>
