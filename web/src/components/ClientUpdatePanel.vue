<script setup lang="ts">
import {computed} from 'vue';
import { clientUpdates as state, checkClientUpdate, downloadClientUpdate, installClientUpdate, setAutomaticDownload, allowAndroidUpdateInstall,ignoreClientUpdate,restoreClientUpdateNotice } from '@/clientUpdates';
import { isAndroid } from '@/desktop';
import {targetHighlights,targetRelease} from '@/releaseNotes';
import ReleaseHistory from './ReleaseHistory.vue';
const props=defineProps<{compact?:boolean;infoError?:string}>();
const waiting=computed(()=>state.checking||state.downloading||state.installing||state.ready);
const summary=computed(()=>{
  if(!state.info)return props.infoError?'版本信息读取失败':'正在读取版本信息';
  if(!state.info.updatesEnabled)return '尚未配置发布源';
  if(state.installing)return '正在请求安装';
  if(state.downloading)return '正在下载与校验';
  if(state.checking)return '正在检查';
  if(state.ready)return '更新包已校验';
  if(state.update?.mandatory)return '必须更新';
  if(state.error)return '更新操作失败';
  if(state.update)return '有可用更新';
  if(state.message==='当前已是最新版本。')return '无需更新';
  return '待检查';
});
</script>
<template>
  <section :class="compact?'pc-client-update':'desktop-panel'" aria-label="客户端更新">
    <template v-if="compact">
      <div class="pc-update-header">
        <h2>客户端更新</h2>
        <div class="pc-update-actions">
          <button v-if="state.info?.updatesEnabled" class="btn primary" type="button" :disabled="waiting" @click="checkClientUpdate()">{{ state.checking ? '正在检查…' : '检查新版本' }}</button>
          <router-link v-if="!state.update?.mandatory" class="btn" to="/help#release-history">查看本机版本说明与历史</router-link>
        </div>
      </div>
      <dl class="pc-update-facts">
        <div><dt>安装版本</dt><dd>{{ state.info?.version??'—' }}<small v-if="state.info?.versionCode">构建 {{state.info.versionCode}}</small></dd></div>
        <div><dt>更新状态</dt><dd class="pc-update-status">{{summary}}</dd></div>
      </dl>
      <p v-if="state.info&&!state.info.updatesEnabled" class="helper-text">此客户端没有配置应用内更新源。你仍可查看本机版本说明。</p>
      <details v-if="state.update?.mandatory" class="pc-update-history"><summary>查看本机版本说明与历史</summary><ReleaseHistory/></details>
    </template>
    <template v-else>
    <header><span class="panel-number">02</span><h2>客户端更新</h2></header>
    <dl class="desktop-facts"><div><dt>安装版本</dt><dd>{{ state.info?.version ?? '正在读取' }}{{ state.info?.versionCode ? ` / 构建 ${state.info.versionCode}` : '' }}</dd></div><div><dt>更新状态</dt><dd>{{ state.info?.updatesEnabled ? '已绑定可信更新源' : '尚未配置发布源' }}</dd></div></dl>
    <label class="update-consent"><input type="checkbox" :checked="state.autoDownload" :disabled="!state.info?.updatesEnabled" @change="setAutomaticDownload(($event.target as HTMLInputElement).checked)" />自动下载更新（安装前仍需确认）</label>
    <p class="helper-text">默认关闭，只有你主动勾选才启用。下载会使用网络流量；不会自动关闭应用或静默安装。</p>
    <p v-if="state.info?.updateRequiresLogin" class="helper-text">Android 受邀更新需要联网登录当前云端账号。更新包不公开下载；切换账号或服务器后需重新检查，自动下载偏好按账号分别保存。</p>
    <button class="btn" type="button" :disabled="!state.info?.updatesEnabled || state.checking || state.downloading || state.installing || state.ready" @click="checkClientUpdate()">{{ state.checking ? '正在检查…' : '检查新版本' }}</button>
    <router-link class="release-history-link" to="/help#release-history">查看本机版本说明与历史</router-link>
    <p v-if="!state.info?.updatesEnabled" class="helper-text">当前测试包没有绑定发布源，仍需同签名覆盖安装。维护者配置可信 HTTPS 更新源后，可在应用内检测、下载与安装更新。</p>
    </template>
    <p v-if="state.error" class="error-text" role="alert">{{ state.error }}</p><p v-if="state.message" class="helper-text" role="status">{{ state.message }}</p>
    <div v-if="state.update" class="desktop-update">
      <h3>{{ state.update.mandatory ? '必须更新至' : '可更新至' }} {{ state.update.version }}</h3>
      <p v-if="targetRelease(state.update)" class="helper-text">发布说明日期：{{targetRelease(state.update)!.date}}</p>
      <ul v-if="targetHighlights(state.update).length"><li v-for="(item,index) in targetHighlights(state.update)" :key="index">{{item}}</li></ul><p v-else class="helper-text">此版本暂未提供说明，不影响签名校验和安全更新。</p>
      <details v-if="state.update.notes"><summary>查看完整更新说明</summary><p class="release-text">{{state.update.notes}}</p></details>
      <p v-for="item in targetRelease(state.update)?.cautions??[]" :key="item" class="helper-text">{{item}}</p>
      <p v-if="state.ignored&&!state.update.mandatory" class="helper-text">已忽略此版本的顶部提醒；仍可在这里手动下载。后续新版本会再次提示。</p>
      <div v-if="!state.update.mandatory&&!compact" class="button-row"><button v-if="state.ignored||state.snoozeUntil>Date.now()" class="btn" type="button" @click="restoreClientUpdateNotice">恢复此版本提醒</button><button v-else class="btn" type="button" @click="ignoreClientUpdate">忽略此版本</button></div>
      <p v-if="state.update.mandatory" class="helper-text">低于最低支持版本，更新前暂停业务修改；数据和待同步队列不会清空。</p>
      <div class="button-row"><button v-if="!state.ready" class="btn primary" :disabled="state.downloading || state.checking" @click="downloadClientUpdate">{{ state.downloading ? '下载与校验中…' : '下载更新' }}</button><button v-else class="btn primary" :disabled="state.installing" @click="installClientUpdate">{{ state.installing ? '正在请求安装…' : '安装并重新打开' }}</button><button v-if="isAndroid() && state.ready" class="btn" type="button" @click="allowAndroidUpdateInstall">允许安装更新</button><template v-if="compact&&!state.update.mandatory"><button v-if="state.ignored||state.snoozeUntil>Date.now()" class="btn" type="button" @click="restoreClientUpdateNotice">恢复此版本提醒</button><button v-else class="btn" type="button" @click="ignoreClientUpdate">忽略此版本</button></template></div>
      <p v-if="isAndroid()" class="helper-text">Android 安装需要系统授权与确认。取消不会卸载应用；返回后可再次安装。</p>
    </div>
    <div v-if="compact&&state.info?.updatesEnabled" class="pc-update-preference">
      <label class="update-consent"><input type="checkbox" :checked="state.autoDownload" @change="setAutomaticDownload(($event.target as HTMLInputElement).checked)" />自动下载更新（安装前仍需确认）</label>
      <p class="helper-text">默认关闭。开启后使用网络下载更新包，由你确认安装。</p>
    </div>
  </section>
