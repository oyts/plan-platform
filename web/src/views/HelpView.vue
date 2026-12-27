<script setup lang="ts">
import {computed,onMounted,ref,onUnmounted,watch} from 'vue';
import {useRoute} from 'vue-router';
import {api,apiMessage} from '@/api/client';
import {capabilityGuide,healthSummary} from '@/helpModel';
import {getDesktopInfo,isNativeClient,isAndroid} from '@/desktop';
import {useAuthStore} from '@/stores/auth';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import {version} from '../../package.json';
import ReleaseHistory from '@/components/ReleaseHistory.vue';
const auth=useAuthStore(),health=ref<ReturnType<typeof healthSummary>|null>(null),error=ref(''),busy=ref(false),checked=ref(''),installed=ref(''),alive=ref(true);
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/help')),route=useRoute(),reading=ref(false),deviceError=ref('');
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout('/help') || usesWebPilotLayout('/help'));
let historyFrame=0;
function focusHistory(){
  cancelAnimationFrame(historyFrame);
  if(route.path!=='/help'||route.hash!=='#release-history')return;
  historyFrame=requestAnimationFrame(()=>{
    const target=document.getElementById('release-history');
    if(!target||route.path!=='/help'||route.hash!=='#release-history')return;
    const header=document.querySelector<HTMLElement>('.site-header');
    if(header&&['sticky','fixed'].includes(getComputedStyle(header).position)){
      target.style.setProperty('--release-history-top',`${header.offsetHeight+12}px`);
    }
    target.scrollIntoView({block:'start',behavior:'instant'});
    target.focus({preventScroll:true});
  });
}
watch([()=>route.hash,desk],focusHistory,{flush:'post'});
onUnmounted(()=>{alive.value=false;cancelAnimationFrame(historyFrame);});
async function readDevice(){
  if(!isNativeClient()||reading.value)return;
  reading.value=true;deviceError.value='';
  try{const info=await getDesktopInfo();if(alive.value)installed.value=info.version;}
  catch(e){if(alive.value)deviceError.value=apiMessage(e);}
  finally{if(alive.value)reading.value=false;}
}
onMounted(()=>{void readDevice();focusHistory();});
async function check(){if(busy.value)return;busy.value=true;error.value='';health.value=null;checked.value='';try{const value=healthSummary((await api.get('/health',{timeout:5000})).data);if(alive.value){health.value=value;checked.value=new Date().toLocaleString('zh-CN');}}catch(e){if(alive.value)error.value=apiMessage(e);}finally{if(alive.value)busy.value=false;}}
</script>
<template>
  <div class="page help-page" :class="{'pc-help-page':desk,'pc-help-page--star':starSurfaces}">
    <template v-if="desk">
      <header class="page-head">
        <h1>帮助与版本</h1>
        <router-link v-if="auth.user" class="btn" to="/feedback">反馈与诊断</router-link>
      </header>
      <section class="help-card" aria-labelledby="pc-help-start">
        <h2 id="pc-help-start">开始使用</h2>
        <div class="help-start-grid">
          <div><router-link class="btn primary" :to="auth.user?'/learn':'/login'">{{auth.user?'打开使用教学':'登录后打开教学'}}</router-link><p>跟着步骤练习三种规划模式</p></div>
          <div><router-link class="btn" to="/help/demo">开始 3—5 分钟演示</router-link><p>使用示例，不改计划或扣 AI 次数</p></div>
          <div><router-link class="btn" to="/help#release-history" @click="focusHistory">查看版本说明与历史</router-link><p>回看各版改动与使用说明</p></div>
        </div>
      </section>
      <section class="help-card" aria-labelledby="pc-help-version">
        <h2 id="pc-help-version">设备与服务器</h2>
        <dl class="help-device-facts">
          <div v-if="isNativeClient()"><dt>本机安装 · {{isAndroid()?'Android':'Windows'}}</dt><dd><strong>{{installed|| (reading?'正在读取…':'暂未读取')}}</strong>
            <p v-if="deviceError" class="helper-text" role="alert">{{deviceError}}</p>
            <button v-if="deviceError" class="btn" type="button" @click="readDevice">重新读取安装版本</button>
          </dd></div>
          <div><dt>页面资源</dt><dd><strong>{{version}}</strong><p>{{isNativeClient()?'本机加载的界面版本':'当前浏览器加载的界面版本'}}</p></dd></div>
          <div aria-live="polite"><dt>服务器 API</dt><dd><strong>{{health?.version||(busy?'正在检查…':error?'检查失败':'尚未检查')}}</strong>
            <p v-if="health">API {{health.apiVersion}} · {{checked}}</p><p v-else-if="error" class="error-text" role="alert">{{error}}</p>
          </dd></div>
        </dl>
        <div class="button-row help-device-actions">
          <button class="btn" type="button" :disabled="busy" @click="check">{{busy?'检查中…':'检查服务器版本'}}</button>
          <router-link v-if="isNativeClient()" class="btn" to="/desktop">客户端连接与更新</router-link>
        </div>
      </section>
      <ReleaseHistory compact/>
    </template>
    <template v-else>
    <header class="page-head"><div><h1>帮助与版本</h1><p>从选一种规划方式开始。这里也说明数据保存、离线和更新的边界。</p></div><router-link class="btn" :to="auth.user?'/learn':'/login'">{{auth.user?'打开使用教学':'返回登录'}}</router-link></header>
    <section class="help-start"><div class="help-number" aria-hidden="true">01</div><div><h2>先看一段本地演示</h2><p>用合成案例体验周期计划、目标路线和今日待办；AI 部分为固定示例，不调用接口、不扣次数，也不改变你的计划。</p><router-link class="btn primary" to="/help/demo">开始 3—5 分钟演示</router-link></div></section>
    <ReleaseHistory/>
    <section class="section" aria-labelledby="help-version"><header class="section-title"><h2 id="help-version">当前设备与服务器</h2><button class="btn" type="button" :disabled="busy" @click="check">{{busy?'检查中…':'检查服务器版本'}}</button></header><div class="help-version-grid"><div><span>页面资源</span><strong>{{version}}</strong><p>{{isNativeClient()?(isAndroid()?'Android':'Windows'):'Web / PWA'}} · {{isNativeClient()?`安装版本：${installed||'尚未读取'}`:'浏览器页面，没有原生安装版本'}}</p></div><div aria-live="polite"><span>服务器 API</span><strong>{{health?health.version:'尚未确认'}}</strong><p v-if="health">API {{health.apiVersion}} · 本次检查 {{checked}}</p><p v-else>只报告实际检查结果；未检查或离线不代表服务正常。</p><p v-if="error" class="error-text">{{error}}</p></div></div><p class="help-note">页面与安装包版本相同不代表服务器已升级。此处检查不下载更新、不更改连接，也不证明全部业务健康。原生客户端更新仍在“客户端”页面主动检查，自动下载默认关闭。</p><router-link v-if="isNativeClient()" class="btn help-client-link" to="/desktop">客户端连接与更新</router-link></section>
    </template>
    <component :is="desk?'details':'section'" class="section" aria-labelledby="capability-guide">
      <summary v-if="desk" id="capability-guide">功能指南</summary>
      <header v-else class="section-title"><h2 id="capability-guide">功能与边界</h2></header>
      <p v-if="!desk" class="help-note">以下为本客户端的功能说明，Web、Windows 和 Android 共用业务代码。具体开放情况取决于服务器配置和账号权限，不能据此认定候选包已完成真机验收。</p>
      <div class="help-capabilities"><article v-for="item in capabilityGuide" :key="item.name"><span>{{item.scope}}</span><h3>{{desk&&item.path==='/reflection'?'跨工作区复盘':item.name}}</h3><p>{{item.detail}}</p><router-link v-if="auth.user" :class="{'help-guide-link':desk}" :aria-label="desk?`前往${item.path==='/reflection'?'跨工作区复盘':item.name}`:undefined" :to="item.path">前往功能</router-link></article></div>
    </component>
    <section class="section help-answers" aria-labelledby="help-faq">
      <h2 id="help-faq">{{desk?'常见问题':'使用中遇到问题'}}</h2>
      <div class="help-questions">
        <details><summary>页面显示连接失败怎么办？</summary><p>先检查网络，再在原生客户端核对 HTTPS 服务器地址和证书；不要关闭证书校验。网页登录失败可重新检查连接。仍无法恢复时，保存本机草稿并通过反馈提供错误分类和发生时间，不要发送密码。</p></details>
        <details><summary>离线操作会自动同步吗？</summary><p>本机队列与云端数据分开保存。联网后进入同步中心核对；冲突需要人工处理。备份不包含未提交队列，不能通过清队列来修复连接或导出。</p></details>
        <details><summary>为什么不能直接注册或公开下载 APK？</summary><p>当前为受邀试用，管理员下发邀请。Android 仅受限分发并登录后检查更新，官网不提供 APK 或二维码。网页、APP 及相关备案和公开发布门槛独立处理。</p></details>
        <details><summary>管理员能看到我的私人计划吗？</summary><p>管理入口提供账号状态、邀请、额度、反馈处理与运行证据，不提供其他用户私人计划或 AI 对话的查看入口。主动提交的反馈文字和诊断摘要会提供给管理员，请先检查隐私。</p></details>
      </div>
      <div class="button-row"><router-link v-if="!desk&&auth.user" class="btn" to="/feedback">反馈与诊断</router-link><router-link class="btn" to="/welcome">查看产品介绍</router-link><a class="btn" href="https://github.com/oyts/plan-platform" target="_blank" rel="noopener noreferrer">源码与版本记录</a></div>
    </section>
  </div>
