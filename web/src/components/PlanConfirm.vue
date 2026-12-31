<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
const p=defineProps<{open:boolean;title:string;message:string;action:string;busy?:boolean;error?:string}>();
const emit=defineEmits<{close:[];confirm:[]}>();
const starLayout=useStarboundFields();
const dialog=ref<HTMLDialogElement>(),cancelButton=ref<HTMLButtonElement>();const id=useId();let opener:HTMLElement|null=null;
function askClose(){if(!p.busy)emit('close');}
watch([()=>p.open,dialog],async ([open,el])=>{if(open&&el&&!el.open){opener=document.activeElement instanceof HTMLElement?document.activeElement:null;el.showModal();await nextTick();if(el.open)cancelButton.value?.focus();}else if(!open&&el?.open){el.close();opener?.focus({preventScroll:true});opener=null;}},{flush:'post',immediate:true});
onBeforeUnmount(()=>dialog.value?.close());
</script>
<template>
  <dialog ref="dialog" class="plan-confirm" :class="{'plan-confirm--star':starLayout}" :aria-labelledby="`${id}-title`" :aria-describedby="`${id}-message`" @cancel.prevent="askClose" @click.self="askClose">
    <div class="confirm-panel" :aria-busy="busy">
      <h2 :id="`${id}-title`">{{ title }}</h2><p :id="`${id}-message`">{{ message }}</p>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <footer><button ref="cancelButton" class="btn" type="button" :disabled="busy" @click="askClose">取消</button><button class="btn danger" type="button" :disabled="busy" @click="emit('confirm')">{{ busy?'正在处理…':action }}</button></footer>
    </div>
  </dialog>
</template>
<style scoped>
.plan-confirm {
  width:min(460px,calc(100% - 32px));
  padding:0;
  max-height:calc(100dvh - 32px);
  border:1px solid var(--line-strong);
  border-radius:12px;
  background:var(--paper);
  color:var(--ink);
  box-shadow:0 16px 48px #14203824;
}
.plan-confirm::backdrop { background:#14203855; }
.plan-confirm--star { border-color:var(--line-strong); border-block-start:3px solid var(--blue); box-shadow:0 16px 48px #39234e2e; }
.plan-confirm--star::backdrop { background:#2b19495c; }
.plan-confirm--star h2 { color:var(--blue); }
.confirm-panel { padding:clamp(16px,4vw,22px); display:grid; gap:12px; }
.confirm-panel h2,.confirm-panel p { margin:0; overflow-wrap:anywhere; }
.confirm-panel h2 { font-size:1.13rem; }
.confirm-panel p { color:var(--muted); line-height:1.6; }
.confirm-panel p.error-text { color:var(--danger); }
.confirm-panel footer { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:10px; margin-top:4px; border-top:1px solid var(--line); padding-top:14px; }
.confirm-panel button { min-height:44px; max-width:100%; white-space:normal; }
.confirm-panel button:focus-visible { outline-offset:2px; }
</style>
