import { test, expect, type Page } from '@playwright/test';
import { aiDetails, aiPanel, aiPlanningInfo, aiShelf } from './aiWorkspaceControls';
import type { AiDraft, AiSession } from '../src/aiPlanning';
import type { SavedWorkspace } from '../src/aiWorkbench';
const sid='10000000-0000-4000-8000-000000000001';
const draft:AiDraft={schemaVersion:1,mode:'ROUTE',revision:0,title:'合成吉他路线',startDate:null,endDate:null,restDays:[],stages:[{localId:'base',title:'基础阶段'}],items:Array.from({length:21},(_,i)=>({localId:`i${i}`,title:`合成步骤 ${i+1}`,note:'仅用于隔离界面测试',dueDate:null,plannedMinutes:15,stageId:'base',prerequisites:[]}))};
async function setup(page:Page){
  let session:AiSession|null={id:sid,mode:'ROUTE',recommendedMode:'ROUTE',version:0,draft:structuredClone(draft),applied:null,expiresAt:'2026-11-19T00:00:00Z',turns:Array.from({length:20},(_,i)=>({id:`turn${i}`,state:'SUCCEEDED',message:`合成问题 ${i}`,reply:'合成回复，说明参考投入并保留后续调整空间。'.repeat(5),error:null,createdAt:'2026-10-19T00:00:00Z'}))};
  const saved=new Map<string,SavedWorkspace>(),counts={jobs:0,applies:0,saves:0};
  await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname,method=route.request().method();const body=['POST','PUT'].includes(method)?route.request().postDataJSON():{};
    if(path==='/api/auth/config')return route.fulfill({json:{apiVersion:1,serverVersion:'0.1.16',invitationEnabled:true,registrationEnabled:false,todoEnabled:true,planRestDaysEnabled:true}});
    if(path==='/api/auth/refresh')return route.fulfill({json:{accessToken:'synthetic-workbench-only',user:{id:'workbench-synthetic-user',role:'USER',email:'workbench@example.test',displayName:'工作台合成测试',emailVerified:true}}});
    if(path==='/api/ai/capabilities')return route.fulfill({json:{available:true,maxInputChars:8000,adjustmentEnabled:true}});
    if(path==='/api/ai/quota')return route.fulfill({json:{dailyLimit:20,remaining:20,used:0,pending:0}});
    if(path==='/api/ai/sessions')return route.fulfill({json:session?[{...session,createdAt:'2026-10-19T00:00:00Z',applied:false,processing:false}]:[]});
    if(path===`/api/ai/sessions/${sid}`)return route.fulfill(session?{json:session}:{status:404,json:{message:'对话已过期'}});
    if(path.endsWith('/draft')&&session){session.draft=JSON.parse(body.draftJson);session.version++;return route.fulfill({json:session});}
    if(path.endsWith('/jobs')){counts.jobs++;return route.fulfill({status:503,json:{message:'此用例禁止实际 AI'}});}
    if(path.endsWith('/apply')){counts.applies++;return route.fulfill({status:409,json:{message:'此用例不生成业务'}});}
    if(path==='/api/ai/saved-drafts')return route.fulfill({json:[...saved.values()].map(({content,...s})=>s)});
    if(path==='/api/ai/saved-drafts/clear'){const deleted:string[]=[],skipped:string[]=[];for(const pick of body.selected){const v=saved.get(pick.id);if(v&&v.version===pick.version&&!v.processing){saved.delete(pick.id);deleted.push(pick.id);}else skipped.push(pick.id);}return route.fulfill({json:{deleted,skipped}});}
    if(path.startsWith('/api/ai/saved-drafts/')){const id=path.split('/')[4]!;if(method==='PUT'){counts.saves++;const prior=saved.get(id);if((prior?.version??-1)!==body.version)return route.fulfill({status:409,json:{message:'云端草稿已变化'}});const value:SavedWorkspace={id,name:body.name,content:JSON.parse(body.contentJson),version:body.version+1,updatedAt:new Date().toISOString(),processing:false,adjustment:false};saved.set(id,value);return route.fulfill({json:value});}return route.fulfill({json:saved.get(id)});}
    return route.fulfill({json:[]});
  });return{counts,saved,expire:()=>{session=null;},change:()=>{session!.version++;session!.draft!.title='另一设备的新内容';}};
}
test('autosave restores unsent input and manual draft on reload without sending, applying or rechecking confirmation',async({page})=>{
  const f=await setup(page);await page.goto(`/ai?session=${sid}`);await expect(page.getByLabel('你的目标或修改要求')).toBeVisible();await page.getByLabel('你的目标或修改要求').fill('下一次再发送的要求');await aiPanel(page,'草稿预览');await aiDetails(page);await page.getByLabel('任务标题',{exact:true}).first().fill('不能丢失的编辑');await expect(page.getByRole('status').filter({hasText:/^已存本机$/})).toBeVisible();await page.reload();await page.getByRole('button',{name:'恢复本机草稿',exact:true}).click();await aiPanel(page,'草稿预览');await aiDetails(page);await expect(page.getByLabel('任务标题',{exact:true}).first()).toHaveValue('不能丢失的编辑');await expect(page.getByRole('checkbox',{name:/我已核对/})).not.toBeChecked();await expect(page.getByRole('button',{name:'确认生成',exact:true})).toBeDisabled();await aiPanel(page,'对话');await expect(page.getByLabel('你的目标或修改要求')).toHaveValue('下一次再发送的要求');expect(f.counts.jobs).toBe(0);expect(f.counts.applies).toBe(0);
});
test('cloud conflicts preserve both copies and expired conversations keep independent saved drafts',async({page})=>{
  const f=await setup(page);await page.goto(`/ai?session=${sid}`);await page.getByRole('button',{name:'保存到云端草稿箱',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'已保存云端'})).toBeVisible();const cloud=[...f.saved.values()][0]!;cloud.version++;cloud.content.draft!.title='另一设备保存的草稿';
  await aiPanel(page,'草稿预览');await aiPlanningInfo(page);await page.getByLabel('规划名称').fill('本机不同版本');await page.getByRole('button',{name:'保存到云端草稿箱',exact:true}).click();await aiShelf(page);await expect(page.getByRole('heading',{name:'云端与本机版本不同'})).toBeVisible();await expect(page.getByLabel('规划名称')).toHaveValue('本机不同版本');
  await page.getByRole('button',{name:'将本机内容另存新草稿'}).click();await expect(page.getByRole('status').filter({hasText:'已保存云端'})).toBeVisible();f.expire();await page.reload();await aiShelf(page);await page.getByRole('button',{name:'查看／继续'}).last().click();await aiPanel(page,'草稿预览');await aiPlanningInfo(page);await expect(page.getByLabel('规划名称')).toHaveValue('本机不同版本');await expect(page.getByRole('button',{name:'确认生成',exact:true})).toBeDisabled();expect(f.counts.jobs).toBe(0);
});
test('long chat stays bounded, stage pagination totals use all steps, tabs preserve scroll and composer is reachable',async({page},info)=>{
  const f=await setup(page);await page.goto(`/ai?session=${sid}`);const turns=page.getByRole('list',{name:'对话记录'});await expect(turns).toBeVisible();
  await expect(turns).toHaveCSS('overflow-y','auto');
  await expect.poll(()=>turns.evaluate(e=>e.scrollHeight>e.clientHeight)).toBe(true);
  await turns.evaluate(e=>{e.scrollTop=600;});
  await aiPanel(page,'草稿预览');await expect(page.getByText('315 分钟',{exact:true})).toBeVisible();await aiDetails(page);await expect(page.getByLabel('任务标题',{exact:true})).toHaveCount(10);await page.getByRole('button',{name:'下一组',exact:true}).click();await expect(page.getByLabel('任务标题',{exact:true}).first()).toHaveValue('合成步骤 11');await page.getByRole('button',{name:'返回规划概览'}).click();await expect(page.getByText('315 分钟',{exact:true})).toBeVisible();await aiPanel(page,'对话');
  await expect.poll(()=>turns.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);
  await page.getByLabel('你的目标或修改要求').fill('模拟长对话后的输入');await page.getByRole('button',{name:'发送给 AI',exact:true}).scrollIntoViewIfNeeded();await expect(page.getByRole('button',{name:'发送给 AI',exact:true})).toBeInViewport();await expect(page.locator('.ai-message-form')).toHaveCSS('position','static');await page.screenshot({path:info.outputPath('workbench-composer.png'),fullPage:true});for(const width of [320,390,430,844,1024,1440]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);}expect(f.counts.jobs).toBe(0);
});
test('clearing a local draft cannot be undone by an old autosave, static mode previews never call AI',async({page})=>{
  const f=await setup(page);await page.goto('/ai');await expect(page.getByRole('combobox',{name:'创建方式',exact:true})).toHaveText('先请 AI 推荐模式');await page.getByLabel('你的目标或修改要求').fill('临时保存文字');await page.getByRole('button',{name:'保存到本机',exact:true}).click();await aiShelf(page);page.on('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'清空本机草稿箱',exact:true}).click();await expect(page.getByRole('region',{name:'规划草稿箱'})).toContainText('本机 0');await page.reload();await expect(page.getByRole('button',{name:'恢复本机草稿',exact:true})).toHaveCount(0);await page.getByText('模式对比',{exact:true}).click();await page.getByRole('button',{name:'改用目标路线',exact:true}).click();await expect(page.getByRole('combobox',{name:'创建方式',exact:true})).toHaveText('目标路线');expect(f.counts.jobs).toBe(0);expect(f.counts.applies).toBe(0);
});
test('storage failure is visible, route changes warn instead of claiming saved input',async({page})=>{
  await setup(page);await page.addInitScript(()=>{indexedDB.open=()=>{throw new DOMException('Synthetic quota failure','QuotaExceededError');};});await page.goto('/ai');await page.getByLabel('你的目标或修改要求').fill('需要保留的输入');await page.getByRole('button',{name:'保存到本机',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'保存失败'})).toBeVisible();await expect(page.getByRole('button',{name:'发送给 AI',exact:true})).toBeDisabled();
});
test('batch clear lists skipped processing drafts, exports bounded structured content and reloads it without consent',async({page})=>{
  const f=await setup(page);await page.goto(`/ai?session=${sid}`);await page.getByRole('button',{name:'保存到云端草稿箱',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'已保存云端'})).toBeVisible();const value=[...f.saved.values()][0]!;value.processing=true;value.name='处理中保留草稿';await page.reload();await aiShelf(page);page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'清空云端保存草稿',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'未删除的草稿'})).toContainText('处理中保留草稿');expect(f.saved.size).toBe(1);
  const exported=page.waitForEvent('download');await page.getByRole('button',{name:'导出当前草稿 JSON'}).click();expect((await exported).suggestedFilename()).toBe('plan-cabin-ai-draft.json');
  const file={format:'plan-cabin-ai-draft',schemaVersion:1,name:'合成导入副本',content:{schemaVersion:1,mode:'ROUTE',message:'导入未发文字',importJson:'',draft,sourceSessionId:sid,sourceVersion:0}};
  await page.getByRole('region',{name:'规划草稿箱'}).locator('input[type=file]').setInputFiles({name:'synthetic-workspace.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))});await aiPanel(page,'草稿预览');await aiPlanningInfo(page);await expect(page.getByLabel('规划名称')).toHaveValue('合成吉他路线');await expect(page.getByRole('checkbox',{name:/我已核对/})).not.toBeChecked();expect(f.counts.jobs).toBe(0);expect(f.counts.applies).toBe(0);
});
test('manual refresh retains local edits for comparison and mode changes keep the old planning material',async({page})=>{
  const f=await setup(page);await page.goto(`/ai?session=${sid}`);await aiPanel(page,'草稿预览');await aiPlanningInfo(page);await page.getByLabel('规划名称').fill('我的本机修改');f.change();await page.getByRole('button',{name:'刷新对话',exact:true}).click();await expect(page.getByLabel('规划名称')).toHaveValue('我的本机修改');await page.getByText('比较本机草稿与云端对话',{exact:true}).click();await expect(page.locator('.ai-compare')).toContainText('另一设备的新内容');
  await aiPanel(page,'对话');await page.getByText('模式对比',{exact:true}).click();page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'改用周期计划',exact:true}).click();await expect(page.getByRole('combobox',{name:'创建方式',exact:true})).toHaveText('周期计划');await expect(page.getByRole('region',{name:'规划草稿箱'})).toContainText(/本机 [1-9]/);expect(f.counts.jobs).toBe(0);expect(f.counts.applies).toBe(0);
});
