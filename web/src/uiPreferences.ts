import { reactive } from 'vue';
export type UiTheme = 'simple' | 'stars';
export interface UiPreference { theme: UiTheme; showIp: boolean; chosen: boolean }
export const defaultUiPreference = (): UiPreference => ({ theme: 'simple', showIp: false, chosen: false });
export const uiPreferenceKey = (scope: string, owner: string) => `plan-platform:ui:v1:${encodeURIComponent(scope)}:${encodeURIComponent(owner)}`;
export function readUiPreference(storage: Pick<Storage, 'getItem'>, scope: string, owner: string): UiPreference {
  try {
    const value = JSON.parse(storage.getItem(uiPreferenceKey(scope, owner)) ?? 'null');
    if (value?.version !== 1 || !['simple', 'stars'].includes(value.theme) || typeof value.showIp !== 'boolean' || value.chosen !== true) return defaultUiPreference();
    return { theme: value.theme, showIp: value.showIp, chosen: true };
  } catch { return defaultUiPreference(); }
}
export const uiPreferences = reactive(defaultUiPreference());
let context: { scope: string; owner: string } | null = null;
export const uiPreferenceStatus = reactive({ persistent: true });
export function applyUiPreference(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.uiTheme = uiPreferences.theme;
  document.documentElement.dataset.uiIp = uiPreferences.showIp ? 'on' : 'off';
}
export function bindUiPreference(scope: string, owner: string | null): void {
  context = owner ? { scope, owner } : null;
  uiPreferenceStatus.persistent = true;
  let value = defaultUiPreference();
  if (owner) { try { value = readUiPreference(localStorage, scope, owner); } catch { /* Display fallback only. */ } }
  Object.assign(uiPreferences, value);
  applyUiPreference();
}
export function changeUiPreference(patch: Partial<Pick<UiPreference, 'theme' | 'showIp'>>): void {
  if (patch.theme !== undefined && !['simple', 'stars'].includes(patch.theme)) return;
  if (patch.showIp !== undefined && typeof patch.showIp !== 'boolean') return;
  Object.assign(uiPreferences, patch, { chosen: true });
  applyUiPreference();
  if (!context) return;
  try { localStorage.setItem(uiPreferenceKey(context.scope, context.owner), JSON.stringify({ version: 1, ...uiPreferences })); uiPreferenceStatus.persistent = true; }
  catch { uiPreferenceStatus.persistent = false; }
}
