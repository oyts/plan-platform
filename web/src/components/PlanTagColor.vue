<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { normalizeHex, hexToRgb, rgbToHex } from '@/colors';
const p=defineProps<{slots:readonly {color:string}[];disabled?:boolean}>();
const color=defineModel<string>({required:true});
const emit=defineEmits<{validity:[valid:boolean]}>();
const uid=useId(),hex=ref(''),rgb=ref<(string|number)[]>([]),mode=ref<'HEX'|'RGB'>('HEX');
const valid=computed(()=>!!(mode.value==='HEX'?normalizeHex(hex.value):rgbToHex(rgb.value)));
watch(valid,v=>emit('validity',v),{immediate:true});
watch(color,value=>{hex.value=value;rgb.value=hexToRgb(value)??['','',''];mode.value='HEX';},{immediate:true});
function apply(value:string){color.value=value;hex.value=value;rgb.value=hexToRgb(value)!;mode.value='HEX';}
function setHex(value:string){mode.value='HEX';hex.value=value;const next=normalizeHex(value);if(next){rgb.value=hexToRgb(next)!;color.value=next;}}
function setRgb(index:number,value:string){mode.value='RGB';rgb.value[index]=value;const next=rgbToHex(rgb.value);if(next){hex.value=next;color.value=next;}}
</script>
<template>
  <fieldset class="tag-colors" :disabled="p.disabled" :aria-describedby="!valid?`${uid}-error`:undefined">
    <legend>标签颜色</legend>
    <div class="tag-color-top"><label>自定义<input type="color" :value="normalizeHex(color)??'#002FA7'" aria-label="自定义标签颜色" @input="apply(($event.target as HTMLInputElement).value.toUpperCase())"/></label><label>HEX<input :value="hex" maxlength="7" :aria-invalid="!valid&&mode==='HEX'" placeholder="#002FA7" @input="setHex(($event.target as HTMLInputElement).value)"/></label></div>
    <div class="tag-rgb"><label v-for="(channel,index) in ['R','G','B']" :key="channel">{{ channel }}<input :value="rgb[index]" inputmode="numeric" maxlength="3" :aria-invalid="!valid&&mode==='RGB'" @input="setRgb(index,($event.target as HTMLInputElement).value)"/></label></div>
    <div class="tag-slots" role="group" aria-label="五个常用颜色"><button v-for="slot in p.slots" :key="slot.color" type="button" :aria-label="`使用 ${slot.color}`" :aria-pressed="normalizeHex(color)===slot.color" :style="{'--swatch':slot.color}" @click="apply(slot.color)"/></div>
    <p v-if="!valid" :id="`${uid}-error`" class="error-text" role="alert">{{ mode==='HEX'?'输入 3 或 6 位十六进制颜色。':'R、G、B 均须为 0–255 的整数。' }}</p>
  </fieldset>
</template>
<style scoped>
.tag-colors{display:grid;gap:10px;min-width:0;margin:0;padding:10px;border:1px solid var(--line);border-radius:7px}.tag-colors legend{font-size:.92rem;font-weight:700;padding:0 5px}.tag-colors label{margin:0}.tag-colors input{width:100%;min-width:0}.tag-color-top,.tag-rgb{display:grid;gap:9px}.tag-color-top{grid-template-columns:76px minmax(0,1fr)}.tag-color-top input[type=color]{min-height:42px;padding:4px}.tag-rgb{grid-template-columns:repeat(3,minmax(0,1fr))}.tag-slots{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}.tag-slots button{height:34px;padding:0;min-width:0;border:1px solid var(--line-strong);border-radius:5px;background:var(--swatch);cursor:pointer}.tag-slots button[aria-pressed=true]{box-shadow:inset 0 0 0 2px white,inset 0 0 0 4px #002fa7}.tag-slots button:focus-visible{outline:2px solid #002fa7;outline-offset:2px}.tag-colors p{margin:0}
</style>
