<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { clockMinute, clockMinutePattern, displayClockTime } from '@/clockTime';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
import CycleTimeWheel from './CycleTimeWheel.vue';
const props=defineProps<{label:string;disabled?:boolean;required?:boolean}>();
const value=defineModel<string>({required:true});
const text=computed({get:()=>displayClockTime(value.value),set:input=>{value.value=displayClockTime(input);}});
const starPicker=useStarboundFields();
const id=useId(),picker=ref<HTMLDialogElement>(),trigger=ref<HTMLButtonElement>();
const hour=ref(9),minute=ref(0),expanded=ref(false);
const hours=ref<InstanceType<typeof CycleTimeWheel>>(),minutes=ref<InstanceType<typeof CycleTimeWheel>>();
const format=(number:number)=>String(number).padStart(2,'0');
const shortcuts=['07:00','09:00','12:00','18:00'];
function open(){
  if(props.disabled)return;
  [hour.value,minute.value]=(clockMinute.test(text.value)?text.value:'09:00').split(':').map(Number);
  picker.value?.showModal();expanded.value=!!picker.value?.open;
  void nextTick(()=>{if(expanded.value)hours.value?.focus();});
}
function close(){picker.value?.close();}
function closed(){expanded.value=false;trigger.value?.focus({preventScroll:true});}
function apply(){
  if(props.disabled)return;
  value.value=`${format(hours.value?.readCentered()??hour.value)}:${format(minutes.value?.readCentered()??minute.value)}`;
  close();
}
function clear(){if(!props.required&&!props.disabled){value.value='';close();}}
function choose(time:string){
  hours.value?.jumpTo(Number(time.slice(0,2)));minutes.value?.jumpTo(Number(time.slice(3,5)));
}
watch(()=>props.disabled,disabled=>{if(disabled)close();});
function onBackdrop(e:MouseEvent){
  const d=picker.value;if(!d||e.target!==d)return;
  const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>=b.right||e.clientY<b.top||e.clientY>=b.bottom)close();
}
</script>
<template>
  <div class="plan-time">
    <label :for="id">{{ label }}</label>
    <div class="time-entry">
      <input :id="id" v-model.trim="text" :disabled="disabled" :required="required" placeholder="HH:mm" maxlength="5" :pattern="clockMinutePattern" :title="`${label}请使用 24 小时格式，例如 09:17`" autocomplete="off"/>
      <button ref="trigger" type="button" :disabled="disabled" :aria-expanded="expanded" :aria-controls="`${id}-picker`" aria-haspopup="dialog" :aria-label="`选择${label}`" @click="open"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg></button>
    </div>
    <dialog :id="`${id}-picker`" ref="picker" class="time-picker" :class="{'time-picker--star':starPicker}" :aria-labelledby="`${id}-title`" @cancel.stop.prevent="close" @close="closed" @click="onBackdrop">
      <div class="time-head" :class="{'star-time-head':starPicker}">
        <h3 :id="`${id}-title`">{{ label }}</h3>
        <p class="time-preview">{{ format(hour) }}:{{ format(minute) }}</p>
      </div>
      <div v-if="expanded" class="time-digits">
        <div class="time-column">
          <strong :id="`${id}-hour-label`"><svg v-if="starPicker" class="star-time-mark star-time-mark--hour" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M50 88C18 70 13 38 50 12c37 26 32 58 0 76ZM50 76V30M50 66L35 49M50 59l13-15"/></svg>小时</strong>
          <CycleTimeWheel ref="hours" v-model="hour" :count="24" :labelled-by="`${id}-hour-label`"/>
        </div>
        <div class="time-column">
          <strong :id="`${id}-minute-label`"><svg v-if="starPicker" class="star-time-mark star-time-mark--minute" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M16 84C25 40 52 15 86 12 81 47 58 75 16 84ZM16 84 72 27M39 60l-1-17M51 48l-1-15M43 57l16 1M56 44l15 1"/></svg>分钟</strong>
          <CycleTimeWheel ref="minutes" v-model="minute" :count="60" :labelled-by="`${id}-minute-label`"/>
        </div>
      </div>
      <div class="time-shortcuts" role="group" aria-label="常用时刻"><button v-for="time in shortcuts" :key="time" type="button" class="btn" :aria-pressed="`${format(hour)}:${format(minute)}`===time" @click="choose(time)">{{ time }}</button></div>
      <div class="time-actions"><button v-if="!required&&value" type="button" class="btn" @click="clear">清空</button><button type="button" class="btn" @click="close">取消</button><button type="button" class="btn primary" @click="apply">应用时间</button></div>
    </dialog>
  </div>
