<script setup lang="ts">
import {computed,useId} from 'vue';
import {changeUiPreference,uiPreferences,uiPreferenceStatus} from '@/uiPreferences';
import {usesDesktopWorkspaceLayout} from '@/workspaceLayout';
import tanglu from '@/ui-foundation/characters/tanglu-ui-v1.webp';
import chengling from '@/ui-foundation/characters/chengling-ui-v1.webp';

const props=defineProps<{showPreview?:boolean;workspaceArt?:boolean}>();
const themeGroup=useId();
const desktop=usesDesktopWorkspaceLayout(),petTitle=useId(),petLabel=useId(),petHelp=useId();
const useTrails=computed(() => desktop || props.workspaceArt);
const themes=computed(() => [
  {value:'simple',label:'简约',description:'白底与细分隔线，专注内容。'},
  {value:'stars',label:'星下同路',description:useTrails.value?'珊瑚与星紫，搭配双轨纹样。':'珊瑚与星紫，棠露和澄翎相伴。'},
] as const);
</script>

<template>
  <div class="pc-appearance" :class="{featured:showPreview}">
    <fieldset class="appearance-options">
      <legend>界面主题</legend>
      <p v-if="showPreview">预览主题的界面样式，选择后立即切换。</p>
      <div class="appearance-choices">
        <label v-for="theme in themes" :key="theme.value" class="appearance-choice">
          <span v-if="showPreview" class="theme-preview" :data-preview-theme="theme.value" aria-hidden="true">
            <span class="preview-top"><strong>计划舱</strong><span>周期计划</span></span>
            <span class="preview-sidebar"><span class="preview-current">今日</span><span>日程</span><span>计划</span>
              <span v-if="theme.value==='stars'&&!useTrails" class="preview-dual">
                <img :src="tanglu" alt="" decoding="async"/>
                <img :src="chengling" alt="" decoding="async"/>
              </span>
            </span>
            <span class="preview-content">
              <svg v-if="theme.value==='stars'" class="preview-orbit" viewBox="0 0 360 130" fill="none" preserveAspectRatio="none">
                <path d="M-8 126C82 113 195 7 365 25M6 143C134 123 202 30 371 44"/>
                <circle cx="85" cy="107" r="2.5"/><circle cx="193" cy="48" r="3"/><circle cx="330" cy="25" r="2"/>
              </svg>
              <strong>今日任务</strong>
              <span class="preview-task-grid">
                <span>任务</span><span>进度</span>
                <template v-for="row in 3" :key="row"><span><i class="preview-rule"></i></span><span><i class="preview-progress"></i></span></template>
              </span>
            </span>
          </span>
          <span class="appearance-choice-label">
            <input :name="themeGroup" type="radio" :value="theme.value" :checked="uiPreferences.theme===theme.value" @change="changeUiPreference({theme:theme.value})"/>
            <span><strong>{{theme.label}}</strong><small>{{theme.description}}</small></span>
          </span>
        </label>
      </div>
    </fieldset>
    <section v-if="desktop" class="appearance-pet" :aria-labelledby="petTitle">
      <h2 :id="petTitle">桌宠</h2>
      <div class="appearance-pet-row"><span :id="petLabel">显示桌宠</span><input type="checkbox" role="switch" disabled :aria-labelledby="petLabel" :aria-describedby="petHelp"/></div>
      <p :id="petHelp">桌宠功能尚未开放。</p>
    </section>
    <p v-if="!uiPreferenceStatus.persistent" class="appearance-status" role="status">本机无法保存偏好，重开后可能恢复原设置。</p>
  </div>
</template>

