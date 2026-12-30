<script setup lang="ts">
import {computed,onMounted,reactive,ref,watch} from 'vue';
import MailStatusPanel from '@/components/MailStatusPanel.vue';
import RuntimeMetricsPanel from '@/components/RuntimeMetricsPanel.vue';
import {api,apiMessage} from '@/api/client';
import {useAuthStore} from '@/stores/auth';
import {requiresConnection} from '@/connectionState';
import AppSheet from '@/components/AppSheet.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import OpsPagedDisclosure from '@/components/OpsPagedDisclosure.vue';
import type {PageResponse} from '@/types';
import { usesAdminWorkspaceLayout } from '@/workspaceLayout';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
interface Policy{keepNewest:number;retentionDays:number;backupMaxHours:number;diskMinPercent:number;version:number}
interface Proof{backupName:string|null;verifiedAt:string|null;verified:boolean}
interface Status{enabled:boolean;mailAlertsEnabled:boolean;dataAvailable:boolean;observedAt:string|null;policy:Policy;checks:{code:string;message:string;ok:boolean}[];backups:{name:string;completedAt:string;bytes:number;localVerified:boolean}[];cleanupPreview:{name:string;candidate:boolean;reason:string}[];oss:Proof;restore:Proof;diskFreeBytes:number;diskTotalBytes:number}
interface Member{id:string;email:string;displayName:string;role:string;enabled:boolean;version:number}
interface MailStatus{enabled:boolean;configured:boolean;deliveries:Record<string,number>;note:string}
const mail=ref<MailStatus|null>(null);
const props=withDefaults(defineProps<{section?:'operations'|'members';memberPanel?:'MEMBERS'|'AUDIT'}>(),{section:'operations'});
const auth=useAuthStore(),localTab=ref(props.section==='members'?'MEMBERS':'STATUS'),status=ref<Status|null>(null),busy=ref(false),error=ref(''),notice=ref(''),alerts=ref<Record<string,unknown>[]>([]);
const memberDesk=computed(()=>props.section==='members'&&!!props.memberPanel);
const opsDesk=computed(()=>props.section==='operations'&&usesAdminWorkspaceLayout());
const starSurfaces=useStarboundFields();
const opsStar=computed(()=>opsDesk.value&&starSurfaces.value);
const opsTabs=[{key:'STATUS',label:'服务概览'},{key:'POLICY',label:'备份与保留'},{key:'MAIL',label:'邮件服务'}] as const;
const opsAuditOpen=ref(false),mailVisited=ref(false),mailReadError=ref('');
const tab=computed({get:()=>memberDesk.value?(props.memberPanel??'MEMBERS'):localTab.value,set:value=>localTab.value=value});
const tabs=computed(()=>props.section==='members'?{MEMBERS:'成员状态',AUDIT:'成员审计'}:{STATUS:'运行状态',POLICY:'保留预览',AUDIT:'规则审计'});
const policy=reactive<Policy>({keepNewest:7,retentionDays:30,backupMaxHours:26,diskMinPercent:15,version:0});
const policyKeys=['keepNewest','retentionDays','backupMaxHours','diskMinPercent'] as const;
const policyChanged=computed(()=>!!status.value&&(policy.version!==status.value.policy.version||policyKeys.some(key=>policy[key]!==status.value?.policy[key])));
const alertsKnown=ref(false);
const activeAlerts=computed(()=>alerts.value.filter(item=>item.active).length);
const alertNames=new Map<string,string>([
 ['OPS_DATA_UNAVAILABLE','运维状态证据不足'],['BACKUP_STALE','本地备份缺失或超过时限'],['OSS_UNVERIFIED','OSS 备份尚未校验'],
 ['RESTORE_UNVERIFIED','缺少近期恢复演练证据'],['DISK_LOW','备份磁盘空间不足'],['CATALOG_INCOMPLETE','备份目录清单不完整'],
 ['BACKUP_FAILED','本地备份失败'],['OSS_FAILED','OSS 备份操作失败'],['RESTORE_FAILED','恢复演练失败'],
 ['RUNTIME_UNAVAILABLE','运行采集不可用'],['CPU_PRESSURE','主机 CPU 使用率偏高'],['MEMORY_PRESSURE','主机内存使用率偏高'],
 ['SERVICE_UNAVAILABLE','本机服务就绪检查失败'],['HTTP_5XX','HTTP 5xx 错误增多'],['AUTH_FAILURES','登录失败增多'],
 ['RATE_SPIKE','请求限流次数骤增'],['SCAN_SPIKE','疑似扫描请求增多'],['TRAFFIC_SPIKE','请求量骤增'],
]);
const alertTitle=(code:unknown)=>alertNames.get(String(code))??'其他运维告警';
const governance=ref(false),members=ref<PageResponse<Member>|null>(null),memberPage=ref(0),search=ref(''),audit=ref<PageResponse<Record<string,unknown>>|null>(null),auditPage=ref(0);
const policyAudit=ref<PageResponse<Record<string,unknown>>|null>(null),policyAuditPage=ref(0);
const target=ref<Member|null>(null),reason=ref(''),confirmed=ref(false);
const pcFilters=reactive({memberStatus:'',action:'',search:'',searchDraft:''});
const pcRead=reactive({MEMBERS:{pending:false,error:'',page:0,seq:0},AUDIT:{pending:false,error:'',page:0,seq:0}});
const memberOptions=[{value:'',label:'全部状态'},{value:'true',label:'启用'},{value:'false',label:'停用'}];
const auditOptions=[{value:'',label:'全部动作'},{value:'DISABLE',label:'停用'},{value:'RESTORE',label:'恢复'}];
const compactPage=computed(()=>tab.value==='MEMBERS'?members.value:audit.value);
const compactRead=computed(()=>tab.value==='MEMBERS'?pcRead.MEMBERS:pcRead.AUDIT);
const compactSize=6;
async function readCompact(panel:'MEMBERS'|'AUDIT',requested=pcRead[panel].page){
  const state=pcRead[panel],seq=++state.seq;
  state.page=requested;state.error='';
  if(requiresConnection()){state.error='连接服务器后可重新读取。';state.pending=false;return;}
  state.pending=true;
  try{
    if(panel==='MEMBERS'){
      const {data:config}=await api.get<{enabled:boolean}>('/admin/governance/config');
      if(seq!==state.seq)return;
      governance.value=config.enabled;
      const {data}=await api.get<PageResponse<Member>>('/admin/governance/members',{params:{page:requested,size:compactSize,search:pcFilters.search,enabled:pcFilters.memberStatus||undefined}});
      if(seq!==state.seq)return;
      if(requested>0&&requested>=data.totalPages){await readCompact(panel,Math.max(0,data.totalPages-1));return;}
      members.value=data;
    }else{
      const {data}=await api.get<PageResponse<Record<string,unknown>>>('/admin/governance/audit',{params:{page:requested,size:compactSize,action:pcFilters.action||undefined}});
      if(seq!==state.seq)return;
      if(requested>0&&requested>=data.totalPages){await readCompact(panel,Math.max(0,data.totalPages-1));return;}
      audit.value=data;
    }
  }catch(e){if(seq===state.seq)state.error=apiMessage(e);}
  finally{if(seq===state.seq)state.pending=false;}
}
function readActive(requested=compactRead.value.page){return readCompact(tab.value==='MEMBERS'?'MEMBERS':'AUDIT',requested);}
function submitMemberSearch(){pcFilters.search=pcFilters.searchDraft.trim();return readCompact('MEMBERS',0);}
function changeFilter(value:string){if(tab.value==='MEMBERS'){pcFilters.memberStatus=value;return submitMemberSearch();}pcFilters.action=value;return readCompact('AUDIT',0);}
function time(value:unknown){return value?new Date(value as string).toLocaleString('zh-CN'):'暂无可验证记录';}
async function run(action:()=>Promise<void>){if(busy.value||requiresConnection())return;busy.value=true;error.value='';notice.value='';try{await action();}catch(e){error.value=apiMessage(e);}finally{busy.value=false;}}
async function readMail(){mailReadError.value='';try{mail.value=(await api.get<MailStatus>('/admin/operations/mail-status')).data;}catch(e){mail.value=null;mailReadError.value=apiMessage(e);}}
async function loadStatus(syncPolicy=true){
 status.value=(await api.get<Status>('/admin/operations/status')).data;
 if(syncPolicy)Object.assign(policy,status.value.policy);
 if(!opsDesk.value||tab.value==='STATUS'){alertsKnown.value=false;alerts.value=(await api.get<Record<string,unknown>[]>('/admin/operations/alerts')).data;alertsKnown.value=true;}
 if(!opsDesk.value)await readMail();
}
async function loadMembers(){members.value=(await api.get<PageResponse<Member>>('/admin/governance/members',{params:{page:memberPage.value,size:10,search:search.value}})).data;}
async function loadPolicyAudit(){policyAudit.value=(await api.get<PageResponse<Record<string,unknown>>>('/admin/operations/policy-audit',{params:{page:policyAuditPage.value}})).data;}
async function loadAudit(){if(props.section==='members')audit.value=(await api.get<PageResponse<Record<string,unknown>>>('/admin/governance/audit',{params:{page:auditPage.value,size:10}})).data;else await loadPolicyAudit();}
async function load(){
 if(opsDesk.value){
   if(tab.value==='MAIL')await readMail();
   else{await loadStatus(!status.value||tab.value==='POLICY'&&!policyChanged.value);if(tab.value==='POLICY'&&opsAuditOpen.value)await loadPolicyAudit();}
   return;
 }
 if(props.section==='members'){governance.value=(await api.get<{enabled:boolean}>('/admin/governance/config')).data.enabled;await loadMembers();}else await loadStatus();await loadAudit();
}
function selectOps(key:typeof opsTabs[number]['key']){
 if(tab.value===key)return;
 tab.value=key;error.value='';notice.value='';
 if(key==='MAIL'){if(!mailVisited.value){mailVisited.value=true;void run(readMail);}}
 else if(key==='STATUS'||!status.value)void refresh();
}
function toggleOpsAudit(event:Event){
 opsAuditOpen.value=(event.currentTarget as HTMLDetailsElement).open;
 if(opsAuditOpen.value&&!policyAudit.value)void run(loadPolicyAudit);
}
async function refresh(){await run(load);}
async function evaluate(){await run(async()=>{alerts.value=(await api.post<Record<string,unknown>[]>('/admin/operations/evaluate')).data;await loadStatus(!opsDesk.value);notice.value=status.value?.mailAlertsEnabled?'状态已核对，相同故障防重；新的故障或恢复事件进入邮件队列，由后台合并投递，不执行清理。':'站内状态已核对，相同故障复用同一事件，不发送邮件、不执行清理。';});}
async function savePolicy(){await run(async()=>{Object.assign(policy,(await api.put<Policy>('/admin/operations/policy',policy)).data);if(opsDesk.value)notice.value='只更新了预览规则并记录审计，没有删除文件。';await loadStatus();if(!opsDesk.value||opsAuditOpen.value)await loadPolicyAudit();else policyAudit.value=null;notice.value='只更新了预览规则并记录审计，没有删除文件。';});}
function resetPolicy(){if(status.value&&!busy.value)Object.assign(policy,status.value.policy);}
function openMember(member:Member){target.value=member;reason.value='';confirmed.value=false;error.value='';}
async function changeMember(){const member=target.value;if(!member||!confirmed.value||!governance.value)return;await run(async()=>{await api.put(`/admin/governance/members/${member.id}`,{enabled:!member.enabled,version:member.version,reason:reason.value});target.value=null;if(memberDesk.value)await readCompact('MEMBERS');else{await loadMembers();await loadAudit();}notice.value=member.enabled?'成员已停用；下一次联网请求将被拒绝，旧会话已撤销。':'成员已恢复；需要重新登录，旧令牌不会复活。';});}
async function searchMembers(){memberPage.value=0;await run(loadMembers);}
async function moveMember(delta:number){memberPage.value+=delta;await run(loadMembers);}
async function moveAudit(delta:number){auditPage.value+=delta;await run(loadAudit);}
async function movePolicyAudit(delta:number){
 const previous=policyAuditPage.value;policyAuditPage.value+=delta;
 await run(async()=>{try{await loadPolicyAudit();}catch(e){if(opsDesk.value)policyAuditPage.value=previous;throw e;}});
}
watch(tab,()=>{if(memberDesk.value&&auth.user?.role==='ADMIN'){void readActive();}});
onMounted(()=>{if(auth.user?.role==='ADMIN'){if(memberDesk.value)void readActive();else void refresh();}});
</script>
<template><div class="operations-page" :class="{page:!memberDesk,embedded:props.section==='members','member-desk':memberDesk,'pc-ops':opsDesk,'pc-ops--star':opsStar}"><header v-if="!memberDesk" :class="opsDesk?'pc-ops-heading':'page-head'"><div><h2 v-if="props.section==='members'">成员状态与审计</h2><h1 v-else>运行与安全</h1><p>{{opsDesk?'查看服务采样、备份证据和邮件投递状态。':'只展示运行证据和必要账号状态，不读取成员的私人计划、AI 对话或备份正文。'}}</p></div><button class="btn" :disabled="busy||requiresConnection()" @click="refresh">重新读取状态</button></header>
  <p v-if="auth.user?.role!=='ADMIN'" role="alert">只有管理员可以查看此页面。</p><template v-else><p v-if="error" class="error-text" role="alert">{{error}}</p><p v-if="notice" role="status">{{notice}}</p><p v-if="requiresConnection()" class="helper-text">本页需要联网，不使用私人数据缓存，不将管理操作加入离线队列。</p>
  <nav v-if="opsDesk" class="pc-ops-tabs" aria-label="运行与安全功能"><button v-for="item in opsTabs" :key="item.key" class="btn" type="button" :disabled="busy" :aria-pressed="tab===item.key" @click="selectOps(item.key)">{{item.label}}</button></nav>
  <section v-if="opsDesk&&tab==='STATUS'" class="section pc-ops-snapshot" aria-labelledby="pc-ops-snapshot-title">
    <h2 id="pc-ops-snapshot-title">服务概览</h2>
    <p v-if="busy" role="status">正在读取运行状态…</p>
    <dl v-else-if="status"><div><dt>状态证据</dt><dd><PlanTagPill :name="status.dataAvailable?'已采集':'未取得可信证据'" :color="status.dataAvailable?'#002fa7':'#98610a'"/></dd></div><div><dt>运行采集</dt><dd>{{status.enabled?'已启用':'未启用'}}</dd></div><div><dt>待处理告警</dt><dd>{{alertsKnown?activeAlerts+' 条':'未知'}}</dd></div><div><dt>最近采集时间</dt><dd>{{time(status.observedAt)}}</dd></div></dl>
    <p v-else-if="!error">暂无运行状态。</p>
  </section>
  <RuntimeMetricsPanel v-if="props.section==='operations'" v-show="!opsDesk||tab==='STATUS'" :compact="opsDesk"/>
  <nav v-if="!memberDesk&&!opsDesk" class="button-row" aria-label="治理功能"><button v-for="(label,key) in tabs" :key="key" class="btn" :aria-pressed="tab===key" @click="tab=key">{{label}}</button></nav>
  <section v-if="memberDesk" class="section pc-governance" aria-labelledby="pc-governance-title">
    <header class="governance-heading">
      <div><h2 id="pc-governance-title">{{tab==='MEMBERS'?'成员停用与恢复':'成员状态操作记录'}}</h2><p v-if="compactPage&&!compactRead.pending&&!compactRead.error">共 {{compactPage.totalElements}} {{tab==='MEMBERS'?'人':'条'}}</p></div>
      <div class="governance-tools">
        <form v-if="tab==='MEMBERS'" class="governance-filters" @submit.prevent="submitMemberSearch">
          <label>搜索成员<input v-model="pcFilters.searchDraft" maxlength="190" placeholder="邮箱或显示名称"/></label>
          <ScheduleSelect :model-value="pcFilters.memberStatus" label="成员登录状态" :options="memberOptions" :disabled="busy" @update:model-value="changeFilter"/>
          <button type="submit" class="btn" :disabled="busy">查询成员</button>
        </form>
        <div v-else class="governance-filters"><ScheduleSelect :model-value="pcFilters.action" label="操作类型" :options="auditOptions" @update:model-value="changeFilter"/></div>
        <div v-if="compactPage&&compactPage.totalPages>1&&!compactRead.pending&&!compactRead.error" class="governance-pager" aria-label="列表分页"><button type="button" class="btn" :disabled="busy||compactRead.page===0" @click="readActive(compactRead.page-1)">上一页</button><span>{{compactRead.page+1}} / {{compactPage.totalPages}} 页</span><button type="button" class="btn" :disabled="busy||compactRead.page+1>=compactPage.totalPages" @click="readActive(compactRead.page+1)">下一页</button></div>
      </div>
    </header>
    <p v-if="tab==='MEMBERS'&&!compactRead.pending&&!compactRead.error&&!governance">成员治理未启用，当前仅可查看。</p>
    <p v-if="compactRead.pending" role="status">正在读取{{tab==='MEMBERS'?'成员列表':'操作记录'}}…</p>
    <div v-else-if="compactRead.error" class="governance-read-error"><p role="alert" class="error-text">读取失败：{{compactRead.error}}</p><button class="btn" type="button" :disabled="requiresConnection()" @click="readActive()">重试读取</button></div>
    <p v-else-if="compactPage&&!compactPage.totalElements">{{tab==='MEMBERS'?'没有符合条件的成员。':pcFilters.action?'没有符合条件的操作记录。':'暂无操作记录。'}}</p>
    <div v-else-if="tab==='MEMBERS'&&members">
      <div class="governance-columns compact-member" aria-hidden="true"><span>成员资料</span><span>角色</span><span>状态</span><span>操作</span></div>
      <ul class="governance-rows" aria-label="成员列表">
        <li v-for="member in members.content" :key="member.id" class="member-row compact-member">
          <div class="member-identity"><h3>{{member.displayName}}</h3><p>{{member.email}}</p></div>
          <span class="member-role">{{member.role==='ADMIN'?'管理员':'普通成员'}}</span>
          <PlanTagPill :name="member.enabled?'启用':'停用'" :color="member.enabled?'#047857':'#98610A'"/>
          <button v-if="member.role==='USER'" class="btn" :class="{danger:member.enabled}" :disabled="busy||!governance||requiresConnection()" @click="openMember(member)">{{member.enabled?'停用成员':'恢复成员'}}</button>
        </li>
      </ul>
    </div>
    <div v-else-if="audit">
      <div class="governance-columns compact-audit" aria-hidden="true"><span>动作／时间</span><span>原因／账号编号</span></div>
      <ul class="governance-rows" aria-label="成员状态操作记录">
        <li v-for="item in audit.content" :key="String(item.id)" class="record-row compact-audit">
          <header><PlanTagPill :name="item.action==='DISABLE'?'停用':'恢复'" :color="item.action==='DISABLE'?'#98610A':'#047857'"/><time :datetime="String(item.created_at)">{{time(item.created_at)}}</time></header>
          <div><p class="audit-reason">{{item.reason}}</p><small>成员编号 {{item.target_id}} · 管理员编号 {{item.actor_id}}</small></div>
        </li>
      </ul>
    </div>
  </section>
  <section v-if="!opsDesk&&tab==='STATUS'&&status" class="section"><h2>备份与主机状态</h2><p>{{status.enabled?'运维采集已启用':'运维采集尚未启用'}} · {{status.dataAvailable?'状态证据可读取':'状态未知，不能当作正常'}} · 采集时间 {{time(status.observedAt)}}</p><p>{{status.mailAlertsEnabled?'邮件告警已启用：状态核对可生成新事件，后台合并投递。发件服务器接受不等于收件箱投递成功。':'邮件告警未启用或配置不可用；确认收件人和真实发送验收后再启用。'}} 页面刷新不发送邮件或删除文件。</p><section class="mail-state" aria-label="告警邮件投递状态"><h3>告警邮件投递</h3><p v-if="!mail">投递状态暂不可用，请重新读取；不代表邮件已发送。</p><template v-else><p>{{mail.note}}</p><dl><dt>等待后台投递</dt><dd>{{mail.deliveries?.PENDING??0}}</dd><dt>发件服务器已接受</dt><dd>{{mail.deliveries?.ACCEPTED??0}}</dd><dt>结果不确定，不自动重试</dt><dd>{{mail.deliveries?.UNKNOWN??0}}</dd></dl></template></section><article v-for="check in status.checks" :key="check.code" class="check-row"><strong>{{check.ok?'已核对':'需要关注'}}</strong><p>{{check.message}}</p></article><dl><dt>最近 OSS 下载校验</dt><dd>{{time(status.oss.verifiedAt)}} · {{status.oss.verified?'有对应文件证据':'尚未验证'}}<span v-if="status.oss.backupName"> · {{status.oss.backupName}}</span></dd><dt>最近独立恢复演练</dt><dd>{{time(status.restore.verifiedAt)}} · {{status.restore.verified?'有全表比较证据':'尚未验证'}}<span v-if="status.restore.backupName"> · {{status.restore.backupName}}</span></dd><dt>备份目录所在磁盘</dt><dd>{{status.diskFreeBytes<0?'未知':(status.diskFreeBytes/1073741824).toFixed(1)+' GiB 可用 / '+(status.diskTotalBytes/1073741824).toFixed(1)+' GiB 总计'}}</dd></dl><button class="btn" :disabled="busy||!status.enabled||requiresConnection()" @click="evaluate">核对并记录站内告警</button><h3>去重事件</h3><article v-for="item in alerts" :key="String(item.code)" class="record-row"><strong>{{item.code}} · {{item.active?'待处理':'已恢复'}}</strong><p>首次 {{time(item.first_seen)}} · 最近 {{time(item.last_seen)}}</p></article><p v-if="!alerts.length">尚未记录告警事件；不代表采集已经启用或备份正常。</p></section>
  <section v-if="opsDesk&&tab==='STATUS'&&status" class="section pc-ops-card">
    <header><div><h2>运行检查与告警</h2><p>{{status.dataAvailable?'查看已收到的检查结果。':'采集证据不足，当前状态未知。'}}</p></div><button class="btn" :disabled="busy||!status.enabled||requiresConnection()" @click="evaluate">核对并记录站内告警</button></header>
    <article v-for="check in status.checks" :key="check.code" class="pc-ops-record"><PlanTagPill :name="check.ok?'已核对':'需要关注'" :color="check.ok?'#047857':'#98610a'"/><span>{{check.message}}</span></article>
    <details><summary>去重事件<span v-if="alertsKnown"> · {{alerts.length}} 条</span></summary><p v-if="!alertsKnown">暂时无法核对告警记录。</p><p v-else-if="!alerts.length">暂无已记录的告警事件。</p><article v-for="item in alertsKnown?alerts:[]" :key="String(item.code)" class="pc-ops-ledger-row pc-ops-alert" :class="item.active?'pc-ops-alert--active':'pc-ops-alert--resolved'"><div><strong>{{alertTitle(item.code)}}</strong><p v-if="!alertNames.has(String(item.code))&&item.code">代码：{{item.code}}</p><p>首次 {{time(item.first_seen)}} · 最近 {{time(item.last_seen)}}<template v-if="!item.active&&item.resolved_at"> · 恢复 {{time(item.resolved_at)}}</template></p></div><PlanTagPill :name="item.active?'待处理':'已恢复'" :color="item.active?'#98610a':'#047857'"/></article></details>
  </section>
  <section v-if="opsDesk&&tab==='POLICY'&&status" class="section pc-ops-card">
    <header><div><h2>备份证据</h2><p>{{status.dataAvailable?'采集时间 '+time(status.observedAt):'暂无可信采集；以下状态仅展示已取得的证据。'}}</p></div></header>
    <dl class="pc-ops-proof">
      <div><dt>OSS 下载校验</dt><dd>{{status.oss.verified?'已校验':'尚未验证'}}</dd><small>{{time(status.oss.verifiedAt)}}</small></div>
      <div><dt>最近独立恢复演练</dt><dd>{{status.restore.verified?'已验证':'尚未验证'}}</dd><small>{{time(status.restore.verifiedAt)}}</small></div>
      <div><dt>备份磁盘可用</dt><dd>{{status.diskFreeBytes<0?'未知':(status.diskFreeBytes/1073741824).toFixed(1)+' / '+(status.diskTotalBytes/1073741824).toFixed(1)+' GiB'}}</dd></div>
    </dl>
    <OpsPagedDisclosure title="备份文件与校验证据" :count="status.backups.length" unit="份" v-slot="{start,end}"><p v-if="status.oss.backupName">OSS 校验文件：{{status.oss.backupName}}</p><p v-if="status.restore.backupName">恢复演练文件：{{status.restore.backupName}}</p><p v-if="!status.backups.length">暂无可读取的备份清单。</p><article v-for="item in status.backups.slice(start,end)" :key="item.name" class="pc-ops-ledger-row"><div><strong>{{item.name}}</strong><p>{{time(item.completedAt)}} · {{(item.bytes/1048576).toFixed(1)}} MiB</p></div><PlanTagPill :name="item.localVerified?'本地已校验':'本地未验证'" :color="item.localVerified?'#047857':'#98610a'"/></article></OpsPagedDisclosure>
  </section>
  <section v-if="tab==='POLICY'&&status" class="section" :class="{'pc-ops-card':opsDesk}"><header v-if="opsDesk"><div><h2>保留规则</h2><p>只保存规则，预览不会删除文件。</p></div><PlanTagPill :name="policyChanged?'有未保存的改动':`规则版本 ${policy.version}`" :color="policyChanged?'#98610a':'#002fa7'"/></header><h2 v-else>只预览，不执行删除</h2><p v-if="!opsDesk">范围仅为受管 MySQL 备份清单，不包含签名密钥、旧发布、数据库卷或其他目录。唯一恢复点、近期备份及校验／演练不明的文件均保留。</p><form @submit.prevent="savePolicy"><div class="form-grid"><label>至少保留最近份数<input v-model.number="policy.keepNewest" type="number" min="2" max="100" required/></label><label>保留天数<input v-model.number="policy.retentionDays" type="number" min="7" max="3650" required/></label><label>备份最长间隔（小时）<input v-model.number="policy.backupMaxHours" type="number" min="6" max="168" required/></label><label>磁盘最低可用比例（%）<input v-model.number="policy.diskMinPercent" type="number" min="5" max="80" required/></label></div><div v-if="opsDesk" class="pc-ops-save"><p>{{policyChanged?'重新读取状态会保留本次输入。':'预览按已保存的规则计算。'}}</p><div><button v-if="policyChanged" class="btn" type="button" :disabled="busy" @click="resetPolicy">重置为已读取规则</button><button class="btn primary" :disabled="busy||!policyChanged||requiresConnection()">只保存预览规则</button></div></div><button v-else class="btn primary" :disabled="busy||requiresConnection()">只保存预览规则</button></form><details v-if="opsDesk" class="pc-ops-rule-note"><summary>查看保护范围</summary><p>规则仅适用于受管 MySQL 备份清单。唯一恢复点、近期备份以及校验或演练不明的文件会保留；签名密钥、旧发布和数据库卷不参与。</p></details>
    <OpsPagedDisclosure v-if="opsDesk" title="查看保留预览" :count="status.cleanupPreview.length" unit="项" v-slot="{start,end}">
      <p v-if="!status.cleanupPreview.length">暂无可验证清单，未生成删除建议。</p>
      <article v-for="item in status.cleanupPreview.slice(start,end)" :key="item.name" class="pc-ops-ledger-row"><div><strong>{{item.name}}</strong><p>{{item.candidate?'候选建议，未删除':'受保护'}}：{{item.reason}}</p></div></article>
    </OpsPagedDisclosure>
    <div v-else><p v-if="!status.cleanupPreview.length">暂无可验证清单，未生成删除建议。</p><article v-for="item in status.cleanupPreview" :key="item.name" class="record-row"><strong>{{item.name}}</strong><p>{{item.candidate?'候选建议，未删除':'受保护'}}：{{item.reason}}</p></article></div>
  </section>
  <section v-if="!memberDesk&&tab==='MEMBERS'" class="section"><h2>成员停用与恢复</h2><p>{{governance?'成员治理开关已启用。':'成员治理开关关闭：先确认停用和令牌策略，再由维护者启用。当前不能执行停用／恢复。'}}</p><p>启用后，停用在下一次联网请求生效并撤销刷新会话；恢复须重新登录，旧令牌不复活。不会远程删除设备内容，离线缓存身份仍按原 24 小时边界处理。不能在此停用自己或管理员。</p><form class="search-row" @submit.prevent="searchMembers"><label>搜索成员<input v-model="search" maxlength="190" placeholder="邮箱或显示名称"/></label><button class="btn" :disabled="busy">查询成员</button></form><article v-for="member in members?.content??[]" :key="member.id" class="member-row"><div><h3>{{member.displayName}}</h3><p>{{member.email}}</p><small>{{member.role==='ADMIN'?'管理员':'普通成员'}} · {{member.enabled?'可登录':'已停用'}}</small></div><button v-if="member.role==='USER'" class="btn" :disabled="busy||!governance||requiresConnection()" @click="openMember(member)">{{member.enabled?'停用成员':'恢复成员'}}</button></article><footer v-if="members" class="pagination-bar"><span><template v-if="members.totalPages>1">第 {{memberPage+1}} 页 · </template>共 {{members.totalElements}} 人</span><template v-if="members.totalPages>1"><button class="btn" :disabled="busy||memberPage===0" @click="moveMember(-1)">上一页成员</button><button class="btn" :disabled="busy||memberPage+1>=members.totalPages" @click="moveMember(1)">下一页成员</button></template></footer></section>
  <section v-if="!memberDesk&&tab==='AUDIT'" class="section"><template v-if="props.section==='members'"><h2>成员状态操作记录</h2><p>仅包含操作者、目标编号、原因及时间，不包含成员计划或会话凭据。</p><article v-for="item in audit?.content??[]" :key="String(item.id)" class="record-row"><strong>{{item.action==='DISABLE'?'停用':'恢复'}} · {{time(item.created_at)}}</strong><p>成员 {{item.target_id}} · 管理员 {{item.actor_id}}</p><p>{{item.reason}}</p></article><p v-if="audit&&!audit.totalElements">暂无操作记录。</p><footer v-if="audit" class="pagination-bar"><span>共 {{audit.totalElements}} 条</span><template v-if="audit.totalPages>1"><button class="btn" :disabled="busy||auditPage===0" @click="moveAudit(-1)">上一页审计</button><button class="btn" :disabled="busy||auditPage+1>=audit.totalPages" @click="moveAudit(1)">下一页审计</button></template></footer></template><template v-else><h2>运维规则审计</h2><article v-for="item in policyAudit?.content??[]" :key="String(item.id)" class="record-row"><strong>{{time(item.created_at)}} · 版本 {{item.previous_version}} → {{item.new_version}}</strong><details><summary>查看规则前后内容</summary><p>变更前</p><pre>{{item.before_json}}</pre><p>变更后</p><pre>{{item.after_json}}</pre></details></article><footer v-if="policyAudit" class="pagination-bar"><span>共 {{policyAudit.totalElements}} 条规则记录</span><template v-if="policyAudit.totalPages>1"><button class="btn" :disabled="busy||policyAuditPage===0" @click="movePolicyAudit(-1)">上一页规则记录</button><button class="btn" :disabled="busy||policyAuditPage+1>=policyAudit.totalPages" @click="movePolicyAudit(1)">下一页规则记录</button></template></footer></template></section>
  <AppSheet :open="!!target" title="确认成员状态变更" title-id="governance-change-title" :busy="busy" @close="target=null"><form class="member-editor" @submit.prevent="changeMember"><p v-if="error" class="error-text" role="alert">{{error}}</p><h2>{{target?.displayName}}</h2><p>{{target?.email}}</p><p>{{target?.enabled?'此成员的联网请求和旧会话将失效；不删除计划或本机草稿。':'此成员可重新登录；旧令牌和旧刷新会话不会恢复。'}}</p><PlanGrowText v-if="memberDesk&&usesAdminWorkspaceLayout()" v-model="reason" label="变更原因" required :maxlength="500" placeholder="简要说明原因，不填写密码或私人计划内容。"/><label v-else>变更原因<textarea v-model="reason" required maxlength="500" rows="4" placeholder="简要说明原因，不填写密码或私人计划内容。"/></label><label class="confirm-check"><input v-model="confirmed" type="checkbox"/>我已确认目标账号与影响，执行本次状态变更。</label><button class="btn primary" :disabled="busy||!confirmed||!reason.trim()||!governance">确认变更成员状态</button></form></AppSheet>
  <details v-if="opsDesk&&tab==='POLICY'&&status" class="section pc-ops-card pc-ops-audit" :open="opsAuditOpen" @toggle="toggleOpsAudit">
    <summary>规则审计<span v-if="policyAudit"> · {{policyAudit.totalElements}} 条</span></summary>
    <p v-if="busy&&!policyAudit" role="status">正在读取规则审计…</p>
    <p v-else-if="policyAudit&&!policyAudit.totalElements">暂无规则记录。</p>
    <article v-for="item in policyAudit?.content??[]" :key="String(item.id)" class="pc-ops-record"><strong>{{time(item.created_at)}} · 版本 {{item.previous_version}} → {{item.new_version}}</strong><details><summary>查看前后内容</summary><pre>{{item.before_json}}</pre><pre>{{item.after_json}}</pre></details></article>
    <nav v-if="policyAudit&&policyAudit.totalPages>1" class="pagination-bar" aria-label="规则审计分页"><button class="btn" :disabled="busy||policyAuditPage===0" @click="movePolicyAudit(-1)">上一页规则记录</button><span>{{policyAuditPage+1}} / {{policyAudit.totalPages}} 页</span><button class="btn" :disabled="busy||policyAuditPage+1>=policyAudit.totalPages" @click="movePolicyAudit(1)">下一页规则记录</button></nav>
  </details>
  <template v-if="opsDesk">
    <section v-if="tab==='MAIL'" class="section pc-ops-card" aria-label="告警邮件投递状态"><header><div><h2>告警邮件投递</h2><p>服务商接受后，仍需在收件箱确认投递。</p></div></header>
      <p v-if="busy" role="status">正在读取投递状态…</p><p v-else-if="mailReadError" role="alert" class="error-text">{{mailReadError}}</p>
      <template v-else-if="mail"><p>{{mail.note}}</p><dl class="pc-ops-proof"><div><dt>等待后台投递</dt><dd>{{mail.deliveries?.PENDING??0}}</dd></div><div><dt>发件服务已接受</dt><dd>{{mail.deliveries?.ACCEPTED??0}}</dd></div><div><dt>结果待核实</dt><dd>{{mail.deliveries?.UNKNOWN??0}}</dd></div></dl></template>
    </section>
    <MailStatusPanel v-if="mailVisited" v-show="tab==='MAIL'"/>
  </template>
  <MailStatusPanel v-else-if="props.section==='operations'"/>
  </template></div></template>
