<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';

const props = defineProps<{ modelValue:string; label:string; options:readonly {value:string;label:string}[]; disabled?:boolean; placeholder?:string }>();
const emit = defineEmits<{ 'update:modelValue':[value:string] }>();
const id=useId();
const open=ref(false), current=ref(0), list=ref<HTMLElement>();
const selected=computed(()=>props.options.findIndex(option=>option.value===props.modelValue));
let lastKey=0, query='';
const optionId=(i:number)=>`${id}-option-${i}`;
function move(index:number) {
  current.value=Math.max(0,Math.min(index,props.options.length-1));
  void nextTick(()=>{if(open.value)list.value?.children[current.value]?.scrollIntoView({block:'nearest'});});
}
function close(){open.value=false;query='';}
function show(){if(!props.disabled&&props.options.length){open.value=true;move(selected.value);}}
function choose(i:number){const option=props.options[i];if(option)emit('update:modelValue',option.value);close();}
watch(()=>props.disabled,disabled=>{if(disabled)close();});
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
  <div class="schedule-select">
    <span :id="`${id}-label`" class="select-label">{{ label }}</span>
    <button class="select-trigger" type="button" role="combobox" :aria-labelledby="`${id}-label`" aria-haspopup="listbox"
      :aria-expanded="open" :aria-controls="`${id}-options`" :aria-activedescendant="open ? optionId(current) : undefined"
      :disabled="disabled || !options.length" @click="open ? close() : show()" @keydown="key" @blur="close">
      <span>{{ options[selected]?.label ?? placeholder ?? '请选择' }}</span>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>
    </button>
    <ul v-show="open" :id="`${id}-options`" ref="list" class="select-options" role="listbox" :aria-labelledby="`${id}-label`">
      <li v-for="(option, index) in options" :id="optionId(index)" :key="option.value" role="option"
        :aria-selected="option.value===modelValue" :class="{ 'select-option--active':current===index }" @pointermove="current=index"
        @mousedown.prevent @click="choose(index)">{{ option.label }}</li>
    </ul>
  </div>
</template>

<style scoped>
.schedule-select { position:relative; min-width:0; }
.select-label { display:block; margin-bottom:6px; color:var(--muted); font-size:.8rem; font-weight:650; }
.select-trigger { width:100%; min-height:42px; display:grid; grid-template-columns:minmax(0,1fr) 16px; gap:10px; align-items:center; padding:8px 11px; background:#fff; border:1px solid var(--line-strong); border-radius:7px; text-align:left; color:var(--ink); font-weight:600; cursor:pointer; }
.select-trigger span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.select-trigger svg { width:16px; stroke:var(--blue); fill:none; stroke-width:1.5; }
.select-trigger[aria-expanded=true] { border-color:var(--blue); }
.select-trigger:focus-visible { outline:2px solid #002fa7; outline-offset:2px; }
.select-trigger:disabled { opacity:.55; cursor:not-allowed; }
.select-options { position:absolute; inset:auto 0; top:calc(100% + 5px); z-index:16; max-height:min(15rem,38dvh); overflow:auto; list-style:none; margin:0; padding:4px; border:1px solid var(--line-strong); border-radius:7px; background:#fff; box-shadow:0 4px 12px #14245115; }
.select-options li { line-height:1.35; padding:8px 9px; border-radius:4px; cursor:pointer; overflow-wrap:anywhere; }
.select-options li[aria-selected=true] { font-weight:700; color:var(--blue); }
.select-options .select-option--active { background:#edf2fc; color:#002fa7; }
</style>
