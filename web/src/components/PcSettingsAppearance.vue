<script setup lang="ts">
import {useId} from 'vue';
import {changeUiPreference,uiPreferences,uiPreferenceStatus} from '@/uiPreferences';

const themeGroup=useId();
const themes=[
  {value:'simple',label:'简约',description:'白底与细分隔线，专注内容。'},
  {value:'stars',label:'星下同路',description:'珊瑚与星紫的暖色界面。'},
] as const;
</script>

<template>
  <div class="pc-appearance">
    <fieldset class="appearance-options">
      <legend>界面主题</legend>
      <div class="appearance-choices">
        <label v-for="theme in themes" :key="theme.value">
          <input :name="themeGroup" type="radio" :value="theme.value" :checked="uiPreferences.theme===theme.value" @change="changeUiPreference({theme:theme.value})"/>
          <span><strong>{{theme.label}}</strong><small>{{theme.description}}</small></span>
        </label>
      </div>
    </fieldset>
    <section class="appearance-ip" aria-labelledby="pc-settings-ip">
      <h2 id="pc-settings-ip">双灵展示</h2>
      <p>独立于主题，只影响当前设备的视觉展示。</p>
      <label><input type="checkbox" :checked="uiPreferences.showIp" @change="changeUiPreference({showIp:($event.target as HTMLInputElement).checked})"/>显示双灵视觉元素</label>
    </section>
    <p v-if="!uiPreferenceStatus.persistent" class="appearance-status" role="status">本机无法保存偏好，重开后可能恢复原设置。</p>
  </div>
</template>

<style scoped>
.pc-appearance{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);background:var(--paper);border:1px solid var(--line);border-radius:12px;overflow-wrap:anywhere}
.appearance-options{border:0;min-width:0;margin:0;padding:12px 18px 18px}
.appearance-options legend,.appearance-ip h2{padding:0;font-size:1.125rem;font-weight:700;color:var(--ink)}
.appearance-options legend{float:left;width:100%;margin:4px 0 14px}
.appearance-choices{clear:both;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.appearance-choices label,.appearance-ip label{display:flex;align-items:center;gap:8px;min-width:0;cursor:pointer}
.appearance-choices label{align-items:start;min-height:68px;padding:10px;border:1px solid var(--line);border-radius:7px}
.appearance-choices label:has(input:checked){border-color:var(--blue);background:var(--blue-soft);color:var(--blue)}
.appearance-choices input,.appearance-ip input{width:18px;height:18px;min-height:18px;flex:none;margin:2px 0 0;accent-color:var(--blue)}
.appearance-choices span{display:grid;gap:3px}
.appearance-choices small,.appearance-ip p,.appearance-status{color:var(--muted);line-height:1.5}
.appearance-ip{padding:16px 18px;border-inline-start:1px solid var(--line)}
.appearance-ip h2{margin:0}.appearance-ip p{margin:8px 0;font-size:.875rem}
.appearance-ip label{min-height:36px}
.appearance-status{grid-column:1/-1;margin:0;padding:10px 18px;border-top:1px solid var(--line)}
@media(max-width:850px){
 .pc-appearance{grid-template-columns:minmax(0,1fr)}
 .appearance-ip{border-inline-start:0;border-top:1px solid var(--line)}
}
@media(max-width:490px){.appearance-choices{grid-template-columns:minmax(0,1fr)}}
</style>
