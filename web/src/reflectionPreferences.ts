import { api } from '@/api/client';
import { requiresConnection } from '@/connectionState';
import { clockMinute, displayClockTime } from '@/clockTime';
import type { ReflectionPreferences } from '@/reflection';

export const guidePreferenceFields = ['completionGuide', 'trendEnabled'] as const;
export const reminderPreferenceFields = ['dailyEnabled', 'dailyTime', 'weeklyEnabled', 'weekDay', 'weeklyTime'] as const;
export const reflectionTime = clockMinute;
export const reflectionWeekdays = ['一','二','三','四','五','六','日'].map((day,index)=>({value:String(index+1),label:'星期'+day}));
export function minuteReflectionPreferences(prefs: ReflectionPreferences): ReflectionPreferences {
  return { ...prefs, dailyTime: displayClockTime(prefs.dailyTime), weeklyTime: displayClockTime(prefs.weeklyTime) };
}
export const readReflectionPreferences = async () => minuteReflectionPreferences((await api.get<ReflectionPreferences>('/reflection/preferences')).data);

// The existing endpoint replaces the entire document and checks its version.
// Overlay only this form's edits onto a fresh document; the server still arbitrates races after the read.
export async function saveReflectionPreferenceFields(
  baseline: ReflectionPreferences, edited: ReflectionPreferences,
  fields: readonly Exclude<keyof ReflectionPreferences,'version'>[], isCurrent: () => boolean,
) {
  const latest = await readReflectionPreferences();
  if (!isCurrent() || requiresConnection()) throw new Error('连接或账号已变化，请重新读取后再保存。');
  const changes = fields.filter(key => edited[key] !== baseline[key]);
  if (changes.some(key => latest[key] !== baseline[key] && latest[key] !== edited[key])) {
    throw new Error('已修改的设置在其他设备上有更新。当前输入仍保留，请核对后再保存。');
  }
  if (!changes.length) return latest;
  const patch = Object.fromEntries(changes.map(key => [key, edited[key]]));
  return minuteReflectionPreferences((await api.put<ReflectionPreferences>('/reflection/preferences', { ...latest, ...patch })).data);
}