</template>
<style scoped>
.plan-time{display:grid;gap:6px;min-width:0}.plan-time label{margin:0}
.time-entry{display:grid;grid-template-columns:minmax(0,1fr) 42px;align-items:stretch;border:1px solid var(--line-strong);border-radius:7px;background:var(--paper,#fff)}
.time-entry:focus-within{outline:2px solid var(--blue);outline-offset:2px}
.time-entry input{width:100%;min-width:0;min-height:40px;border:0;box-shadow:none;outline:none;background:transparent;font-variant-numeric:tabular-nums}
.time-entry button{display:grid;place-items:center;border:0;border-inline-start:1px solid var(--line);border-radius:0 6px 6px 0;color:var(--blue);background:transparent;cursor:pointer}
.time-entry button:hover:not(:disabled),.time-shortcuts .btn[aria-pressed=true]{background:var(--blue-soft);color:var(--blue)}
.time-entry button:focus-visible{outline:2px solid var(--blue);outline-offset:-3px}
.time-entry button:disabled{opacity:.55;cursor:default}.time-entry svg{width:20px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round}
.time-picker{width:min(340px,calc(100% - 24px));max-height:calc(100dvh - 20px);overflow:auto;overscroll-behavior:contain;padding:16px;border:1px solid var(--line);border-radius:10px;color:var(--ink);background:var(--paper,#fff)}
.time-picker::backdrop{background:rgb(14 28 48 / .28)}.time-picker h3{margin:0 0 12px}
.time-preview{margin:0 0 9px;color:var(--blue);font-size:1.3rem;font-weight:700;font-variant-numeric:tabular-nums}
.time-digits{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.time-column strong{display:block;margin:0 0 5px;font-size:.85rem}
.time-shortcuts,.time-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.time-shortcuts .btn{flex:1;min-width:0;min-height:34px;padding:4px 6px;font-variant-numeric:tabular-nums}
.time-actions{justify-content:flex-end;padding-top:12px;border-top:1px solid var(--line)}
.time-actions .btn{min-height:44px}
.time-picker--star{width:min(360px,calc(100% - 32px));border-color:#cbb9dc;border-radius:14px;box-shadow:0 18px 60px #21103540}
.time-picker--star::backdrop{background:#1a123f70}
.star-time-head{position:relative;isolation:isolate;overflow:hidden;margin:-16px -16px 16px;padding:14px 16px;background:linear-gradient(120deg,#342149,#1d3260);color:#fff}
.star-time-head::after{position:absolute;z-index:-1;inset:14px -10px auto auto;width:122px;height:52px;border-block:1.5px solid;border-top-color:#ea819b;border-bottom-color:#80a5f1;border-radius:50%;transform:rotate(-14deg);opacity:.65;pointer-events:none;content:''}
.time-picker .star-time-head h3{margin:0;overflow-wrap:anywhere}
.star-time-head .time-preview{margin:4px 0 0;color:inherit;font-size:1.875rem;letter-spacing:.05em}
.time-picker--star .time-column strong{display:flex;align-items:center;gap:6px}
.star-time-mark{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:6;stroke-linecap:round;stroke-linejoin:round}
.star-time-mark--hour{color:#a94365}.star-time-mark--minute{color:#385d9d}
.time-picker--star .time-column:first-child{--wheel-band:#fae9eb;--wheel-band-line:#c24f76}
.time-picker--star .time-column:last-child{--wheel-band:#e7effd;--wheel-band-line:#4469b5}
@media (max-width:700px){.time-entry button,.time-shortcuts .btn,.time-actions .btn{min-height:44px}}
@media (max-height:500px){
  .time-picker{padding:12px}
  .time-picker h3{margin-bottom:4px}
  .star-time-head{margin:-12px -12px 6px;padding:7px 12px}
  .star-time-head .time-preview{font-size:1.4rem;margin-top:2px}
  .time-shortcuts,.time-actions{margin-top:6px}
  .time-actions{padding-top:6px}
}
@media (max-height:340px){
  .time-head{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;margin-bottom:8px}
  .time-picker .time-head :is(h3,.time-preview){margin:0}
  .star-time-head::after{inset:-8px -10px auto auto}
  .time-shortcuts{display:none}
}
</style>
