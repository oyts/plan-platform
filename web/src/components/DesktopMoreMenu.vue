<script setup lang="ts">
import {computed} from 'vue';
import type {NavigationGroup} from '@/navigationCatalog';
import NavigationGroups from './NavigationGroups.vue';

const props=defineProps<{groups:NavigationGroup[]}>();
defineEmits<{navigate:[]}>();
const commonOrder=['/reminders','/reflection','/organize','/exports'];
const shortcuts=new Set(['/ai','/sync','/overview','/weekly-review','/templates','/settings','/desktop']);
const current=computed(()=>props.groups.filter(group=>group.title==='当前工作区'));
const available=computed(()=>props.groups.filter(group=>group.title!=='当前工作区').flatMap(group=>group.items));
const common=computed<NavigationGroup[]>(()=>[{
  title:'常用工具',items:commonOrder.flatMap(path=>available.value.filter(item=>item.path===path)),
}].filter(group=>group.items.length));
const remaining=computed(()=>props.groups.filter(group=>group.title!=='当前工作区')
  .map(group=>({...group,items:group.items.filter(item=>!commonOrder.includes(item.path)&&!shortcuts.has(item.path))}))
  .filter(group=>group.items.length));
const existing=computed<NavigationGroup[]>(()=>[{
  title:'快捷入口',items:available.value.filter(item=>shortcuts.has(item.path)),
}].filter(group=>group.items.length));
</script>

<template>
  <div class="pc-more-menu">
    <NavigationGroups v-if="current.length" :groups="current" @navigate="$emit('navigate')"/>
    <section v-else class="pc-current-empty" aria-label="当前工作区"><h3>当前工作区</h3><p>今日待办已在主导航。</p></section>
    <NavigationGroups :groups="common" @navigate="$emit('navigate')"/>
    <details v-if="remaining.length" class="pc-more-details">
      <summary>更多工具</summary>
      <NavigationGroups :groups="remaining" @navigate="$emit('navigate')"/>
    </details>
    <details v-if="existing.length" class="pc-more-details pc-more-shortcuts">
      <summary>主导航与客户端快捷入口</summary>
      <NavigationGroups :groups="existing" @navigate="$emit('navigate')"/>
    </details>
  </div>
</template>

<style scoped>
.pc-more-menu{padding:0 0 8px}
.pc-more-menu :deep(.navigation-group){margin:0 0 14px}
.pc-more-menu :deep(.navigation-group h3),.pc-current-empty h3{color:var(--ink);margin:0 0 6px;font-size:.95rem}
.pc-more-menu :deep(.feature-menu){gap:1px;border:1px solid var(--line);border-radius:7px;background:var(--line);overflow:clip}
.pc-more-menu :deep(.feature-menu>*){min-height:58px;padding:8px 10px;gap:3px;border:0;border-radius:0;justify-items:start;text-align:start;background:var(--paper)}
.pc-more-menu :deep(.feature-menu>:last-child:nth-child(odd)){grid-column:1/-1}
.pc-more-menu :deep(.feature-menu a:hover),.pc-more-menu :deep(.feature-menu a.router-link-active){background:var(--blue-soft);color:var(--blue)}
.pc-more-menu :deep(.feature-menu a:focus-visible){outline:2px solid var(--blue);outline-offset:-2px}
.pc-current-empty{margin-bottom:14px}.pc-current-empty p{font-size:.875rem;color:var(--muted);margin:0}
.pc-more-details{border-top:1px solid var(--line)}
.pc-more-details summary{margin:0;padding:9px 0;min-height:38px;cursor:pointer;font-weight:650}
.pc-more-details summary:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-more-details :deep(.navigation-group h3){color:var(--muted);font-size:.8125rem}
.pc-more-shortcuts summary{color:var(--muted)}
@media(max-width:470px){.pc-more-menu :deep(.feature-menu){grid-template-columns:minmax(0,1fr)}}
</style>
