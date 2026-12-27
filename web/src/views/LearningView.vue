<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router';
import { advanceLesson, bindLearning, dismissLesson, learning, practiceLesson, previousLesson, restartLesson } from '@/learning';
import { freshPractice, isLesson, lessons, planPracticeValidation, stepReady, type LessonId, type Practice } from '@/learningModel';
import RestDaysPicker from '@/components/RestDaysPicker.vue';
import AiLearningPractice from '@/components/AiLearningPractice.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import TemplateLearningPractice from '@/components/TemplateLearningPractice.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import { usesAndroidPilotLayout, usesWebPilotLayout, usesWorkspaceLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import { validScheduleDate } from '@/scheduleWindow';
const route = useRoute(); const busy = ref(false); const title = ref<HTMLElement>(); const draft = ref<Practice>(freshPractice());
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout(route.path));
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout(route.path) || usesWebPilotLayout(route.path));
const lessonGroups=[
  {id:'core', title:'三种规划模式', items:lessons.filter(item=>['plan','route','todo'].includes(item.id))},
  {id:'advanced', title:'进阶练习', items:lessons.filter(item=>!['plan','route','todo'].includes(item.id))},
];
const blankPractice=JSON.stringify(freshPractice());
function courseState(id:LessonId){
  const state=learning.progress[id];
  if(state.completed)return {status:'已完成',action:'回顾教学'};
  const started=state.step>0||JSON.stringify(state.practice)!==blankPractice;
  return {status:started?`第 ${state.step+1} / 4 步`:'未开始',action:started?'继续练习':'开始练习'};
}
const lesson = computed(() => lessons.find(item => item.id === route.params.lesson));
const progress = computed(() => lesson.value ? learning.progress[lesson.value.id] : null);
const step = computed(() => progress.value?.step ?? 0);
const ready = computed(() => lesson.value && stepReady(lesson.value.id, step.value, draft.value));
const planSetup = computed(() => lesson.value?.id === 'plan' && step.value === 0);
const periodValidation = computed(() => planPracticeValidation(draft.value));
const validStart=computed(()=>validScheduleDate(draft.value.start)?draft.value.start:undefined);
const periodGuideVisible=computed(()=>!(periodValidation.value.errors.end&&periodValidation.value.days!==null));
const periodDescriptions=computed(()=>{
  const {name,start,end}=periodValidation.value.errors;
  return [name&&'practice-name-error',start&&'practice-start-error',end&&'practice-end-error',periodGuideVisible.value&&'practice-period-help'].filter(Boolean).join(' ');
});
const taskDateError=computed(()=>{
  const {start,end,taskDate,rest}=draft.value;
  if(!taskDate)return '请选择练习任务日期。';
  if(!validScheduleDate(taskDate)||taskDate<start||taskDate>end)return '任务日期必须在练习周期内。';
  if(rest.includes(new Date(taskDate+'T12:00:00Z').getUTCDay()||7))return '这一天是练习休息日，请选择计划日。';
  return '';
});
const saved = ref('');
// Prevent internal navigation from tearing down the editor while IndexedDB commits.
onBeforeRouteLeave(() => !busy.value);
onBeforeRouteUpdate(() => !busy.value);
function pendingSave(event: BeforeUnloadEvent) { if (busy.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(() => window.addEventListener('beforeunload', pendingSave));
onUnmounted(() => window.removeEventListener('beforeunload', pendingSave));
watch([() => route.params.lesson, () => learning.ready], async () => {
  await bindLearning(); draft.value = JSON.parse(JSON.stringify(progress.value?.practice ?? freshPractice())); saved.value = '';
}, { immediate: true });
async function saveDraft() { if (!lesson.value || busy.value) return; busy.value = true; try { await practiceLesson(lesson.value.id, JSON.parse(JSON.stringify(draft.value))); saved.value = learning.storageError ? '练习暂存在内存中，请保持页面打开。' : '练习已保存在当前设备。'; } finally { busy.value = false; } }
async function next() { if (!lesson.value || busy.value || !ready.value) return; busy.value = true; try { await practiceLesson(lesson.value.id, JSON.parse(JSON.stringify(draft.value))); await advanceLesson(lesson.value.id); saved.value = ''; await nextTick(); title.value?.focus(); } finally { busy.value = false; } }
async function back() { if (!lesson.value || busy.value) return; busy.value = true; try { await previousLesson(lesson.value.id); saved.value = ''; await nextTick(); title.value?.focus(); } finally { busy.value = false; } }
async function restart(id: LessonId) { busy.value = true; try { await restartLesson(id); draft.value = freshPractice(); saved.value = ''; await nextTick(); title.value?.focus(); } finally { busy.value = false; } }
function scheduleExample() { draft.value.rescheduled = true; }
const hints = computed(() => {
  if (lesson.value?.id === 'template') return ['选择周期计划或目标路线作为来源，给方法起一个容易找回的名称。模板属于本人，不是公共市场。','先看完整结构、阶段及依赖。保存模板不保存已完成进度、计时、私人复盘或整段AI对话。','用模板建立新副本，先核对名称与结构。周期计划还要选新周期和休息日；容纳不下时延长周期，不静默丢弃任务。','亲手修改来源，再完成副本第一项。观察模板、来源和副本互相独立；真实模板更新也不会改掉已经建立的计划。'];
  if (lesson.value?.id === 'ai') return ['用大白话说明目标、每次有多少时间、是否有期限。先阅读说明，再由你确认模式；推荐不是自动决定。', '示例回复只是草稿。亲手修改一处标题，学习先预览再调整；此练习不会调用收费 API。', '真实生成需要核对内容、勾选确认并点击“确认生成”。在此之前，AI 回复不会自动变成真实任务。', '从具体对象进入调整，先核对保留内容和修改内容。已经完成或有执行历史的事项受到保护；确认之前不会写入原计划。'];
  if (lesson.value?.id === 'plan') return ['给练习起个名称，选一个不超过 31 天的日期范围。真实计划可以更长。', '为这次练习至少选一天休息、留一天计划日。真实计划可以不设休息日，星期六和星期日不会默认休息。', '在周期内选一个非休息日，安排一条阅读任务。真实任务在计划的任务页添加；日程会按日期显示。', '勾选完成，看看进度如何改变。真实使用时也可以记录实际用时，再在统计与复盘中回顾。'];
  if (lesson.value?.id === 'route') return ['写下长期目标，例如“学会弹奏一首歌”。路线不要求每天执行，也不用设置结束日期。', '给一组步骤起阶段名称，例如“认识吉他”。阶段把相关步骤归在一起，不等同于某一天。', '这次选择明确依赖：先认识琴弦，再练习单音。真实路线支持灵活推进；只有设了前置依赖的步骤才要等待。', '完成前置步骤后，后一个步骤就可以开始。有空做一两步，忙的时候暂停，不会变成逾期的每日任务。'];
  if (lesson.value?.id === 'todo') return ['输入一件小事，例如“寄出资料”。待办不属于周期计划或目标路线。', '加一句提示，例如“确认收件地址”。真实使用也可以留空备注。', '勾选表示已经完成。真实待办默认只显示未完成，切换“状态”到“已完成”或“全部”可找回。', '临时改期很常见：在练习中取消完成并改到明天。真实页面中点击“编辑”，调整“安排日期”；随后切换查看日期。'];
  return ['真实离线前，先联网打开需要的列表、任务页或日期范围。没有缓存的内容不能凭空离线读取。', '练习模拟离线修改：内容先保存在这台设备，队列增加一项。本地保存不代表其他设备已经收到。', '模拟另一台设备也修改了同一项。联网后的版本冲突不会自动覆盖，需要在同步中心查看两份内容。', '比较两份标题，明确选择保留哪份。这个练习不会提交真实队列。真实使用请先核对内容，再同步等待项。'];
});
</script>
<template>
  <div class="page learning-page" :class="{'pc-learning-page':desk,'pc-learning-page--star':starSurfaces}">
    <header class="page-head">
      <div><p v-if="!desk" class="eyebrow">LEARN / PRACTICE</p><h1>使用教学</h1></div>
      <p v-if="!desk">先做一个小案例，再开始自己的计划。可以暂停，也可以随时重学。</p>
      <router-link v-else-if="route.params.lesson" class="btn" to="/learn">全部课程</router-link>
    </header>
    <p v-if="learning.storageError" class="error-text" role="alert">此设备无法保存教学进度，本次仍可练习；关闭页面后可能需要重来。真实业务数据不受此提示影响。</p>
    <p v-if="!learning.ready" role="status">正在读取教学进度…</p>
    <template v-else>
      <nav v-if="!desk" class="lesson-tabs" aria-label="教学课程"><router-link to="/learn" :aria-current="!route.params.lesson ? 'page' : undefined">全部课程</router-link><router-link v-for="item in lessons" :key="item.id" :to="`/learn/${item.id}`" :aria-current="lesson?.id === item.id ? 'page' : undefined">{{ item.title }}</router-link></nav>
      <div v-if="desk&&!route.params.lesson" class="pc-lesson-groups">
        <section v-for="group in lessonGroups" :key="group.id" class="pc-lesson-group" :class="`pc-lessons-${group.id}`" :aria-labelledby="`lesson-group-${group.id}`">
          <h2 :id="`lesson-group-${group.id}`">{{group.title}}</h2>
          <div class="pc-lesson-cards">
            <article v-for="item in group.items" :key="item.id" class="pc-lesson-card">
              <h3>{{item.title}}</h3>
              <p>{{item.summary}}</p>
              <p class="helper-text">{{item.example}}</p>
              <div class="pc-lesson-entry">
                <span>约 {{item.minutes}} 分钟</span><span>{{courseState(item.id).status}}</span>
                <router-link class="btn" :class="{primary:group.id==='core'}" :aria-label="`${item.title}：${courseState(item.id).action}`" :to="`/learn/${item.id}`">{{courseState(item.id).action}}</router-link>
              </div>
            </article>
          </div>
        </section>
      </div>
      <section v-else-if="!route.params.lesson" class="lesson-grid" aria-label="选择教学">
        <article v-for="(item,index) in lessons" :key="item.id" class="lesson-card"><span class="panel-number">{{ String(index + 1).padStart(2,'0') }}</span><h2>{{ item.title }}</h2><p>{{ item.summary }}</p><p class="helper-text">练习：{{ item.example }} · 约 {{ item.minutes }} 分钟</p><strong>{{ learning.progress[item.id].completed ? '已完成，可随时重学' : learning.progress[item.id].step ? `进度 ${learning.progress[item.id].step + 1} / 4` : '尚未完成' }}</strong><router-link class="btn primary" :to="`/learn/${item.id}`">{{ learning.progress[item.id].completed ? '回顾教学' : learning.progress[item.id].step ? '继续练习' : '开始练习' }}</router-link></article>
      </section>
      <p v-else-if="!isLesson(route.params.lesson)" class="empty">没有这节教学，请从上方课程重新选择。</p>
      <template v-else-if="lesson && progress">
        <div class="lesson-context"><p v-if="desk"><strong>{{lesson.title}} · {{lesson.example}}</strong><span>练习仅保存在本机，不影响真实计划。</span></p><p v-else><strong>独立练习区</strong> · 内容仅用于教学，不会写入真实计划、同步队列或云端。</p><router-link :class="{btn:desk}" :to="lesson.destination" @click="dismissLesson(lesson.id)">暂停，返回功能页</router-link></div>
        <section v-if="progress.completed" class="lesson-finished"><span v-if="!desk" class="panel-number">04 / 04</span><h2 ref="title" tabindex="-1">{{ lesson.title }}教学已完成</h2><p>你已完成“{{ lesson.example }}”。练习数据与真实数据互相独立。</p><p>{{ lesson.summary }}</p><h3>在真实页面怎么做</h3><ol><li v-for="instruction in lesson.usage" :key="instruction">{{ instruction }}</li></ol><div class="button-row"><router-link class="btn primary" :to="lesson.destination">去使用{{ lesson.title }}</router-link><button class="btn" :disabled="busy" @click="restart(lesson.id)">重新练习</button><router-link v-if="!desk" class="btn" to="/learn">返回课程列表</router-link></div></section>
        <div v-else class="lesson-layout">
          <aside class="lesson-instructions">
            <h2 v-if="desk" class="pc-step-list-heading">练习步骤</h2>
            <template v-else><p class="eyebrow">{{ lesson.example }}</p><span class="panel-number">{{ String(step + 1).padStart(2,'0') }} / 04</span><h2 ref="title" tabindex="-1">{{ lesson.steps[step] }}</h2><p>{{ hints[step] }}</p></template>
            <ol class="lesson-steps"><li v-for="(label,index) in lesson.steps" :key="label" :aria-current="index === step ? 'step' : undefined">{{ label }}<span>{{ index < step ? '已练习' : index === step ? '当前步骤' : desk?'尚未练习':'下一步' }}</span></li></ol>
          </aside>
          <form class="lesson-practice" @submit.prevent="next">
            <header v-if="desk" class="pc-step-heading"><span>第 {{step+1}} / {{lesson.steps.length}} 步</span><h2 ref="title" tabindex="-1">{{lesson.steps[step]}}</h2><p v-if="!planSetup">{{hints[step]}}</p></header>
            <h3 v-else>动手试一试</h3>
            <template v-if="lesson.id === 'plan'">
              <template v-if="step === 0">
                <div class="practice-field">
                  <label for="practice-plan-name">练习计划名称</label>
                  <input id="practice-plan-name" v-model="draft.name" maxlength="120" placeholder="七天阅读练习" required :aria-invalid="!!periodValidation.errors.name" :aria-describedby="periodValidation.errors.name ? 'practice-name-error' : undefined"/>
                  <p v-if="periodValidation.errors.name" id="practice-name-error" class="helper-text">{{ periodValidation.errors.name }}</p>
                </div>
                <div class="form-grid">
                  <div class="practice-field">
                    <ScheduleDatePicker v-if="desk" v-model="draft.start" label="练习开始日期" :disabled="busy" :invalid="!!periodValidation.errors.start" :described-by="periodValidation.errors.start?'practice-start-error':undefined" required/>
                    <template v-else><label for="practice-plan-start">练习开始日期</label>
                    <input id="practice-plan-start" v-model="draft.start" type="date" required :aria-invalid="!!periodValidation.errors.start" :aria-describedby="periodValidation.errors.start ? 'practice-start-error' : 'practice-period-help'"/></template>
                    <p v-if="periodValidation.errors.start" id="practice-start-error" class="helper-text">{{ periodValidation.errors.start }}</p>
                  </div>
                  <div class="practice-field">
                    <ScheduleDatePicker v-if="desk" v-model="draft.end" label="练习结束日期" :min="validStart" :max="periodValidation.latestEnd??undefined" :disabled="busy" :invalid="!!periodValidation.errors.end" :described-by="periodValidation.errors.end?'practice-end-error':'practice-period-help'" required/>
                    <template v-else><label for="practice-plan-end">练习结束日期</label>
                    <input id="practice-plan-end" v-model="draft.end" type="date" :min="draft.start" required :aria-invalid="!!periodValidation.errors.end" :aria-describedby="periodValidation.errors.end ? 'practice-end-error practice-period-help' : 'practice-period-help'"/></template>
                    <p v-if="periodValidation.errors.end" id="practice-end-error" :class="draft.end ? 'error-text' : 'helper-text'" :aria-live="desk?'polite':undefined">{{ periodValidation.errors.end }}</p>
                  </div>
                </div>
                <div v-if="!desk||periodGuideVisible" id="practice-period-help" class="practice-period helper-text">
                  <p>教学练习最多 31 天，包含开始和结束当天；正式周期计划可以更长。</p>
                  <p v-if="periodValidation.days !== null">当前选择 {{ periodValidation.days }} 天<span v-if="periodValidation.latestEnd">，结束日期最晚可选 {{ periodValidation.latestEnd }}</span>。</p>
                </div>
              </template>
              <template v-else-if="step === 1"><RestDaysPicker v-model="draft.rest" :wide="desk"/><p class="helper-text">练习需要至少一天休息和一天计划日；正式计划没有此限制。</p></template>
              <template v-else-if="step === 2"><label>练习任务标题<input v-model="draft.task" maxlength="120" placeholder="读书 20 分钟" required/></label>
                <ScheduleDatePicker v-if="desk" v-model="draft.taskDate" label="练习任务日期" :min="draft.start" :max="draft.end" :disabled="busy" :invalid="!!taskDateError" described-by="practice-task-date-help" required/>
                <label v-else>练习任务日期<input v-model="draft.taskDate" type="date" :min="draft.start" :max="draft.end" required/></label>
                <p id="practice-task-date-help" class="helper-text" :aria-live="desk?'polite':undefined">{{desk&&taskDateError&&draft.taskDate?taskDateError:'任务日期必须在周期内，而且不是刚才选的休息日。'}}</p>
              </template>
              <template v-else><div class="practice-record"><strong>{{ draft.name }}</strong><p>{{ draft.taskDate }} · {{ draft.task }}</p><label class="check"><input v-model="draft.done" type="checkbox"/>完成练习任务</label><p aria-live="polite">进度：{{ draft.done ? '1 / 1 已完成' : '0 / 1 已完成' }}</p></div></template>
            </template>
            <template v-else-if="lesson.id === 'route'">
              <label v-if="step === 0">练习目标名称<input v-model="draft.name" maxlength="120" placeholder="学会弹奏一首歌" required/></label>
              <label v-else-if="step === 1">练习阶段名称<input v-model="draft.stage" maxlength="120" placeholder="认识吉他" required/></label>
              <template v-else-if="step === 2"><div class="practice-record"><strong>{{ draft.stage }}</strong><p>步骤 1：认识六根琴弦</p><p>步骤 2：练习单音</p><label class="check"><input v-model="draft.prerequisite" type="checkbox"/>步骤 2 需要先完成步骤 1</label></div></template>
              <template v-else><div class="practice-record"><strong>{{ draft.name }} / {{ draft.stage }}</strong><label class="check"><input v-model="draft.done" type="checkbox"/>完成步骤 1：认识六根琴弦</label><p aria-live="polite">步骤 2：练习单音 · {{ draft.done ? '现在可以开始' : '等待步骤 1 完成' }}</p></div></template>
            </template>
            <template v-else-if="lesson.id === 'todo'">
              <label v-if="step === 0">练习待办标题<input v-model="draft.task" maxlength="120" placeholder="寄出资料" required/></label>
              <PlanGrowText v-else-if="step === 1" v-model="draft.note" label="练习待办备注" :maxlength="180" placeholder="确认收件地址" required/>
              <div v-else-if="step === 2" class="practice-record"><strong>{{ draft.task }}</strong><p>{{ draft.note }}</p><label class="check"><input v-model="draft.done" type="checkbox"/>完成练习待办</label><p aria-live="polite">{{ draft.done ? '已完成，可在已完成列表查看' : '未完成' }}</p></div>
              <div v-else class="practice-record"><strong>{{ draft.task }}</strong><p>{{ draft.rescheduled ? '安排：明天 · 未完成' : '安排：今天 · 已完成' }}</p><button type="button" class="btn" @click="scheduleExample">取消完成并改到明天（练习）</button></div>
            </template>
            <AiLearningPractice v-else-if="lesson.id === 'ai'" v-model="draft" :step="step" />
            <TemplateLearningPractice v-else-if="lesson.id === 'template'" v-model="draft" :step="step" />
            <template v-else>
              <label v-if="step === 0" class="check"><input v-model="draft.cached" type="checkbox"/>已在练习中联网打开这条任务</label>
              <template v-else-if="step === 1"><p>模拟离线：把“阅读”改为“阅读 20 分钟”。</p><button type="button" class="btn" @click="draft.queued = true">模拟离线保存</button><p aria-live="polite">{{ draft.queued ? '1 项本地操作 · 0 项冲突，其他设备尚未收到' : '0 项本地操作' }}</p></template>
              <template v-else-if="step === 2"><p>模拟恢复网络，发现另一台设备修改了同一条任务。</p><p>1 项本地操作 · 1 项待处理冲突</p><button type="button" class="btn" @click="draft.resolution = 'review'">查看两份内容</button><div v-if="draft.resolution === 'review'" class="practice-record"><p>本地：阅读 20 分钟</p><p>云端：阅读 30 分钟</p></div></template>
              <template v-else><div class="practice-record"><p>本地：阅读 20 分钟</p><p>云端：阅读 30 分钟</p><label class="check"><input v-model="draft.resolution" type="radio" value="cloud" name="resolution"/>保留云端版本（练习）</label><label class="check"><input v-model="draft.resolution" type="radio" value="local" name="resolution"/>保留本地版本（练习）</label><p v-if="['cloud','local'].includes(draft.resolution)" aria-live="polite">练习结果：{{ draft.resolution === 'cloud' ? '阅读 30 分钟' : '阅读 20 分钟' }} · 0 项本地操作、0 项冲突</p></div></template>
            </template>
            <p v-if="planSetup&&!desk" id="practice-next-help" class="helper-text" aria-live="polite" aria-atomic="true">{{ periodValidation.ready ? '填写完整，可以直接点击“下一步”，无需先保存练习。' : `暂不能继续：${periodValidation.reason}` }}</p>
            <p v-else-if="!planSetup&&!ready&&!(desk&&lesson.id==='plan'&&step===2&&draft.taskDate&&taskDateError)" class="helper-text">完成上面的操作后，才能继续下一步。</p>
            <p v-if="planSetup&&!desk" id="practice-save-help" class="helper-text">“保存练习”仅保留当前输入，不会解除日期限制或生成真实计划。</p>
            <p v-if="busy" role="status">正在保存练习，请稍候…</p><p v-else-if="saved" role="status">{{ saved }}</p>
            <div class="lesson-actions"><button type="button" class="btn" :disabled="busy || step === 0" @click="back">上一步</button><button type="button" class="btn" :disabled="busy" :aria-describedby="planSetup&&!desk ? 'practice-save-help' : undefined" @click="saveDraft">保存练习</button><button class="btn primary" :disabled="busy || !ready" :aria-describedby="planSetup?(desk?periodDescriptions:'practice-next-help'):undefined">{{ step === 3 ? '完成教学' : '下一步' }}</button></div>
          </form>
        </div>
      </template>
      <footer class="learning-footer">教学进度只保存在当前设备，并按服务器和账号隔离，不会跨设备同步。离开前点击“保存练习”可保留当前输入；卸载应用或清除浏览器数据可能会重置进度。</footer>
    </template>
  </div>
</template>
<style scoped>
.practice-field{display:grid;align-content:start;gap:10px;min-width:0}.practice-field p,.practice-period p{margin:0}.practice-period{display:grid;gap:6px;line-height:1.7}.practice-field .error-text{line-height:1.7;overflow-wrap:anywhere}
.lesson-tabs{display:flex;gap:0;border-bottom:1px solid #ddd;flex-wrap:wrap;margin-bottom:28px}.lesson-tabs a{padding:14px 18px;text-decoration:none;color:#555;border-bottom:3px solid transparent}.lesson-tabs a[aria-current=page]{color:#002fa7;border-color:#002fa7;font-weight:700}.lesson-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border-top:1px solid #ddd;border-left:1px solid #ddd}.lesson-card{padding:28px;border-right:1px solid #ddd;border-bottom:1px solid #ddd;display:flex;align-items:start;flex-direction:column;gap:12px}.lesson-card p,.lesson-card h2{margin:0}.lesson-card .btn{margin-top:auto}.lesson-context{display:flex;justify-content:space-between;align-items:center;gap:20px;background:#f1f4fb;padding:16px 20px;margin-bottom:24px}.lesson-context p{margin:0}.lesson-context a{flex-shrink:0}.lesson-layout{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);border:1px solid #ddd}.lesson-instructions{padding:28px;background:#f7f7f8;border-right:1px solid #ddd}.lesson-instructions>p{line-height:1.8}.lesson-steps{padding:0;list-style:none;margin:28px 0 0}.lesson-steps li{display:flex;justify-content:space-between;gap:12px;border-top:1px solid #ddd;padding:12px 0;color:#666}.lesson-steps span{font-size:12px;flex-shrink:0}.lesson-steps li[aria-current=step]{color:#002fa7;font-weight:700}.lesson-practice{display:flex;flex-direction:column;gap:20px;padding:28px;min-width:0}.lesson-practice h3{margin:0}.lesson-practice>label:not(.check),.lesson-practice>.form-grid>label{display:grid;gap:10px}.lesson-practice input:not([type=checkbox]):not([type=radio]),.lesson-practice textarea{min-width:0;width:100%}.lesson-practice .check{align-items:center}.lesson-practice .check input{width:20px;min-height:20px;flex-shrink:0}.practice-record{border:1px solid #ddd;padding:20px;overflow-wrap:anywhere}.lesson-actions{display:flex;gap:10px;flex-wrap:wrap;border-top:1px solid #ddd;padding-top:20px;margin-top:auto}.lesson-finished{padding:32px;border:1px solid #ddd}.lesson-finished .button-row{flex-wrap:wrap}.learning-footer{margin-top:28px;color:#666;font-size:13px;line-height:1.8}.learning-page h2:focus{outline:2px solid #002fa7;outline-offset:6px}
@media(max-width:700px){.lesson-tabs a{padding:12px 10px;font-size:14px}.lesson-grid,.lesson-layout{grid-template-columns:minmax(0,1fr)}.lesson-card{padding:20px}.lesson-context{align-items:start;flex-direction:column;gap:12px}.lesson-instructions{padding:20px;border-right:0;border-bottom:1px solid #ddd}.lesson-instructions .panel-number{font-size:36px}.lesson-steps{margin:16px 0 0}.lesson-practice{padding:20px}.lesson-actions .btn{flex:1;padding-left:10px;padding-right:10px;white-space:nowrap}.lesson-finished{padding:20px}.lesson-finished .btn{width:100%}.learning-page .form-grid{grid-template-columns:minmax(0,1fr)}}
</style>
<style scoped>
.pc-learning-page .page-head{align-items:center;gap:8px 16px;padding-block:10px;flex-wrap:wrap}
.pc-learning-page h1{font-size:clamp(1.35rem,3vw,1.9rem)}
.pc-learning-page a.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
.pc-learning-page :is(a,button):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-lesson-groups{display:grid;gap:14px;margin-top:14px}
.pc-lesson-group,.pc-learning-page :is(.lesson-layout,.lesson-finished){background:var(--paper);border:1px solid var(--line);border-radius:8px}
.pc-lesson-group>h2{margin:0;padding:12px 14px;border-bottom:1px solid var(--line);font-size:1.125rem}
.pc-lesson-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
.pc-lesson-card{display:flex;flex-direction:column;min-width:0;gap:4px;padding:10px 14px}
.pc-lesson-card+.pc-lesson-card{border-inline-start:1px solid var(--line)}
.pc-lesson-card :is(h3,p){margin:0}
.pc-lesson-card p{font-size:.875rem;overflow-wrap:anywhere}
.pc-lesson-entry{display:grid;grid-template-columns:max-content minmax(0,1fr) auto;align-items:center;gap:5px 8px;font-size:.8rem;color:var(--muted);margin-top:auto;padding-top:5px}
.pc-lesson-entry span{overflow-wrap:anywhere}
.pc-learning-page .lesson-context{margin:12px 0;padding:9px 12px;background:var(--blue-soft);gap:8px 14px}
.pc-learning-page .lesson-context span{display:block;color:var(--muted);font-size:.85rem}
.pc-learning-page .lesson-layout{grid-template-columns:minmax(12.5rem,1fr) minmax(0,2.7fr)}
.pc-learning-page .lesson-instructions{align-self:start;padding:14px;border-color:var(--line);border-bottom:1px solid var(--line);background:var(--paper);min-width:0}
.pc-step-list-heading{margin:0;font-size:1rem}
.pc-learning-page .lesson-steps{margin:10px 0 0}
.pc-learning-page .lesson-steps li{padding:8px 0}
.pc-learning-page .lesson-practice{padding:14px;gap:12px}
.pc-step-heading span{color:var(--blue);font-size:.8rem;font-weight:700;font-variant-numeric:tabular-nums}
.pc-step-heading h2{margin:4px 0;scroll-margin-top:85px}
.pc-step-heading p,.pc-learning-page .lesson-practice>p{margin:0}
.pc-learning-page .lesson-actions{padding-top:10px}
.pc-learning-page .lesson-finished{padding:16px}
@media(max-width:760px){
  .pc-lesson-cards,.pc-learning-page .lesson-layout{grid-template-columns:minmax(0,1fr)}
  .pc-lesson-card+.pc-lesson-card{border-inline-start:0;border-top:1px solid var(--line)}
  .pc-learning-page .lesson-instructions{order:2;border:0;border-top:1px solid var(--line)}
  .pc-learning-page .lesson-actions .btn{flex:0 1 auto}
}
@media(min-width:761px) and (max-width:1100px){.pc-lesson-entry{grid-template-columns:max-content minmax(0,1fr)}.pc-lesson-entry a{grid-column:1/-1;justify-self:start}}
.pc-learning-page--star{
  --learn-star-band:#f5edf8;--learn-star-border:#d6c6e4;--learn-star-ink:#513280;--learn-star-accent:#533487;
}
.pc-learning-page--star .page-head{
  padding:14px 16px;border:1px solid var(--learn-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--learn-star-band));
}
.pc-learning-page--star :is(h1,h2,.pc-lesson-card h3,.pc-step-heading span){color:var(--learn-star-ink)}
.pc-learning-page--star :is(.pc-lesson-group,.lesson-layout,.lesson-finished){border-color:var(--learn-star-border);border-radius:10px}
.pc-learning-page--star :is(.pc-lesson-group>h2,.lesson-context,.pc-step-heading,.practice-record){background:var(--learn-star-band);border-color:var(--learn-star-border)}
.pc-learning-page--star .pc-step-heading{padding:8px 12px;border:1px solid var(--learn-star-border);border-radius:8px}
.pc-learning-page--star .lesson-context{border:1px solid var(--learn-star-border);border-radius:8px}
.pc-learning-page--star :is(.pc-lesson-card,.lesson-instructions,.lesson-steps li,.lesson-actions){border-color:var(--learn-star-border)}
.pc-learning-page--star .lesson-steps li[aria-current=step]{
  padding-inline:8px;border-radius:6px;background:var(--learn-star-accent);color:#fff;
}
.pc-learning-page--star .lesson-steps li[aria-current=step] span{color:inherit}
.pc-learning-page--star .lesson-practice input:not([type=checkbox],[type=radio],[aria-invalid=true]){border-color:var(--learn-star-border)}
.pc-learning-page--star .lesson-practice .check input{accent-color:var(--learn-star-accent)}
.pc-learning-page--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true],[aria-expanded=true])){
  color:var(--learn-star-ink);border-color:var(--learn-star-border);background:var(--paper);
}
.pc-learning-page--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true],[aria-expanded=true]):hover){background:var(--learn-star-band);border-color:var(--learn-star-ink)}
.pc-learning-page--star :deep(.btn.primary:not(.danger,:disabled)){color:#fff;background:var(--learn-star-accent);border-color:var(--learn-star-accent)}
.pc-learning-page--star :deep(.btn.primary:not(.danger,:disabled):hover){background:#43276f;border-color:#43276f}
.pc-learning-page--star :deep(:is(a,button,summary,input):focus-visible){outline:2px solid #2557bd;outline-offset:2px}
</style>
