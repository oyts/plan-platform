<script setup lang="ts" generic="T extends string">
import { computed, ref, useId, watch } from 'vue';
const props=defineProps<{label:string;icon:'battery'|'weight';options:readonly {value:T;label:string}[];clearValue:T;disabled?:boolean}>();
const value=defineModel<T>({required:true});
const id=useId(),hover=ref<number|null>(null);
const selected=computed(()=>props.options.findIndex(option=>option.value===value.value));
const display=computed(()=>props.disabled?selected.value:hover.value??selected.value);
function clearPreview(){hover.value=null;}
function preview(event:PointerEvent,index:number){if(event.pointerType==='mouse'&&!props.disabled)hover.value=index;}
watch([value,()=>props.disabled],clearPreview);
</script>
<template>
  <fieldset class="reflection-rating" :disabled="disabled" @keydown="clearPreview">
    <legend>{{label}}</legend>
    <div class="rating-options" @pointerleave="clearPreview" @pointercancel="clearPreview">
      <label v-for="(option,index) in options" :key="option.value" :class="{lit:index<=display,preview:!disabled&&hover===index}" @pointermove="preview($event,index)">
        <input v-model="value" type="radio" :name="id" :value="option.value" :aria-label="option.label"/>
        <svg v-if="icon==='battery'" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="6.5" width="17" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/>
          <path d="M21 10v4" stroke="currentColor" stroke-width="1.5"/>
          <rect class="mark" x="5" y="9" :width="4+index*4" height="6" rx=".5"/>
        </svg>
        <svg v-else viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="6.5" r="2.5" fill="none" stroke="currentColor" stroke-width="1.5"/>
          <path class="mark" d="M7 9h10l3 11H4z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        </svg>
      </label>
    </div>
    <div class="rating-status"><span>{{options[selected]?.label??'不填写'}}</span><button type="button" :aria-disabled="selected<0" @click="clearPreview();value=clearValue">清除</button></div>
  </fieldset>
</template>
<style scoped>
.reflection-rating{min-width:0;border:1px solid var(--line);border-radius:8px;margin:0;padding:5px 10px 8px}
.reflection-rating legend{font-weight:650;padding:0 4px}
.rating-options{display:flex;gap:4px;width:fit-content}
.rating-options label{display:grid;place-items:center;position:relative;width:34px;height:36px;margin:0;color:#707b8d;border-radius:5px;cursor:pointer}
.rating-options input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:inherit}
.rating-options svg{width:25px;height:25px;pointer-events:none;transition:transform 100ms ease-out}
.rating-options .mark{fill:transparent;transition:fill 100ms ease-out}
.rating-options .lit{color:var(--blue)}.rating-options .lit .mark{fill:currentColor}
.rating-options .preview svg{transform:scale(1.09)}
.rating-options label:has(input:focus-visible){outline:2px solid var(--blue);outline-offset:1px}
.rating-status{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:.85rem;color:var(--muted)}
.rating-status button{border:0;background:none;color:var(--blue);padding:3px 6px;cursor:pointer}
.rating-status button[aria-disabled=true]{color:var(--muted)}
@media(prefers-reduced-motion:reduce){.rating-options svg,.rating-options .mark{transition:none}.rating-options .preview svg{transform:none}}
@media(forced-colors:active){.rating-options .lit{color:Highlight;forced-color-adjust:none}.rating-options label:has(input:focus-visible){outline-color:CanvasText}}
</style>
