<script setup lang="ts">
import {computed,onUnmounted,reactive,ref,watch} from 'vue';
import {api,apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {requiresConnection} from '@/connectionState';
import {replaceConflict,type OfflineOperation} from '@/offlineQueue';
import {comparisonRows,parseEditedValue,readableValue,type EditableSnapshot} from '@/syncComparison';
import {clockMinute,displayClockTime} from '@/clockTime';
import AppSheet from './AppSheet.vue';
import ScheduleSelect from './ScheduleSelect.vue';
import PlanGrowText from './PlanGrowText.vue';
import PlanTimeInput from './PlanTimeInput.vue';
import ThemeStatusIcon from '@/ui-foundation/ThemeStatusIcon.vue';
const props=defineProps<{operation:OfflineOperation|null;compact?:boolean;destination?:string;discarding?:boolean;fitWebViewport?:boolean;starSurface?:boolean}>();const emit=defineEmits<{close:[];replaced:[];discard:[OfflineOperation]}>();
const cloud=ref<EditableSnapshot|null>(null),error=ref(''),busy=ref(false),confirmed=ref(false);const choices=reactive<Record<string,string>>({}),edited=reactive<Record<string,string>>({});
const reading=ref(false),readError=ref('');
const clockField=(key:string)=>key==='startTime'||key==='endTime';
const displayValue=(key:string,value:unknown)=>readableValue(clockField(key)&&typeof value==='string'?displayClockTime(value):value);
const options=[{value:'',label:'请主动选择'},{value:'CLOUD',label:'保留云端'},{value:'LOCAL',label:'采用本机'},{value:'EDIT',label:'手动填写'}];
let serial=0;onUnmounted(()=>{serial++;});const rows=computed(()=>props.operation&&cloud.value?comparisonRows(props.operation.url,props.operation.data,cloud.value,props.operation.base):[]);
async function read(operation=props.operation){const n=++serial;cloud.value=null;readError.value='';error.value='';confirmed.value=false;Object.keys(choices).forEach(key=>delete choices[key]);Object.keys(edited).forEach(key=>delete edited[key]);reading.value=false;if(!operation)return;
  reading.value=true;try{if(requiresConnection())throw new Error('请先恢复连接，再读取此冲突的最新云端内容。');const result=(await api.get<EditableSnapshot>('/sync/record',{params:{path:operation.url}})).data;if(n!==serial)return;
    // Reading a conflict never submits it, including tombstones and online-only payloads.
    comparisonRows(operation.url,operation.data,result,operation.base);cloud.value=result;
    for(const item of rows.value){choices[item.key]='';edited[item.key]=clockField(item.key)?displayClockTime(typeof item.local==='string'?item.local:null):typeof item.local==='object'?JSON.stringify(item.local):String(item.local??'');}
  }catch(e){if(n===serial)readError.value=apiMessage(e);}finally{if(n===serial)reading.value=false;}
}
watch(()=>props.operation,operation=>{void read(operation);},{immediate:true});
const allowed=computed(()=>!!props.operation&&!!cloud.value&&['PUT','PATCH'].includes(props.operation.method)&&!((props.operation.data as Record<string,unknown>|undefined)?.deleted)&&!cloud.value.fields.deleted);
const allChosen=computed(()=>rows.value.length>0&&rows.value.every(item=>['LOCAL','CLOUD','EDIT'].includes(choices[item.key])));
function chooseAll(choice:string){rows.value.forEach(item=>{choices[item.key]=choice;});confirmed.value=false;}
async function submit(){const operation=props.operation,snapshot=cloud.value,owner=currentQueueOwner(),scope=serverScope();if(!operation||!snapshot||!allowed.value||!allChosen.value||!confirmed.value||busy.value||props.discarding)return;
  busy.value=true;error.value='';try{if(!owner||owner!==operation.ownerId||requiresConnection())throw new Error('请先恢复当前账号连接，不会变更其他账号的队列。');
    const data:Record<string,unknown>={version:snapshot.version};
    for(const item of rows.value){
      const choice=choices[item.key];
      if(clockField(item.key)&&choice!=='CLOUD'){
        const input=choice==='EDIT'?edited[item.key]:item.local;
        const minute=displayClockTime(typeof input==='string'?input:null);
        if(minute&&!clockMinute.test(minute))throw new Error(`${item.label}请填写 24 小时时间，例如 09:17。`);
        data[item.key]=minute||null;
      }else data[item.key]=choice==='EDIT'?parseEditedValue(edited[item.key],item.cloud):choice==='LOCAL'?item.local:item.cloud;
    }
    if(owner!==currentQueueOwner()||scope!==serverScope())throw new Error('账号或服务器已变化，原操作仍保留。');
    await replaceConflict(operation,data,snapshot);emit('replaced');emit('close');
  }catch(e){error.value=apiMessage(e);}finally{busy.value=false;}
}
</script>
<template><AppSheet :open="!!operation" title="比较并重新提交" title-id="conflict-comparison-title" :busy="busy||reading||discarding" :fit-web-viewport="fitWebViewport" @close="emit('close')"><section class="conflict-comparison" :class="{'pc-conflict--star':starSurface}" :inert="discarding">
  <p><ThemeStatusIcon name="conflict"/>仅比较你选择的这一条操作。不会扫描其他计划，也不会自动合并或发送修改。</p><div v-if="readError"><p class="error-text" role="alert">{{compact?'读取云端失败：':''}}{{readError}}</p><button v-if="compact" class="btn" type="button" :disabled="requiresConnection()" @click="read()">重新读取云端</button></div><p v-if="error" class="error-text" role="alert">{{compact?'未生成本机操作：':''}}{{error}}</p><p v-if="reading||busy" role="status">{{compact&&busy?'正在生成本机操作…':'正在读取最新内容…'}}</p>
  <template v-if="cloud"><p>{{operation?.base?'下方包含编辑时的共同基础、本机修改及最新云端版本。':'旧操作没有可靠共同基础，只能展示本机与云端两方内容；不推测哪一方先改。'}}</p><p>最新云端版本：{{cloud.version}}。选择后会生成新的本机操作，还需回到同步中心提交；若云端再次变化，仍会返回冲突。</p>
    <div v-if="allowed" class="button-row"><button class="btn" :disabled="busy" @click="chooseAll('CLOUD')">全部保留云端</button><button class="btn" :disabled="busy" @click="chooseAll('LOCAL')">全部采用本机</button></div>
    <article v-for="item in rows" :key="item.key" class="comparison-field"><h3>{{item.label}}</h3><div class="comparison-values"><section v-if="operation?.base"><h4>共同基础</h4><p>{{displayValue(item.key,item.base)}}</p></section><section><h4>本机修改</h4><p>{{displayValue(item.key,item.local)}}</p></section><section><h4>最新云端</h4><p>{{displayValue(item.key,item.cloud)}}</p></section></div>
      <template v-if="allowed"><ScheduleSelect v-if="compact" v-model="choices[item.key]" :label="item.label+'处理方式'" :options="options" :disabled="busy" @update:model-value="confirmed=false"/><label v-else>此字段如何处理<select v-model="choices[item.key]" :aria-label="item.label+'处理方式'" :disabled="busy" @change="confirmed=false"><option value="">请主动选择</option><option value="CLOUD">保留云端</option><option value="LOCAL">采用本机</option><option value="EDIT">手动填写</option></select></label><PlanTimeInput v-if="clockField(item.key)&&choices[item.key]==='EDIT'" v-model="edited[item.key]" :label="'手动填写'+item.label" :disabled="busy" @update:model-value="confirmed=false"/><PlanGrowText v-else-if="compact&&choices[item.key]==='EDIT'" v-model="edited[item.key]" :label="'手动填写'+item.label" :disabled="busy" :maxlength="5000" @update:model-value="confirmed=false"/><label v-else-if="choices[item.key]==='EDIT'">手动填写{{item.label}}<textarea v-model="edited[item.key]" :disabled="busy" maxlength="5000" rows="3" @input="confirmed=false"/></label><p v-if="choices[item.key]==='EDIT'&&Array.isArray(item.cloud)" class="helper-text">列表使用 JSON 数组，如 ["练习一项"] 或 [7]。</p></template>
    </article>
    <template v-if="allowed"><label class="check"><input v-model="confirmed" type="checkbox" :disabled="busy||!allChosen"/>我已核对每个字段，同意用最新版本生成新的本机操作；原修改保留在追溯记录中。</label><button class="btn primary" :disabled="busy||!allChosen||!confirmed||requiresConnection()" @click="submit">确认生成新的本机操作</button></template><p v-else>删除、回收站和在线专用操作仅供对照。请先在原页面联网处理，原冲突仍保留，不会自动删除。</p>
  </template><div v-if="compact&&operation&&!reading" class="button-row pc-conflict-other"><router-link v-if="destination" class="btn" :to="destination" @click="emit('close')">查看最新数据</router-link><button type="button" class="btn danger" :disabled="busy||discarding" @click="emit('discard',operation)">放弃本地操作</button></div></section></AppSheet></template>
<style scoped>
.pc-conflict-other{justify-content:space-between;flex-wrap:wrap}.pc-conflict-other>a{display:inline-flex;align-items:center;text-decoration:none}
.conflict-comparison{display:grid;gap:20px;min-width:0}.comparison-field{border-top:1px solid var(--line);padding-top:20px;display:grid;gap:16px}.comparison-values{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}.comparison-values section{background:var(--canvas);padding:12px;min-width:0}.comparison-values h4{color:var(--blue);margin:0 0 10px}.comparison-values p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}.conflict-comparison label{display:grid;gap:8px}.conflict-comparison .check{display:flex;align-items:start;gap:10px}.check input{width:20px;height:20px;min-height:20px;flex:0 0 20px;accent-color:var(--blue)}.conflict-comparison textarea{min-width:0;width:100%}@media(max-width:600px){.comparison-values{grid-template-columns:minmax(0,1fr)}}
.pc-conflict--star{
  --sync-star-band:#f5edf8;--sync-star-border:#d6c6e4;--sync-star-ink:#513280;--sync-star-accent:#533487;
}
.pc-conflict--star .comparison-field{border-color:var(--sync-star-border)}
.pc-conflict--star .comparison-values section{background:var(--sync-star-band);border:1px solid var(--sync-star-border);border-radius:8px}
.pc-conflict--star .comparison-values h4{color:var(--sync-star-ink)}
.pc-conflict--star .btn:not(.primary,.danger):not(:disabled){color:var(--sync-star-ink);border-color:var(--sync-star-border)}
.pc-conflict--star .btn:not(.primary,.danger):hover:not(:disabled){background:var(--sync-star-band);border-color:var(--sync-star-ink)}
.pc-conflict--star .btn.primary:not(:disabled){background:var(--sync-star-accent);border-color:var(--sync-star-accent);color:#fff}
.pc-conflict--star .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-conflict--star .btn:focus-visible{outline:2px solid #2557bd;outline-offset:2px}
</style>
