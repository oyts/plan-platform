<script setup lang="ts">
import { computed, nextTick, ref, useId, watch, type CSSProperties } from 'vue';
import AppSheet from './AppSheet.vue';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
import { uiPreferences } from '@/uiPreferences';
import { isAndroid, isNativeClient } from '@/desktop';
import { useMobileLayout } from '@/useMobileLayout';

const props = defineProps<{ modelValue:string; label:string; options:readonly {value:string;label:string}[]; disabled?:boolean; placeholder?:string; touch?:boolean; workspaceTheme?:boolean }>();
const emit = defineEmits<{ 'update:modelValue':[value:string] }>();
const id=useId();
const open=ref(false), current=ref(0), list=ref<HTMLElement>();
const trigger=ref<HTMLButtonElement>(), group=ref<HTMLElement>();
const placement=ref<CSSProperties>();
const selected=computed(()=>props.options.findIndex(option=>option.value===props.modelValue));
const inheritedTheme=useStarboundFields();
const mobile=useMobileLayout();
const coarsePointer=window.matchMedia('(pointer: coarse)');
const touchUI=computed(()=>props.touch||isAndroid()||(!isNativeClient()&&mobile.value&&coarsePointer.matches));
const starSelect=computed(()=>inheritedTheme.value||((touchUI.value||props.workspaceTheme)&&uiPreferences.theme==='stars'));
let lastKey=0, query='';
const optionId=(i:number)=>`${id}-option-${i}`;
function place(){
  const button=trigger.value,root=group.value;
  if(!button||!root)return;
  const anchor=button.getBoundingClientRect(),bounds=root.getBoundingClientRect();
  let top=8,bottom=document.documentElement.clientHeight-8;
  const nav=document.querySelector<HTMLElement>('.mobile-navigation');
  if(nav&&!root.closest('dialog[open]')&&getComputedStyle(nav).position==='fixed'){
    const rect=nav.getBoundingClientRect();if(rect.height>0&&rect.top>0)bottom=Math.min(bottom,rect.top-4);
  }
  for(let ancestor=root.parentElement;ancestor&&ancestor!==document.body;ancestor=ancestor.parentElement){
    if(!/^(auto|scroll|hidden|clip)$/.test(getComputedStyle(ancestor).overflowY))continue;
    const rect=ancestor.getBoundingClientRect(),edge=rect.top+ancestor.clientTop;
    top=Math.max(top,edge);bottom=Math.min(bottom,edge+ancestor.clientHeight);
  }
  const gap=5,above=anchor.top-top-gap,below=bottom-anchor.bottom-gap;
  const desired=Math.min(240,document.documentElement.clientHeight*.38,list.value?.scrollHeight||props.options.length*40+22);
  const upward=below<desired&&above>below;
  placement.value={top:upward?'auto':`${anchor.bottom-bounds.top+gap}px`,bottom:upward?`${bounds.bottom-anchor.top+gap}px`:'auto',maxHeight:`min(15rem, 38dvh, ${Math.max(0,Math.floor(upward?above:below))}px)`,boxSizing:'border-box'};
}
watch([open,starSelect],([shown,star],_,cleanup)=>{
  if(!shown||!star||touchUI.value){placement.value=undefined;return;}
  const update=(event?:Event)=>{if(event?.target!==list.value)place();};
  place();void nextTick(()=>{update();});
  window.addEventListener('resize',update);window.addEventListener('scroll',update,true);
  cleanup(()=>{window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);});
});
function move(index:number) {
  current.value=Math.max(0,Math.min(index,props.options.length-1));
  void nextTick(()=>{
    const panel=list.value,option=panel?.children[current.value];
    if(!open.value||!panel||!option)return;
    if(!starSelect.value){option.scrollIntoView({block:'nearest'});return;}
    const edge=panel.getBoundingClientRect().top+panel.clientTop,rect=option.getBoundingClientRect();
    if(rect.top<edge)panel.scrollTop+=rect.top-edge;
    else if(rect.bottom>edge+panel.clientHeight)panel.scrollTop+=rect.bottom-edge-panel.clientHeight;
  });
}
function close(){open.value=false;query='';}
function show(){if(!props.disabled&&props.options.length){open.value=true;move(selected.value);}}
function choose(i:number){const option=props.options[i];if(option)emit('update:modelValue',option.value);close();}
watch(()=>props.disabled,disabled=>{if(disabled)close();});
watch(touchUI,close);
function key(event:KeyboardEvent) {
  switch(event.key) {
    case 'ArrowDown': case 'ArrowUp':
      event.preventDefault();
      if(!open.value)show();
      else move(current.value+(event.key==='ArrowDown'?1:-1));
      break;
    case 'Home': case 'End':
      event.preventDefault();if(!open.value)show();move(event.key==='Home'?0:props.options.length-1);break;
    case 'Enter': case ' ':
      event.preventDefault();if(open.value)choose(current.value);else show();break;
    case 'Escape': if(open.value){event.preventDefault();event.stopPropagation();close();}break;
    case 'Tab': if(open.value)choose(current.value);break;
    default:
      if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey) {
        const now=Date.now();
        if(!open.value)show();
        query=(now-lastKey>650?'':query)+event.key.toLocaleLowerCase();
        lastKey=now;
        const index=props.options.findIndex(option=>option.label.toLocaleLowerCase().startsWith(query));
        if(index>=0)move(index);
      }
  }
}
</script>

