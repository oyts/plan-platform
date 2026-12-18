import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import type { OfflineOperationStatus } from '../src/offlineQueue';

const server = 'http://127.0.0.1:43217'; // Synthetic identity only; no real API listens here.
const person = { id: 'synthetic-sync-owner', email: 'pc-sync@example.test', displayName: '同步合成验收', role: 'USER', emailVerified: true };
const queueScope = `${server}|${person.id}`;
const date = '2026-11-26';
const guideName = '查看离线范围与预加载';
const emptyCopy = '这台设备没有待同步的改动。';
type NativeRequest = { path: string; method: string };

async function initialize(page: Page, { native = true, theme = 'simple' } = {}) {
  const requests: NativeRequest[] = [];
  let failNext = true;
  let failCloud=false;
  const reply = (data: unknown, status = 200) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  function answer(req: NativeRequest) {
    if (req.path === '/api/auth/refresh') return reply({ accessToken: 'synthetic-sync-session', expiresInSeconds: 3600, user: person });
    if (req.path === '/api/auth/me') return reply(person);
    if (req.path === '/api/dashboard/today') return reply({ date, tasks: [], total: 0, completed: 0, actualSeconds: 0, plannedMinutes: 0 });
    if (req.path === '/api/auth/config') return reply({ apiVersion: 1, registrationEnabled: false, invitationEnabled: true, todoEnabled: true });
    if (req.path === '/api/sync/record') return failCloud?reply({message:'合成云端暂不可读'},503):reply({ kind: 'TODO', id: 'item-conflict', version: 3, fields: { title: '云端合成标题' } });
    if (req.path === '/api/reflection/guides/claim') return reply([]); // Unrelated app-shell request, not a queue write.
    if (req.method !== 'GET') requests.push(req);
    if (req.method === 'PUT' && req.path === '/api/todos/item-failed' && failNext) {
      failNext = false;
      return reply({ message: '合成请求暂不可用' }, 503);
    }
    return reply([]);
  }
  if (native) await page.exposeBinding('pcSyncApi', (_, req: NativeRequest) => answer(req));
  await page.route('**/api/**', async route => {
    if (new URL(route.request().url()).origin !== new URL(page.url()).origin) { await route.abort(); return; }
    const req = route.request();
    await route.fulfill(answer({ path: new URL(req.url()).pathname, method: req.method() }));
  });
  await page.addInitScript(({ native, theme, id, server }) => {
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(native ? server : 'web:/api')}:${id}`,
      JSON.stringify({ version: 1, theme, showIp: false, chosen: true }));
    if (!native) return;
    const w = window as typeof window & { isTauri: boolean; __TAURI_INTERNALS__: unknown; pcSyncApi: (req: NativeRequest) => Promise<unknown> };
    w.isTauri = true;
    w.__TAURI_INTERNALS__ = { invoke: async (command: string, args: { request: NativeRequest }) => {
      if (command === 'desktop_info') return { version: '0.1.30', serverUrl: server, updatesEnabled: false };
      if (command === 'desktop_request') return w.pcSyncApi(args.request);
      if (command === 'reminder_status') return { enabled: false };
      return null;
    } };
  }, { native, theme, id: person.id, server });
  await page.goto(native ? '/#/' : '/');
  await expect(page.getByRole('heading', { name: '今日控制台' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-ui-theme', theme);
  return {
    requests,
    failCloud(value:boolean){failCloud=value;},
    async openSync() {
      if (native) await page.evaluate(() => { location.hash = '/sync'; });
      else await page.goto('/sync');
      await expect(page.getByRole('heading', { name: '同步中心', exact: true })).toBeVisible();
    },
  };
}

async function seed(page: Page, statuses: OfflineOperationStatus[]) {
  await page.evaluate(async ({ statuses, owner, date }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('plan-platform-offline', 3);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('operations', { keyPath: 'id' }).createIndex('ownerId', 'ownerId');
        req.result.createObjectStore('metadata', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction('operations', 'readwrite');
      const store = tx.objectStore('operations');
      for (const [index, status] of statuses.entries()) {
        const item = `item-${status.toLowerCase()}`;
        store.put({ id: `fixture-${index}`, ownerId: owner, method: 'PUT', url: `/todos/${item}`, createdAt: date, updatedAt: date,
          status, sequence: index, attempts: status === 'PENDING' ? 0 : 1, data: { title: '本机合成标题', version: 1 } });
      }
      store.put({ id: 'different-owner', ownerId: `${owner}-other`, method: 'POST', url: '/todos', status: 'PENDING', createdAt: date });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  }, { statuses, owner: queueScope, date: `${date}T03:00:00Z` });
}

function counters(page: Page) { return page.locator('.pc-sync-totals dd'); }
function sync(page: Page) { return page.getByRole('button', { name: '同步等待项', exact: true }); }

test('Starbound sync surfaces keep full pages and conflict recovery usable by keyboard',async({page},info)=>{
 const fixture=await initialize(page,{theme:'stars'});
 await seed(page,['FAILED','PENDING','PENDING','PENDING','PENDING','PENDING','CONFLICT','PENDING']);
 await fixture.openSync();
 const root=page.locator('.pc-sync--star'),rows=root.locator('.sync-row');
 await expect(counters(page)).toHaveText(['7','1']);
 await expect(root.locator('.sync-ledger>.section-title')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(root.locator('.sync-row--failed .sync-status')).toHaveCSS('color','rgb(173, 40, 75)');
 await expect(rows).toHaveCount(6);
 await page.screenshot({path:info.outputPath('star-sync-wide.png')});
 await root.getByRole('button',{name:'下一页'}).press('Enter');
 await expect(rows).toHaveCount(2);
 await expect(root.locator('.sync-row--conflict .sync-status')).toHaveCSS('color','rgb(147, 55, 13)');
 await page.setViewportSize({width:410,height:780});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(410);
 const compare=root.getByRole('button',{name:'比较并重新提交'});
 await compare.focus();await page.keyboard.press('ArrowDown');
 await expect(compare).toHaveCSS('outline-color','rgb(37, 87, 189)');
 fixture.failCloud(true);await compare.press('Enter');
 const dialog=page.getByRole('dialog',{name:'比较并重新提交'});
 await expect(dialog.getByRole('alert')).toContainText('合成云端暂不可读');
 await expect(root.locator('.sync-row--comparing')).toHaveCount(1);
 fixture.failCloud(false);await dialog.getByRole('button',{name:'重新读取云端'}).press('Enter');
 await expect(dialog.locator('.pc-conflict--star .comparison-values section').first()).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(dialog.getByText('云端合成标题')).toBeVisible();
 const choice=dialog.getByRole('combobox',{name:/处理方式/}).first();
 await choice.press('End');await choice.press('Enter');
 await expect(dialog.getByLabel(/手动填写/).last()).toBeVisible();
 await expect(dialog.getByRole('button',{name:'确认生成新的本机操作'})).toBeDisabled();
 await page.screenshot({path:info.outputPath('star-sync-conflict-410.png')});
 await page.keyboard.press('Escape');
 await expect(dialog).toBeHidden();
 await expect(root.locator('.sync-row--comparing')).toHaveCount(0);
 await expect(counters(page)).toHaveText(['7','1']);
 expect(fixture.requests).toEqual([]);
});

test('Starbound sync surfaces do not apply to Windows simple or ordinary star Web',async({page,browser})=>{
 const simple=await initialize(page);await simple.openSync();
 await expect(page.locator('.pc-sync')).toBeVisible();
 await expect(page.locator('.pc-sync--star')).toHaveCount(0);
 const web=await browser.newPage({baseURL:new URL(page.url()).origin});
 try{
  const fixture=await initialize(web,{native:false,theme:'stars'});await fixture.openSync();
  await expect(web.locator('.pc-sync')).toBeVisible();
  await expect(web.locator('.pc-sync--star')).toHaveCount(0);
 }finally{await web.close();}
});

test('empty queue has a compact header, plain-language guidance and keyboard access to the offline page', async ({ page }, info) => {
  const fixture = await initialize(page);
  await fixture.openSync();
  await expect(counters(page)).toHaveText(['0', '0']);
  await expect(page.getByText(emptyCopy)).toBeVisible();
  await expect(sync(page)).toBeDisabled();
  const guide = page.getByRole('region', { name: '同步说明' });
  await expect(guide.getByRole('listitem')).toHaveCount(3);
  await expect(guide).not.toContainText('幂等');
  const link = guide.getByRole('link', { name: guideName });
  await expect(link).toHaveCSS('text-decoration-line', 'none');
  await expect(link).toHaveCSS('justify-content', 'center');
  const title = await page.getByRole('heading', { name: '同步中心' }).boundingBox();
  const groups = await page.locator('.pc-sync-totals > div').all();
  const first = (await groups[0].boundingBox())!, second = (await groups[1].boundingBox())!;
  expect(second.x - (first.x + first.width)).toBeGreaterThanOrEqual(8);
  expect(Math.abs(first.y + first.height / 2 - title!.y - title!.height / 2)).toBeLessThan(2);
  await page.screenshot({ path: info.outputPath('sync-empty-desktop.png') });
  const scan = await new AxeBuilder({ page }).include('.sync-page').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))).toEqual([]);
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/offline$/);
  await expect(page.getByRole('heading', { name: '离线范围与预加载', exact: true })).toBeVisible();
  expect(fixture.requests).toEqual([]);
});

test('waiting and retryable failure count once; retry, compare and discard retain queue order and meaning', async ({ page }, info) => {
  const fixture = await initialize(page);
  await seed(page, ['FAILED', 'CONFLICT', 'PENDING']);
  await fixture.openSync();
  const rows = page.locator('.sync-row');
  await expect(counters(page)).toHaveText(['2', '1']);
  await expect(rows.locator('.sync-status')).toHaveText(['同步失败', '需要处理', '等待同步']);
  const retry = page.getByRole('button', { name: '重试队首' });
  await expect(retry.nth(0)).toBeEnabled();
  await expect(retry).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('sync-mixed-desktop.png') });
  await retry.first().click();
  await expect(page.getByText('合成请求暂不可用').first()).toBeVisible();
  await expect(counters(page)).toHaveText(['2', '1']);
  await retry.first().click();
  await expect(counters(page)).toHaveText(['1', '1']);
  await expect(retry).toHaveCount(0);
  await sync(page).click();
  await expect(page.getByText(/请先处理队首冲突/)).toBeVisible();
  expect(fixture.requests.map(req => req.path)).toEqual(['/api/todos/item-failed', '/api/todos/item-failed']);
  fixture.failCloud(true);
  await page.getByRole('button', { name: '比较并重新提交' }).click();
  const dialog = page.getByRole('dialog', { name: '比较并重新提交' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toContainText('读取云端失败');
  fixture.failCloud(false);await dialog.getByRole('button',{name:'重新读取云端'}).click();
  await dialog.getByRole('combobox',{name:/处理方式/}).first().press('End');
  await dialog.getByRole('combobox',{name:/处理方式/}).first().press('Enter');
  await expect(dialog.getByLabel(/手动填写/).last()).toHaveCSS('resize','none');
  await expect(dialog.getByRole('button', { name: '确认生成新的本机操作' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(counters(page)).toHaveText(['1', '1']);
  page.once('dialog', d => d.dismiss());
  await rows.first().getByRole('button',{name:'比较并重新提交'}).click();
  await dialog.getByRole('button', { name: '放弃本地操作' }).click();
  await expect(counters(page)).toHaveText(['1', '1']);
  page.once('dialog', d => d.accept());
  await dialog.getByRole('button', { name: '放弃本地操作' }).click();
  await expect(counters(page)).toHaveText(['1', '0']);
  await expect(rows).toHaveCount(1);
  expect(fixture.requests).toHaveLength(2);
});

test('a delayed local read and an IndexedDB failure cannot be mistaken for an empty queue', async ({ page }) => {
  const fixture = await initialize(page);
  await seed(page, ['PENDING']);
  await page.evaluate(() => {
    const realOpen = indexedDB.open;
    let rejectRead: () => void;
    indexedDB.open = function (name, version) {
      if (name !== 'plan-platform-offline') return realOpen.call(this, name, version);
      indexedDB.open = realOpen;
      const failed = { error: new DOMException('Synthetic read failure', 'UnknownError'), onerror: null as (() => void) | null };
      rejectRead = () => failed.onerror?.();
      return failed as unknown as IDBOpenDBRequest;
    };
    Object.assign(window, { releaseSyncRead: () => rejectRead() });
  });
  await fixture.openSync();
  await expect(page.getByText('正在读取这台设备的改动…')).toBeVisible();
  await expect(counters(page)).toHaveText(['—', '—']);
  await expect(page.getByText(emptyCopy)).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { releaseSyncRead: () => void }).releaseSyncRead());
  await expect(page.getByRole('alert').filter({ hasText: '无法读取这台设备的改动。' })).toBeVisible();
  await expect(page.getByText(emptyCopy)).toHaveCount(0);
  await expect(sync(page)).toBeDisabled();
  await page.getByRole('button', { name: '重新读取' }).click();
  await expect(counters(page)).toHaveText(['1', '0']);
  await expect(page.locator('.sync-row')).toHaveCount(1);
  await expect(sync(page)).toBeEnabled();
  expect(fixture.requests).toEqual([]);
});

for(const width of [1280,410])test(`action spacing: sync paging preserves queue head and totals at ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:850});
 const f=await initialize(page);await seed(page,['FAILED','PENDING','PENDING','PENDING','PENDING','PENDING','CONFLICT']);await f.openSync();
 const pager=page.getByRole('group',{name:'同步操作分页'});
 await expect(counters(page)).toHaveText(['6','1']);await expect(page.locator('.sync-row')).toHaveCount(6);
 const geometry=await pager.evaluate(el=>{const buttons=[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect());return {before:Math.min(...buttons.map(b=>b.top))-el.previousElementSibling!.getBoundingClientRect().bottom,after:el.nextElementSibling!.getBoundingClientRect().top-Math.max(...buttons.map(b=>b.bottom))};});
 expect.soft(geometry.before).toBeGreaterThanOrEqual(10);expect.soft(geometry.after).toBeGreaterThanOrEqual(10);
 await info.attach('geometry',{body:JSON.stringify({width,...geometry}),contentType:'application/json'});
 const next=pager.getByRole('button',{name:'下一页'});await next.focus();await next.press('Enter');await expect(pager).toContainText('2 / 2');
 await expect(page.locator('.sync-row')).toHaveCount(1);
 await expect(page.locator('.sync-actions').getByRole('button')).toHaveText('比较并重新提交');
 await expect(page.getByRole('button',{name:'重试队首'})).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('sync-spacing.png'),fullPage:true});
 await sync(page).click();
 await expect.poll(()=>f.requests.map(req=>req.path)).toEqual(['/api/todos/item-failed']);
 await expect(counters(page)).toHaveText(['6','1']);
});

