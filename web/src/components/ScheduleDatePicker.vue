<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import { localDate, shiftDate } from '@/todos';
import { scheduleWeek, validScheduleDate } from '@/scheduleWindow';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
import { uiPreferences } from '@/uiPreferences';

const props=withDefaults(defineProps<{modelValue:string; min?:string; max?:string; label?:string; required?:boolean; disabled?:boolean; describedBy?:string; invalid?:boolean; today?:string; touch?:boolean; workspaceTheme?:boolean}>(),{label:'补做日期'});
const emit=defineEmits<{'update:modelValue':[date:string]}>();
const inheritedTheme=useStarboundFields();
const starPicker=computed(()=>inheritedTheme.value||((props.touch||props.workspaceTheme)&&uiPreferences.theme==='stars'));
const id=useId(), calendar=ref<HTMLDialogElement>(), trigger=ref<HTMLButtonElement>();
const today=()=>props.today||localDate();
const active=ref(today()), isOpen=ref(false);
const month=computed(()=>active.value.slice(0,7));
const weekDays=['一','二','三','四','五','六','日'];
const weeks=computed(()=>{
  const first=scheduleWeek(month.value+'-01').from;
  return Array.from({length:6},(_,i)=>Array.from({length:7},(_,j)=>shiftDate(first,i*7+j)));
});
const title=computed(()=>`${month.value.slice(0,4)} 年 ${Number(month.value.slice(5))} 月`);
const minMonth=computed(()=>props.min?.slice(0,7) ?? '0001-01');
const maxMonth=computed(()=>props.max?.slice(0,7) ?? '9999-12');
const inRange=(date:string)=>validScheduleDate(date)&&(!props.min||date>=props.min)&&(!props.max||date<=props.max);
const clamp=(date:string)=>props.min&&date<props.min?props.min:props.max&&date>props.max?props.max:date;
const guidance=computed(()=>props.label==='补做日期'&&props.min?`不能早于原计划日期 ${props.min}。`:props.min&&props.max?`可选范围：${props.min} 至 ${props.max}。`:props.min?`不能早于 ${props.min}。`:props.max?`不能晚于 ${props.max}。`:'');
const titleOf=(date:string)=>date.replace(/^(\d{4})-(\d\d)-(\d\d)$/,'$1 年 $2 月 $3 日');
function activate(next:string) {
  if(!validScheduleDate(next))return;
  active.value=clamp(next);
  void nextTick(()=>calendar.value?.querySelector<HTMLButtonElement>(`[data-day="${active.value}"]`)?.focus({preventScroll:true}));
}
function open(){
  if(props.disabled)return;
  const chosen=validScheduleDate(props.modelValue)?props.modelValue:today();
  isOpen.value=true;
  calendar.value?.showModal();
  activate(chosen);
}
function close(){
  calendar.value?.close();
  isOpen.value=false;
  trigger.value?.focus({preventScroll:true});
}
function pick(date:string){
  if(date?!inRange(date):props.required)return;
  emit('update:modelValue',date); close();
}
function moveMonths(offset:number, focus=true) {
  const date=new Date(month.value+'-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+offset);
  const nextMonth=date.toISOString().slice(0,7);
  if(nextMonth<minMonth.value || nextMonth>maxMonth.value || date.getUTCFullYear()>9999 || date.getUTCFullYear()<1)return;
  date.setUTCMonth(date.getUTCMonth()+1,0);
  const day=String(Math.min(Number(active.value.slice(8)),date.getUTCDate())).padStart(2,'0');
  const next=nextMonth+'-'+day;
  if(focus)activate(next);
  else active.value=clamp(next);
}
function gridKey(event:KeyboardEvent){
  let next:string|undefined;
  switch(event.key){
    case 'ArrowLeft':next=shiftDate(active.value,-1);break;
    case 'ArrowRight':next=shiftDate(active.value,1);break;
    case 'ArrowUp':next=shiftDate(active.value,-7);break;
    case 'ArrowDown':next=shiftDate(active.value,7);break;
    case 'Home':next=scheduleWeek(active.value).from;break;
    case 'End':next=scheduleWeek(active.value).to;break;
    case 'PageUp':event.preventDefault();moveMonths(event.shiftKey?-12:-1);return;
    case 'PageDown':event.preventDefault();moveMonths(event.shiftKey?12:1);return;
    default:return;
  }
  event.preventDefault();activate(next);
}
</script>

<template>
  <div class="schedule-date-control" :class="{ 'schedule-date-control--star':starPicker }">
    <span :id="`${id}-label`" class="calendar-label">{{ label }}</span>
    <button ref="trigger" type="button" class="calendar-trigger" :aria-labelledby="`${id}-label ${id}-value`" aria-haspopup="dialog"
      :aria-expanded="isOpen" :aria-controls="`${id}-calendar`" :aria-describedby="describedBy" :aria-invalid="invalid" :disabled="disabled" @click="open" @keydown.down.prevent="open">
      <span :id="`${id}-value`">{{ modelValue || '请选择日期' }}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 10h16m-11 4h.01m4 0h.01m-4 3h.01"/></svg>
    </button>
    <dialog :id="`${id}-calendar`" ref="calendar" class="schedule-calendar" :class="{ 'schedule-calendar--star':starPicker, 'schedule-calendar--touch':touch }" :aria-labelledby="`${id}-heading`" @cancel.prevent="close" @click.self="close">
      <section>
        <header>
          <h2 :id="`${id}-heading`">选择{{ label }}</h2>
          <p v-if="guidance">{{ guidance }}</p>
        </header>
        <div class="picker-month">
          <button type="button" class="btn arrow" aria-label="上个月" :disabled="month<=minMonth" @click="moveMonths(-1,false)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10 4-4 4 4 4"/></svg></button>
          <strong :id="`${id}-month`" aria-live="polite"><svg v-if="starPicker" class="star-date-mark" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M16 84C25 40 52 15 86 12 81 47 58 75 16 84Z"/><path d="M16 84 72 27M39 60l-1-17M51 48l-1-15M43 57l16 1M56 44l15 1"/></svg>{{ title }}</strong>
          <button type="button" class="btn arrow" aria-label="下个月" :disabled="month>=maxMonth" @click="moveMonths(1,false)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg></button>
        </div>
        <table role="grid" :aria-labelledby="`${id}-month`" @keydown="gridKey">
          <thead><tr><th v-for="day in weekDays" :key="day" scope="col" :abbr="'星期'+day">{{ day }}</th></tr></thead>
          <tbody><tr v-for="week in weeks" :key="week[0]">
            <td v-for="date in week" :key="date" :aria-selected="date===modelValue">
              <button type="button" class="calendar-day" :class="{ outside:!date.startsWith(month), chosen:date===modelValue }" :data-day="date"
                :aria-label="titleOf(date)" :aria-current="date===today()?'date':undefined" :tabindex="date===active?0:-1"
                :disabled="!inRange(date)" @click="pick(date)">{{ Number(date.slice(8)) }}</button>
            </td>
          </tr></tbody>
        </table>
        <footer><button v-if="!required" type="button" class="btn" :disabled="!modelValue" @click="pick('')">清除选择</button><button type="button" class="btn" :disabled="!inRange(today())" @click="pick(today())">今天</button><button type="button" class="btn" @click="close">取消</button></footer>
      </section>
    </dialog>
  </div>
</template>

<style scoped>
.calendar-label { display:block; margin-bottom:6px; color:var(--muted); font-size:.8rem; font-weight:650; }
.calendar-trigger { display:flex; justify-content:space-between; gap:8px; align-items:center; width:100%; min-height:42px; padding:8px 11px; border:1px solid var(--line-strong); border-radius:7px; background:#fff; color:var(--ink); font-weight:600; font-variant-numeric:tabular-nums; text-align:left; cursor:pointer; }
.calendar-trigger>span { white-space:nowrap; }
@media(max-width:430px) {
  .calendar-trigger { gap:4px; padding-inline:7px; font-size:.82rem; }
  .calendar-trigger svg { flex:0 0 16px; width:16px; height:16px; }
}
.calendar-trigger:focus-visible,.calendar-day:focus-visible { outline:2px solid #002fa7; outline-offset:2px; }
svg { width:16px; fill:none; stroke:#002fa7; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.schedule-calendar { width:min(calc(100vw - 32px),345px); max-height:calc(100dvh - 32px); padding:0; color:var(--ink); border:1px solid var(--line-strong); border-radius:10px; background:#fff; }
.schedule-calendar::backdrop { background:#15203836; }
.schedule-calendar section { padding:16px; }
.schedule-calendar header h2 { margin:0 0 6px; font-size:1.05rem; }
.schedule-calendar header p { margin:0 0 12px; color:var(--muted); font-size:.78rem; }
.picker-month { display:flex; align-items:center; justify-content:space-between; margin-bottom:7px; }
.picker-month .arrow { display:grid; place-items:center; min-width:34px; min-height:34px; padding:5px; }
.schedule-calendar table { width:100%; table-layout:fixed; border-collapse:collapse; text-align:center; font-variant-numeric:tabular-nums; }
.schedule-calendar th { color:var(--muted); font-size:.78rem; font-weight:600; padding:5px 0; }
.schedule-calendar td { padding:2px; }
.calendar-day { display:grid; place-items:center; width:100%; min-height:33px; padding:0; border:1px solid transparent; border-radius:5px; background:#fff; color:var(--ink); cursor:pointer; }
.calendar-day:not(:disabled):hover { background:#edf2fc; }
.calendar-day[aria-current=date] { border-color:#a7bae2; }
.calendar-day.chosen,.calendar-day.chosen:not(:disabled):hover { background:#002fa7; color:white; font-weight:700; }
.calendar-day.outside:not(.chosen) { color:var(--muted); }
.calendar-day:disabled { opacity:.43; cursor:not-allowed; }
.schedule-calendar footer { margin-top:12px; display:flex; flex-wrap:wrap; justify-content:space-between; gap:4px; }

.schedule-date-control--star .calendar-trigger { border-color:#b7a8c9; border-radius:8px; }
.schedule-date-control--star .calendar-trigger svg { stroke:#65409a; }
.schedule-calendar--star { width:min(calc(100vw - 32px),360px); color:#251d38; border-color:#cbb9dc; border-radius:16px; box-shadow:0 18px 60px #21103555; }
.schedule-calendar--star::backdrop { background:#1a123f70; }
.schedule-calendar--star section { padding:0 16px 16px; }
.schedule-calendar--star header { position:relative; isolation:isolate; overflow:hidden; margin:0 -16px 14px; padding:14px 16px; color:#fff; background:linear-gradient(120deg,#342149,#1d3260); }
.schedule-calendar--star header::after { content:""; position:absolute; z-index:-1; inset:2px -14px auto auto; width:128px; height:54px; pointer-events:none; border-block:2px solid; border-top-color:#ea819b; border-bottom-color:#80a5f1; border-radius:50%; transform:rotate(-12deg); opacity:.6; }
.schedule-calendar--star header h2 { display:block; margin:0; color:inherit; }
.schedule-calendar--star header p { margin:4px 0 0; color:#f1eafb; overflow-wrap:anywhere; }
.schedule-calendar--star .picker-month { gap:8px; }
.schedule-calendar--star .picker-month strong { display:flex; align-items:center; gap:7px; text-align:center; }
.schedule-calendar--star .star-date-mark { width:19px; height:19px; flex:none; stroke:#3d639f; stroke-width:5; }
.schedule-calendar--star .picker-month .arrow { width:38px; height:38px; flex:none; color:#4f287c; border:1px solid #cdbbdb; border-radius:50%; background:#f4effb; }
.schedule-calendar--star .picker-month .arrow svg { stroke:currentColor; }
.schedule-calendar--star .picker-month .arrow:not(:disabled):hover,.schedule-calendar--star footer .btn:not(:disabled):hover { background:#eee5fa; }
.schedule-calendar--star .calendar-day { position:relative; min-height:37px; color:#251d38; border-radius:8px; }
.schedule-calendar--star .calendar-day:not(:disabled):hover { background:#f0e9fa; }
.schedule-calendar--star .calendar-day.outside:not(.chosen) { color:#6d6277; text-decoration:underline dotted; text-underline-offset:3px; }
.schedule-calendar--star .calendar-day[aria-current=date] { border-color:#af4651; box-shadow:inset 0 0 0 1px #af4651; color:#862e39; font-weight:700; }
.schedule-calendar--star .calendar-day[aria-current=date]::after { content:""; position:absolute; bottom:3px; left:calc(50% - 2px); width:4px; height:4px; border-radius:50%; background:#af4651; }
.schedule-calendar--star .calendar-day.chosen,.schedule-calendar--star .calendar-day.chosen:not(:disabled):hover { color:#fff; background:#63409a; }
.schedule-calendar--star .calendar-day.chosen[aria-current=date]::after { background:#fff; }
.schedule-calendar--star .calendar-day:disabled { opacity:.65; text-decoration:line-through; }
.schedule-date-control--star .calendar-trigger:focus-visible,.schedule-calendar--star button:focus-visible { z-index:1; outline:2px solid #2557bd; outline-offset:1px; }
.schedule-calendar--star footer { padding-top:10px; border-top:1px solid #ece4f0; }
.schedule-calendar--star footer .btn { min-height:36px; padding:6px 9px; color:#332344; border:1px solid #cdbbdb; border-radius:8px; background:#fff; }
.schedule-calendar--touch { width:min(calc(100vw - 16px - env(safe-area-inset-left) - env(safe-area-inset-right)),360px); max-height:calc(100dvh - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); overflow:auto; }
.schedule-calendar--touch section { padding-inline:8px; }
.schedule-calendar--touch.schedule-calendar--star header { margin-inline:-8px; }
.schedule-calendar--touch td { padding:1px; }
.schedule-calendar--touch :is(.picker-month .arrow,.calendar-day,footer .btn) { min-height:44px; }
.schedule-calendar--touch .picker-month .arrow { min-width:44px; }
</style>
