<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { normalizeHex, hexToRgb, rgbToHex } from '@/colors';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
import { useMobileColorControls } from '@/useMobileColorControls';
import InlineColorPicker from './InlineColorPicker.vue';
const p=withDefaults(defineProps<{slots:readonly {color:string}[];disabled?:boolean;label?:string}>(),{label:'标签颜色'});
const color=defineModel<string>({required:true});
const starLayout=useStarboundFields();
const mobile=useMobileColorControls(), editingCustom=ref(false);
const emit=defineEmits<{validity:[valid:boolean]}>();
const uid=useId(),hex=ref(''),rgb=ref<(string|number)[]>([]),mode=ref<'HEX'|'RGB'>('HEX');
const basic=['#002FA7','#245C9C','#006C67','#3A6E3C','#647228','#8F6817','#9D4D27','#AB414D','#864B80','#56488E','#565E6E','#282F3B'];
const valid=computed(()=>!!(mode.value==='HEX'?normalizeHex(hex.value):rgbToHex(rgb.value)));
watch([valid,editingCustom],([validColor,editing])=>emit('validity',validColor&&!editing),{immediate:true});
watch(mobile,active=>{if(!active)editingCustom.value=false;});
watch(color,value=>{hex.value=value;rgb.value=hexToRgb(value)??['','',''];mode.value='HEX';},{immediate:true});
function apply(value:string){color.value=value;hex.value=value;rgb.value=hexToRgb(value)!;mode.value='HEX';}
function setHex(value:string){mode.value='HEX';hex.value=value;const next=normalizeHex(value);if(next){rgb.value=hexToRgb(next)!;color.value=next;}}
function setRgb(index:number,value:string){mode.value='RGB';rgb.value[index]=value;const next=rgbToHex(rgb.value);if(next){hex.value=next;color.value=next;}}
</script>
<template>
  <fieldset class="tag-colors" :class="{ 'tag-colors--star':starLayout,'tag-colors--mobile':mobile }" :disabled="p.disabled" :aria-describedby="!valid&&!mobile?`${uid}-error`:undefined">
    <legend>{{p.label}}</legend>
    <InlineColorPicker v-if="mobile" :model-value="color" :label="p.label" :disabled="p.disabled" @update:model-value="apply" @open-change="editingCustom=$event"/>
    <template v-else>
      <div class="tag-color-top"><label>自定义<input type="color" :value="normalizeHex(color)??'#002FA7'" :aria-label="`自定义${p.label}`" @input="apply(($event.target as HTMLInputElement).value.toUpperCase())"/></label><label>HEX<input :value="hex" maxlength="7" :aria-invalid="!valid&&mode==='HEX'" placeholder="#002FA7" @input="setHex(($event.target as HTMLInputElement).value)"/></label></div>
      <div class="tag-rgb"><label v-for="(channel,index) in ['R','G','B']" :key="channel">{{ channel }}<input :value="rgb[index]" inputmode="numeric" maxlength="3" :aria-invalid="!valid&&mode==='RGB'" @input="setRgb(index,($event.target as HTMLInputElement).value)"/></label></div>
    </template>
    <div v-if="!editingCustom" class="tag-swatches" role="group" :aria-labelledby="`${uid}-basic`">
      <strong :id="`${uid}-basic`">基础颜色</strong>
      <div class="tag-slots"><button v-for="swatch in basic" :key="swatch" type="button" :aria-label="`使用 ${swatch}`" :title="swatch" :aria-pressed="normalizeHex(color)===swatch" :style="{'--swatch':swatch}" @click="apply(swatch)"/></div>
    </div>
    <div v-if="!editingCustom" class="tag-swatches" role="group" :aria-labelledby="`${uid}-saved`">
      <strong :id="`${uid}-saved`">五个常用颜色</strong>
      <div class="tag-slots"><button v-for="slot in p.slots" :key="slot.color" type="button" :aria-label="`使用 ${slot.color}`" :title="slot.color" :aria-pressed="normalizeHex(color)===slot.color" :style="{'--swatch':slot.color}" @click="apply(slot.color)"/></div>
    </div>
    <p v-if="!valid&&!mobile" :id="`${uid}-error`" class="error-text" role="alert">{{ mode==='HEX'?'输入 3 或 6 位十六进制颜色。':'R、G、B 均须为 0–255 的整数。' }}</p>
  </fieldset>
</template>
<style scoped>
.tag-colors{display:grid;gap:10px;min-width:0;margin:0;padding:10px;border:1px solid var(--line);border-radius:7px}.tag-colors legend{font-size:.92rem;font-weight:700;padding:0 5px}.tag-colors label{margin:0}.tag-colors input{width:100%;min-width:0}.tag-color-top,.tag-rgb{display:grid;gap:9px}.tag-color-top{grid-template-columns:76px minmax(0,1fr)}.tag-color-top input[type=color]{min-height:42px;padding:4px}.tag-rgb{grid-template-columns:repeat(3,minmax(0,1fr))}.tag-slots{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}.tag-slots button{height:34px;padding:0;min-width:0;border:1px solid var(--line-strong);border-radius:5px;background:var(--swatch);cursor:pointer}.tag-slots button[aria-pressed=true]{box-shadow:inset 0 0 0 2px white,inset 0 0 0 4px #002fa7}.tag-slots button:focus-visible{outline:2px solid #002fa7;outline-offset:2px}.tag-colors p{margin:0}
</style>
<style scoped>
.tag-swatches{display:grid;gap:6px}.tag-swatches strong{font-size:.78rem;color:var(--muted)}
.tag-slots{grid-template-columns:repeat(auto-fill,28px);gap:7px}
.tag-slots button{width:28px;height:28px;min-height:28px}.tag-slots button[aria-pressed=true]{outline:1px solid var(--blue);outline-offset:2px}

.tag-colors--star{--tag-control-line:#bcaacf;border-color:#cbb9dc;border-radius:10px}
.tag-colors--star legend{color:#39234e}
fieldset.tag-colors.tag-colors--star :is(.tag-color-top,.tag-rgb) label input:not([type=color]){border-color:var(--tag-control-line);color:#251d38;background:#fff}
.tag-colors--star input[type=color]{border:1px solid var(--tag-control-line);border-radius:8px;background:#fff}
fieldset.tag-colors.tag-colors--star :is(.tag-color-top,.tag-rgb) label input[aria-invalid=true]{border-color:#a62c43;box-shadow:inset 0 0 0 1px #a62c43}
.tag-colors--star .tag-slots button{position:relative;border-color:var(--tag-control-line);border-radius:6px}
.tag-colors--star .tag-slots button[aria-pressed=true]{outline:none;box-shadow:none}
.tag-colors--star .tag-slots button[aria-pressed=true]::before,.tag-colors--star .tag-slots button[aria-pressed=true]::after{content:"";position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);pointer-events:none}
.tag-colors--star .tag-slots button[aria-pressed=true]::before{width:16px;height:16px;border:1px solid #37244e;border-radius:50%;background:#fff}
.tag-colors--star .tag-slots button[aria-pressed=true]::after{width:13px;height:13px;background:#37244e;mask:url('../ui-foundation/icons/check.svg') center/contain no-repeat}
.tag-colors--star .tag-slots button:focus-visible,.tag-colors--star input:focus-visible{outline:2px solid #2557bd;outline-offset:1px}
.tag-colors--mobile .tag-slots{grid-template-columns:repeat(auto-fill,44px);gap:6px}
.tag-colors--mobile .tag-slots button{width:44px;height:44px;min-height:44px}
</style>
