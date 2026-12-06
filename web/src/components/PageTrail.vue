<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { workspace } from '@/workspace';
import { workspaceHome } from '@/workspaceModel';
const route = useRoute();
const visible = computed(() => !route.meta.public && !route.path.startsWith('/learn/') && !['/', '/plans', '/routes', '/mainlines', '/todos', '/admin', '/desktop'].includes(route.path));
const target = computed(() => {
  if (/^\/plans\/[^/]+\/studio$/.test(route.path)) return { path: route.path.replace(/\/studio$/, ''), title: '计划任务' };
  if (/^\/plans\/[^/]+$/.test(route.path)) return { path: '/plans', title: '计划列表' };
  if (route.path.startsWith('/admin/')) return { path: '/admin', title: '管理中心' };
  return { path: workspaceHome(workspace.mode), title: '工作区' };
});
</script>
<template><nav v-if="visible" class="page-trail" aria-label="页面位置"><router-link :to="target.path"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>返回{{ target.title }}</router-link></nav></template>
