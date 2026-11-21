<script setup lang="ts">
import { ref, useId } from 'vue';
defineProps<{label:string;disabled?:boolean}>();
const value=defineModel<string>({required:true});
const id=useId(),expanded=ref(false),input=ref<HTMLInputElement>();
const slots=Array.from({length:48},(_,i)=>`${String(Math.floor(i/2)).padStart(2,'0')}:${i%2?'30':'00'}`);
function select(time:string){value.value=time;expanded.value=false;input.value?.focus();}
function leave(e:FocusEvent){const parent=e.currentTarget as HTMLElement;if(!parent.contains(e.relatedTarget as Node | null))expanded.value=false;}
</script>
<template>
  <div class="plan-time" @focusout="leave" @keydown.esc="event=>{if(expanded){event.stopPropagation();expanded=false;input?.focus();}}">
    <label :for="id">{{ label }}</label>
    <div class="time-entry"><input :id="id" ref="input" v-model.trim="value" :disabled="disabled" placeholder="HH:MM" maxlength="8" pattern="(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?" :title="`${label}请使用 24 小时格式，例如 09:17`" autocomplete="off"/><button type="button" class="btn" :disabled="disabled" :aria-expanded="expanded" :aria-controls="`${id}-slots`" :aria-label="`选择${label}刻度`" @click="expanded=!expanded">刻度</button></div>
    <div v-if="expanded" :id="`${id}-slots`" role="group" :aria-label="`${label}半小时刻度`" class="time-slots"><button v-for="slot in slots" :key="slot" class="btn" type="button" :aria-pressed="value===slot" @click="select(slot)">{{ slot }}</button></div>
  </div>
</template>
<style scoped>
.plan-time{display:grid;gap:6px;min-width:0}.plan-time label{margin:0}.time-entry{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:stretch}.time-entry :is(input,.btn){min-height:42px}.time-entry input{width:100%;min-width:0;font-variant-numeric:tabular-nums}.time-slots{display:grid;grid-template-columns:repeat(auto-fit,minmax(60px,1fr));gap:5px;padding:6px;max-height:156px;overflow:auto;border:1px solid var(--line);border-radius:7px}.time-slots .btn{min-width:0;min-height:32px;padding:4px 5px;font:inherit;font-size:.8rem}.time-slots .btn[aria-pressed=true]{color:var(--blue);background:var(--blue-soft)}
</style>
