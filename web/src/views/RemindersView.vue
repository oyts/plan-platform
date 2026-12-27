<script setup lang="ts">
import {computed,onMounted,onUnmounted,reactive,ref,watch} from 'vue';
import {onBeforeRouteLeave} from 'vue-router';
import {api,apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {requiresConnection} from '@/connectionState';
import {isAndroid,isDesktop,isNativeClient,nativeInvoke} from '@/desktop';
import { usesAndroidPilotLayout, usesDesktopWorkspaceLayout, usesWebPilotLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import {useAuthStore} from '@/stores/auth';
import {disableDeviceReminders,enableDeviceReminders,nativeReminderStatus,notificationDefaults,type ReminderPreferences,type ReminderDevice,type ReminderNativeStatus} from '@/reminders';
import PlanConfirm from '@/components/PlanConfirm.vue';
import PlanTimeInput from '@/components/PlanTimeInput.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import ReflectionReminderRules from '@/components/ReflectionReminderRules.vue';
const auth=useAuthStore(),prefs=reactive(notificationDefaults());
const devices=ref<ReminderDevice[]>([]),native=ref<ReminderNativeStatus|null>(null),ready=ref(false),busy=ref(false),message=ref(''),error=ref('');
const desktop=computed(usesDesktopWorkspaceLayout);
const portableLayout=usesWebPilotLayout('/reminders')||usesAndroidPilotLayout('/reminders');
const starSurfaces=provideStarboundFields(() => portableLayout);
const localLoading=ref(false),rulesLoading=ref(false),devicesLoading=ref(false),rulesReady=ref(false),devicesReady=ref(false);
const localError=ref(''),localActionError=ref(''),rulesError=ref(''),saveError=ref(''),devicesError=ref(''),revokeError=ref('');
const localNotice=ref(''),rulesNotice=ref(''),devicesNotice=ref('');
const localBusy=ref(false),saving=ref(false),revoking=ref(false),revokeTarget=ref<ReminderDevice|null>(null);
const baseline=ref(''),advanced=ref<HTMLDetailsElement>(),deviceHeading=ref<HTMLHeadingElement>();
let mounted=false,mode=0,deviceRead=0;
const owner=currentQueueOwner(),scope=serverScope();
const sameAccount=()=>mounted&&owner===currentQueueOwner()&&scope===serverScope();
const inDesktop=(epoch:number)=>sameAccount()&&desktop.value&&mode===epoch;
const dirty=computed(()=>rulesReady.value&&JSON.stringify(prefs)!==baseline.value);
const mutating=computed(()=>localBusy.value||saving.value||revoking.value);
const nativeKnown=computed(()=>!localLoading.value&&!localError.value&&typeof native.value?.enabled==='boolean');
const offline=computed(requiresConnection);
const localAllowed=computed(()=>nativeKnown.value&&!localBusy.value&&!revoking.value&&!!auth.user&&
  (native.value?.enabled||(!offline.value&&native.value?.permission!==false)));
const localDevice=computed(()=>devicesReady.value&&!devicesError.value&&!devicesLoading.value ? devices.value.find(device=>device.id===native.value?.deviceId):undefined);
const zones=[{value:'Asia/Shanghai',label:'北京时间（上海）'},{value:'UTC',label:'UTC'},{value:'Asia/Tokyo',label:'东京'},{value:'America/New_York',label:'纽约'},{value:'Europe/London',label:'伦敦'}];
const zoneOptions=computed(()=>zones.some(item=>item.value===prefs.zone)?zones:[...zones,{value:prefs.zone,label:prefs.zone}]);
const deviceOptions=computed(()=>{
  const options=[{value:'',label:'各已开启设备分别提醒'},...devices.value.filter(item=>item.enabled).map(item=>({value:item.id,label:item.label}))];
  if(prefs.primaryDeviceId&&!options.some(option=>option.value===prefs.primaryDeviceId))options.push({value:prefs.primaryDeviceId,label:'原主设备（当前不可选）'});
  return options;
});
const savedMessage='提醒规则已保存。原生端会在下一次联网核对时读取新规则，其他设备不是即时推送。';
const enabledMessage='本设备已启用系统提醒，只有已打开的规则会投递。授权有效期为30天，到期须本人重新开启。';
const revokePrompt='关闭这台设备的后续提醒？已显示的通知可能要在该设备手动移除。';
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function writeRules(){return api.put<ReminderPreferences>('/reminders/preferences',{...prefs,primaryDeviceId:prefs.primaryDeviceId||null});}
async function switchDevice(enabled:boolean){if(enabled)await disableDeviceReminders();else return enableDeviceReminders(auth.user!.id);}
async function revokeDevice(device:ReminderDevice){if(device.id===native.value?.deviceId)await disableDeviceReminders();else await api.delete(`/reminders/devices/${device.id}`);}
async function load(){const epoch=mode;error.value='';try{
  const p=(await api.get<ReminderPreferences>('/reminders/preferences')).data;if(epoch!==mode)return;Object.assign(prefs,p);
  const list=(await api.get<ReminderDevice[]>('/reminders/devices')).data;if(epoch!==mode)return;devices.value=list;
  const status=await nativeReminderStatus();if(epoch!==mode)return;native.value=status;ready.value=true;
}catch(e){if(epoch===mode)error.value=apiMessage(e);}}
async function save(){busy.value=true;error.value='';message.value='';try{Object.assign(prefs,(await writeRules()).data);message.value=savedMessage;}catch(e){error.value=apiMessage(e);}finally{busy.value=false;}}
async function toggle(){const enabled=!!native.value?.enabled;busy.value=true;error.value='';try{const status=await switchDevice(enabled);if(status)native.value=status;message.value=enabled?'本设备的系统提醒已关闭。':enabledMessage;await load();}catch(e){error.value=apiMessage(e);native.value=await nativeReminderStatus().catch(()=>null);}finally{busy.value=false;}}
async function revoke(device:ReminderDevice){if(!confirm(revokePrompt))return;busy.value=true;try{await revokeDevice(device);await load();}catch(e){error.value=apiMessage(e);}finally{busy.value=false;}}
async function exact(){await nativeInvoke('reminder_exact_permission');message.value='请自行在系统页面选择是否允许精确提醒；返回后点击重新读取状态。拒绝时仍使用可能延迟的系统调度。';}
async function readLocal(clearNotice=true){
  if(localLoading.value||!desktop.value)return;
  const epoch=mode;localLoading.value=true;localError.value='';native.value=null;
  if(clearNotice){localActionError.value='';localNotice.value='';}
  try{
    const status=await nativeReminderStatus();
    if(!inDesktop(epoch))return;
    if(typeof status?.enabled!=='boolean')throw new Error('本机没有返回有效的提醒状态。');
    if(status.enabled&&status.owner&&status.owner!==auth.user?.id)throw new Error('本机提醒授权与当前账号不一致，请重新读取状态。');
    native.value=status;
  }catch(e){if(inDesktop(epoch))localError.value=apiMessage(e);}
  finally{if(inDesktop(epoch))localLoading.value=false;}
}
async function readRules(discard=false){
  if(rulesLoading.value||saving.value||!desktop.value)return;
  if(dirty.value&&(!discard||!confirm('重新读取规则会放弃尚未保存的修改，确定继续吗？')))return;
  const epoch=mode;rulesLoading.value=true;rulesError.value='';
  try{
    const data=(await api.get<ReminderPreferences>('/reminders/preferences')).data;
    if(inDesktop(epoch)){Object.assign(prefs,data);baseline.value=JSON.stringify(prefs);rulesReady.value=true;saveError.value='';rulesNotice.value='';}
  }catch(e){if(inDesktop(epoch))rulesError.value=apiMessage(e);}
  finally{if(inDesktop(epoch))rulesLoading.value=false;}
}
async function readDevices(force=false){
  if(!desktop.value||(devicesLoading.value&&!force))return;
  const epoch=mode,request=++deviceRead,accepts=()=>inDesktop(epoch)&&request===deviceRead;
  devicesLoading.value=true;devicesError.value='';
  try{
    const list=(await api.get<ReminderDevice[]>('/reminders/devices')).data;
    if(accepts()){devices.value=list;devicesReady.value=true;}
  }catch(e){if(accepts())devicesError.value=apiMessage(e);}
  finally{if(accepts())devicesLoading.value=false;}
}
async function saveDesktop(){
  if(!rulesReady.value||rulesLoading.value||saving.value||!dirty.value||offline.value)return;
  if(!Number.isInteger(prefs.advanceMinutes)||prefs.advanceMinutes<1||prefs.advanceMinutes>120){saveError.value='提前时间请输入 1–120 的整数分钟。';return;}
  if(!time.test(prefs.todoTime)){saveError.value='请用 24 小时格式填写收尾时间，例如 21:15。';return;}
  if(!time.test(prefs.quietFrom)||!time.test(prefs.quietUntil)||prefs.quietEnabled&&prefs.quietFrom===prefs.quietUntil){
    saveError.value='请用 24 小时格式填写免打扰时间，开启后起止时间不能相同。';if(advanced.value)advanced.value.open=true;return;
  }
  const epoch=mode;saving.value=true;saveError.value='';rulesNotice.value='';
  try{
    const {data}=await writeRules();
    if(inDesktop(epoch)){Object.assign(prefs,data);baseline.value=JSON.stringify(prefs);rulesNotice.value=savedMessage;}
  }catch(e){if(inDesktop(epoch))saveError.value=apiMessage(e);}
  finally{if(inDesktop(epoch))saving.value=false;}
}
async function toggleDesktop(){
  if(!localAllowed.value)return;
  const epoch=mode,enabled=!!native.value?.enabled;localBusy.value=true;localActionError.value='';localNotice.value='';
  try{
    await switchDevice(enabled);
    if(inDesktop(epoch))localNotice.value=enabled?'本设备的系统提醒已关闭。':enabledMessage;
  }catch(e){if(inDesktop(epoch))localActionError.value=apiMessage(e);}
  finally{if(inDesktop(epoch)){await readLocal(false);await readDevices(true);localBusy.value=false;}}
}
function askRevoke(device:ReminderDevice){
  if(!devicesReady.value||devicesLoading.value||devicesError.value||!device.enabled||!nativeKnown.value||!auth.user||revoking.value||localBusy.value||offline.value)return;
  revokeError.value='';revokeTarget.value=device;
}
function closeRevoke(){if(!revoking.value){revokeTarget.value=null;revokeError.value='';}}
async function confirmRevoke(){
  const device=revokeTarget.value;
  if(!device||revoking.value||localBusy.value||offline.value||!nativeKnown.value)return;
  const epoch=mode,isLocal=device.id===native.value?.deviceId;revoking.value=true;revokeError.value='';devicesNotice.value='';
  try{
    await revokeDevice(device);
    if(!inDesktop(epoch))return;
    revokeTarget.value=null;devicesNotice.value='已关闭这台设备的后续提醒。';
  }catch(e){if(inDesktop(epoch))revokeError.value=apiMessage(e);}
  finally{if(inDesktop(epoch)){
    if(isLocal)await readLocal(false);
    if(!revokeTarget.value){await readDevices(true);if(inDesktop(epoch)&&document.activeElement===document.body)deviceHeading.value?.focus({preventScroll:true});}
    revoking.value=false;
  }}
}
function deviceState(device:ReminderDevice){return !device.enabled?'已关闭':Date.parse(device.expiresAt)<=Date.now()?'已过期':'已授权';}
function showTime(value:string){return new Date(value).toLocaleString('zh-CN',{hour12:false});}
function readDesktop(){void readLocal();void readRules();void readDevices();}
function beforeUnload(event:BeforeUnloadEvent){if(sameAccount()&&desktop.value&&(dirty.value||mutating.value)){event.preventDefault();event.returnValue='';}}
onBeforeRouteLeave(()=>!sameAccount()||!desktop.value||!mutating.value&&(!dirty.value||confirm('提醒规则还没有保存，确定离开吗？')));
watch(desktop,simple=>{
  if(!mounted)return;
  mode++;ready.value=false;
  if(simple){ localLoading.value=false;rulesLoading.value=false;devicesLoading.value=false;localBusy.value=false;saving.value=false;revoking.value=false;revokeTarget.value=null;readDesktop(); }
  else void load();
});
onMounted(()=>{mounted=true;if(desktop.value)readDesktop();else void load();window.addEventListener('beforeunload',beforeUnload);});
onUnmounted(()=>{mounted=false;mode++;window.removeEventListener('beforeunload',beforeUnload);});
</script>
<template>
<div v-if="desktop" class="page pc-reminders" :class="{'pc-reminders--star':starSurfaces}">
  <header class="page-head pc-reminder-page-head">
    <div><h1>系统通知与事项提醒</h1><p>单独管理本机通知和随账号同步的提醒规则。</p></div>
    <router-link class="btn pc-reminder-in-app" to="/overview#reminder-settings">站内提醒设置</router-link>
  </header>
  <section class="pc-reminder-card" aria-labelledby="pc-notice-device">
    <header class="pc-reminder-head">
      <h2 id="pc-notice-device">本机通知</h2>
      <div class="pc-reminder-actions">
        <button class="btn primary" type="button" :disabled="!localAllowed" @click="toggleDesktop">{{ native?.enabled ? '关闭本设备提醒' : '开启本设备提醒' }}</button>
        <button class="btn" type="button" :disabled="localLoading||localBusy||revoking" @click="readLocal()">{{ localError ? '重试读取本机状态' : '刷新本机状态' }}</button>
      </div>
    </header>
    <dl class="pc-reminder-status">
      <div><dt>计划舱提醒</dt><dd>{{ localLoading?'正在读取…':!nativeKnown?'尚未获得本机状态':native?.enabled?'本机已开启':'本机未开启' }}</dd></div>
      <div><dt>Windows 通知许可</dt><dd>{{ localLoading?'正在读取…':!nativeKnown?'尚未获得许可状态':native?.permission===true?'允许通知':native?.permission===false?'未允许通知':'许可状态未知' }}</dd></div>
    </dl>
    <p v-if="localError" class="error-text" role="alert">{{ localError }}</p>
    <p v-if="localActionError" class="error-text" role="alert">{{ localActionError }}</p>
    <p v-if="localBusy" class="pc-reminder-muted" role="status">正在处理本机通知…</p>
    <p v-else-if="localNotice" class="success-text" role="status">{{ localNotice }}</p>
    <p v-if="nativeKnown && native?.permission===false" class="pc-reminder-muted">请在 Windows「设置 → 系统 → 通知」检查本应用的权限，然后刷新本机状态。</p>
    <p v-else-if="nativeKnown && native?.permission!==true" class="pc-reminder-muted">无法确认 Windows 是否允许通知，最终投递由系统决定。</p>
    <p v-if="offline && nativeKnown && !native?.enabled" class="pc-reminder-muted">开启本机提醒需要联网。</p>
    <p v-if="localDevice" class="pc-reminder-muted">云端授权：{{ deviceState(localDevice) }} · 到期 <time :datetime="localDevice.expiresAt">{{ showTime(localDevice.expiresAt) }}</time></p>
    <p class="pc-reminder-muted">默认关闭。开启时会核对权限，不会修改 Windows 设置。设备授权有效 30 天，到期需手动重新开启。</p>
  </section>
  <section class="pc-reminder-card" aria-labelledby="pc-notice-rules">
    <header class="pc-reminder-head">
      <div><h2 id="pc-notice-rules">提醒规则</h2><p class="pc-reminder-muted">规则可独立保存，不会替你开启本机通知。</p></div>
      <button class="btn" type="button" :disabled="rulesLoading||saving" @click="readRules(true)">{{ rulesError ? '重试读取规则' : '重新读取规则' }}</button>
    </header>
    <p v-if="rulesLoading" class="pc-reminder-muted" role="status">正在读取提醒规则…</p>
    <p v-if="rulesError" class="error-text" role="alert">{{ rulesError }}</p>
    <form v-if="rulesReady" class="pc-reminder-form" novalidate @submit.prevent="saveDesktop">
      <fieldset class="pc-reminder-fields" :disabled="saving||rulesLoading">
        <div class="pc-reminder-rules">
          <article class="pc-reminder-rule">
            <h3><label class="pc-reminder-check"><input v-model="prefs.advanceEnabled" type="checkbox" aria-label="提前提醒"/>周期任务提前提醒</label></h3>
            <label class="pc-reminder-input">提前分钟<input v-model.number="prefs.advanceMinutes" type="number" min="1" max="120" step="1"/></label>
            <p class="pc-reminder-muted pc-rule-detail">只提醒有开始时间、还没开始的任务。</p>
          </article>
          <article class="pc-reminder-rule">
            <h3><label class="pc-reminder-check"><input v-model="prefs.startEnabled" type="checkbox" aria-label="到点提醒"/>到点开始提醒</label></h3>
            <p class="pc-reminder-muted pc-rule-detail">按计划时间提醒，已开始、暂停或完成的事项不再提醒。</p>
          </article>
          <article class="pc-reminder-rule">
            <h3><label class="pc-reminder-check"><input v-model="prefs.todoEnabled" type="checkbox" aria-label="待办收尾提醒"/>今日待办收尾</label></h3>
            <PlanTimeInput v-model="prefs.todoTime" label="每日收尾时间" :disabled="saving||rulesLoading"/>
            <p class="pc-reminder-muted pc-rule-detail">当天还有未完成的待办才提醒，不含目标路线。</p>
          </article>
        </div>
        <details ref="advanced" class="pc-reminder-advanced">
          <summary>更多提醒设置</summary>
          <div class="pc-reminder-options">
            <section>
              <h3>免打扰</h3>
              <label class="pc-reminder-check"><input v-model="prefs.quietEnabled" type="checkbox"/>启用免打扰</label>
              <div class="pc-reminder-time-pair">
                <PlanTimeInput v-model="prefs.quietFrom" label="免打扰开始" :disabled="saving||rulesLoading"/>
                <PlanTimeInput v-model="prefs.quietUntil" label="免打扰结束" :disabled="saving||rulesLoading"/>
              </div>
              <p class="pc-reminder-muted">这段时间内跳过通知，结束后不补发。</p>
            </section>
            <section>
              <h3>时间与隐私</h3>
              <ScheduleSelect v-model="prefs.zone" label="提醒时区" :options="zoneOptions" :disabled="saving||rulesLoading"/>
              <label class="pc-reminder-check"><input v-model="prefs.hideDetails" type="checkbox"/>隐藏通知中的事项正文</label>
              <p class="pc-reminder-muted">默认不展示任务标题。锁屏时的显示仍受系统设置影响。</p>
            </section>
            <section>
              <h3>主提醒设备</h3>
              <ScheduleSelect :model-value="prefs.primaryDeviceId||''" label="通知设备" :options="deviceOptions" :disabled="saving||rulesLoading||devicesLoading||!!devicesError||!devicesReady" @update:model-value="prefs.primaryDeviceId=$event||null"/>
              <p class="pc-reminder-muted">{{ devicesError ? '设备暂不可读，可在下方刷新后再选择。' : '可以由主设备提醒，也可以让所有已开启设备分别提醒。' }}</p>
            </section>
          </div>
        </details>
      </fieldset>
      <p v-if="saveError" class="error-text" role="alert">{{ saveError }}</p>
      <footer class="pc-reminder-save">
        <span v-if="dirty" class="pc-reminder-muted">有未保存的修改</span>
        <span v-else-if="rulesNotice" class="success-text" role="status">{{ rulesNotice }}</span>
        <span v-if="offline" class="pc-reminder-muted">联网后可保存规则。</span>
        <button class="btn primary" type="submit" :disabled="saving||rulesLoading||!dirty||offline">{{ saving?'正在保存…':'保存提醒规则' }}</button>
      </footer>
    </form>
  </section>
  <ReflectionReminderRules/>
  <section class="pc-reminder-card" aria-labelledby="pc-notice-devices">
    <header class="pc-reminder-head">
      <div><h2 id="pc-notice-devices" ref="deviceHeading" tabindex="-1">提醒设备</h2><p class="pc-reminder-muted">查看已开启、过期及关闭的授权记录。</p></div>
      <button class="btn" type="button" :disabled="devicesLoading||revoking||localBusy" @click="readDevices()">{{ devicesError?'重试读取设备':'刷新设备列表' }}</button>
    </header>
    <p v-if="devicesLoading" class="pc-reminder-muted" role="status">正在读取提醒设备…</p>
    <p v-else-if="devicesError" class="error-text" role="alert">{{ devicesError }}</p>
    <p v-else-if="devicesReady&&!devices.length" class="pc-reminder-muted">尚未开启任何提醒设备。</p>
    <p v-if="devicesNotice" class="success-text" role="status">{{ devicesNotice }}</p>
    <ul v-if="!devicesLoading&&!devicesError&&devices.length" class="pc-reminder-devices">
      <li v-for="device in devices" :key="device.id">
        <div>
          <div class="pc-reminder-device-name"><strong>{{ device.label }}</strong><span v-if="nativeKnown&&device.id===native?.deviceId">本机</span></div>
          <p class="pc-reminder-muted">{{ device.platform==='WINDOWS'?'Windows':'Android' }} · {{ deviceState(device) }} · 到期 <time :datetime="device.expiresAt">{{ showTime(device.expiresAt) }}</time></p>
        </div>
        <button v-if="device.enabled" class="btn" type="button" :disabled="revoking||localBusy||offline||!nativeKnown" @click="askRevoke(device)">关闭这台设备提醒</button>
      </li>
    </ul>
    <PlanConfirm :open="!!revokeTarget" title="关闭设备提醒？" :message="revokeTarget ? `「${revokeTarget.label}」不再收到新的提醒。已显示的通知可能需要在该设备手动移除。` : ''" action="关闭设备提醒" :busy="revoking" :error="revokeError" @close="closeRevoke" @confirm="confirmRevoke"/>
  </section>
  <section class="pc-reminder-card pc-reminder-limits" aria-labelledby="pc-notice-limits">
    <header class="pc-reminder-head"><h2 id="pc-notice-limits">投递边界</h2></header>
    <p>发出前会联网核对。离线或无法核实时，不发“尚未完成”通知。本地有未同步操作时，本机提醒会关闭；同步后可手动开启，不会清空队列。</p>
    <p>Windows 使用当前用户的单次计划任务，无需管理员权限。用户须保持系统登录；关机、强停、系统禁用通知、省电策略或延迟超过 5 分钟可能跳过本次提醒。</p>
    <p>其他设备的改期、完成或关闭提醒，下次联网核对后生效。点击通知会在同服务器网页版查看事项，浏览器可能需要登录。</p>
  </section>
</div>
<div v-else class="page reminders-page" :class="{'portable-reminders':portableLayout,'portable-reminders--star':portableLayout&&starSurfaces}"><section class="page-head"><div><h1>系统通知与事项提醒</h1><p>规则随账号同步；是否在本设备通知，由你决定。</p></div><button class="btn" :disabled="busy" @click="load">重新读取状态</button></section>
<p v-if="error" role="alert" class="error-text">{{error}}</p><p v-if="message" role="status" class="success-text">{{message}}</p>
<section class="section device-summary"><div><h2>本设备</h2><p v-if="!isNativeClient()">网页版仅提供打开页面且联网时的站内提醒，不承诺关闭浏览器后投递。下方规则可同步至原生客户端。</p><p v-else>{{native?.enabled?'已开启系统提醒':'系统提醒未开启'}} · {{native?.permission===true?'系统允许通知':native?.permission===false?'系统通知尚未授权':'系统许可状态无法读取，投递由系统决定'}}<template v-if="isAndroid()"> · {{native?.exact?'允许精确调度':'系统调度可能延迟'}}</template></p><p>默认关闭。首次开启才申请通知权限，不自动修改系统安全或省电设置。</p></div><div class="button-row" v-if="isNativeClient()"><button class="btn primary" :disabled="busy||!ready" @click="toggle">{{native?.enabled?'关闭本设备提醒':'开启本设备提醒'}}</button><button v-if="isAndroid()&&!native?.exact" class="btn" :disabled="busy" @click="exact">申请精确提醒</button></div></section>
<form v-if="ready" @submit.prevent="save"><section class="section reminder-rules"><article><h2>周期任务提前提醒</h2><label class="check"><input type="checkbox" v-model="prefs.advanceEnabled"/>提前提醒</label><label>提前分钟<input type="number" v-model.number="prefs.advanceMinutes" min="1" max="120" required/></label><p>只提醒有开始时间、尚未开始的任务；没有时间的任务不会被擅自安排。</p></article><article><h2>到点开始提醒</h2><label class="check"><input type="checkbox" v-model="prefs.startEnabled"/>到点提醒</label><p>到计划开始时间了，是否开始？已经开始、暂停或完成的事项不会再次作为“未开始”提醒。</p></article><article><h2>今日待办收尾</h2><label class="check"><input type="checkbox" v-model="prefs.todoEnabled"/>待办收尾提醒</label>
  <PlanTimeInput v-if="portableLayout" v-model="prefs.todoTime" label="每日时间" :disabled="busy" required minute-only/>
  <label v-else>每日时间<input type="time" v-model="prefs.todoTime" required/></label>
  <p>仅当天仍有未完成待办时提醒，不把长期目标路线算作今日欠账。</p></article></section>
<section class="section reminder-options">
  <div><h2>时间与隐私</h2>
    <ScheduleSelect v-if="portableLayout" v-model="prefs.zone" label="提醒时区" :options="zoneOptions" :disabled="busy" :touch="isAndroid()"/>
    <label v-else>提醒时区<select v-model="prefs.zone"><option value="Asia/Shanghai">北京时间 Asia/Shanghai</option><option value="UTC">UTC</option><option value="Asia/Tokyo">东京 Asia/Tokyo</option><option value="America/New_York">纽约 America/New_York</option><option value="Europe/London">伦敦 Europe/London</option></select></label>
    <label class="check"><input type="checkbox" v-model="prefs.hideDetails"/>隐藏通知中的事项正文</label><p>默认不展示任务标题。Android锁屏通知使用私密可见性；系统仍可能按自己的设置展示。</p>
  </div>
  <div><h2>免打扰与主设备</h2>
    <label class="check"><input type="checkbox" v-model="prefs.quietEnabled"/>启用免打扰</label>
    <div class="time-pair">
      <template v-if="portableLayout">
        <PlanTimeInput v-model="prefs.quietFrom" label="免打扰开始" :disabled="busy" required minute-only/>
        <PlanTimeInput v-model="prefs.quietUntil" label="免打扰结束" :disabled="busy" required minute-only/>
      </template>
      <template v-else><label>开始<input type="time" v-model="prefs.quietFrom" required/></label><label>结束<input type="time" v-model="prefs.quietUntil" required/></label></template>
    </div>
    <ScheduleSelect v-if="portableLayout" :model-value="prefs.primaryDeviceId??''" label="主提醒设备" :options="deviceOptions" :disabled="busy" :touch="isAndroid()" @update:model-value="prefs.primaryDeviceId=$event||null"/>
    <label v-else>主提醒设备<select v-model="prefs.primaryDeviceId"><option :value="null">各已开启设备分别提醒</option><option v-for="d in devices.filter(x=>x.enabled)" :key="d.id" :value="d.id">{{d.label}}</option></select></label>
    <p>免打扰期间跳过，不在结束后一口气补发。主设备选择在联网核对时生效。</p>
  </div>
</section><button class="btn primary" :disabled="busy">保存提醒规则</button></form>
<section class="section"><h2>已授权的提醒设备</h2><p v-if="!devices.length">尚未开启任何提醒设备。</p><article v-for="d in devices" :key="d.id" class="device-row"><div><strong>{{d.label}}</strong><p>{{d.platform}} · {{d.enabled?'已授权':'已关闭'}} · 到期 {{new Date(d.expiresAt).toLocaleString()}}</p></div><button v-if="d.enabled" class="btn" :disabled="busy" @click="revoke(d)">关闭这台设备提醒</button></article></section>
<section class="section"><h2>投递边界</h2><p>发出前联网核对，离线或状态无法核实时不发“尚未完成”通知。出现本地未同步操作时，本设备提醒会关闭，避免按旧云端状态通知；同步完成后可手动重新开启，不会自动清理队列。</p><p>正常后台可由系统唤醒；关机、系统强停、通知被禁用、省电策略或超过5分钟的延迟可能导致本次提醒跳过。其他端改期、完成或关闭提醒不是远程即时推送，下一次核对后才生效。</p><p v-if="isDesktop()">Windows使用当前用户的单次计划任务唤醒，无需管理员权限或常驻轮询；只有用户保持登录时投递。点击通知使用同服务器网页版查看事项，浏览器可能需要另行登录。</p><p v-if="isAndroid()">Android重启后由系统重新核对并安排；强行停止后需本人重新打开。精确时间由系统授权和节电策略决定。点击通知返回计划舱，不直接修改任务。</p><router-link to="/overview#reminder-settings">站内提醒设置</router-link></section></div></template>
<style scoped>
.portable-reminders :is(.section,.reminder-rules>article){background:var(--paper);border-color:var(--line);border-radius:10px}
.portable-reminders .section{min-width:0;padding:clamp(14px,2vw,20px)}
.portable-reminders form{display:grid;gap:12px;margin-block-end:16px}
.portable-reminders form>.section{margin-block:0}
.portable-reminders form>.btn{justify-self:start}
.portable-reminders .reminder-rules{gap:10px}
.portable-reminders .reminder-options>div{display:grid;align-content:start;gap:10px;min-width:0}
.portable-reminders .reminder-options :is(h2,p,label){margin:0}
.portable-reminders--star :is(h1,h2,h3){color:var(--blue)}
.pc-reminders .page-head{border:0;padding-block:12px 14px}
.pc-reminders .pc-reminder-page-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 14px}
.pc-reminders :is(h1,h2,h3,p){margin:0}
.pc-reminders h2{font-size:1.125rem}.pc-reminders h3{font-size:.97rem}
.pc-reminders .btn{min-height:36px;padding-block:6px}
.pc-reminders :is(a,button,input,summary):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-reminder-card{display:grid;gap:10px;min-width:0;margin-bottom:12px;padding:14px 16px;background:var(--paper);border:1px solid var(--line);border-radius:9px}
.pc-reminder-head,.pc-reminder-save,.pc-reminder-actions,.pc-reminder-device-name{display:flex;gap:7px 10px;flex-wrap:wrap;align-items:center}
.pc-reminder-head,.pc-reminder-save{justify-content:space-between}
.pc-reminder-head p{margin-top:3px}
.pc-reminder-status{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0;padding-block:6px;border-block:1px solid var(--line)}
.pc-reminder-status>div{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 7px;min-width:0}
.pc-reminder-status dt,.pc-reminder-muted,.pc-reminder-limits>p{color:var(--muted);font-size:.875rem;line-height:1.55;overflow-wrap:anywhere}
.pc-reminder-status dd{margin:0;color:var(--ink);font-weight:700}
.pc-reminder-form{display:grid;gap:10px;min-width:0}
.pc-reminder-fields{min-width:0;margin:0;padding:0;border:0}
.pc-reminder-options,.pc-reminder-time-pair{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.pc-reminder-rules{border-block:1px solid var(--line)}
.pc-reminder-rule{display:grid;grid-template-columns:minmax(0,180px) minmax(0,250px) minmax(0,1fr);align-items:center;gap:6px 12px;padding:7px 0;min-width:0}
.pc-reminder-rule+.pc-reminder-rule{border-top:1px solid var(--line)}
.pc-rule-detail{grid-column:3}
.pc-reminder-rule h3+.pc-rule-detail{grid-column:2/-1}
.pc-reminder-options>section{display:flex;flex-direction:column;align-items:stretch;gap:8px}
.pc-reminder-input,.pc-reminder-rule :deep(.plan-time){display:grid;grid-template-columns:6em minmax(0,1fr);align-items:center;gap:6px}
.pc-reminder-input input{width:100%;min-width:0;min-height:36px;border-radius:7px}
.pc-reminder-check{display:flex;width:auto;align-self:flex-start;min-height:32px;gap:7px;align-items:center;color:var(--ink);cursor:pointer}
.pc-reminders .pc-reminder-check input[type=checkbox]{margin:0;padding:0;flex:0 0 18px;inline-size:18px;block-size:18px;min-block-size:0;accent-color:var(--blue)}
.pc-reminder-advanced{margin-top:10px;border:1px solid var(--line);border-radius:7px}
.pc-reminder-advanced summary{display:list-item;padding:9px 11px;color:var(--blue);cursor:pointer;font-weight:650}
.pc-reminder-options{padding:10px 11px;border-top:1px solid var(--line)}
.pc-reminder-time-pair{grid-template-columns:repeat(2,minmax(0,1fr))}
.pc-reminder-save{border-top:1px solid var(--line);padding-top:9px}
.pc-reminder-save .primary{margin-inline-start:auto}
.pc-reminder-devices{list-style:none;margin:0;padding:0}
.pc-reminder-devices li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 10px;align-items:center;padding-block:8px;border-top:1px solid var(--line);overflow-wrap:anywhere}
.pc-reminder-device-name span{color:var(--blue);font-size:.75rem}
.pc-reminder-in-app{text-align:center;text-decoration:none}
.pc-reminders--star{
 --reminder-star-band:#f5edf8;--reminder-star-border:#d6c6e4;--reminder-star-ink:#513280;--reminder-star-accent:#533487;
}
.pc-reminders--star .page-head{
 margin-bottom:12px;padding:14px 16px;border:1px solid var(--reminder-star-border);
 border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--reminder-star-band));
}
.pc-reminders--star :is(h1,h2,h3,.pc-reminder-device-name span){color:var(--reminder-star-ink)}
.pc-reminders--star :deep(.reflection-reminder-head h2){color:var(--reminder-star-ink)}
.pc-reminders--star .pc-reminder-card{border-color:var(--reminder-star-border);border-radius:10px}
.pc-reminders--star .pc-reminder-status{
 padding:8px 10px;border:1px solid var(--reminder-star-border);border-radius:8px;background:var(--reminder-star-band);
}
.pc-reminders--star :is(.pc-reminder-advanced,.pc-reminder-options,.pc-reminder-rules,.pc-reminder-rule,.pc-reminder-save,.pc-reminder-devices li){border-color:var(--reminder-star-border)}
.pc-reminders--star :deep(.reflection-reminder-row){border-color:var(--reminder-star-border)}
.pc-reminders--star :is(.pc-reminder-advanced[open] summary,.pc-reminder-advanced summary:hover){background:var(--reminder-star-band)}
.pc-reminders--star .pc-reminder-advanced summary{border-radius:inherit;color:var(--reminder-star-ink)}
.pc-reminders--star .pc-reminder-input input{background:var(--paper);border-color:var(--reminder-star-border);color:var(--ink)}
.pc-reminders--star :deep(.reflection-reminder-row>label){display:flex;align-items:center;gap:7px}
.pc-reminders--star .pc-reminder-check input[type=checkbox],
.pc-reminders--star :deep(.reflection-reminder-row input[type=checkbox]){
 margin:0;padding:0;flex:0 0 18px;inline-size:18px;block-size:18px;min-block-size:0;accent-color:var(--reminder-star-accent)
}
.pc-reminders--star .btn:not(.primary,.danger,:disabled),
.pc-reminders--star :deep(.reflection-reminder-head .btn:not(.primary,:disabled)){color:var(--reminder-star-ink);border-color:var(--reminder-star-border);background:var(--paper)}
.pc-reminders--star .btn:not(.primary,.danger,:disabled):hover,
.pc-reminders--star :deep(.reflection-reminder-head .btn:not(.primary,:disabled):hover){background:var(--reminder-star-band);border-color:var(--reminder-star-ink)}
.pc-reminders--star .btn.primary:not(.danger,:disabled),
.pc-reminders--star :deep(.reflection-reminder-head .btn.primary:not(:disabled)){color:#fff;background:var(--reminder-star-accent);border-color:var(--reminder-star-accent)}
.pc-reminders--star .btn.primary:not(.danger,:disabled):hover,
.pc-reminders--star :deep(.reflection-reminder-head .btn.primary:not(:disabled):hover){background:#43276f;border-color:#43276f}
.pc-reminders--star :is(a,button,input,summary):focus-visible,
.pc-reminders--star :deep(.reflection-reminder-row input:focus-visible),
.pc-reminders--star :deep(.reflection-reminder-head button:focus-visible){outline:2px solid #2557bd;outline-offset:2px}
@media(max-width:1100px){.pc-reminder-options{grid-template-columns:minmax(0,1fr)}}
@media(max-width:1050px){.pc-reminder-rule{grid-template-columns:minmax(0,180px) minmax(0,250px)}.pc-rule-detail{grid-column:1/-1}}
@media(max-width:640px){.pc-reminder-rule,.pc-reminder-devices li{grid-template-columns:minmax(0,1fr)}.pc-reminder-rule h3+.pc-rule-detail{grid-column:1/-1}.pc-reminder-devices .btn{justify-self:start}}
@media(max-width:420px){.pc-reminder-card{padding:12px}.pc-reminder-time-pair{grid-template-columns:minmax(0,1fr)}}
.reminders-page p{line-height:1.8;color:var(--muted)}.device-summary,.device-row{display:flex;justify-content:space-between;align-items:center;gap:20px}.device-row{padding:16px 0;border-bottom:1px solid var(--line)}.reminder-rules{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0}.reminder-rules article{padding:20px;border:1px solid var(--line)}.reminder-rules h2{font-size:1.1rem}.reminder-rules label,.reminder-options label{display:grid;gap:8px;margin:16px 0}.reminder-rules .check,.reminder-options .check{display:flex;align-items:center;gap:10px}.reminder-rules input[type=number]{max-width:140px}.reminder-options{display:grid;grid-template-columns:1fr 1fr;gap:32px}.time-pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media(max-width:700px){.device-summary,.device-row{align-items:stretch;flex-direction:column}.reminder-rules,.reminder-options{grid-template-columns:minmax(0,1fr)}.device-summary .button-row{display:grid}.page-head .btn{width:100%}}
</style>
