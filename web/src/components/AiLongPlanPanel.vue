<script setup lang="ts">
import ThemeStatusIcon from '@/ui-foundation/ThemeStatusIcon.vue';
import {computed,ref,watch} from 'vue';
import {aiOutlineCoverage,type AiDraft,type AiSession} from '@/aiPlanning';
import PlanGrowText from './PlanGrowText.vue';
const props=defineProps<{session:AiSession;draft:AiDraft;disabled:boolean;dirty:boolean;canCall:boolean;desktopSimple?:boolean;automatic?:boolean;automationBusy?:boolean}>();
const emit=defineEmits<{start:[string];send:[];manual:[];change:[];automation:[boolean]}>();
const coverageEdit=ref<string|null>(null),confirmed=ref(false),autoConfirmed=ref(false);
const suggestedCoverage=computed(()=>props.session.outlineOnly?aiOutlineCoverage(props.draft,props.session.coverage):'');
const coverage=computed({get:()=>coverageEdit.value??suggestedCoverage.value,set:(value:string)=>{coverageEdit.value=value;}});
watch(()=>props.session.id,()=>{coverageEdit.value=null;confirmed.value=false;autoConfirmed.value=false;});
watch(coverage,()=>{confirmed.value=false;});
const next=computed(()=>props.session.longPlan?.batches.find(b=>!b.complete));
const items=computed(()=>props.draft.items.filter(i=>next.value?.itemIds.includes(i.localId)));
const plannedDates=computed(()=>new Set(props.draft.items.map(i=>i.dueDate).filter(Boolean)).size);
const autoRunning=computed(()=>props.session.longPlan?.autoState==='RUNNING');
const canSend=computed(()=>!props.disabled&&!props.dirty&&props.canCall&&!!props.session.longPlan
  &&props.session.longPlan.submissions<props.session.longPlan.maxSubmissions&&Date.parse(props.session.longPlan.expiresAt)>Date.now());
function startAutomation() {
  if (!canSend.value || !autoConfirmed.value) return;
  autoConfirmed.value = false;
  emit('automation', true);
}
</script>
<template>
<section class="long-plan" aria-label="长规划分批细化">
<h3>长规划 · 大纲与分批细化</h3><p>{{draft.items.length}} / 100项 · {{draft.stages.length}} / 30阶段<span v-if="draft.mode==='PLAN'"> · {{draft.startDate}} 至 {{draft.endDate}} · 有事项的日期 {{plannedDates}} 天（不是整个周期的覆盖证明）</span></p>
<template v-if="!session.longPlan">
  <p>当前是待细化的大纲。先核对日期、内容、阶段和依赖。最多 100 项，每批细化最多 10 项。细化时可改标题、说明和参考时长。</p>
  <div class="outline-confirmation">
    <PlanGrowText v-if="desktopSimple" v-model="coverage" label="我确认的大纲覆盖范围" :maxlength="1000" :disabled="disabled" placeholder="例如：覆盖 10 月到 11 月的 Java 基础学习，周日休息。"/>
    <label v-else>我确认的大纲覆盖范围<textarea v-model="coverage" maxlength="1000" rows="3" :disabled="disabled" placeholder="例如：覆盖 10 月到 11 月的 Java 基础学习，周日休息。"/></label>
    <label class="consent"><input v-model="confirmed" type="checkbox" :disabled="disabled"/><span>{{automatic?'我已逐项核对完整大纲，同意按下述总预算分批。':'已逐项核对完整大纲，同意按下述总预算分批，每批由我单独发送。'}}</span></label>
    <p class="helper-text">最多 10 批、12 次提交（失败也占预留预算）和 24 次上游调用（含修复）。预留输入 1536000 / 输出 98304 Token，累计调用时间上限 24 分钟，7 天到期。每批成功计 1 次每日额度。手动细化不调用 AI。</p>
    <div><button class="btn" :disabled="disabled||dirty||!confirmed||!coverage.trim()" @click="emit('start',coverage)">确认大纲，开启分批（不调用 AI）</button></div>
  </div>
