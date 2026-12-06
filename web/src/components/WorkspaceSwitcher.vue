<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppSheet from './AppSheet.vue';
import ThemeNavIcon from '@/ui-foundation/ThemeNavIcon.vue';
import { workspace, workspaceSwitchTarget } from '@/workspace';
import { requiredClientUpdate } from '@/clientUpdates';
import type { WorkspaceMode } from '@/workspaceModel';
const router = useRouter();
const route = useRoute();
const open = ref(false), switching = ref(false), error = ref('');
const disabled = computed(() => requiredClientUpdate());
const modes: { value: WorkspaceMode; title: string; description: string; icon: string }[] = [
  { value: 'plan', title: '周期计划', description: '在确定的日期里，安排每天要完成的事。', icon: '/plans' },
  { value: 'route', title: '目标路线', description: '把长期目标分成步骤，按自己的节奏推进。', icon: '/mainlines' },
  { value: 'todo', title: '今日待办', description: '记下眼前的事，随时添加，逐项完成。', icon: '/todos' },
];
const current = computed(() => modes.find(mode => mode.value === workspace.mode)!);
watch(() => route.fullPath, () => { open.value = false; });
watch(disabled, value => { if (value) open.value = false; });
async function choose(mode: WorkspaceMode) {
  if (disabled.value || switching.value) return;
  if (mode === workspace.mode) { open.value = false; return; }
  switching.value = true; error.value = '';
  try {
    const target = await workspaceSwitchTarget(mode);
    if (!disabled.value) { await router.push(target); open.value = false; }
  } catch { error.value = '暂时无法切换，请稍后重试。'; }
  finally { switching.value = false; }
}
</script>
<template>
  <div class="workspace-switcher">
    <button class="workspace-toggle" type="button" :aria-label="`工作模式：${current.title}`" aria-haspopup="dialog" :aria-expanded="open" :data-mode="workspace.mode" :disabled="disabled" @click="open = true">
      <ThemeNavIcon :path="current.icon"/><span>{{ current.title }}</span><svg class="mode-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg>
    </button>
    <AppSheet :open="open" title="选择工作模式" title-id="workspace-choice-title" :busy="switching" initial-focus="[aria-current=true]" @close="open = false">
      <p class="mode-intro">三种方式，各有节奏。切换后会回到该模式上次停留的位置。</p>
      <div class="mode-options">
        <button v-for="mode in modes" :key="mode.value" type="button" class="mode-choice" :data-mode="mode.value" :aria-current="mode.value === workspace.mode ? 'true' : undefined" :disabled="switching || disabled" @click="choose(mode.value)">
          <ThemeNavIcon :path="mode.icon"/><span class="mode-copy"><strong>{{ mode.title }}</strong><span>{{ mode.description }}</span></span><span v-if="mode.value === workspace.mode" class="mode-current">当前</span>
        </button>
      </div>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
    </AppSheet>
  </div>
</template>
