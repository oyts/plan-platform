<script setup lang="ts">
import { useId } from 'vue';
defineProps<{ theme: 'simple' | 'stars'; showIp: boolean }>();
const emit = defineEmits<{ 'update:theme': [value: 'simple' | 'stars']; 'update:showIp': [value: boolean] }>();
const group = useId();
</script>
<template>
  <fieldset class="theme-preferences">
    <legend>主题与双灵展示</legend>
    <p>主题与双灵展示可分别调整。</p>
    <div class="theme-options">
      <label><input :name="group" type="radio" value="simple" :checked="theme === 'simple'" @change="emit('update:theme', 'simple')"/><span><strong>简约</strong><small>清晰、安静的工作界面</small></span></label>
      <label><input :name="group" type="radio" value="stars" :checked="theme === 'stars'" @change="emit('update:theme', 'stars')"/><span><strong>星下同路</strong><small>珊瑚与星紫，棠露和澄翎相伴</small></span></label>
    </div>
    <label class="theme-ip"><input type="checkbox" :checked="showIp" @change="emit('update:showIp', ($event.target as HTMLInputElement).checked)"/><span>显示双灵视觉元素</span></label>
  </fieldset>
</template>
<style scoped>
.theme-preferences { min-width:0; margin:0; padding:20px; border:1px solid var(--line-strong); border-radius:12px; background:var(--paper); color:var(--ink); }
.theme-preferences legend { padding:0 6px; font-weight:800; }
.theme-preferences p { margin:0 0 14px; color:var(--muted); font-size:.9rem; }
.theme-options { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
.theme-options label { display:flex; align-items:flex-start; gap:10px; min-width:0; min-height:70px; padding:12px; border:1px solid var(--line-strong); border-radius:8px; cursor:pointer; }
.theme-options label:has(input:checked) { border-color:var(--blue); box-shadow:inset 0 0 0 1px var(--blue); background:var(--blue-soft); }
.theme-options label:has(input:checked) small { color:var(--ink); }
.theme-options input,.theme-ip input { width:20px; height:20px; min-height:20px; flex:none; accent-color:var(--blue); }
.theme-options span { display:grid; gap:4px; } .theme-options small { color:var(--muted); line-height:1.4; }
.theme-ip { display:flex; align-items:center; gap:10px; min-height:44px; margin-top:12px; cursor:pointer; }
@media(max-width:560px) { .theme-options { grid-template-columns:minmax(0,1fr); } }
</style>