<template>
  <div ref="group" class="schedule-select" :class="{ 'schedule-select--star':starSelect }">
    <span :id="`${id}-label`" class="select-label">{{ label }}</span>
    <template v-if="touchUI">
      <button class="select-trigger select-touch-trigger" type="button" aria-haspopup="dialog"
        :aria-labelledby="`${id}-label ${id}-value`" :aria-expanded="open" :aria-controls="`${id}-dialog`"
        :disabled="disabled || !options.length" @click="show">
        <span :id="`${id}-value`">{{ options[selected]?.label ?? placeholder ?? '请选择' }}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>
      </button>
      <AppSheet :id="`${id}-dialog`" class="select-sheet" :open="open" :title="label" :title-id="`${id}-title`"
        :initial-focus="selected<0 ? '.select-sheet-option' : '[aria-pressed=true]'" fit-web-viewport @close="close">
        <div class="select-sheet-options" role="group" :aria-labelledby="`${id}-title`">
          <button v-for="(option, index) in options" :key="option.value" class="select-sheet-option"
            type="button" :aria-pressed="option.value===modelValue" @click="choose(index)">{{ option.label }}</button>
        </div>
      </AppSheet>
    </template>
    <template v-else>
    <button ref="trigger" class="select-trigger" type="button" role="combobox" :aria-labelledby="`${id}-label`" aria-haspopup="listbox"
      :aria-expanded="open" :aria-controls="`${id}-options`" :aria-activedescendant="open ? optionId(current) : undefined"
      :disabled="disabled || !options.length" @click="open ? close() : show()" @keydown="key" @blur="close">
      <span>{{ options[selected]?.label ?? placeholder ?? '请选择' }}</span>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>
    </button>
    <ul v-show="open" :id="`${id}-options`" ref="list" class="select-options" role="listbox" :style="starSelect?placement:undefined" :aria-labelledby="`${id}-label`">
      <li v-for="(option, index) in options" :id="optionId(index)" :key="option.value" role="option"
        :aria-selected="option.value===modelValue" :class="{ 'select-option--active':current===index, 'select-option--empty':starSelect&&option.value==='' }" @pointermove="current=index"
        @mousedown.prevent @click="choose(index)">{{ option.label }}</li>
    </ul>
    </template>
  </div>
</template>