<style scoped>
.operations-page.embedded{padding:0!important}.embedded .page-head{margin-top:28px}.embedded .page-head h2{font-size:1.4rem}.member-row>.btn{flex:0 0 auto;min-width:80px;padding-inline:12px}
.operations-page>.button-row{margin-bottom:24px}.operations-page [aria-pressed=true]{background:#002fa7;color:#fff}.operations-page .section{padding:24px;margin:24px 0}.operations-page label,.operations-page form{display:grid;gap:12px}.operations-page form{margin:20px 0}.check-row{display:flex;gap:20px;border-top:1px solid #d8d8df;padding:16px 0;align-items:center}.check-row strong{color:#002fa7;flex-shrink:0}.operations-page dd{margin:8px 0 20px;overflow-wrap:anywhere}.operations-page dt{font-weight:700}.record-row,.member-row{border-top:1px solid #d8d8df;padding:20px 0;overflow-wrap:anywhere}.member-row{display:flex;align-items:center;justify-content:space-between;gap:16px}.member-row>div{min-width:0}.operations-page .search-row{grid-template-columns:1fr auto;align-items:end}.member-editor{display:grid;gap:18px}.member-editor label{display:grid;gap:10px}.member-editor .confirm-check{display:flex;align-items:start}.confirm-check input{width:20px;height:20px;min-height:20px;flex:0 0 20px;accent-color:#002fa7}.operations-page .pagination-bar{flex-wrap:wrap;gap:12px}
@media(max-width:700px){.operations-page .section{padding:16px}.operations-page>.button-row .btn{flex:1 1 40%}.operations-page .form-grid,.operations-page .search-row{grid-template-columns:minmax(0,1fr)}.member-row{align-items:start}.check-row{display:grid;gap:8px}.operations-page input{min-width:0;max-width:100%}}
.operations-page.member-desk{min-width:0;width:100%;margin:0}.operations-page.member-desk .pc-governance{margin:0;padding:0;min-width:0;border:1px solid var(--line);border-radius:10px;background:var(--paper);container-type:inline-size}.member-desk .section h2{font-size:1rem;margin:0}.member-desk .section>p,.governance-read-error{margin:0;padding:12px 14px;font-size:.85rem}.member-desk .member-row h3,.member-desk .member-row p,.member-desk .record-row p{margin:0}
.governance-heading,.governance-tools,.governance-filters,.governance-pager,.compact-audit header{display:flex;flex-wrap:wrap;gap:8px}.governance-heading{justify-content:space-between;align-items:end;padding:12px 14px}.governance-heading p{font-size:.8rem;color:var(--muted);margin:4px 0 0}.governance-tools,.member-desk .governance-filters{display:flex;align-items:end;margin:0}.governance-pager,.compact-audit header{align-items:center}.governance-filters label{gap:4px;font-size:.8rem;min-width:0}.governance-filters input{box-sizing:border-box;width:min(195px,100%)}.governance-filters :deep(.schedule-select){min-width:min(100%,126px)}.governance-filters input,.governance-filters :deep(.select-trigger),.governance-filters>.btn,.governance-pager>.btn{box-sizing:border-box;height:40px;min-height:40px}.governance-pager>.btn{padding-inline:8px}.governance-rows{list-style:none;margin:0;padding:0}
.member-desk .compact-member,.member-desk .compact-audit{display:grid;gap:12px;align-items:center;padding:9px 14px;border-top:1px solid var(--line);overflow-wrap:anywhere}.member-desk .compact-member{grid-template-columns:minmax(0,1fr) 108px 112px 100px}.member-desk .compact-audit{grid-template-columns:minmax(200px,1fr) minmax(0,2.4fr)}.governance-columns{background:#f7f7f8;color:var(--muted);font-size:.78rem}.compact-member>.btn,.governance-columns.compact-member>span:last-child{justify-self:end}.compact-member h3{font-size:.95rem}.compact-member p,.compact-audit time,.member-role{font-size:.84rem;color:var(--muted)}.compact-audit time,.governance-pager{font-variant-numeric:tabular-nums}.member-desk .compact-audit .audit-reason{margin:0 0 3px;white-space:pre-wrap}.compact-audit small{color:var(--muted);font-size:.76rem}.governance-read-error p{margin:0 0 8px}
@container(max-width:620px){.member-desk .governance-columns{display:none}.member-desk .compact-member{grid-template-columns:minmax(0,1fr) auto auto;gap:7px 12px}.member-identity{grid-column:1/-1}.member-desk .compact-audit{grid-template-columns:minmax(0,1fr);gap:6px}}
@container(max-width:310px){.member-desk .compact-member{grid-template-columns:minmax(0,1fr) auto}.compact-member>.btn{grid-column:1/-1;justify-self:start}}
@container(min-width:820px){.governance-heading{display:grid;grid-template-columns:minmax(0,1fr) auto}.governance-tools,.member-desk .governance-filters,.governance-pager{flex-wrap:nowrap}.governance-filters label{width:195px}.governance-filters .btn,.governance-pager .btn{white-space:nowrap}}
.pc-ops{display:grid;gap:12px;min-width:0;align-content:start}.pc-ops-heading,.pc-ops-tabs,.pc-ops-card>header{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}.pc-ops-tabs{justify-content:flex-start}.pc-ops-heading,.pc-ops .section{border:1px solid var(--line);border-radius:10px;background:var(--paper)}.pc-ops-heading{padding:12px 14px}.pc-ops-heading h1{font-size:1.4rem;margin:0}.pc-ops-heading p,.pc-ops-card header p{margin:4px 0 0;color:var(--muted);font-size:.82rem}.pc-ops .pc-ops-tabs .btn[aria-pressed=true]{border-color:var(--blue);background:var(--blue-soft);color:var(--blue)}.operations-page.pc-ops .section{margin:0;padding:12px 14px;min-width:0}.pc-ops .section h2{margin:0;font-size:1rem}.pc-ops :deep(.mail-status>.section-title),.pc-ops :deep(.mail-status .mail-body){padding:10px 0}.pc-ops-proof,.pc-ops-snapshot dl{margin:10px 0 0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.pc-ops-proof>div,.pc-ops-snapshot dl>div{border:1px solid var(--line);border-radius:7px;padding:10px;min-width:0}.pc-ops-proof dt,.pc-ops-snapshot dt{font-size:.8rem;color:var(--muted)}.pc-ops-proof dd,.pc-ops-snapshot dd{margin:4px 0 0;color:var(--blue);font-weight:700;line-height:1.4}.pc-ops-proof small{font-size:.75rem;color:var(--muted)}.pc-ops-card :is(summary,p),.pc-ops-snapshot p{font-size:.84rem}.pc-ops-card details{margin-top:10px}.pc-ops-card summary{cursor:pointer;font-weight:650}.pc-ops-record{display:flex;align-items:start;gap:8px;flex-wrap:wrap;border-top:1px solid var(--line);padding:8px 0;font-size:.85rem;overflow-wrap:anywhere}.pc-ops-record:first-of-type{margin-top:10px}.pc-ops-card pre{white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%}.pc-ops-card .record-row{padding:10px 0}.pc-ops-card .record-row p{margin:4px 0 0}.pc-ops-card .form-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
@media(max-width:720px){.pc-ops-card .form-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:480px){.pc-ops-proof,.pc-ops-snapshot dl,.pc-ops-card .form-grid{grid-template-columns:minmax(0,1fr)}}
.pc-ops-snapshot dl{grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,1.35fr);gap:0;border:1px solid var(--line);border-radius:7px}.pc-ops-snapshot dl>div{border:0;border-radius:0;border-right:1px solid var(--line);padding:8px 12px}.pc-ops-snapshot dl>div:last-child{border-right:0}.pc-ops-snapshot dd{font-variant-numeric:tabular-nums}.pc-ops-snapshot .plan-tag-pill{padding:2px 7px}.pc-ops-ledger-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;border-top:1px solid var(--line);padding:9px 0;font-size:.85rem;overflow-wrap:anywhere}.pc-ops-ledger-row:first-of-type{margin-top:8px}.pc-ops-ledger-row p{margin:4px 0 0;color:var(--muted)}.pc-ops-card form:has(.pc-ops-save){margin:12px 0;gap:10px}.pc-ops-card form:has(.pc-ops-save) .form-grid{gap:8px;border:1px solid var(--line);background:#f7f7f8;border-radius:7px;padding:10px}.pc-ops-card .form-grid>label{gap:5px;font-size:.8rem;font-weight:650;min-width:0}.pc-ops-save,.pc-ops-save>div{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}.pc-ops-save p{margin:0;color:var(--muted)}.pc-ops-rule-note,.pc-ops-preview{border-top:1px solid var(--line);padding-top:8px}.pc-ops-card .pc-ops-proof small{overflow-wrap:anywhere}
@media(max-width:720px){.pc-ops-snapshot dl{grid-template-columns:repeat(2,minmax(0,1fr))}.pc-ops-snapshot dl>div:nth-child(even){border-right:0}.pc-ops-snapshot dl>div:nth-child(-n+2){border-bottom:1px solid var(--line)}}
@media(max-width:480px){.pc-ops-ledger-row{grid-template-columns:minmax(0,1fr)}.pc-ops-save>div{width:100%;justify-content:flex-start}}
.pc-ops-alert{padding-inline:9px;border-inline-start:3px solid transparent}
.pc-ops-alert--active{border-inline-start-color:#98610a;background:#fff8eb}
.pc-ops-alert--resolved{border-inline-start-color:#d1e8df;background:#f7faf8}
.pc-ops-alert--resolved strong{color:var(--muted)}
.pc-ops--star{--ops-star-band:#f5edf8;--ops-star-border:#d6c6e4;--ops-star-ink:#513280;--ops-star-accent:#533487}
.pc-ops--star .pc-ops-heading{border-color:var(--ops-star-border);border-inline-start:3px solid #bc465b;background:linear-gradient(115deg,#faf0f4,var(--ops-star-band))}
.pc-ops--star .pc-ops-heading h1,.pc-ops--star :deep(.section :is(h2,h3)){color:var(--ops-star-ink)}
.pc-ops--star :deep(.section){border-color:var(--ops-star-border)}
.pc-ops--star :is(.pc-ops-proof>div,.pc-ops-snapshot dl,.pc-ops-snapshot dl>div,.pc-ops-rule-note,.pc-ops-preview,.form-grid input),
.pc-ops--star :deep(:is(.runtime-readings>div,.metric-table,.ops-disclosure)){border-color:var(--ops-star-border)}
.pc-ops--star :is(.pc-ops-proof>div,.pc-ops-snapshot dl,.pc-ops-card form:has(.pc-ops-save) .form-grid),
.pc-ops--star :deep(:is(.runtime-readings>div,.metric-table th)){background:var(--ops-star-band);border-color:var(--ops-star-border)}
.pc-ops--star :is(.pc-ops-proof,.pc-ops-snapshot) dd,.pc-ops--star :deep(.runtime-readings dd){color:var(--ops-star-ink)}
.pc-ops--star :deep(.runtime-metrics svg rect){fill:var(--ops-star-accent)}
.pc-ops--star :is(.pc-ops-card,.pc-ops-audit) summary,.pc-ops--star :deep(.runtime-metrics summary){color:var(--ops-star-ink)}
.pc-ops--star :is(.pc-ops-card details,.pc-ops-audit):is([open],:hover)>summary,
.pc-ops--star :deep(:is(.runtime-metrics details:is([open],:hover)>summary,.ops-disclosure-toggle:is([aria-expanded=true],:hover))){color:var(--ops-star-ink);background:var(--ops-star-band);border-radius:4px}
.pc-ops.pc-ops--star .pc-ops-tabs .btn[aria-pressed=true]{background:var(--ops-star-accent);border-color:var(--ops-star-accent);color:#fff}
.pc-ops--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true])){background:var(--paper);border-color:var(--ops-star-border);color:var(--ops-star-ink)}
.pc-ops--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover){background:var(--ops-star-band);border-color:var(--ops-star-ink)}
.pc-ops--star :deep(.btn.primary:not(.danger,:disabled)){background:var(--ops-star-accent);border-color:var(--ops-star-accent);color:#fff}
.pc-ops--star :deep(:is(button,summary,input):focus-visible){outline:2px solid #2557bd;outline-offset:2px}
</style>
