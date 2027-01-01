import { computed, shallowRef } from 'vue';
import { api, watchAndroidAiResult } from '@/api/client';
import type { AiSession } from '@/aiPlanning';
import { isAndroid, isDesktop, isNativeClient, nativeInvoke } from '@/desktop';

type Turn = AiSession['turns'][number];
type Terminal = 'SUCCEEDED' | 'FAILED' | 'UNKNOWN' | 'CANCELLED';
type Activity = { sessionId: string; turnId: string; state: 'pending' | Terminal; unread: boolean; updatedAt: number; automation?: boolean };
const state = shallowRef<Activity[]>([]);
const maxAge = 30 * 24 * 60 * 60_000;
const prefix = 'plan-cabin:ai-activity:';
let scope: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let inFlight = false;
let activeSession: () => unknown = () => null;
let available = () => true;

function terminal(value: string): Terminal | null {
  if (value === 'SUCCEEDED' || value === 'FAILED' || value === 'UNKNOWN' || value === 'CANCELLED') return value;
  return null;
}
function valid(value: unknown): value is Activity {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<Activity>;
  return typeof row.sessionId === 'string' && typeof row.turnId === 'string'
    && (row.state === 'pending' || !!terminal(row.state ?? ''))
    && typeof row.unread === 'boolean' && typeof row.updatedAt === 'number' && Date.now() - row.updatedAt < maxAge;
}
function read(): Activity[] | null {
  if (!scope) return [];
  try {
    const items: unknown = JSON.parse(localStorage.getItem(scope) ?? '[]');
    return Array.isArray(items) ? items.filter(valid) : [];
  } catch { return null; }
}
function syncStorage() {
  state.value = read() ?? state.value;
}
function persist(next: Activity[]) {
  state.value = next.slice(-100);
  if (!scope) return;
  try { localStorage.setItem(scope, JSON.stringify(state.value)); } catch { /* Session-only fallback */ }
}
function onStorage(e: StorageEvent) {
  if (e.key === scope) { syncStorage(); schedule(); }
}
export const aiUnread = computed(() => state.value.filter(row => row.unread));
export const latestAiUnread = computed(() => aiUnread.value.at(-1));
export function bindAiActivity(server: string, owner: string | null, onAiSession: () => unknown, canPoll: () => boolean) {
  activeSession = onAiSession;
  available = canPoll;
  const key = owner ? prefix + JSON.stringify([server, owner]) : null;
  if (scope === key) return;
  if (scope && isAndroid()) void nativeInvoke('ai_result_stop').catch(() => undefined);
  scope = key;
  state.value = read() ?? [];
  schedule(0);
}
export function startAiActivity() {
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('storage', onStorage);
  schedule(0);
}
export function stopAiActivity() {
  document.removeEventListener('visibilitychange', wake);
  window.removeEventListener('online', wake);
  window.removeEventListener('storage', onStorage);
  clearTimeout(timer);
}
export function wake() { schedule(0); }
export function resumeAndroidAiActivity() {
  wake();
  window.dispatchEvent(new Event('plan-cabin:ai-resume'));
}
export function watchAiTurn(sessionId: string, turnId: string) {
  if (!scope || !sessionId || !turnId) return;
  syncStorage();
  if (!state.value.some(item => item.turnId === turnId && item.sessionId === sessionId)) {
    persist([...state.value, { sessionId, turnId, state: 'pending', unread: false, updatedAt: Date.now() }]);
  }
  if (notificationEnabled()) watchAndroidAiResult(sessionId, turnId);
  schedule();
}
export function watchAiAutomation(sessionId: string, version: number) {
  if (!scope) return;
  syncStorage();
  if (state.value.some(item => item.automation && item.sessionId === sessionId && item.state === 'pending')) return;
  persist([...state.value, { sessionId, turnId: 'automation-' + version, automation: true, state: 'pending', unread: false, updatedAt: Date.now() }]);
  if (notificationEnabled()) watchAndroidAiResult(sessionId, 'automation-' + version);
  schedule();
}
export function observeAiTurns(sessionId: string, turns: Turn[], longPlan?: AiSession['longPlan']) {
  if (!scope) return;
  syncStorage();
  const previous = state.value;
  const changed: Activity[] = [];
  const next = previous.map(item => {
    if (item.sessionId !== sessionId || item.state !== 'pending') return item;
    if (item.automation && (!longPlan || longPlan.autoState === 'RUNNING' || turns.some(turn => turn.state === 'QUEUED' || turn.state === 'RUNNING'))) return item;
    const turn = item.automation ? turns.at(-1) : turns.find(entry => entry.id === item.turnId);
    const result = item.automation && !longPlan?.complete ? terminal(turn?.state ?? '') ?? 'CANCELLED' : terminal(turn?.state ?? '');
    if (!result) return item;
    const completed = { ...item, turnId: turn?.id ?? item.turnId, state: result, unread: true, updatedAt: Date.now() };
    changed.push(completed);
    return completed;
  });
  if (!changed.length) return;
  persist(next);
  if (isDesktop() || document.visibilityState === 'hidden') {
    for (const item of changed) void notify(item);
  }
}
export function markAiRead(sessionId: string, turnId: string) {
  if (!scope) return;
  syncStorage();
  if (!state.value.some(item => item.sessionId === sessionId && item.turnId === turnId && item.unread)) return;
  persist(state.value.map(item => item.sessionId === sessionId && item.turnId === turnId ? { ...item, unread: false } : item));
  if (isNativeClient()) void nativeInvoke('ai_result_clear',{turnId}).catch(()=>undefined);
  else if ('Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.getRegistration().then(async registration => {
      const notifications = await registration?.getNotifications({ tag: 'plan-cabin-ai-' + turnId });
      notifications?.forEach(notification => notification.close());
    }).catch(() => undefined);
  }
}
export function forgetAiSession(sessionId: string) {
  syncStorage();
  persist(state.value.filter(item => item.sessionId !== sessionId));
}
function schedule(delay = 3500) {
  clearTimeout(timer);
  if (scope && state.value.some(item => item.state === 'pending')) timer = setTimeout(() => void poll(), delay);
}
async function poll() {
  if (inFlight || !scope || !available()) { schedule(); return; }
  const originalScope = scope;
  inFlight = true;
  try {
    syncStorage();
    const current = document.visibilityState === 'visible' && (!isDesktop() || document.hasFocus()) ? activeSession() : null;
    const ids = [...new Set(state.value.filter(item => item.state === 'pending' && item.sessionId !== current).map(item => item.sessionId))];
    for (const id of ids) {
      if (originalScope !== scope) return;
      try {
        const { data } = await api.get<AiSession>(`/ai/sessions/${encodeURIComponent(id)}`, { timeout: 8000 });
        if (originalScope === scope && data.id === id && Array.isArray(data.turns)) observeAiTurns(id, data.turns, data.longPlan);
      } catch (reason) {
        if (originalScope === scope && (reason as { response?: { status?: number } }).response?.status === 404) forgetAiSession(id);
      }
    }
  } finally { inFlight = false; schedule(); }
}
export function aiActivityText(activity: Activity) {
  if (activity.state === 'SUCCEEDED') return 'AI 规划有新回复';
  if (activity.state === 'UNKNOWN') return 'AI 规划结果待核实';
  if (activity.state === 'CANCELLED') return 'AI 规划已停止';
  return 'AI 规划需要处理';
}
export function aiNotificationState(): NotificationPermission | 'unsupported' {
  const supported = isNativeClient() || 'Notification' in window;
  if (!supported) return 'unsupported';
  if (notificationEnabled()) return 'granted';
  return !isNativeClient() && Notification.permission === 'denied' ? 'denied' : 'default';
}
function notificationEnabled() {
  if(!scope) return false;
  try { return localStorage.getItem(scope + ':notifications') === 'enabled'; } catch { return false; }
}
export function disableAiNotifications() {
  if(scope) try { localStorage.removeItem(scope + ':notifications'); } catch { /* Storage may be disabled */ }
  if (isAndroid()) void nativeInvoke('ai_result_stop').catch(() => undefined);
  return aiNotificationState();
}
export async function requestAiNotifications() {
  if (aiNotificationState() !== 'default') return aiNotificationState();
  const owner=scope;
  try {
    let permission:NotificationPermission;
    if (isNativeClient()) {
      const status=await nativeInvoke<{permission?:boolean}>(isAndroid() ? 'reminder_permission' : 'reminder_status');
      permission=status?.permission===true ? 'granted' : 'denied';
    } else {
      permission=Notification.permission==='granted' ? 'granted' : await Notification.requestPermission();
    }
    if (permission==='granted' && owner && owner===scope) {
      localStorage.setItem(owner + ':notifications','enabled');
      for (const item of state.value.filter(item => item.state === 'pending').slice(-1)) watchAndroidAiResult(item.sessionId, item.turnId);
    }
    return permission;
  } catch { return 'unsupported'; }
}
async function notify(activity: Activity) {
  if (!notificationEnabled() || isAndroid()) return;
  const owner = scope;
  const tag = 'plan-cabin-ai-' + activity.turnId;
  const title = aiActivityText(activity);
  try {
    if (isNativeClient()) {
      // Windows decides from the actual window state, which WebView2 can report as visible while minimized.
      if (owner !== scope || !state.value.some(item => item.sessionId === activity.sessionId && item.turnId === activity.turnId && item.unread)) return;
      await nativeInvoke('ai_result_notification',{turnId:activity.turnId,state:activity.state});
      return;
    }
    if (Notification.permission !== 'granted') return;
    const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (owner !== scope || !state.value.some(item => item.turnId === activity.turnId && item.unread)) return;
    if (registration?.active) await registration.showNotification(title, { tag, body: '打开计划舱查看。' });
    else new Notification(title, { tag, body: '打开计划舱查看。' });
  } catch { /* The unread indicator is available without system notifications. */ }
}
