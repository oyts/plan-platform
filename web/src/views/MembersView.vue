<script setup lang="ts">
import { computed,onMounted,onUnmounted, reactive, ref,watch } from 'vue';
import axios from 'axios';
import { api, apiMessage } from '@/api/client';
import type { Invitation } from '@/types';
import AppSheet from '@/components/AppSheet.vue';
import PlanConfirm from '@/components/PlanConfirm.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import OperationsView from '@/views/OperationsView.vue';
import {invitationState,invitationWait} from '@/adminCenter';
import { usesAdminWorkspaceLayout } from '@/workspaceLayout';
import { useStarboundFields } from '@/ui-foundation/starboundFields';

const rows = ref<Invitation[]>([]); const error = ref(''); const message = ref(''); const busy = ref(false); const oneTimeLink = ref(''); const draft = reactive({ email: '', expiresInHours: 168 });
const creating = ref(false); const loading = ref(true);
const desk=computed(usesAdminWorkspaceLayout),panel=ref<'INVITES'|'MEMBERS'|'AUDIT'>('INVITES'),visited=ref(false);
const starSurfaces=useStarboundFields();
const listError=ref(''),filter=ref(''),page=ref(0),revokeTarget=ref<Invitation|null>(null),revokeError=ref(''),linkView=ref(false),renewing=ref(false);
const PAGE_SIZE=6, sectionTabs=[{key:'INVITES',label:'邀请记录'},{key:'MEMBERS',label:'成员状态'},{key:'AUDIT',label:'操作记录'}] as const;
const colors={'有效':'#047857','已接受':'#002FA7','已过期':'#98610A','已撤销':'#64748B'} as const;
const choices=[{value:'',label:'全部状态'},...Object.keys(colors).map(value=>({value,label:value}))];
const filtered=computed(()=>filter.value?rows.value.filter(row=>status(row)===filter.value):rows.value);
const pages=computed(()=>Math.max(1,Math.ceil(filtered.value.length/PAGE_SIZE)));
const shown=computed(()=>filtered.value.slice(page.value*PAGE_SIZE,(page.value+1)*PAGE_SIZE));
watch(filter,()=>page.value=0);
watch(pages,count=>{page.value=Math.min(page.value,count-1);});
function showPanel(key:typeof panel.value){panel.value=key;if(key!=='INVITES')visited.value=true;}
const now=ref(Date.now()),uncertain=ref(false);let pending:{email:string;expiresInHours:number;operationKey:string}|null=null;let timer:ReturnType<typeof setInterval>|undefined;
function remaining(row:Invitation){return Math.max(0,...rows.value.filter(r=>r.email===row.email).map(r=>invitationWait(r.retryAt,now.value)));}
async function load() { rows.value = (await api.get<Invitation[]>('/admin/invitations')).data; }
let listRevision=0;
async function readList(){const revision=++listRevision;loading.value=true;listError.value='';try{const {data}=await api.get<Invitation[]>('/admin/invitations');if(revision===listRevision)rows.value=data;}catch(reason){if(revision===listRevision)listError.value=apiMessage(reason);}finally{if(revision===listRevision)loading.value=false;}}
function createInvite(){linkView.value=false;renewing.value=false;if(!uncertain.value){error.value='';message.value='';}creating.value=true;}
function openLink(){linkView.value=true;creating.value=true;}
function status(row: Invitation) {return invitationState(row,now.value);}
async function create() {if(busy.value||desk.value&&linkView.value)return;busy.value=true;error.value='';message.value='';oneTimeLink.value='';pending??={...draft,operationKey:crypto.randomUUID()};try{const {data}=await api.post<Invitation>('/admin/invitations',pending);draft.email='';oneTimeLink.value=data.registrationUrl??'';linkView.value=desk.value;message.value=data.replayed?'本次请求此前已创建成功，未再次发信。备用链接只在首次返回时显示；如遗失请等待冷却后重新邀请。':data.deliveryStatus==='SENT'?'邀请已创建，邮件已交给发件服务；这不保证对方已经收信。':'邀请已创建，但邮件投递不可用；本次备用注册链接只显示一次，请通过可信渠道发送。';pending=null;uncertain.value=false;await readList();}catch(reason){uncertain.value=!(axios.isAxiosError(reason)&&[400,401,403,409,429].includes(reason.response?.status??0));if(!uncertain.value)pending=null;error.value=apiMessage(reason)+(uncertain.value?' 发送结果尚未确认；原请求编号保留，只能原样重试，不会自动发信。':'');}finally{busy.value=false;}}
async function revoke(row: Invitation) { if (!confirm(`撤销给 ${row.email} 的邀请？`)) return; busy.value = true; try { await api.delete(`/admin/invitations/${row.id}`); await load(); } catch (reason) { error.value = apiMessage(reason); } finally { busy.value = false; } }
function askRevoke(row:Invitation){revokeError.value='';revokeTarget.value=row;}
async function revokeConfirmed(){const row=revokeTarget.value;if(!row||busy.value)return;busy.value=true;revokeError.value='';try{await api.delete(`/admin/invitations/${row.id}`);revokeTarget.value=null;message.value='邀请已撤销。';await readList();}catch(reason){revokeError.value=apiMessage(reason);}finally{busy.value=false;}}
async function copyLink() { try { await navigator.clipboard.writeText(oneTimeLink.value); message.value = '注册链接已复制。'; } catch { error.value = '浏览器无法访问剪贴板，请手动复制链接。'; } }
function renew(row:Invitation){if(uncertain.value||remaining(row)>0||(!desk.value&&!confirm(`为 ${row.email} 创建新邀请？该邮箱尚有效的旧邀请将失效。`)))return;pending=null;draft.email=row.email;linkView.value=false;renewing.value=desk.value;if(!desk.value)oneTimeLink.value='';error.value='';message.value=desk.value?'':'请确认邮箱与有效期，然后创建新邀请。旧链接只在新邀请创建成功后失效。';creating.value=true;}
onMounted(readList);
onMounted(()=>{timer=setInterval(()=>now.value=Date.now(),1000);});onUnmounted(()=>clearInterval(timer));
</script>
<template>
  <div class="page members-page" :class="{'pc-members':desk,'pc-members--star':starSurfaces}">
    <template v-if="desk">
      <header class="members-heading"><div><h1>成员与邀请</h1><p>管理注册链接、成员登录状态和变更记录。</p></div><button class="btn primary" type="button" :disabled="busy" @click="createInvite">{{uncertain?'核对上次邀请':'创建邀请'}}</button></header>
      <nav class="members-tabs" aria-label="成员与邀请功能"><button v-for="item in sectionTabs" :key="item.key" class="btn" type="button" :aria-pressed="panel===item.key" @click="showPanel(item.key)">{{item.label}}</button></nav>
      <div v-if="oneTimeLink && !creating" class="members-link-reminder compact-link"><p>本次注册链接只在当前页面保留。</p><button class="btn" @click="openLink">查看本次注册链接</button></div>
      <section v-show="panel==='INVITES'" class="pc-invitation-ledger" aria-labelledby="pc-invitation-ledger-title">
        <header class="invite-ledger-head"><div><h2 id="pc-invitation-ledger-title">最近邀请记录</h2><p v-if="!loading&&!listError">显示最近最多 200 条 · {{filtered.length}} 条{{filter?'符合筛选':'记录'}}</p></div>
          <div class="invite-filter-page"><ScheduleSelect v-model="filter" label="邀请状态" :options="choices" :disabled="loading||!!listError"/>
            <div v-if="!loading&&!listError&&pages>1" class="invite-pager" aria-label="邀请记录分页"><button class="btn" type="button" :disabled="page===0" @click="page--">上一页</button><span aria-live="polite">{{page+1}} / {{pages}} 页</span><button class="btn" type="button" :disabled="page+1>=pages" @click="page++">下一页</button></div>
          </div>
        </header>
        <p v-if="error && !creating" class="error-text" role="alert">{{error}}</p><p v-if="message && !creating" class="helper-text" role="status">{{message}}</p>
        <p v-if="loading" class="empty" role="status">正在读取邀请…</p>
        <div v-else-if="listError" class="invite-read-error"><p class="error-text" role="alert">读取邀请失败：{{listError}}</p><button class="btn" type="button" @click="readList">重试读取邀请</button></div>
        <p v-else-if="!filtered.length" class="empty">{{filter?'没有符合该状态的邀请。':'还没有邀请记录。'}}</p>
        <div v-else class="pc-invite-list">
          <div class="pc-invite-columns" aria-hidden="true"><span>受邀邮箱 / 邮件投递</span><span>状态</span><span>到期时间 / 创建人</span><span>操作</span></div>
          <ul class="pc-invite-rows" aria-label="邀请列表"><li v-for="row in shown" :key="row.id">
            <div><strong>{{row.email}}</strong><small>{{row.deliveryStatus==='SENT'?'发件服务已接受':row.deliveryStatus==='FALLBACK'?'邮件未送出':'历史投递状态未知'}}</small></div>
            <PlanTagPill :name="status(row)" :color="colors[status(row)]"/>
            <div><time :datetime="row.expiresAt">{{new Date(row.expiresAt).toLocaleString('zh-CN')}}</time><small>创建人：{{row.createdBy}}</small></div>
            <div class="pc-invite-actions"><button v-if="!row.acceptedAt" class="btn" type="button" :aria-label="`重新邀请 ${row.email}`" :disabled="busy||uncertain||remaining(row)>0" @click="renew(row)">{{remaining(row)>0?`${remaining(row)}秒后重邀`:'重新邀请'}}</button><button v-if="status(row)==='有效'" class="btn danger" type="button" :aria-label="`撤销 ${row.email} 的邀请`" :disabled="busy" @click="askRevoke(row)">撤销</button></div>
          </li></ul>
        </div>
      </section>
      <OperationsView v-if="visited" v-show="panel!=='INVITES'" section="members" :member-panel="panel==='AUDIT'?'AUDIT':'MEMBERS'"/>
      <PlanConfirm :open="!!revokeTarget" title="撤销邀请" :message="`撤销给 ${revokeTarget?.email??''} 的邀请？撤销后原链接无法用于注册。`" action="撤销邀请" :busy="busy" :error="revokeError" @close="revokeTarget=null" @confirm="revokeConfirmed"/>
    </template>
    <template v-else>
    <header class="page-head"><div><h1>成员与邀请</h1><p>管理邀请，不查看成员的私人计划。周期计划、目标路线与今日待办始终属于各自账号。</p></div><button class="btn primary" :disabled="busy" @click="creating = true">{{uncertain?'核对上次邀请':'创建邀请'}}</button></header>
    <p v-if="(error||listError) && !creating" class="error-text" role="alert">{{ error||listError }}</p><p v-if="message && !creating" class="helper-text" role="status">{{ message }}</p>
    <div v-if="oneTimeLink && !creating" class="members-link-reminder"><p>本次注册链接只在当前页面保存，请及时发送给受邀人。</p><button class="btn" @click="creating = true">查看本次注册链接</button></div>
    <section class="section invitation-ledger" aria-labelledby="invitation-ledger-title">
      <header class="section-title"><h2 id="invitation-ledger-title">最近邀请记录（最多200条）</h2><span :aria-label="`${rows.length} 条邀请`">{{ rows.length }}</span></header>
      <p v-if="loading" class="empty" role="status">正在读取邀请…</p>
      <template v-else-if="rows.length">
        <div class="table-scroll invitation-table"><table><thead><tr><th>受邀邮箱</th><th>状态／重新邀请</th><th>到期时间</th><th>创建人</th><th>操作</th></tr></thead><tbody><tr v-for="row in rows" :key="row.id"><td>{{ row.email }}</td><td><div class="invitation-inline"><span>{{status(row)}}</span><button v-if="!row.acceptedAt" class="btn" :aria-label="`重新邀请 ${row.email}`" :disabled="busy||uncertain||remaining(row)>0" @click="renew(row)">{{remaining(row)>0?`${remaining(row)}秒后重邀`:'重新邀请'}}</button></div><small>{{row.deliveryStatus==='SENT'?'发件服务已接受':row.deliveryStatus==='FALLBACK'?'创建成功，邮件未送出':'历史投递状态未知'}}</small></td><td>{{ new Date(row.expiresAt).toLocaleString('zh-CN') }}</td><td>{{ row.createdBy }}</td><td><button v-if="status(row)==='有效'" class="text-btn danger-text" :disabled="busy" @click="revoke(row)">撤销</button></td></tr></tbody></table></div>
        <div class="invitation-cards"><article v-for="row in rows" :key="row.id" class="invitation-card"><header><span class="invitation-status" :class="{ active: status(row)==='有效' }">{{ status(row) }}</span><button v-if="!row.acceptedAt" class="btn" :aria-label="`重新邀请 ${row.email}`" :disabled="busy||uncertain||remaining(row)>0" @click="renew(row)">{{remaining(row)>0?`${remaining(row)}秒后重邀`:'重新邀请'}}</button><button v-if="status(row)==='有效'" class="btn danger" :disabled="busy" @click="revoke(row)">撤销</button></header><h3>{{ row.email }}</h3><dl><div><dt>到期时间</dt><dd>{{ new Date(row.expiresAt).toLocaleString('zh-CN') }}</dd></div><div><dt>创建人</dt><dd>{{ row.createdBy }}</dd></div><div><dt>邮件投递</dt><dd>{{row.deliveryStatus==='SENT'?'发件服务已接受':row.deliveryStatus==='FALLBACK'?'未送出，首次返回备用链接':'历史状态未知'}}</dd></div></dl></article></div>
      </template>
      <p v-else-if="!error&&!listError" class="empty">还没有邀请记录。创建邀请后，受邀人可使用链接注册。</p>
    </section>
    <p class="helper-text">链接过期或丢失时，可重新邀请同一邮箱；创建成功会使该邮箱旧的有效邀请失效，已注册账号请使用找回密码。</p>
    <OperationsView section="members"/>
    </template>
    <AppSheet :open="creating" :title="desk&&linkView?'邀请结果':desk&&uncertain?'核对上次邀请':'创建邀请'" title-id="invite-editor-title" :busy="busy" :initial-focus="desk&&!uncertain&&!linkView?'input[type=email]':undefined" @close="creating = false"><form class="sheet-form invitation-editor" :class="{compact:desk}" @submit.prevent="create">
      <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="message" class="helper-text" role="status">{{ message }}</p>
      <p v-if="desk&&renewing&&!linkView&&!uncertain" class="helper-text">请确认邮箱与有效期。新邀请创建成功后，该邮箱尚有效的旧链接会失效。</p>
      <template v-if="!desk||!linkView"><label>受邀邮箱<input v-model="draft.email" :disabled="busy||uncertain" type="email" autocomplete="email" inputmode="email" required /></label><label>有效小时数<input v-model.number="draft.expiresInHours" :disabled="busy||uncertain" type="number" min="1" max="720" inputmode="numeric" required /></label><p class="helper-text">{{desk?'有效期 1–720 小时，默认 7 天。同一邮箱两次邀请至少间隔 60 秒。':'邀请有效期为1至720小时，默认7天；同邮箱60秒冷却。结果不确定时只重试同一编号，不自动重发。'}}</p></template>
      <div v-if="oneTimeLink&&(!desk||linkView)" class="invitation-link"><label>一次性注册链接<textarea :value="oneTimeLink" readonly rows="3" /></label><button class="btn" type="button" @click="copyLink">复制链接</button></div>
      <div class="button-row sheet-actions"><button class="btn" type="button" :disabled="busy" @click="creating = false">关闭</button><button v-if="!desk||!linkView" class="btn primary" :disabled="busy">{{ busy ? '正在创建…' : desk&&uncertain?'按原编号重试':'创建邀请' }}</button></div>
    </form></AppSheet>
  </div>
