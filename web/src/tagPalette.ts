import { commonColors, normalizeHex } from './colors';

interface ColorSlot { color: string; edited: boolean; used: number }
const defaults = commonColors.slice(0, 5);
export const defaultTagPalette = (): ColorSlot[] => defaults.map(color=>({color,edited:false,used:0}));
export const tagPaletteKey = (scope: string, user: string) => `plan-platform:tag-palette:v1:${encodeURIComponent(scope)}:${encodeURIComponent(user)}`;

export function readTagPalette(storage: Pick<Storage,'getItem'>,scope:string,user:string):ColorSlot[] {
  try {
    const items: unknown = JSON.parse(storage.getItem(tagPaletteKey(scope,user)) ?? 'null');
    if (!Array.isArray(items) || items.length!==defaults.length) return defaultTagPalette();
    const valid=items.every((item,i)=>item && typeof item.color==='string' && normalizeHex(item.color)===item.color
      && typeof item.edited==='boolean' && (item.edited || item.color===defaults[i]) && Number.isSafeInteger(item.used) && item.used>=0 && item.used<1e12);
    if (!valid || new Set(items.map(item=>item.color)).size!==defaults.length) return defaultTagPalette();
    return items;
  } catch { return defaultTagPalette(); }
}

export function saveTagPalette(storage: Pick<Storage,'getItem'|'setItem'>,scope:string,user:string,value:string) {
  const slots=readTagPalette(storage,scope,user),color=normalizeHex(value);
  if (!color) return slots;
  const existing=slots.findIndex(slot=>slot.color===color);
  const preset=slots.findIndex(slot=>!slot.edited);
  const oldest=slots.reduce((least,slot,i)=>slot.used<slots[least].used?i:least,0);
  const index=existing>=0?existing:preset>=0?preset:oldest;
  slots[index]={color,edited:existing<0||slots[index].edited,used:Math.max(...slots.map(slot=>slot.used))+1};
  try { storage.setItem(tagPaletteKey(scope,user),JSON.stringify(slots)); } catch { /* The saved tag does not depend on this optional local preference. */ }
  return slots;
}
