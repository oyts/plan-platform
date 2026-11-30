<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue';
import {onBeforeRouteLeave} from 'vue-router';
import {apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {requiresConnection} from '@/connectionState';
import {readReflectionPreferences,reflectionTime,reflectionWeekdays,reminderPreferenceFields,saveReflectionPreferenceFields} from '@/reflectionPreferences';
import type {ReflectionPreferences} from '@/reflection';
import PlanTimeInput from './PlanTimeInput.vue';
import ScheduleSelect from './ScheduleSelect.vue';

const saved=ref<ReflectionPreferences|null>(null),draft=ref<ReflectionPreferences|null>(null);
const loading=ref(false),saving=ref(false),error=ref(''),notice=ref('');
const offline=computed(requiresConnection),busy=computed(()=>loading.value||saving.value);
const dirty=computed(()=>!!draft.value&&reminderPreferenceFields.some(key=>draft.value?.[key]!==saved.value?.[key]));
const owner=currentQueueOwner(),scope=serverScope();let mounted=false;
const current=()=>mounted&&owner===currentQueueOwner()&&scope===serverScope();
function accept(data:ReflectionPreferences){saved.value=data;draft.value={...data};}
async function read(replace=false){
  if(busy.value||!current()||replace&&dirty.value&&!confirm('重新读取会放弃本页尚未保存的复盘提醒修改。继续？'))return;
  loading.value=true;error.value='';notice.value='';
  try{const data=await readReflectionPreferences();if(current())accept(data);}
  catch(e){if(current())error.value=apiMessage(e);}
  finally{loading.value=false;}
}
async function save(){
  if(!saved.value||!draft.value||busy.value||offline.value||!dirty.value||!current())return;
  if(![draft.value.dailyTime,draft.value.weeklyTime].every(value=>reflectionTime.test(value))){error.value='请填写有效的 24 小时时间（如 22:30）。';return;}
  saving.value=true;error.value='';notice.value='';
  try{const data=await saveReflectionPreferenceFields(saved.value,{...draft.value},reminderPreferenceFields,current);if(current()){accept(data);notice.value='复盘提醒已保存，设备下次联网核对时读取。';}}
  catch(e){if(current())error.value=apiMessage(e);}
  finally{saving.value=false;}
}
onBeforeRouteLeave(()=>!current()||!saving.value&&(!dirty.value||confirm('复盘提醒还有未保存的修改。确定离开？')));
onMounted(()=>{mounted=true;void read();});onUnmounted(()=>{mounted=false;});
</script>

<template>
  <section id="reflection-reminders" class="pc-reminder-card reflection-reminder-rules" aria-labelledby="reflection-reminders-title">
    <header class="reflection-reminder-head"><h2 id="reflection-reminders-title">复盘提醒</h2><button class="btn" type="button" :disabled="busy" @click="read(true)">{{error&&!draft?'重试读取复盘提醒':'重新读取复盘提醒'}}</button></header>
    <p>日、周复盘与待办收尾分别设置。同一时刻合并成一次通知；无适用事项、已完成复盘或免打扰时不发。</p>
    <p v-if="loading" role="status">正在读取复盘提醒…</p>
    <p v-if="error" class="error-text" role="alert">{{error}}</p>
    <form v-if="draft" novalidate @submit.prevent="save">
      <fieldset :disabled="busy" class="reflection-reminder-fields">
        <div class="reflection-reminder-row">
          <label><input v-model="draft.dailyEnabled" type="checkbox"/> 日复盘定时提醒</label>
          <PlanTimeInput v-model="draft.dailyTime" label="日复盘时间（北京时间）" :disabled="busy"/>
        </div>
        <div class="reflection-reminder-row">
          <label><input v-model="draft.weeklyEnabled" type="checkbox"/> 周复盘定时提醒</label>
          <PlanTimeInput v-model="draft.weeklyTime" label="周复盘时间（北京时间）" :disabled="busy"/>
          <ScheduleSelect :model-value="String(draft.weekDay)" label="周复盘提醒日" :options="reflectionWeekdays" :disabled="busy" @update:model-value="draft.weekDay=Number($event)"/>
        </div>
      </fieldset>
      <footer class="reflection-reminder-head"><span v-if="notice" class="success-text" role="status">{{notice}}</span><span v-else-if="offline">离线时无法保存提醒。</span><button class="btn primary" type="submit" :disabled="busy||offline||!dirty">{{saving?'正在保存…':'保存复盘提醒'}}</button></footer>
    </form>
  </section>
</template>

<style scoped>
.reflection-reminder-rules{scroll-margin-top:90px}
.reflection-reminder-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.reflection-reminder-head h2{margin:0}
.reflection-reminder-head .primary{margin-inline-start:auto}
.reflection-reminder-fields{padding:0;margin:0 0 8px;border:0;min-width:0}
.reflection-reminder-row{display:grid;grid-template-columns:minmax(0,180px) minmax(0,250px) minmax(0,210px);gap:8px 12px;align-items:end;padding:8px 0;border-block-start:1px solid var(--line)}
.reflection-reminder-row:last-child{border-block-end:1px solid var(--line)}
.reflection-reminder-row>label{align-self:center}
@media(max-width:1050px){.reflection-reminder-row{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:640px){.reflection-reminder-row{grid-template-columns:minmax(0,1fr)}}
</style>
