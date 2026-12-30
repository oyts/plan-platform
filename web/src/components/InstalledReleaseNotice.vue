<script setup lang="ts">
import {computed,onMounted,ref,useId} from 'vue';
import {version} from '../../package.json';
import {isAndroid,isNativeClient} from '@/desktop';
import {clientUpdates} from '@/clientUpdates';
import {installedRelease} from '@/releaseNotes';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
import { useMobileLayout } from '@/useMobileLayout';
import PcWorkNotice from '@/components/PcWorkNotice.vue';
const visible=ref(false),native=isNativeClient();
const mobileLayout=useMobileLayout();
const compact=computed(()=>isAndroid()||(!native&&mobileLayout.value&&window.matchMedia('(pointer: coarse)').matches));
const expanded=ref(false),toggle=ref<HTMLButtonElement>(),contentId=useId();
function closeDetails(){if(expanded.value){expanded.value=false;toggle.value?.focus({preventScroll:true});}}
const installed=computed(()=>native?clientUpdates.info?.version??'':version);
const release=computed(()=>installedRelease(installed.value,native?clientUpdates.info:null));
onMounted(()=>{
 if(!release.value)return;
 const key=JSON.stringify([native?clientUpdates.info?.updateChannel??'native':'web',installed.value,native?clientUpdates.info?.versionCode??'':'']);
 try{const raw=JSON.parse(localStorage.getItem('plan-platform:release-highlights-seen')??'[]');const seen=Array.isArray(raw)?raw.filter(v=>typeof v==='string').slice(-24):[];if(seen.includes(key))return;localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([...seen,key].slice(-24)));visible.value=true;}catch{/* No persistent storage: history remains available, no repetitive prompt. */}
});
</script>
<template>
 <PcWorkNotice v-if="visible&&release&&usesDesktopWorkspaceLayout()" kind="release" :title="`本版更新亮点 ${installed}`" :message="release.date">
  <router-link class="btn primary" to="/help#release-history">查看版本说明</router-link><button class="btn notice-quiet" type="button" @click="visible=false">知道了</button>
 </PcWorkNotice>
 <aside v-else-if="visible&&release&&compact" class="installed-release-compact" aria-label="本版更新亮点" @keydown.esc="closeDetails">
   <div class="release-summary">
     <button ref="toggle" class="release-toggle" type="button" :aria-expanded="expanded" :aria-controls="contentId" @click="expanded=!expanded">
       <span>本版更新亮点 {{installed}}</span>
       <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
     </button>
     <button class="release-dismiss" type="button" @click="visible=false">知道了</button>
   </div>
   <div v-show="expanded" :id="contentId" class="release-details">
     <p><time :datetime="release.date">{{release.date}}</time></p>
     <ul><li v-for="item in release.highlights" :key="item">{{item}}</li></ul>
     <router-link class="btn" to="/help#release-history" @click="expanded=false">回看版本说明</router-link>
   </div>
 </aside>
<aside v-else-if="visible&&release" class="installed-release" aria-label="本版更新亮点" role="status"><header><strong>本版更新亮点 {{installed}}</strong><span>{{release.date}}</span></header><ul><li v-for="item in release.highlights" :key="item">{{item}}</li></ul><p>{{native?'说明对应本机安装版本，不代表服务器版本或新包安装结果。':'说明对应当前网页界面；仍在等待刷新的网页壳不会被当作已升级。'}}</p><div class="button-row"><router-link class="btn" to="/help#release-history">回看版本说明</router-link><button class="btn" type="button" @click="visible=false">知道了</button></div></aside></template>
<style scoped>.installed-release{margin:18px 28px;padding:18px;border:1px solid var(--line-strong);background:var(--paper)}header{display:flex;justify-content:space-between;gap:12px}header strong{color:var(--blue)}header span,p{font-size:.85rem;color:var(--muted)}ul{padding-left:20px}li{line-height:1.7;overflow-wrap:anywhere}.button-row{flex-wrap:wrap}@media(max-width:700px){.installed-release{margin:12px}header{display:grid}}</style>
<style scoped>
.installed-release-compact{min-width:0;margin:6px 12px 0;border:1px solid var(--line);border-radius:10px;background:var(--paper)}
.release-summary{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding-inline:3px}
.release-summary button{min-height:40px;border:0;border-radius:7px;background:transparent;font-size:.8rem;cursor:pointer}
.release-toggle{display:flex;align-items:center;justify-content:space-between;gap:4px;min-width:0;padding:4px 7px;color:var(--blue);text-align:start;font-weight:650}
.release-toggle span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.release-toggle svg{width:14px;height:14px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5}
.release-toggle[aria-expanded=true] svg{transform:rotate(180deg)}
.release-dismiss{padding:4px 6px;color:var(--muted);white-space:nowrap}
.release-summary button:focus-visible{outline-offset:-2px}
.release-details{padding:8px 10px;border-top:1px solid var(--line);font-size:.82rem}
.release-details :is(p,ul){margin:0 0 6px}
.release-details .btn{min-height:44px;text-decoration:none}
</style>