<style scoped>
.pc-appearance{display:grid;gap:12px;overflow-wrap:anywhere}
.appearance-options{min-width:0;margin:0;padding:14px 16px;background:var(--paper);border:1px solid var(--line);border-radius:12px}
.appearance-options :is(legend,p){float:left;width:100%}
.appearance-options legend{padding:0;font-size:1.125rem;font-weight:700;color:var(--ink)}
.appearance-options legend{margin:0 0 4px}
.appearance-options p{margin:0 0 12px;font-size:.875rem;color:var(--muted)}
.appearance-choices{clear:both;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.appearance-choice{display:grid;gap:9px;min-width:0;padding:8px;border:1px solid var(--line);border-radius:8px;cursor:pointer}
.appearance-choice:has(input:checked){border-color:var(--blue);background:var(--blue-soft)}
.appearance-choice:has(input:focus-visible){outline:2px solid var(--blue);outline-offset:2px}
.appearance-choice-label{display:flex;align-items:center;gap:8px;min-width:0;cursor:pointer}
.appearance-choice-label{align-items:start;padding:0 4px 3px}
.appearance-choice-label>span{display:grid;gap:3px}
.appearance-choices input{width:18px;height:18px;min-height:18px;flex:none;margin:2px 0 0;accent-color:var(--blue)}
.appearance-choices small,.appearance-status{color:var(--muted);line-height:1.5}
.theme-preview{
 --preview-paper:#fff;--preview-canvas:#f6f7f9;--preview-sidebar:#fbfcfd;
 --preview-line:#e7eaf0;--preview-primary:#3659a8;--preview-selected:#edf2fc;--preview-ink:#202735;--preview-accent:var(--preview-primary);
 display:grid;grid-template-columns:minmax(49px,23%) minmax(0,1fr);grid-template-rows:32px minmax(100px,1fr);min-height:142px;
 border:1px solid var(--preview-line);border-radius:6px;overflow:hidden;background:var(--preview-canvas);color:var(--preview-ink);font-size:.75rem
}
/* This preview mirrors the actual star palette in the app, independently of the active theme. */
.theme-preview[data-preview-theme=stars]{
 --preview-paper:#fffcff;--preview-canvas:#f4f0fa;--preview-sidebar:#eee8f7;--preview-line:#e4dbea;
 --preview-primary:#61439b;--preview-selected:#eee5f8;--preview-ink:#30263f;--preview-accent:#bc465b
}
.preview-top{display:flex;grid-column:1/-1;justify-content:space-between;align-items:center;gap:4px;padding:0 9px;background:var(--preview-paper);border-bottom:1px solid var(--preview-line)}
.preview-top>span{font-size:.6875rem;color:var(--preview-primary)}
.preview-sidebar{position:relative;display:flex;flex-direction:column;gap:3px;padding:7px 4px;background:var(--preview-sidebar);border-inline-end:1px solid var(--preview-line)}
.preview-sidebar>span:not(.preview-dual){padding:3px 4px}.preview-current{color:var(--preview-primary);font-weight:700;background:var(--preview-selected)}
.preview-content{position:relative;isolation:isolate;display:grid;align-content:start;gap:7px;padding:9px;min-width:0}
.preview-task-grid{display:grid;grid-template-columns:minmax(0,3fr) minmax(36px,1fr);background:var(--preview-paper);border:1px solid var(--preview-line);font-size:.625rem}
.preview-task-grid>span{min-width:0;display:grid;align-items:center;min-height:16px;padding:2px 5px}
.preview-task-grid>span:nth-child(even){border-inline-start:1px solid var(--preview-line)}
.preview-task-grid>span:nth-child(n+3){border-top:1px solid var(--preview-line)}
.preview-rule{display:block;width:72%;height:4px;border-radius:2px;background:var(--preview-line)}
.preview-progress{display:block;height:4px;background:var(--preview-selected);border-radius:2px}
.preview-progress::after{content:"";display:block;width:53%;height:100%;border-radius:inherit;background:var(--preview-primary)}
.preview-task-grid>span:nth-child(6) .preview-progress::after{width:32%}
.preview-task-grid>span:nth-child(8) .preview-progress::after{width:72%}
.preview-orbit{position:absolute;inset:0;width:100%;height:100%;z-index:-1;stroke:var(--preview-primary);stroke-opacity:.33;stroke-width:1.25}
.preview-orbit circle{fill:var(--preview-accent);stroke:none}
.preview-dual{position:absolute;inset:auto 2px 0 2px;display:flex;justify-content:center;align-items:end;height:28px;opacity:.7;pointer-events:none}
.preview-dual img{height:28px;width:min(24px,55%);object-fit:contain;object-position:center bottom}
.preview-dual img+img{margin-inline-start:-4px}
.appearance-status{margin:0;padding:0 16px}
.appearance-pet{padding:14px 16px;background:var(--paper);border:1px solid var(--line);border-radius:12px;min-width:0}
.appearance-pet h2{margin:0 0 8px;font-size:1.125rem}
.appearance-pet-row{display:flex;justify-content:space-between;align-items:center;gap:12px;font-weight:600}
.appearance-pet p{margin:6px 0 0;color:var(--muted);font-size:.85rem}
.appearance-pet [role=switch]{appearance:none;flex:none;position:relative;width:38px;height:22px;min-height:22px;margin:0;border:1px solid var(--line-strong);border-radius:999px;background:var(--canvas)}
.appearance-pet [role=switch]::before{content:"";position:absolute;inset:3px auto 3px 3px;aspect-ratio:1;border-radius:50%;background:var(--muted)}
@media(forced-colors:active){.appearance-pet [role=switch]{appearance:auto}}
.pc-appearance:not(.featured) .appearance-options{padding:16px 18px}
.pc-appearance:not(.featured) .appearance-options legend{margin-bottom:14px}
.pc-appearance:not(.featured) .appearance-choice{min-height:68px;padding:10px}
.pc-appearance:not(.featured) .appearance-choice-label{padding:0}
.pc-appearance:not(.featured) .appearance-status{grid-column:1/-1;padding:10px 18px;border-top:1px solid var(--line)}
@media(max-width:560px){.appearance-choices{grid-template-columns:minmax(0,1fr)}}
</style>
