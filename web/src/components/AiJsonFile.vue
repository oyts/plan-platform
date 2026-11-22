<script setup lang="ts">
import {ref,useId} from 'vue';
defineProps<{label:string;name?:string;disabled?:boolean}>();
const emit=defineEmits<{selected:[File]}>();
const input=ref<HTMLInputElement>(), statusId=useId();
function select(event:Event){
  const control=event.currentTarget as HTMLInputElement;
  const file=control.files?.[0];
  control.value='';
  if(file)emit('selected',file);
}
</script>
<template>
  <div class="ai-json-file">
    <button class="btn ai-file-button" type="button" :disabled="disabled" :aria-describedby="statusId" @click="input?.click()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7V5h6l2 2h8v12H4V7Z"/><path d="M9 13h6m-3-3v6"/></svg>
      {{ label }}
    </button>
    <input ref="input" type="file" accept="application/json,.json" hidden tabindex="-1" :aria-label="label" :disabled="disabled" @change="select"/>
    <span :id="statusId" class="ai-file-name" role="status" :title="name">{{ name || '未选择文件' }}</span>
  </div>
</template>
<style scoped>
.ai-json-file{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0}
.ai-file-button{display:inline-flex;align-items:center;justify-content:center;gap:7px}
.ai-file-button svg{flex:none;width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}
.ai-file-name{min-width:0;flex:1 1 120px;color:var(--muted);font-size:.82rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
</style>