</template>
<style scoped>
.help-start{margin-top:28px;display:grid;grid-template-columns:120px minmax(0,1fr);background:var(--paper);border:1px solid var(--line-strong)}.help-number{padding:24px;font-size:3.5rem;color:var(--blue);border-right:1px solid var(--line)}.help-start>div:last-child{padding:24px}.help-start p{max-width:48rem;color:var(--muted)}.help-version-grid{display:grid;grid-template-columns:1fr 1fr}.help-version-grid>div{padding:24px;border-right:1px solid var(--line);min-width:0}.help-version-grid span,.help-capabilities span{color:var(--blue);font-size:.8rem;font-weight:700}.help-version-grid strong{display:block;font-size:2rem;margin:12px 0}.help-version-grid p{color:var(--muted);font-size:.85rem;overflow-wrap:anywhere}.help-note{padding:0 24px;margin:20px 0;color:var(--muted);font-size:.85rem}.help-client-link{margin:0 24px 24px}.help-capabilities{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line)}.help-capabilities article{padding:24px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);min-width:0}.help-capabilities h3{margin:10px 0}.help-capabilities p{color:var(--muted);font-size:.9rem}.help-answers{padding:24px}.help-answers details{padding:18px 0;border-top:1px solid var(--line)}summary{font-weight:700;cursor:pointer;line-height:1.6}details p{margin:12px 0 0;max-width:64rem;color:var(--muted)}.help-answers .button-row{flex-wrap:wrap;margin-top:20px}.help-answers a{text-decoration:none}@media(max-width:700px){.help-start{grid-template-columns:62px minmax(0,1fr);margin-top:20px}.help-number{font-size:2rem;padding:18px 10px}.help-start>div:last-child,.help-capabilities article,.help-version-grid>div,.help-answers{padding:18px}.help-version-grid,.help-capabilities{grid-template-columns:minmax(0,1fr)}.help-note{padding:0 18px}.help-version-grid>div{border-bottom:1px solid var(--line)}}
</style>
<style scoped>
.pc-help-page .page-head{padding-block:10px;align-items:center;gap:8px 16px;flex-wrap:wrap}
.pc-help-page .page-head h1{font-size:clamp(1.35rem,3vw,1.9rem)}
.pc-help-page .help-card{min-width:0;margin-top:14px;padding:16px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}
.pc-help-page .section{margin-top:14px}
.pc-help-page .btn{display:inline-flex;align-items:center;justify-content:center;line-height:1.35;text-align:center;text-decoration:none}
.pc-help-page :is(a,button,summary):focus-visible{outline:2px solid var(--blue);outline-offset:3px}
.help-start-grid,.help-device-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;border-block:1px solid var(--line)}
.help-start-grid>div,.help-device-facts>div{min-width:0;padding:10px 12px}
.help-start-grid>div+div,.help-device-facts>div+div{border-inline-start:1px solid var(--line)}
.help-start-grid>div{display:grid;justify-items:start;align-content:start;padding:8px 10px}
.help-start-grid p{margin:4px 0 0;color:var(--muted);font-size:.82rem;overflow-wrap:anywhere}
.help-device-facts p{margin:3px 0 8px;color:var(--muted);font-size:.85rem;overflow-wrap:anywhere}
.help-device-facts{margin:0 0 10px}
.help-device-facts dt{color:var(--muted);font-size:.82rem}
.help-device-facts dd{margin:2px 0 0}
.help-device-facts strong{color:var(--blue);font-size:1.15rem;font-weight:750;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.help-device-facts .error-text{color:var(--danger)}
.help-device-actions{flex-wrap:wrap}
.pc-help-page .section>summary:first-child{padding:12px 16px}
.pc-help-page .help-capabilities article,.pc-help-page .help-answers{padding:12px 16px}
.pc-help-page .help-capabilities article{display:flex;flex-direction:column;align-items:flex-start}
.pc-help-page .help-capabilities p:has(+.help-guide-link){margin-block-end:8px}
.help-guide-link{display:inline-flex;align-items:center;gap:10px;min-height:36px;max-width:100%;margin-block-start:auto;padding:4px 10px;border:1px solid var(--line);border-radius:6px;color:var(--blue);background:var(--paper);font-size:.85rem;font-weight:650;text-decoration:none}
.help-guide-link::after{content:'';width:6px;height:6px;border:solid currentColor;border-width:1.5px 1.5px 0 0;transform:rotate(45deg);flex:none}
.help-guide-link:hover{background:var(--blue-soft);border-color:var(--blue)}
.pc-help-page .help-answers details{padding:10px 0}
.pc-help-page .help-questions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:20px;align-items:start}
.pc-help-page .help-answers .button-row{margin-top:10px}
.pc-help-page--star{
  --help-star-band:#f5edf8;--help-star-border:#d6c6e4;--help-star-ink:#513280;--help-star-accent:#533487;
}
.pc-help-page--star .page-head{
  padding:14px 16px;border:1px solid var(--help-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--help-star-band));
}
.pc-help-page--star :is(h1,h2,h3,.help-capabilities span,.help-guide-link,summary){color:var(--help-star-ink)}
.pc-help-page--star :is(.help-card,.section),
.pc-help-page--star :deep(.compact-release-history){background:var(--paper);border:1px solid var(--help-star-border);border-radius:10px}
.pc-help-page--star :is(.help-start-grid,.help-device-facts){background:var(--help-star-band);border:1px solid var(--help-star-border);border-radius:8px}
.pc-help-page--star :is(.help-start-grid>div,.help-device-facts>div,.help-capabilities,.help-capabilities article,.help-answers details){border-color:var(--help-star-border)}
.pc-help-page--star :deep(.compact-release-history :is(h2,summary)){color:var(--help-star-ink)}
.pc-help-page--star :deep(.compact-release-history :is(details,.release-expand)){border-color:var(--help-star-border)}
.pc-help-page--star :deep(.compact-release-history .release-current){background:#e9dcf4;color:var(--help-star-ink)}
.pc-help-page--star :is(.help-questions summary,.section>summary){border-radius:6px}
.pc-help-page--star details:is([open],:hover)>summary,
.pc-help-page--star :deep(.compact-release-history details:is([open],:hover)>summary){background:var(--help-star-band)}
.pc-help-page--star :deep(.compact-release-history summary){padding:4px 6px;border-radius:6px}
.pc-help-page--star .help-guide-link,
.pc-help-page--star :deep(.btn:not(.primary,.danger,:disabled,[aria-expanded=true])){background:var(--paper);color:var(--help-star-ink);border-color:var(--help-star-border)}
.pc-help-page--star .help-guide-link:hover,
.pc-help-page--star :deep(.btn:not(.primary,.danger,:disabled,[aria-expanded=true]):hover){background:var(--help-star-band);border-color:var(--help-star-ink)}
.pc-help-page--star .btn.primary:not(:disabled),
.pc-help-page--star :deep(.release-expand .btn[aria-expanded=true]){background:var(--help-star-accent);color:#fff;border-color:var(--help-star-accent)}
.pc-help-page--star .btn.primary:hover:not(:disabled),
.pc-help-page--star :deep(.release-expand .btn[aria-expanded=true]:hover){background:#43276f;border-color:#43276f}
.pc-help-page--star :deep(:is(a,button,summary):focus-visible){outline:2px solid #2557bd;outline-offset:3px}
@media(max-width:760px){
  .help-start-grid,.help-device-facts,.pc-help-page .help-questions{grid-template-columns:minmax(0,1fr)}
  .help-start-grid>div+div,.help-device-facts>div+div{border-inline-start:0;border-top:1px solid var(--line)}
}
</style>
