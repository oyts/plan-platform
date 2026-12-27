<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { bindLearning, dismissLesson, learning, resetLearning } from '@/learning';
import { lessons, lessonForPath } from '@/learningModel';
import { requiredClientUpdate } from '@/clientUpdates';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
import { uiPreferences } from '@/uiPreferences';
import PcWorkNotice from './PcWorkNotice.vue';
const route = useRoute(); const auth = useAuthStore();
const props=defineProps<{ workspaceNotice?: boolean }>();
watch(() => auth.user?.id, id => { if (id) void bindLearning(); else resetLearning(); }, { immediate: true });
const lesson = computed(() => lessons.find(item => item.id === lessonForPath(route.path)));
const visible = computed(() => auth.user && learning.ready && lesson.value && !requiredClientUpdate() && !learning.progress[lesson.value.id].dismissed && !learning.progress[lesson.value.id].completed);
const workNotice=computed(()=>props.workspaceNotice||usesDesktopWorkspaceLayout());
const compactPrompt=computed(()=>(lesson.value?.id==='route'||route.path==='/todos')&&workNotice.value);
const todoPrompt=computed(()=>route.path==='/todos');
const starNotice=computed(()=>workNotice.value&&uiPreferences.theme==='stars');
const lightTodoPrompt=computed(()=>todoPrompt.value&&!starNotice.value);
</script>
<template>
  <slot v-if="$slots.default" :lesson="visible ? lesson : undefined" :dismiss="dismissLesson" />
  <PcWorkNotice v-else-if="visible && lesson && workNotice" kind="learning" :class="{'learning-prompt-route-compact':compactPrompt}" :compact="todoPrompt" :title="`第一次使用${lesson.title}？`" :message="lightTodoPrompt?undefined:`${lesson.steps.length} 步练习，使用示例数据。`">
    <template v-if="starNotice||!compactPrompt" #detail><small class="learning-reopen">随时从“使用教学”重新打开。</small></template>
    <router-link class="btn" :class="lightTodoPrompt?'notice-light':'primary'" :to="`/learn/${lesson.id}`">开始教学</router-link><button type="button" class="btn notice-quiet" @click="dismissLesson(lesson.id)">稍后再看</button>
  </PcWorkNotice>
  <aside v-else-if="visible && lesson" class="learning-prompt" aria-label="首次使用教学">
    <div class="learning-copy">
      <strong>第一次使用{{ lesson.title }}？</strong>
      <p>用“{{ lesson.example }}”练习 {{ lesson.steps.length }} 步，不会改变真实数据。</p>
      <small>随时从“使用教学”重新打开。</small>
    </div>
    <div class="learning-actions"><router-link class="btn primary" :to="`/learn/${lesson.id}`">开始教学</router-link><button type="button" class="btn" @click="dismissLesson(lesson.id)">稍后再看</button></div>
  </aside>
</template>
<style scoped>
.learning-prompt{margin:20px auto 0;max-width:1240px;padding:14px 18px;border:1px solid var(--line);border-radius:12px;background:var(--paper,#fff);display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.learning-prompt .learning-copy{display:grid;gap:3px;flex:1 1 240px;min-width:0}
.learning-prompt .learning-copy strong{font-size:1rem;font-weight:750;line-height:1.4}
.learning-prompt .learning-copy p{margin:0;color:var(--ink);font-size:.86rem;line-height:1.5}
.learning-prompt .learning-copy small{color:var(--muted);font-size:.78rem;line-height:1.45}
.learning-prompt .learning-actions{display:flex;gap:8px;flex-wrap:wrap}
.learning-prompt .learning-actions .btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
.learning-prompt .learning-actions .btn:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
@media(max-width:600px){.learning-prompt{margin:12px 16px 0;padding:14px;gap:10px}.learning-prompt .learning-actions{width:100%}.learning-prompt .btn{flex:1}}
.learning-reopen{display:block;margin-top:3px;color:var(--muted);font-size:.8rem;line-height:1.4}
</style>