</template>
<style scoped>
.pc-members{display:grid;gap:12px;align-content:start;min-width:0}.members-heading,.invite-ledger-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px}.members-heading,.pc-invitation-ledger{border:1px solid var(--line);border-radius:10px;background:var(--paper);min-width:0}.members-heading h1,.invite-ledger-head h2,.members-heading p,.invite-ledger-head p{margin:0}.members-heading h1{font-size:1.4rem}.invite-ledger-head h2{font-size:1rem}.members-heading p,.invite-ledger-head p{color:var(--muted);font-size:.8rem;margin-top:4px}.members-tabs,.invite-filter-page,.invite-pager,.pc-invite-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.members-tabs .btn[aria-pressed=true]{border-color:var(--blue);color:var(--blue);background:var(--blue-soft,#eaf0ff);font-weight:700}.invite-filter-page{align-items:end}.invite-filter-page :deep(.schedule-select){min-width:122px}.invite-pager{font-variant-numeric:tabular-nums}.pc-invite-columns,.pc-invite-rows li{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(74px,.55fr) minmax(0,1fr) minmax(150px,auto);align-items:center;gap:12px;padding:9px 14px;border-top:1px solid var(--line);overflow-wrap:anywhere}.pc-invite-columns{background:#f7f7f8;color:var(--muted);font-size:.78rem}.pc-invite-rows{list-style:none;padding:0;margin:0}.pc-invite-rows strong,.pc-invite-rows time{font-size:.88rem}.pc-invite-rows time{font-variant-numeric:tabular-nums}.pc-invite-rows small{display:block;color:var(--muted);margin-top:3px}.pc-invite-actions{justify-content:flex-end}.pc-invite-actions .btn,.invite-pager .btn{min-height:34px;padding-inline:8px}.pc-invite-columns>span:last-child{text-align:right}.pc-invitation-ledger>.empty,.pc-invitation-ledger>.error-text,.pc-invitation-ledger>.helper-text,.invite-read-error{margin:0;padding:12px 14px}.invite-read-error p{margin:0 0 8px}.compact-link{margin:0;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}.compact-link p{margin:0}.invitation-editor.compact{gap:12px}
@media(max-width:920px){.pc-invite-columns{display:none}.pc-invite-rows li{grid-template-columns:minmax(0,1fr) auto}.pc-invite-actions{grid-column:2}.pc-invite-rows li>:nth-child(2){justify-self:end}}
@media(max-width:500px){.pc-invite-actions{grid-column:1/-1;justify-content:flex-start}}
.invitation-inline{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.invitation-inline .btn{min-height:44px}.invitation-table small{display:block;color:var(--muted);font-size:.75rem;margin-top:8px}.invitation-card>header{flex-wrap:wrap}
.members-page .page-head p{max-width:640px;margin-bottom:0}.members-page .page-head>.btn{flex-shrink:0;min-height:44px}.invitation-ledger,.invitation-table{min-width:0;max-width:100%}.invitation-cards{display:none}.invitation-table td{overflow-wrap:anywhere}.invitation-editor{display:grid;gap:16px}.invitation-editor>label,.invitation-link label{display:grid;gap:8px;color:var(--muted);font-size:.8rem;font-weight:700}.invitation-editor .helper-text{margin:0}.invitation-link{display:grid;gap:12px;padding-top:16px;border-top:1px solid var(--line)}.invitation-link textarea{font-size:.8rem;overflow-wrap:anywhere}.invitation-link>.btn{justify-self:start;min-height:44px}.members-link-reminder{margin-top:18px;padding:16px;border:1px solid var(--line);background:var(--paper)}.members-link-reminder p{font-size:.85rem;color:var(--muted)}
@media(max-width:900px),(max-height:500px) and (pointer:coarse){
  .members-page .page-head{grid-template-columns:minmax(0,1fr);gap:16px}.members-page .page-head>.btn{justify-self:stretch}.invitation-ledger{margin-top:18px}.invitation-ledger .section-title{padding:16px;align-items:center;gap:12px}.invitation-ledger h2{font-size:1rem}.invitation-ledger .section-title>span{font-size:1.5rem;font-variant-numeric:tabular-nums}.invitation-table{display:none}.invitation-cards{display:grid}.invitation-card{min-width:0;padding:16px;border-bottom:1px solid var(--line)}.invitation-card:last-child{border-bottom:0}.invitation-card>header{display:flex;justify-content:space-between;align-items:center;gap:12px}.invitation-card .btn{min-height:44px}.invitation-status{color:var(--muted);font-size:.75rem;font-weight:700}.invitation-status.active{color:var(--blue)}.invitation-card h3{margin:12px 0;font-size:.95rem;line-height:1.5;overflow-wrap:anywhere}.invitation-card dl{display:grid;gap:8px;margin:0;font-size:.75rem}.invitation-card dl>div{display:grid;grid-template-columns:64px minmax(0,1fr);gap:12px}.invitation-card dt{color:var(--muted)}.invitation-card dd{margin:0;overflow-wrap:anywhere;line-height:1.5;font-variant-numeric:tabular-nums}.members-link-reminder{padding:14px}.members-link-reminder .btn{width:100%;min-height:44px}
}
.pc-members--star{
 --members-star-band:#f5edf8;--members-star-border:#d6c6e4;--members-star-ink:#513280;--members-star-accent:#533487;
}
.pc-members--star .members-heading{
 border:1px solid var(--members-star-border);border-inline-start:3px solid #bc465b;
 background:linear-gradient(115deg,#faf0f4,var(--members-star-band));
}
.pc-members--star :is(h1,h2){color:var(--members-star-ink)}
.pc-members--star :is(.pc-invitation-ledger,.compact-link,.pc-invite-rows li){border-color:var(--members-star-border)}
.pc-members--star :is(.pc-invite-columns,.invite-filter-page){background:var(--members-star-band);border-color:var(--members-star-border)}
.pc-members--star .invite-filter-page{padding:6px 8px;border:1px solid var(--members-star-border);border-radius:8px;min-width:0}
.pc-members--star :deep(.pc-governance :is(.governance-heading,.governance-columns,.governance-rows li)){border-color:var(--members-star-border)}
.pc-members--star :deep(.pc-governance){border-color:var(--members-star-border)}
.pc-members--star :deep(.pc-governance :is(.governance-columns,.governance-tools)){background:var(--members-star-band)}
.pc-members--star :deep(.pc-governance .governance-tools){border-radius:8px;padding:5px 7px}
.pc-members--star :deep(.pc-governance h2){color:var(--members-star-ink)}
.pc-members--star :deep(.app-sheet .sheet-header){background:var(--members-star-band);border-color:var(--members-star-border)}
.pc-members--star :deep(.app-sheet .sheet-header h2){color:var(--members-star-ink)}
.pc-members--star :deep(:is(.invitation-editor,.governance-filters) input:not([aria-invalid=true])){border-color:var(--members-star-border)}
.pc-members--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true])){background:var(--paper);color:var(--members-star-ink);border-color:var(--members-star-border)}
.pc-members--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover){background:var(--members-star-band);border-color:var(--members-star-ink)}
.pc-members--star .members-tabs .btn[aria-pressed=true],
.pc-members--star :deep(.btn.primary:not(.danger,:disabled)){background:var(--members-star-accent);border-color:var(--members-star-accent);color:#fff}
.pc-members--star .members-tabs .btn[aria-pressed=true]:hover,
.pc-members--star :deep(.btn.primary:not(.danger,:disabled):hover){background:#43276f;border-color:#43276f}
.pc-members--star :deep(:is(button,a,input):focus-visible){outline:2px solid #2557bd;outline-offset:2px}
</style>