test('short and narrow Windows layouts stay readable offline and do not replay the queued edit', async ({ page, context }, info) => {
  const fixture = await initialize(page);
  await seed(page, ['PENDING']);
  await fixture.openSync();
  await expect(counters(page)).toHaveText(['1', '0']);
  await context.setOffline(true);
  await expect(page.locator('.sync-offline')).toBeVisible();
  await expect(sync(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: '重试队首' })).toBeDisabled();
  for (const [width, height] of [[880, 500], [410, 490]]) {
    await page.setViewportSize({ width, height });
    await page.locator('.pc-sync-head').evaluate(el => scrollBy(0, el.getBoundingClientRect().top - 112));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await expect(page.getByRole('link', { name: guideName })).toBeVisible();
    if (width === 880) {
      const mode = page.locator('.site-header .workspace-toggle > span');
      if (await mode.count()) await expect(mode).toHaveCSS('white-space', 'nowrap');
    }
    await page.screenshot({ path: info.outputPath(`sync-offline-${width}.png`) });
  }
  expect(fixture.requests).toEqual([]);
});

for (const variant of [{ label: 'Windows star theme', theme: 'stars', native: true }, { label: 'mobile star web', theme: 'stars', native: false }]) {
  test(`${variant.label} retains the existing sync summary and explanation`, async ({ page }) => {
    if (!variant.native) await page.setViewportSize({ width: 390, height: 740 });
    const fixture = await initialize(page, variant);
    await fixture.openSync();
    await expect(page.locator('.pc-sync-totals')).toHaveCount(0);
    await expect(page.locator('.sync-summary')).toContainText('本地操作');
    await expect(page.locator('.sync-explainer')).toContainText('幂等重放');
    await expect(page.getByRole('link', { name: guideName })).toBeVisible();
  });
}