<style scoped>
.schedule-select { position:relative; min-width:0; }
.select-label { display:block; margin-bottom:6px; color:var(--muted); font-size:.8rem; font-weight:650; }
.select-trigger { width:100%; min-height:42px; display:grid; grid-template-columns:minmax(0,1fr) 16px; gap:10px; align-items:center; padding:8px 11px; background:var(--paper,#fff); border:1px solid var(--line-strong); border-radius:7px; text-align:left; color:var(--ink); font-weight:600; cursor:pointer; }
.select-trigger span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.select-trigger svg { width:16px; stroke:var(--blue); fill:none; stroke-width:1.5; }
.select-trigger[aria-expanded=true] { border-color:var(--blue); }
.select-trigger:focus-visible { outline:2px solid var(--blue); outline-offset:2px; }
.select-trigger:disabled { opacity:.55; cursor:not-allowed; }
.select-touch-trigger { min-height:44px; }
dialog.app-sheet.select-sheet[open], dialog.app-sheet.select-sheet.app-sheet--web-fit[open] {
  inset:auto 0 var(--web-sheet-bottom,0px); width:min(100%,36rem); margin-inline:auto;
  height:auto; max-height:min(28rem,calc(var(--web-sheet-height,100dvh) - env(safe-area-inset-top) - 12px));
  border:0; border-radius:14px 14px 0 0; border-top:3px solid var(--blue);
}
.select-sheet :deep(.sheet-content) {
  flex:0 1 auto; min-height:0; overflow:auto; padding-bottom:max(12px,env(safe-area-inset-bottom));
}
.select-sheet-options { display:grid; gap:6px; }
.select-sheet-option {
  position:relative; min-height:44px; width:100%; padding:10px 38px 10px 12px;
  border:1px solid var(--line-strong); border-radius:8px; background:var(--paper,#fff);
  color:var(--ink); cursor:pointer; text-align:start; overflow-wrap:anywhere;
}
.select-sheet-option[aria-pressed=true] { color:var(--blue); background:var(--blue-soft); font-weight:700; }
.select-sheet-option[aria-pressed=true]::after {
  content:""; position:absolute; top:50%; inset-inline-end:14px; width:12px; height:7px;
  border-bottom:2px solid currentColor; border-left:2px solid currentColor; transform:translateY(-70%) rotate(-45deg);
}
.select-sheet-option:focus-visible { outline:2px solid var(--blue); outline-offset:2px; }
.schedule-select--star .select-sheet-option { border-color:#c9b5dc; }
.schedule-select--star .select-sheet-option[aria-pressed=true] { color:#321d53; background:#eee6fa; border-color:#7650a2; }
.schedule-select--star .select-sheet-option:focus-visible { outline-color:#2557bd; }
.select-options { position:absolute; inset:auto 0; top:calc(100% + 5px); z-index:16; max-height:min(15rem,38dvh); overflow:auto; list-style:none; margin:0; padding:4px; border:1px solid var(--line-strong); border-radius:7px; background:var(--paper,#fff); box-shadow:0 4px 12px #14245115; }
.select-options li { line-height:1.35; padding:8px 9px; border-radius:4px; cursor:pointer; overflow-wrap:anywhere; }
.select-options li[aria-selected=true] { font-weight:700; color:var(--blue); }
.select-options .select-option--active { background:var(--blue-soft); color:var(--blue); }

.schedule-select--star .select-trigger { min-height:44px; grid-template-columns:minmax(0,1fr) 18px; border-color:#bcaacf; border-radius:8px; background:#fff; color:#261d39; }
.schedule-select--star .select-trigger svg { width:18px; stroke:#65409a; }
.schedule-select--star .select-trigger[aria-expanded=true] { border-color:#69429a; }
.schedule-select--star .select-trigger:focus-visible { outline:3px solid #2557bd; }
.schedule-select--star .select-trigger:disabled { background:#f3f0f5; }
.schedule-select--star .select-options { padding:6px; border-color:#c9b5dc; border-radius:12px; background:#fff; color:#261d39; box-shadow:0 12px 28px #23123d30; }
.schedule-select--star .select-options::before { content:""; display:block; height:4px; margin:0 4px 4px; border-radius:4px; background:linear-gradient(90deg,#e4819e,#7551a7,#81a3eb); pointer-events:none; }
.schedule-select--star .select-options li { position:relative; min-height:40px; padding:10px 32px 10px 12px; border-radius:7px; }
.schedule-select--star .select-options li[aria-selected=true] { color:#512c80; }
.schedule-select--star .select-options li[aria-selected=true]::after { content:""; position:absolute; inset:15px 12px auto auto; width:10px; height:6px; border-left:2px solid currentColor; border-bottom:2px solid currentColor; transform:rotate(-45deg); pointer-events:none; }
.schedule-select--star .select-option--empty { font-style:italic; }
.schedule-select--star .select-option--empty:not([aria-selected=true]) { color:#685c74; }
.schedule-select--star .select-options li:hover:not(.select-option--active) { background:#f7f2fb; }
.schedule-select--star .select-options li.select-option--active { background:#eee6fa; color:#321d53; box-shadow:inset 3px 0 #7650a2; }
</style>