</template>
<style scoped>.update-consent{display:flex!important;align-items:center;gap:10px!important}.update-consent input{width:18px;height:18px;accent-color:#002fa7;flex-shrink:0}.release-history-link{display:block;margin:16px 0}.release-text{white-space:pre-wrap;overflow-wrap:anywhere}.desktop-update li{margin:8px 0;overflow-wrap:anywhere}.desktop-update details{margin:16px 0}</style>
<style scoped>
.pc-client-update{min-width:0;background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin:0 0 12px}
.pc-update-header,.pc-update-actions,.pc-client-update .button-row{display:flex;align-items:center;flex-wrap:wrap;gap:7px 8px}
.pc-update-header{justify-content:space-between}
.pc-client-update :is(h2,h3){margin:0}
.pc-client-update .btn{text-decoration:none}
.pc-update-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 14px;padding:8px 0;margin:8px 0;border-block:1px solid var(--line)}
.pc-update-facts dt{font-size:.83rem;color:var(--muted)}
.pc-update-facts dd{margin:0;color:var(--blue);font-size:1.25rem;font-weight:750;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.pc-update-facts dd.pc-update-status{font-size:1rem}
.pc-update-facts small{margin-inline-start:6px;font-weight:500}
.pc-client-update p{margin:5px 0}
.pc-client-update .desktop-update,.pc-update-preference,.pc-update-history{margin-top:10px;padding-top:8px;border-top:1px solid var(--line)}
.pc-client-update .desktop-update details{margin:8px 0}
.pc-client-update summary{color:var(--blue);font-weight:650;cursor:pointer}
.pc-client-update :is(button,a,summary):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
@media(max-width:600px){.pc-client-update{padding:12px}.pc-update-facts{grid-template-columns:minmax(0,1fr)}}
</style>
