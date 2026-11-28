<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watch} from 'vue';
import {api,apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {requiresConnection} from '@/connectionState';
import {backupRecordLabels,type RestoreReport} from '@/personalData';
import type {PageResponse} from '@/types';

const owner=currentQueueOwner(),scope=serverScope();
const state=ref<'loading'|'ready'|'error'>('loading'),error=ref('');
const history=ref<PageResponse<RestoreReport>>();
const latest=computed(()=>history.value?.content[0]);
const counts=computed(()=>{
 const count=latest.value?.counts;
 const first=['plans','mainlines','todos'];
 return [...first,...Object.keys(backupRecordLabels).filter(key=>!first.includes(key))]
  .filter(key=>Number.isSafeInteger(count?.[key])&&count![key]>0)
  .slice(0,3).map(key=>({label:backupRecordLabels[key],count:count![key]}));
});
const date=new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short'});
let alive=true,request=0;
const inContext=(number:number)=>alive&&number===request&&owner===currentQueueOwner()&&scope===serverScope();
async function load(){
 if(requiresConnection()||!owner)return;
 const number=++request;state.value='loading';error.value='';
 try{
   const {data}=await api.get<PageResponse<RestoreReport>>('/data/restores',{params:{page:0}});
   if(!inContext(number))return;
   if(!data||!Array.isArray(data.content)||!Number.isSafeInteger(data.totalElements)||data.totalElements<0||
     (data.totalElements>0&&(!data.content[0]?.createdAt||!Number.isFinite(Date.parse(data.content[0].createdAt))))){
      throw new Error('返回的恢复记录无法读取。');
   }
   history.value=data;state.value='ready';
 }catch(reason){if(inContext(number)){error.value=apiMessage(reason);state.value='error';}}
}
onMounted(()=>void load());
watch(()=>requiresConnection(),offline=>{if(!offline)void load();});
onUnmounted(()=>{alive=false;});
</script>

<template>
 <section class="pc-backup-overview" aria-labelledby="pc-data-title">
   <header><h2 id="pc-data-title">备份与回收</h2><p>导出已同步的个人数据；恢复会建立新副本，不覆盖当前记录。</p></header>
   <div class="backup-tools">
     <section aria-label="最近恢复记录">
       <h3>最近恢复</h3>
       <p v-if="requiresConnection()" role="status">联网后可读取恢复记录。</p>
       <p v-else-if="state==='loading'" role="status">正在读取恢复记录…</p>
       <div v-else-if="state==='error'"><p class="error-text" role="alert">{{error}}</p><button class="btn" type="button" @click="load">重新读取恢复记录</button></div>
       <p v-else-if="!latest">还没有备份恢复记录。</p>
       <template v-else>
         <p><time :datetime="latest.createdAt">{{date.format(new Date(latest.createdAt))}}</time> · 共 {{history?.totalElements}} 批</p>
         <ul v-if="counts.length" class="restore-counts" aria-label="最近恢复的数据"><li v-for="item in counts" :key="item.label">{{item.label}} <strong>{{item.count}}</strong></li></ul>
       </template>
       <router-link to="/exports" class="btn primary">备份与恢复</router-link>
     </section>
     <section aria-labelledby="pc-recycle-title">
       <h3 id="pc-recycle-title">路线与待办回收站</h3>
       <p>在编排工具的「长路线查询」或「待办历史」中选择回收站。</p>
       <router-link to="/organize" class="btn">打开编排工具</router-link>
     </section>
   </div>
 </section>
</template>

<style scoped>
.pc-backup-overview{min-width:0;padding:14px 16px;background:var(--paper);border:1px solid var(--line);border-radius:12px}
.pc-backup-overview h2,.pc-backup-overview h3{margin:0;color:var(--ink)}
.pc-backup-overview h2{font-size:1.125rem}.pc-backup-overview h3{font-size:1rem}
.pc-backup-overview p{margin:5px 0;color:var(--muted);overflow-wrap:anywhere}
.pc-backup-overview p.error-text{color:var(--danger)}
.backup-tools{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:12px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line)}
.backup-tools>section{min-width:0}
.backup-tools>section+section{border-inline-start:1px solid var(--line);padding-inline-start:12px}
.backup-tools .btn{display:inline-flex;align-items:center;justify-content:center;margin-top:7px;text-decoration:none;text-align:center}
.backup-tools button.btn{margin-right:6px}
.restore-counts{display:flex;flex-wrap:wrap;gap:5px 10px;list-style:none;margin:5px 0;padding:0;color:var(--muted);font-size:.875rem}
.restore-counts strong{color:var(--ink)}
@media(max-width:760px){
 .backup-tools{grid-template-columns:minmax(0,1fr)}
 .backup-tools>section+section{border-inline-start:0;border-top:1px solid var(--line);padding:12px 0 0}
}
</style>