</template>
<template v-else>
  <p role="status"><ThemeStatusIcon name="ai"/>{{session.longPlan.coverage}} · 已完成 {{session.longPlan.batches.filter(b=>b.complete).length}} / {{session.longPlan.batches.length}} 批 · {{session.longPlan.complete?'可核对整份草稿':autoRunning?'自动分批进行中':session.longPlan.autoState==='PAUSED'?'自动分批已暂停':'待细化'}}</p>
  <details><summary>分批预算</summary><p>已预留 {{session.longPlan.submissions}} / {{session.longPlan.maxSubmissions}} 次提交，{{session.longPlan.reservedCalls}} / {{session.longPlan.maxCalls}} 次上游；输入 {{session.longPlan.reservedInputTokens}} / {{session.longPlan.maxInputTokens}}、输出 {{session.longPlan.reservedOutputTokens}} / {{session.longPlan.maxOutputTokens}} Token。累计调用时间已预留 {{session.longPlan.reservedComputeSeconds}} / {{session.longPlan.maxComputeSeconds}} 秒。到期 {{new Date(session.longPlan.expiresAt).toLocaleString('zh-CN')}}；重开不会重置预算。</p></details>
  <ol class="batches"><li v-for="batch in session.longPlan.batches" :key="batch.number">第 {{batch.number}} 批 · {{batch.itemIds.length}} 项 · {{batch.complete?'已完成':batch.lastState==='UNKNOWN'?'结果未知，请先核对':batch.lastState==='FAILED'?'失败，原内容保留':batch.lastState==='RUNNING'?'细化中':batch.lastState==='QUEUED'?'等待处理':'待细化'}}</li></ol>
  <template v-if="next">
    <p>第 {{next.number}} 批：{{items.map(i=>i.title).join('、')}}。</p>
    <div v-if="automatic" class="outline-confirmation">
      <template v-if="autoRunning">
        <p class="helper-text">暂停后，正在处理的一批会结束，后续批次暂停。</p>
        <div><button type="button" class="btn" :disabled="automationBusy" @click="emit('automation',false)">暂停自动分批</button></div>
      </template>
      <template v-else>
        <label class="consent"><input v-model="autoConfirmed" type="checkbox" :disabled="!canSend||automationBusy"/><span>同意自动发送未完成批次，直到完成、失败、暂停或达到剩余预算。每批成功计 1 次每日额度。</span></label>
        <div><button type="button" class="btn primary" :disabled="!canSend||automationBusy||!autoConfirmed" @click="startAutomation">{{session.longPlan.autoState==='PAUSED'?'继续自动分批':'启动自动分批'}}</button></div>
      </template>
    </div>
    <div v-if="!autoRunning" class="outline-confirmation"><div><button class="btn" :disabled="!canSend||automationBusy" @click="emit('send')">发送第{{next.number}}批给 AI</button></div>
      <details><summary>手动补齐本批（不调用 AI）</summary><fieldset :disabled="disabled||automationBusy"><article v-for="item in items" :key="item.localId"><label>细化标题<input v-model="item.title" maxlength="180" @input="emit('change')"/></label><PlanGrowText v-if="desktopSimple" v-model="item.note" label="细化说明" :maxlength="2000" @update:model-value="emit('change')"/><label v-else>细化说明<textarea v-model="item.note" maxlength="2000" rows="3" @input="emit('change')"/></label><label>参考分钟<input v-model.number="item.plannedMinutes" type="number" :min="draft.mode==='TODO'?0:1" max="1440" @input="emit('change')"/></label></article><p>确认本批内容已细化完成？此操作只保存对话草稿。</p><button class="btn" @click="emit('manual')">确认手动完成本批</button></fieldset></details>
    </div>
  </template>
</template>
</section>
</template>
<style scoped>
.long-plan{border:1px solid var(--line);padding:16px;min-width:0}.long-plan h3{font-size:1rem;margin-top:0}.long-plan p,.long-plan li{font-size:.8rem;line-height:1.8;overflow-wrap:anywhere}.long-plan label:not(.consent){display:grid;gap:8px;font-size:.8rem;margin:12px 0;font-weight:700}.long-plan textarea,.long-plan input:not([type=checkbox]){width:100%;box-sizing:border-box}.consent{display:flex;gap:10px;align-items:flex-start;font-size:.8rem;line-height:1.8}.consent input{flex:0 0 20px;width:20px;height:20px;margin-top:4px}.long-plan fieldset{border:0;padding:0;min-width:0}.long-plan article{border-top:1px solid var(--line);padding-top:12px}.long-plan summary{min-height:44px;line-height:1.8;padding:12px 0;cursor:pointer;font-size:.85rem}.batches{padding-left:20px}
.outline-confirmation{display:grid;gap:14px;margin-top:16px;min-width:0}
.outline-confirmation>p,.long-plan .outline-confirmation>label:not(.consent){margin:0}
.outline-confirmation .consent{padding:10px 12px;border:1px solid var(--line);border-radius:8px}
.outline-confirmation .btn{max-width:100%;white-space:normal}
</style>
