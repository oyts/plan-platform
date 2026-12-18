<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
import { uiPreferences } from '@/uiPreferences';
const props=defineProps<{label:string;disabled?:boolean;required?:boolean;minuteOnly?:boolean}>();
const value=defineModel<string>({required:true});
const starPicker=computed(()=>usesDesktopWorkspaceLayout()&&uiPreferences.theme==='stars');
const id=useId(),picker=ref<HTMLDialogElement>(),trigger=ref<HTMLButtonElement>();
const hour=ref('09'),minute=ref('00'),seconds=ref(''),expanded=ref(false);
const numbers=(size:number)=>Array.from({length:size},(_,i)=>String(i).padStart(2,'0'));
const hours=numbers(24),minutes=numbers(60),shortcuts=['07:00','09:00','12:00','18:00'];
const lists={hour:ref<HTMLElement>(),minute:ref<HTMLElement>()},digits={hour,minute};
const columns=[{key:'hour',label:'小时',options:hours},{key:'minute',label:'分钟',options:minutes}] as const;
type Column=(typeof columns)[number]['key'];
const optionId=(key:Column,n:string)=>`${id}-${key}-${n}`;
function reveal(key:Column,center=false){
  const list=lists[key].value, option=document.getElementById(optionId(key,digits[key].value));
  if(!list||!option)return;
  const top=option.offsetTop,bottom=top+option.offsetHeight;
  if(center)list.scrollTop=top-(list.clientHeight-option.offsetHeight)/2;
  else if(top<list.scrollTop)list.scrollTop=top;
  else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight;
}
function chooseDigit(key:Column,n:string){digits[key].value=n;reveal(key);}
function onListKey(e:KeyboardEvent,key:Column,count:number){
  const n=Number(digits[key].value);
  const index=e.key==='ArrowUp'?n-1:e.key==='ArrowDown'?n+1:e.key==='Home'?0:e.key==='End'?count-1:e.key==='PageUp'?n-5:e.key==='PageDown'?n+5:null;
  if(index!==null){e.preventDefault();chooseDigit(key,String(Math.min(count-1,Math.max(0,index))).padStart(2,'0'));}
}
function open(){
  const current=/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/.exec(value.value);
  hour.value=current?.[1]??'09';minute.value=current?.[2]??'00';seconds.value=props.minuteOnly?'':current?.[3]??'';
  picker.value?.showModal();expanded.value=!!picker.value?.open;
  void nextTick(()=>{if(expanded.value){lists.hour.value?.focus();reveal('hour',true);reveal('minute',true);}});
}
function close(){picker.value?.close();}
function closed(){expanded.value=false;trigger.value?.focus();}
function apply(){value.value=`${hour.value}:${minute.value}${seconds.value}`;close();}
function choose(time:string){[hour.value,minute.value]=time.split(':') as [string,string];reveal('hour',true);reveal('minute',true);}
function onBackdrop(e:MouseEvent){
  const d=picker.value;if(!d||e.target!==d)return;
  const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>=b.right||e.clientY<b.top||e.clientY>=b.bottom)close();
}
</script>
<template>
  <div class="plan-time">
    <label :for="id">{{ label }}</label>
    <div class="time-entry">
      <input :id="id" v-model.trim="value" :disabled="disabled" :required="required" placeholder="HH:MM" :maxlength="minuteOnly?5:8" :pattern="minuteOnly?'(?:[01][0-9]|2[0-3]):[0-5][0-9]':'(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?'" :title="`${label}请使用 24 小时格式，例如 09:17`" autocomplete="off"/>
      <button ref="trigger" type="button" :disabled="disabled" :aria-expanded="expanded" :aria-controls="`${id}-picker`" aria-haspopup="dialog" :aria-label="`选择${label}`" @click="open"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg></button>
    </div>
    <dialog :id="`${id}-picker`" ref="picker" class="time-picker" :class="{'time-picker--star':starPicker}" :aria-labelledby="`${id}-title`" @cancel.stop.prevent="close" @close="closed" @click="onBackdrop">
      <div v-if="starPicker" class="star-time-head">
        <h3 :id="`${id}-title`">{{ label }}</h3>
        <p class="time-preview" aria-live="polite">{{ hour }}:{{ minute }}{{ seconds }}</p>
      </div>
      <template v-else>
        <h3 :id="`${id}-title`">{{ label }}</h3>
        <p class="time-preview" aria-live="polite">{{ hour }}:{{ minute }}{{ seconds }}</p>
      </template>
      <div class="time-digits">
        <div v-for="{key,label:columnLabel,options} in columns" :key="key" class="time-column">
          <strong :id="`${id}-${key}-label`">
            <svg v-if="starPicker" class="star-time-mark" :class="`star-time-mark--${key}`" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
              <path v-if="key==='hour'" d="M50 88C18 70 13 38 50 12c37 26 32 58 0 76ZM50 76V30M50 66L35 49M50 59l13-15"/>
              <path v-else d="M16 84C25 40 52 15 86 12 81 47 58 75 16 84ZM16 84 72 27M39 60l-1-17M51 48l-1-15M43 57l16 1M56 44l15 1"/>
            </svg>{{ columnLabel }}
          </strong>
          <div :ref="node=>lists[key].value=(node as HTMLElement|null)??undefined" class="time-wheel" tabindex="0" role="listbox" :aria-labelledby="`${id}-${key}-label`" :aria-activedescendant="optionId(key,digits[key].value)" @keydown="onListKey($event,key,options.length)">
            <div v-for="n in options" :id="optionId(key,n)" :key="n" role="option" :aria-selected="digits[key].value===n" @click="chooseDigit(key,n)">{{ n }}</div>
          </div>
        </div>
      </div>
      <div class="time-shortcuts" role="group" aria-label="常用时刻"><button v-for="time in shortcuts" :key="time" type="button" class="btn" :aria-pressed="`${hour}:${minute}`===time" @click="choose(time)">{{ time }}</button></div>
      <div class="time-actions"><button type="button" class="btn" @click="close">取消</button><button type="button" class="btn primary" @click="apply">应用时间</button></div>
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
.time-picker{width:min(340px,calc(100% - 32px));padding:16px;border:1px solid var(--line);border-radius:10px;color:var(--ink);background:var(--paper,#fff)}
.time-picker::backdrop{background:rgb(14 28 48 / .28)}.time-picker h3{margin:0 0 12px}
.time-preview{margin:0 0 9px;color:var(--blue);font-size:1.3rem;font-weight:700;font-variant-numeric:tabular-nums}
.time-digits{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.time-column strong{display:block;margin:0 0 5px;font-size:.85rem}
.time-wheel{position:relative;height:142px;overscroll-behavior:contain;overflow-y:auto;padding:3px;border:1px solid var(--line);border-radius:6px;scrollbar-gutter:stable}
.time-wheel:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.time-wheel [role=option]{padding:4px;text-align:center;border-radius:4px;font-variant-numeric:tabular-nums;cursor:pointer}
.time-wheel [role=option]:hover{background:var(--blue-soft)}.time-wheel [aria-selected=true]{background:var(--blue-soft);color:var(--blue);font-weight:700;box-shadow:inset 2px 0 0 var(--blue)}
.time-shortcuts,.time-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.time-shortcuts .btn{flex:1;min-width:0;min-height:34px;padding:4px 6px;font-variant-numeric:tabular-nums}
.time-actions{justify-content:flex-end;padding-top:12px;border-top:1px solid var(--line)}
.time-picker--star{width:min(360px,calc(100% - 32px));border-color:#cbb9dc;border-radius:14px;box-shadow:0 18px 60px #21103540}
.time-picker--star::backdrop{background:#1a123f70}
.star-time-head{position:relative;isolation:isolate;overflow:hidden;margin:-16px -16px 16px;padding:14px 16px;background:linear-gradient(120deg,#342149,#1d3260);color:#fff}
.star-time-head::after{position:absolute;z-index:-1;inset:14px -10px auto auto;width:122px;height:52px;border-block:1.5px solid;border-top-color:#ea819b;border-bottom-color:#80a5f1;border-radius:50%;transform:rotate(-14deg);opacity:.65;pointer-events:none;content:''}
.time-picker .star-time-head h3{margin:0;overflow-wrap:anywhere}
.star-time-head .time-preview{margin:4px 0 0;color:inherit;font-size:1.875rem;letter-spacing:.05em}
.time-picker--star .time-column strong{display:flex;align-items:center;gap:6px}
.star-time-mark{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:6;stroke-linecap:round;stroke-linejoin:round}
.star-time-mark--hour{color:#a94365}.star-time-mark--minute{color:#385d9d}
.time-picker--star .time-wheel{height:150px;border-radius:9px}
.time-picker--star .time-wheel [role=option]{padding:6px}
.time-picker--star .time-column:first-child [aria-selected=true]{background:#fae9eb;color:#702943;box-shadow:inset 3px 0 #c24f76}
.time-picker--star .time-column:last-child [aria-selected=true]{background:#e7effd;color:#263f79;box-shadow:inset 3px 0 #4469b5}
</style>
