import {expect,test,type Page} from '@playwright/test';
import type {Mainline,MainlineItem} from '../src/types';
import {defaultTagPalette,tagPaletteKey} from '../src/tagPalette';
import {keepSheetOpenAcrossPointerMoves} from './sheet-backdrop-check';
const long='长说明内容'.repeat(80);
function item(id:string,title:string,status='PENDING',unlocked=true,sortOrder=1):MainlineItem{
 return {id,title,description:'',acceptance:[],plannedMinutes:20,sortOrder,status,unlocked,accumulatedSeconds:120,note:'',startedAt:null,completedAt:null,version:1};
}
function line(id:string,name:string,items:MainlineItem[],options:Partial<Mainline>={}):Mainline{
 return {id,name,items,description:'',color:'#3153a4',version:1,completed:items.filter(i=>i.status==='COMPLETED').length,total:items.length,...options};
}
const fixtures=[
 line('pending','先返回的路线',[item('second','排序较后','PENDING',true,4),item('first','排序优先','PENDING',true,2),item('locked-run','锁住的进行中','RUNNING',false,1)],{description:long}),
 line('running','正在推进的路线',[item('done','上一步','COMPLETED'),item('paused','已经暂停的步','PAUSED',true,2),{...item('run','当前进行的步骤','RUNNING',true,3),description:'这条步骤说明可展开。'}],{description:long}),
 line('paused','已暂停的路线',[item('hold','暂停前的步骤','RUNNING')],{paused:true}),
 line('done','已完成的路线',[item('end','已完成事项','COMPLETED')]),
 line('empty','尚未拆分的路线',[]),
 line('blocked','有前置条件的路线',[item('blocked','等待事项','PENDING',false)]),
 line('resumable','之前暂停的步骤',[item('again','可恢复的旧步骤','PAUSED',true,2),item('ready','待开始的步','PENDING',true,1)]),
 line('partial','部分完成的路线',[item('done32','上一项练习','COMPLETED',true,32),{...item('partial33','第 1 次小练习','PARTIAL',true,33),accumulatedSeconds:300}]),
];
async function open(page:Page,{data=fixtures,theme='simple'}:{data?:Mainline[];theme?:string}={}){
 const state={data,reads:0,mutations:0,fail:false,hold:null as Promise<void>|null,writes:[] as {path:string;body:unknown}[],creates:[] as Partial<Mainline>[],createFail:false,createHold:null as Promise<void>|null,deleted:[] as string[]};
 const url='https://route.example.test',user={id:'01000000-0000-4000-8000-000000000001',role:'USER',email:'route@example.test',displayName:'路线合成验收'};
 const response=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 await page.exposeBinding('routeBridge',async(_,command:string,args:{request?:{path:string;method:string;body?:string}})=>{
   if(command==='desktop_info')return {serverUrl:url,version:'0.1.30',updatesEnabled:false};
   if(command==='reminder_status')return {enabled:false};
   if(command!=='desktop_request')return null;
   const {path,method}=args.request!;
   if(path.startsWith('/api/mainlines/')&&method==='DELETE'){
     state.deleted.push(path);return response({});
   }
   if(path.startsWith('/api/mainlines/')&&method==='PUT'){
     state.writes.push({path,body:JSON.parse(args.request!.body??'{}')});return response({});
   }
   switch(path){
    case '/api/auth/config':return response({apiVersion:1,serverVersion:'0.1.26',invitationEnabled:true,registrationEnabled:false});
    case '/api/auth/refresh':return response({accessToken:'synthetic-route-session',user});
    case '/api/auth/me':return response(user);
    case '/api/daily/reminders':return response({enabled:false});
    case '/api/reflection/guides/claim':return response(null);
    case '/api/mainlines':
      if(method==='POST'){
        const body=JSON.parse(args.request!.body??'{}') as Partial<Mainline>;
        state.creates.push(body);
        if(state.createHold)await state.createHold;
        if(state.createFail)return response({message:'合成创建失败'},400);
        const created=line('created',body.name??'',[],body);state.data=[...state.data,created];
        return response(created,201);
      }
      if(method!=='GET'){state.mutations++;return response({},400);}
      state.reads++;if(state.hold)await state.hold;
      return state.fail?response({message:'合成路线读取失败'},503):response(state.data);
    default:return response([]);
   }
 });
 await page.addInitScript(({id,url,theme})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(url)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.30',''])]));
   const win=window as unknown as {routeBridge:(cmd:string,args:unknown)=>unknown};
   Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.routeBridge(cmd,args)}});
 },{id:user.id,url,theme});
 await page.goto('/#/help');
 await expect(page.getByRole('link',{name:'反馈与诊断',exact:true})).toBeVisible();
 const palette=defaultTagPalette();palette[0]={color:'#123456',edited:true,used:1};
 await page.evaluate(({key,palette})=>localStorage.setItem(key,JSON.stringify(palette)),{key:tagPaletteKey(url,user.id),palette});
 return state;
}
async function go(page:Page,path='/routes'){await page.evaluate(target=>{location.hash=target;},path);}
const list=(page:Page)=>page.getByRole('region',{name:/其他目标路线|我的目标路线/});
const feature=(page:Page)=>page.getByRole('region',{name:'接着做这一步'});

test('Starbound continue shows actual route colors and semantic states without changing recommendations',async({page,context},info)=>{
 const data=fixtures.map(row=>({...row,color:row.id==='running'?'#269384':'#b44279'}));
 const state=await open(page,{data,theme:'stars'});await go(page);
 const root=page.locator('.pc-route-continue--star');
 await expect(feature(page).getByRole('heading',{name:'当前进行的步骤'})).toBeVisible();
 await expect(feature(page).locator('.pc-route-swatch')).toHaveCSS('background-color','rgb(38, 147, 132)');
 await expect(feature(page).locator('[data-tone=active]')).toHaveText('正在进行');
 await expect(feature(page).locator('[data-tone=active]')).toHaveCSS('background-color','rgb(238, 229, 248)');
 const progress=feature(page).getByRole('progressbar');
 await expect(progress).toHaveAttribute('value','1');
 await expect(progress).toHaveAttribute('max','3');
 await expect(progress).toHaveCSS('background-color','rgb(228, 214, 238)');
 await expect(list(page).locator('[data-tone=paused]')).toHaveText('路线已暂停');
 const dest=feature(page).getByRole('link',{name:'继续这条路线'});
 await dest.focus();await expect(dest).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.screenshot({path:info.outputPath('star-continue-wide.png')});
 await page.setViewportSize({width:410,height:780});
 await list(page).getByRole('button',{name:'下一页'}).click();
 await expect(list(page).locator('[data-tone=waiting]')).toHaveText('等待前置步骤');
 const partial=list(page).locator('article').filter({hasText:'部分完成的路线'});
 await expect(partial.locator('[data-tone=partial]')).toHaveCSS('background-color','rgb(255, 241, 216)');
 await expect(partial.locator('.pc-route-swatch')).toHaveCSS('background-color','rgb(180, 66, 121)');
 await expect(partial.getByRole('link')).toHaveAttribute('href','#/mainlines?line=partial');
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(410);
 await page.screenshot({path:info.outputPath('star-continue-410.png')});
 await dest.focus();await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/#\/mainlines\?line=running$/);
 expect(state.mutations+state.writes.length).toBe(0);
 const simple=await context.newPage();
 try{
  await open(simple);await go(simple);
  await expect(feature(simple)).toBeVisible();
  await expect(simple.locator('.pc-route-continue--star,.pc-route-swatch')).toHaveCount(0);
 }finally{await simple.close();}
 await expect(root).toHaveCount(0);
});

test('Starbound mainlines preserves route colors, progress and stage navigation',async({page},info)=>{
 const state=await open(page,{theme:'stars'});
 await go(page,'/mainlines?line=partial');
 const main=page.locator('.pc-route-manage--star');
 const selected=main.locator('.pc-line-choice[aria-current=true]');
 await expect(selected).toContainText('部分完成的路线');
 await expect(selected.locator('i')).toHaveCSS('background-color','rgb(49, 83, 164)');
 await expect(selected).toHaveCSS('background-color','rgb(238, 227, 247)');
 const listPages=main.getByRole('navigation',{name:'路线列表分页'});
 await expect(listPages.getByRole('status')).toHaveText('2 / 2');
 const track=main.getByRole('progressbar',{name:'路线步骤完成进度'});
 await expect(track).toHaveAttribute('value','1');
 await expect(track).toHaveAttribute('max','2');
 await expect(track).toHaveCSS('background-color','rgb(228, 214, 238)');
 const stage=main.locator('.route-stage');
 const toggle=stage.locator('.route-stage-toggle');
 await expect(toggle).toHaveAttribute('aria-expanded','true');
 await page.screenshot({path:info.outputPath('star-mainlines-wide.png')});
 await toggle.focus();await page.keyboard.press('Space');
 await expect(toggle).toHaveAttribute('aria-expanded','false');
 await expect(toggle).toBeFocused();
 await expect(toggle).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Enter');
 await expect(stage.locator('[data-step-status=PARTIAL]')).toHaveCSS('background-color','rgb(255, 241, 216)');
 await expect(stage.locator('[data-step-status=COMPLETED]')).toHaveCSS('background-color','rgb(229, 243, 233)');
 await expect(main.locator('.pc-route-recycle')).toHaveCSS('color','rgb(173, 40, 75)');
 await page.setViewportSize({width:410,height:780});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(410);
 await page.screenshot({path:info.outputPath('star-mainlines-410.png')});
 await listPages.getByRole('button',{name:'上一页'}).click();
 await main.getByRole('button',{name:/正在推进的路线/}).click();
 await expect(main.getByRole('heading',{name:'正在推进的路线'})).toBeVisible();
 expect(state.mutations+state.writes.length+state.deleted.length).toBe(0);
});

test('Starbound mainlines surfaces stay off Windows simple and ordinary star Web',async({page,browser})=>{
 await open(page);await go(page,'/mainlines?line=running');
 await expect(page.locator('.pc-route-manage')).toBeVisible();
 await expect(page.locator('.pc-route-manage--star')).toHaveCount(0);
 const web=await browser.newPage();
 const user={id:'01000000-0000-4000-8000-000000000002',role:'USER',email:'web-route@example.test',displayName:'网页路线验收'};
 try{
  await web.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
  await web.route('**/api/**',route=>{
   const values:Record<string,unknown>={'/api/auth/config':{apiVersion:1,serverVersion:'0.1.32'},'/api/auth/refresh':{accessToken:'synthetic-web-session',user},'/api/auth/me':user,'/api/mainlines':fixtures};
   return route.fulfill({json:values[new URL(route.request().url()).pathname]??[]});
  });
  await web.goto(new URL('/mainlines?line=running',page.url()).href);
  await expect(web.getByRole('heading',{name:'正在推进的路线'})).toBeVisible();
  await expect(web.locator('.pc-route-manage--star')).toHaveCount(0);
  await web.goto(new URL('/routes',page.url()).href);
  await expect(feature(web)).toBeVisible();
  await expect(web.locator('.pc-route-continue--star,.pc-route-swatch')).toHaveCount(0);
 }finally{await web.close();}
});

test('PC route management differentiates status and only labels active timers as timing',async({page},info)=>{
 const route=line('states','练习路线',[
   item('complete','已完成练习','COMPLETED'),
   {...item('timing','正在练习','RUNNING',true,2),startedAt:'2026-12-01T03:00:00Z'},
   {...item('waiting','下一次练习','PENDING',false,3),accumulatedSeconds:0},
   item('partial','部分练习','PARTIAL',true,4),
 ]);
 const untouched=line('untouched','新路线',[{...item('new','新步骤'),accumulatedSeconds:0}]);
 await open(page,{data:[route,untouched,fixtures[6],fixtures[2],fixtures[3],fixtures[4]]});
 await go(page,'/mainlines?line=states');
 for(const status of ['计时中','未开始','已推进','已暂停','已完成','无步骤'])
   await expect(page.locator('.pc-line-state').filter({hasText:status})).toBeVisible();
 const badges=page.locator('[data-step-status]');
 await expect(badges).toHaveCount(4);
 for(const [value,label] of [['COMPLETED','已完成'],['RUNNING','进行中'],['PENDING','待开始'],['PARTIAL','部分完成']])
   await expect(page.locator(`[data-step-status="${value}"]`)).toContainText(label);
 const fills=await badges.evaluateAll(elements=>elements.map(el=>getComputedStyle(el).backgroundColor));
 expect(new Set(fills).size).toBe(4);
 await expect(page.locator('.mainline-step.locked')).toContainText('前置未完成');
 await page.screenshot({path:info.outputPath('route-management-status.png')});
});

test('PC continue prioritizes a running step, preserves recommendations and pages routes',async({page},info)=>{
 const state=await open(page);await go(page);
 const primary=feature(page), rest=list(page);
 await expect(primary.getByRole('heading',{name:'当前进行的步骤'})).toBeVisible();
 await expect(primary.getByText('完成步骤 1 / 3')).toBeVisible();
 await expect(primary.getByRole('progressbar')).toHaveCSS('height','10px');
 const prompt=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(prompt.getByText('4 步练习，使用示例数据。')).toBeVisible();
 await expect(prompt).toHaveClass(/pc-work-notice--learning/);
 await expect(primary.getByRole('link',{name:'继续这条路线'})).toHaveAttribute('href','#/mainlines?line=running');
 for(const description of ['路线已暂停','路线已完成','尚未拆分步骤','待开始'])
   await expect(rest.getByText(description,{exact:true})).toBeVisible();
 await expect(rest.getByText('排序优先',{exact:false})).toBeVisible();
 await expect(rest.getByText('排序较后')).toHaveCount(0);
 await expect(rest.locator('article')).toHaveCount(4);
 await expect(page.getByText(long,{exact:true})).toHaveCount(0);
 await expect(primary.getByText('这条步骤说明可展开。')).toBeHidden();
 await primary.locator('summary').press('Enter');
 await expect(primary.getByText('这条步骤说明可展开。')).toBeVisible();
 await primary.locator('summary').click();
 const buttons=await rest.locator('article a').evaluateAll(links=>links.map(link=>link.getBoundingClientRect()).map(({x,width})=>({x,width})));
 expect(buttons.every(({x,width})=>Math.abs(x-buttons[0].x)<1&&Math.abs(width-buttons[0].width)<1)).toBe(true);
 await page.screenshot({path:info.outputPath('route-continue-wide.png')});
 const next=rest.getByRole('button',{name:'下一页'});
 await expect(rest.getByRole('button',{name:'上一页'})).toBeDisabled();
 await next.press('Enter');
 await expect(rest.getByText('等待前置步骤',{exact:true})).toBeVisible();
 await expect(rest.getByText('步骤已暂停',{exact:true})).toBeVisible();
 await expect(rest.getByText('部分完成',{exact:true})).toHaveAttribute('data-tone','partial');
 await expect(rest.getByText('可恢复的旧步骤',{exact:false})).toBeVisible();
 await expect(next).toBeDisabled();
 await rest.getByRole('button',{name:'上一页'}).click();
 await page.setViewportSize({width:420,height:690});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('route-continue-narrow.png')});
 await primary.getByRole('link',{name:'继续这条路线'}).press('Enter');
 await expect(page).toHaveURL(/#\/mainlines\?line=running$/);
 expect(state.mutations).toBe(0);
});

test('PC picks the first available route in API order without a timer and hides a single page pager',async({page})=>{
 const data=[fixtures[2],fixtures[7],fixtures[0],fixtures[4],fixtures[5]];
 await open(page,{data});await go(page);
 await expect(feature(page).getByRole('heading',{name:'第 1 次小练习'})).toBeVisible();
 await expect(feature(page).getByText('部分完成',{exact:true})).toHaveAttribute('data-tone','partial');
 await expect(feature(page).getByText('已记录 5 分',{exact:true})).toBeVisible();
 await expect(feature(page).locator('summary')).toHaveCount(0);
 await expect(list(page).locator('article')).toHaveCount(4);
 await expect(list(page).getByRole('group',{name:'路线分页'})).toHaveCount(0);
 await go(page,'/plans');
 const prompt=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(prompt.getByText('随时从“使用教学”重新打开。')).toBeVisible();
 await expect(prompt).not.toHaveClass(/learning-prompt-route-compact/);
});

test('PC separates pending read, failed retry and online empty state',async({page})=>{
 const state=await open(page,{data:[]});
 let release!:()=>void;state.hold=new Promise<void>(resolve=>{release=resolve;});state.fail=true;
 await go(page);
 try{await expect(page.getByText('正在读取路线…')).toBeVisible();await expect(page.getByText('还没有目标路线')).toHaveCount(0);}
 finally{release();state.hold=null;}
 await expect(page.getByRole('alert')).toContainText('合成路线读取失败');
 await expect(page.getByText('还没有目标路线')).toHaveCount(0);
 state.fail=false;
 await page.getByRole('button',{name:'重新读取路线'}).click();
 await expect(page.getByRole('heading',{name:'还没有目标路线'})).toBeVisible();
 expect(state.reads).toBe(2);
});

test('PC uses the original route cache offline and marks its data clearly',async({page})=>{
 const state=await open(page);await go(page);
 await expect(feature(page).getByRole('heading',{name:'当前进行的步骤'})).toBeVisible();
 await go(page,'/help');await expect(page.getByRole('heading',{name:'帮助与版本',exact:true})).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 state.data=[];const reads=state.reads;
 await go(page);
 await expect(page.getByText('正在查看本机缓存，路线状态可能尚未更新。')).toBeVisible();
 await expect(feature(page).getByRole('heading',{name:'当前进行的步骤'})).toBeVisible();
 expect(state.reads).toBe(reads);expect(state.mutations).toBe(0);
});

test('stars retains the original route cards and destinations',async({page})=>{
 await open(page,{theme:'stars'});await go(page);
 await expect(page.locator('.route-card')).toHaveCount(8);
 await expect(page.locator('.pc-route-continue')).toHaveCount(0);
 await expect(page.getByRole('complementary',{name:'首次使用教学'})).not.toHaveClass(/learning-prompt-route-compact/);
 await expect(page.locator('.route-card').filter({hasText:'正在推进的路线'}).getByRole('link')).toHaveAttribute('href','#/mainlines?line=running');
});

test('star-themed browser keeps the original route card layout',async({page})=>{
 const user={id:'01000000-0000-4000-8000-000000000002',role:'USER',email:'web-route@example.test',displayName:'网页路线验收'};
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',showIp:false,chosen:true})),user.id);
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  const values:Record<string,unknown>={
   '/api/auth/config':{apiVersion:1,serverVersion:'0.1.26',invitationEnabled:true,registrationEnabled:false},
   '/api/auth/refresh':{accessToken:'synthetic-web-session',user},
   '/api/auth/me':user,'/api/mainlines':fixtures,
  };
  return route.fulfill({json:values[path]??[]});
 });
 await page.goto('/routes');
 await expect(page.locator('.route-card')).toHaveCount(8);
 await expect(page.locator('.pc-route-continue')).toHaveCount(0);
 await expect(page.locator('.route-card').filter({hasText:'正在推进的路线'}).getByRole('link')).toHaveAttribute('href','/mainlines?line=running');
});

test('PC route management locates deep links, pages stage steps and preserves its editors',async({page},info)=>{
 const stage={id:'stage',name:'练习阶段',description:'阶段长说明',sortOrder:0,version:0};
 const target=line('target','第七条路线',Array.from({length:12},(_,i)=>({
   ...item('step'+i,'步骤 '+(i+1),i===0?'PARTIAL':i===1?'COMPLETED':'PENDING',i!==2,i),
   stageId:stage.id,description:i===0?'步骤长说明':'',blockers:i===2?['step0']:[],
 })),{description:'路线长说明',stages:[stage]});
 const state=await open(page,{data:[...fixtures.slice(0,6),target]});await go(page,'/mainlines?line=target');
 const sidebar=page.getByRole('complementary',{name:'路线列表'}),group=page.getByRole('region',{name:'练习阶段'});
 await expect(sidebar.getByRole('button',{name:/第七条路线/})).toHaveAttribute('aria-current','true');
 await expect(sidebar.getByRole('navigation',{name:'路线列表分页'})).toContainText('2 / 2');
 await expect(page.getByRole('link',{name:'使用 AI 调整此目标路线'})).toHaveAttribute('href','#/ai?mode=ROUTE&target=target');
 await expect(group.getByText('部分完成 · 20 分钟参考')).toBeVisible();
 await expect(group.getByText('前置未完成：步骤 1')).toBeVisible();
 await expect(group.getByText('步骤长说明',{exact:true})).toBeHidden();
 await page.getByRole('button',{name:'添加步骤',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'添加步骤'}).getByLabel('步骤标题')).toBeVisible();
 await page.keyboard.press('Escape');
 const stagePages=group.getByRole('navigation',{name:'练习阶段步骤分页'});
 await expect(group.locator('article')).toHaveCount(5);
 await expect(stagePages).toContainText('1 / 3');
 await stagePages.getByRole('button',{name:'下一页'}).click();
 await expect(group.getByRole('heading',{name:'步骤 10',exact:true})).toBeVisible();
 await stagePages.getByRole('button',{name:'下一页'}).click();
 await expect(group.locator('article')).toHaveCount(2);
 await expect(group.getByRole('heading',{name:'步骤 12',exact:true})).toBeVisible();
 await group.getByRole('button',{name:/练习阶段.*收起/}).click();await expect(stagePages).toBeHidden();
 await group.getByRole('button',{name:/练习阶段.*展开/}).press('Enter');
 await page.getByLabel('搜索步骤').fill('步骤 1');
 await expect(stagePages).toBeHidden();
 await page.getByLabel('只看未完成').check();
 await expect(group.getByRole('heading',{name:'步骤 1',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'管理阶段'}).click();
 const editor=page.getByRole('dialog',{name:'管理阶段'});
 await expect(editor.getByLabel('阶段说明')).toHaveCSS('resize','none');
 await editor.getByRole('button',{name:'删除阶段'}).click();
 const removal=page.getByRole('dialog',{name:'删除阶段？'});
 await expect(removal).toContainText('步骤会保留');await removal.getByRole('button',{name:'取消'}).click();
 await expect(editor.getByRole('button',{name:'删除阶段'})).toBeFocused();await page.keyboard.press('Escape');
 await page.screenshot({path:info.outputPath('route-manage-wide.png')});
 await page.setViewportSize({width:430,height:720});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(state.mutations).toBe(0);
});

test('PC route management distinguishes loading, failure and empty; stars keeps the original layout',async({page,context})=>{
 const state=await open(page,{data:[]});
 let release!:()=>void;state.hold=new Promise<void>(resolve=>{release=resolve;});state.fail=true;
 await go(page,'/mainlines');
 try{await expect(page.getByText('正在读取目标路线…')).toBeVisible();await expect(page.getByText('先创建一条目标路线。')).toBeHidden();}
 finally{release();state.hold=null;}
 await expect(page.getByRole('alert')).toContainText('合成路线读取失败');
 state.fail=false;await page.getByRole('button',{name:'重新读取路线'}).click();
 await expect(page.getByText('先创建一条目标路线。')).toBeVisible();
 const stars=await context.newPage();await open(stars,{theme:'stars'});await go(stars,'/mainlines?line=running');
 await expect(stars.getByRole('heading',{name:'正在推进的路线'})).toBeVisible();
 await expect(stars.locator('.pc-route-manage')).toHaveCount(0);
 await expect(stars.getByRole('complementary',{name:'首次使用教学'})).not.toHaveClass(/route-compact/);
 await stars.getByRole('button',{name:'添加步骤',exact:true}).click();
 await expect(stars.getByLabel('验收项（每行一项）')).toBeVisible();
 await stars.close();
});

test('Starbound alignment also reaches the route step checklist',async({page})=>{
 await open(page,{theme:'stars'});await go(page,'/mainlines?line=running');
 await expect(page.getByRole('heading',{name:'正在推进的路线'})).toBeVisible();
 await page.getByRole('button',{name:'添加步骤',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'添加步骤'});
 await editor.getByRole('button',{name:'添加验收项'}).click();
 const field=editor.getByRole('textbox',{name:'验收项 2',exact:true}),button=editor.getByRole('button',{name:'移除验收项 2',exact:true});
 await expect(field).toBeFocused();const a=(await field.boundingBox())!,b=(await button.boundingBox())!;
 expect(Math.abs(a.y+a.height/2-b.y-b.height/2)).toBeLessThanOrEqual(1);
 await button.click();await expect(editor.getByRole('textbox',{name:'验收项 1',exact:true})).toBeFocused();
});

test('PC route management prioritizes a running stage, resets on search and route changes, and keeps editor contracts',async({page},info)=>{
 const stage=(id:string,name:string,sortOrder:number)=>({id,name,description:'',version:0,sortOrder});
 const stages=[stage('first','准备阶段',0),stage('second','推进阶段',1),stage('finished','归档阶段',2),stage('empty','空阶段',3)];
 const data=[
   line('focus','带进行中步骤的路线',[{...item('prep','准备材料'),stageId:'first',accumulatedSeconds:0},{...item('record','当前步骤','RUNNING'),stageId:'second',acceptance:['原验收项'],version:7},{...item('archive','归档事项','COMPLETED'),stageId:'finished'}],{stages}),
   line('fallback','没有进行中步骤的路线',[{...item('backup','可继续的常规步骤'),stageId:'first'}],{stages}),
 ];
 const state=await open(page,{data});await go(page,'/mainlines?line=focus');
 const prompt=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(prompt.getByText('4 步练习，使用示例数据。')).toBeVisible();
 await expect(page.getByRole('progressbar',{name:'路线步骤完成进度'})).toHaveCSS('height','10px');
 const first=page.getByRole('region',{name:'准备阶段'}),second=page.getByRole('region',{name:'推进阶段'});
 await expect(first.getByRole('button',{name:/准备阶段.*展开/})).toHaveAttribute('aria-expanded','false');
 await expect(first.locator('.pc-stage-state')).toHaveText('待开始');
 await expect(second.locator('.pc-stage-state')).toHaveText('进行中');
 await expect(page.getByRole('region',{name:'归档阶段'}).locator('.pc-stage-state')).toHaveText('已完成');
 await expect(page.getByRole('region',{name:'空阶段'}).locator('.pc-stage-state')).toHaveText('无步骤');
 await expect(second.getByRole('heading',{name:'当前步骤'})).toBeVisible();
 const step=second.locator('article');
 const boxes=await step.locator('.btn.primary,.pc-step-recycle').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
 expect(boxes[1].top).toBeGreaterThan(boxes[0].bottom);
 const [editBox,recycleBox]=await step.locator('.pc-step-tools button').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
 expect(editBox.top).toBeCloseTo(recycleBox.top);
 expect(recycleBox.left-editBox.right).toBeGreaterThan(12);
 await expect(page.getByRole('button',{name:'折叠全部',exact:true})).toHaveCount(0);
 await second.getByRole('button',{name:/推进阶段.*收起/}).click();
 await expect(second.getByRole('heading',{name:'当前步骤'})).toHaveCount(0);
 await page.getByLabel('搜索步骤').fill('准备材料');
 await expect(first.getByRole('heading',{name:'准备材料'})).toBeVisible();
 await expect(second.locator('.pc-stage-state')).toHaveText('进行中');
 await expect(page.getByRole('region',{name:'归档阶段'}).locator('.pc-stage-state')).toHaveText('已完成');
 await page.getByLabel('搜索步骤').fill('');
 await expect(second.getByRole('heading',{name:'当前步骤'})).toBeVisible();
 const list=page.getByRole('complementary',{name:'路线列表'});
 await list.getByRole('button',{name:/没有进行中步骤的路线/}).click();
 await expect(first.getByRole('heading',{name:'可继续的常规步骤'})).toBeVisible();
 await list.getByRole('button',{name:/带进行中步骤的路线/}).click();
 await expect(second.getByRole('heading',{name:'当前步骤'})).toBeVisible();
 await second.getByRole('button',{name:'编辑步骤',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'编辑步骤'});
 await expect(editor.getByLabel('验收项 1',{exact:true})).toHaveValue('原验收项');
 await editor.getByRole('button',{name:'添加验收项'}).click();
 await editor.getByLabel('验收项 2',{exact:true}).fill(' 合成验收项 ');
 const prerequisite=editor.getByRole('combobox',{name:'前置条件'});
 await prerequisite.press('Enter');await editor.getByRole('option',{name:'指定前置步骤'}).click();
 await editor.getByRole('checkbox',{name:'准备材料'}).check();
 await editor.getByRole('button',{name:'保存步骤'}).click();
 await expect(editor).toBeHidden();
 expect(state.writes[0]).toMatchObject({path:'/api/mainlines/items/record',body:{acceptance:['原验收项','合成验收项'],version:7,routing:{stageId:'second',dependencyMode:'EXPLICIT',prerequisiteIds:['prep']}}});
 await page.getByRole('button',{name:'路线设置',exact:true}).click();
 const settings=page.getByRole('dialog',{name:'路线设置'});
 await expect(settings.getByRole('group',{name:'五个常用颜色'}).getByRole('button',{name:'使用 #123456'})).toBeVisible();
 await settings.getByLabel('HEX',{exact:true}).fill('xyz');
 await expect(settings.getByRole('button',{name:'保存路线设置'})).toBeDisabled();
 await settings.getByLabel('HEX',{exact:true}).fill('#AABBCC');
 await settings.getByRole('button',{name:'保存路线设置'}).click();
 await expect(settings).toBeHidden();
 expect(state.writes[1]).toMatchObject({path:'/api/mainlines/focus',body:{color:'#AABBCC',version:1}});
 await list.getByRole('button',{name:'新建目标路线',exact:true}).click();
 const create=page.getByRole('dialog',{name:'新建目标路线'});
 await expect(create.getByRole('group',{name:'五个常用颜色'}).getByRole('button',{name:'使用 #AABBCC'})).toBeVisible();
 await page.keyboard.press('Escape');await expect(create).toBeHidden();
 await page.setViewportSize({width:430,height:690});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('route-manage-followup-narrow.png')});
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await expect(page.getByRole('button',{name:'添加步骤',exact:true})).toBeDisabled();
 await second.getByRole('button',{name:'编辑步骤',exact:true}).click();
 await expect(editor.getByRole('combobox',{name:'前置条件'})).toBeDisabled();
 await expect(editor.getByLabel('步骤说明')).toBeEnabled();
 expect(state.writes).toHaveLength(2);
});

test('sheet backdrop: route creation keeps its draft and still closes on real backdrop',async({page})=>{
 await page.setViewportSize({width:1282,height:891});
 const state=await open(page);await go(page,'/mainlines');
 const trigger=page.getByRole('button',{name:'新建目标路线',exact:true});await trigger.click();
 const sheet=page.getByRole('dialog',{name:'新建目标路线',exact:true}),name=sheet.getByLabel('路线名称');
 await expect(name).toBeFocused();await name.fill('合成路线草稿');
 const outside=await keepSheetOpenAcrossPointerMoves(page,sheet);await expect(name).toHaveValue('合成路线草稿');
 await page.mouse.click(outside.x,outside.y);await expect(sheet).toBeHidden();await expect(trigger).toBeFocused();
 expect(state.creates).toHaveLength(0);
 await trigger.click();await name.fill('合成保存中');
 let release!:()=>void;state.createHold=new Promise<void>(resolve=>{release=resolve;});state.createFail=true;
 await sheet.getByRole('button',{name:'创建路线',exact:true}).click();
 await expect.poll(()=>state.creates.length).toBe(1);
 try{
   await expect(sheet.getByRole('button',{name:'关闭面板',exact:true})).toBeDisabled();
   await page.keyboard.press('Escape');await page.mouse.click(outside.x,outside.y);
   await expect(name).toHaveValue('合成保存中');
 }finally{release();}
 await expect(sheet.getByRole('alert')).toContainText('合成创建失败');
 await page.keyboard.press('Escape');await expect(sheet).toBeHidden();await expect(trigger).toBeFocused();
});

test('PC route management stacks its panels and handles new-route retry, focus, offline and recycle cancellation',async({page},info)=>{
 const target=line('focus','需要检查的路线',[item('s1','可见的练习步骤')]);
 const state=await open(page,{data:[target,...fixtures.slice(0,5)]});await go(page,'/mainlines?line=focus');
 const sidebar=page.getByRole('complementary',{name:'路线列表'});
 const selected=page.locator('.route-content');
 await expect(selected.getByRole('heading',{name:'需要检查的路线'})).toBeVisible();
 const l=(await sidebar.boundingBox())!,r=(await selected.boundingBox())!;
 expect(l.y+l.height).toBeLessThan(r.y);
 expect(Math.abs(l.width-r.width)).toBeLessThan(1);
 await expect(page.getByText(/按完整路线计算|阶段只负责整理步骤/)).toHaveCount(0);
 await expect(page.getByLabel('整条路线参考投入')).toContainText('20 分钟');
 await expect(selected.getByRole('heading',{name:'可见的练习步骤'})).toBeInViewport();
 await page.screenshot({path:info.outputPath('route-manage-layout-wide.png')});
 for(const [recycle,name] of [[selected.locator('.pc-route-recycle'),'将路线移入回收站？'],[selected.locator('.pc-step-recycle button'),'将步骤移入回收站？']] as const){
   await expect(recycle).toHaveCSS('border-top-width','1px');await recycle.click();
   const confirm=page.getByRole('dialog',{name});
   const cancel=confirm.getByRole('button',{name:'取消',exact:true});
   await expect(cancel).toBeFocused();await cancel.click();await expect(confirm).toBeHidden();await expect(recycle).toBeFocused();
 }
 expect(state.deleted).toEqual([]);
 const trigger=sidebar.getByRole('button',{name:'新建目标路线',exact:true});
 await trigger.press('Enter');
 const create=page.getByRole('dialog',{name:'新建目标路线'}),name=create.getByLabel('路线名称');
 await expect(name).toBeFocused();await name.fill('取消的草稿');
 await create.getByRole('button',{name:'取消',exact:true}).click();await expect(trigger).toBeFocused();
 await trigger.click();await expect(name).toHaveValue('');
 await name.fill('新建第七条');
 await create.getByLabel('路线说明').fill('合成路线说明');
 await create.getByRole('combobox',{name:'推进方式'}).press('Enter');
 await create.getByRole('option',{name:'顺序推进'}).click();
 await create.getByLabel('HEX',{exact:true}).fill('#AABBCC');
 const submit=create.getByRole('button',{name:'创建路线',exact:true});
 state.createFail=true;await submit.click();
 await expect(create.getByRole('alert')).toContainText('合成创建失败');
 await expect(name).toHaveValue('新建第七条');await expect(create.getByLabel('路线说明')).toHaveValue('合成路线说明');
 state.createFail=false;
 await page.setViewportSize({width:430,height:720});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('route-create-narrow.png')});
 await submit.click();
 await expect(create).toBeHidden();await expect(trigger).toBeFocused();
 await expect(page).toHaveURL(/#\/mainlines\?line=created$/);
 await expect(sidebar.getByRole('button',{name:/新建第七条/})).toHaveAttribute('aria-current','true');
 await expect(sidebar.getByRole('navigation',{name:'路线列表分页'})).toContainText('2 / 2');
 expect(state.creates).toEqual(Array(2).fill({name:'新建第七条',description:'合成路线说明',executionMode:'SEQUENTIAL',color:'#AABBCC'}));
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await expect(trigger).toBeDisabled();expect(state.creates).toHaveLength(2);
});

test('Starbound progress tracks preserve real Windows counts, pagination and cached reads',async({page},info)=>{
 const near=line('near','只差一步',Array.from({length:200},(_,i)=>({...item('near-'+i,'练习 '+i,i===199?'PENDING':'COMPLETED'),accumulatedSeconds:i===0?3600:0})));
 const state=await open(page,{theme:'stars',data:[fixtures[0],fixtures[1],fixtures[3],fixtures[4],near,fixtures[6]]});
 state.fail=true;await go(page,'/route-progress');
 await expect(page.getByRole('alert')).toContainText('合成路线读取失败');
 state.fail=false;await page.getByRole('button',{name:'重新读取路线'}).press('Enter');
 const pageBody=page.locator('.route-progress--star'),rows=pageBody.locator('.pc-progress-row');
 const summary=pageBody.locator('.pc-progress-summary');
 await expect(rows).toHaveCount(5);
 expect(await summary.locator('.pc-progress-route-total').evaluate(el=>getComputedStyle(el,'::after').maskImage)).toMatch(/^url\(/);
 expect(await summary.getByText('完成步骤',{exact:true}).evaluate(el=>getComputedStyle(el,'::before').maskImage)).toMatch(/^url\(/);
 await expect(summary.getByRole('progressbar',{name:'总体完成进度'})).toHaveCSS('background-color','rgb(233, 222, 243)');
 for(const [name,percent,value,max] of [['先返回的路线','0%','0','3'],['正在推进的路线','33%','1','3'],['已完成的路线','100%','1','1'],['只差一步','99%','199','200']]){
  const row=rows.filter({hasText:name}),bar=row.getByRole('progressbar',{name:`${name}完成进度`});
  await expect(row.getByText(percent,{exact:true})).toBeVisible();
  await expect(bar).toHaveAttribute('value',value);await expect(bar).toHaveAttribute('max',max);
 }
 await expect(rows.filter({hasText:'只差一步'})).toContainText('1 小时');
 const zero=rows.filter({hasText:'尚未拆分的路线'});await expect(zero.getByText('尚未添加步骤')).toBeVisible();await expect(zero.getByRole('progressbar')).toHaveCount(0);
 await pageBody.screenshot({path:info.outputPath('starbound-route-progress-1280.png')});
 await page.setViewportSize({width:410,height:740});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await pageBody.screenshot({path:info.outputPath('starbound-route-progress-410.png')});
 const nav=page.getByRole('navigation',{name:'各路线进度分页'});
 await nav.getByRole('button',{name:'下一页'}).press('Enter');await expect(rows).toHaveCount(1);
 await expect(rows.getByRole('link')).toHaveAttribute('href','#/mainlines?line=resumable');
 await go(page,'/help');await expect(page.getByRole('heading',{name:'帮助与版本',exact:true})).toBeVisible();
 const reads=state.reads;await page.evaluate(()=>window.dispatchEvent(new Event('offline')));await go(page,'/route-progress');
 await expect(page.getByText('正在查看本机缓存，路线进展可能尚未更新。')).toBeVisible();await expect(rows).toHaveCount(5);
 expect(state.reads).toBe(reads);expect(state.mutations).toBe(0);
});

test('Starbound progress artwork stays off ordinary Windows simple and Web stars',async({page,context})=>{
 await open(page);await go(page,'/route-progress');
 const css=async(p:Page)=>p.locator('.pc-progress-route-total').evaluate(el=>getComputedStyle(el,'::after').maskImage);
 await expect(page.getByRole('progressbar',{name:'总体完成进度'})).toBeVisible();expect(await css(page)).toBe('none');
 const web=await context.newPage();
 const user={id:'web-progress-shared',role:'USER',email:'web-progress@example.test',displayName:'网页进展'};
 await web.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
 await web.route('**/api/**',route=>{
  const p=new URL(route.request().url()).pathname;
  return route.fulfill({json:p==='/api/auth/me'?user:p==='/api/auth/refresh'?{accessToken:'synthetic-progress',user}:p==='/api/mainlines'?fixtures:p==='/api/auth/config'?{apiVersion:1}:[]});
 });
 await web.goto('/route-progress');await expect(web.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(web.getByRole('progressbar',{name:'总体完成进度'})).toBeVisible();expect(await css(web)).toBe('none');
 await expect(web.locator('.pc-progress-row').first().getByRole('link')).toHaveAttribute('href','/mainlines?line=pending');
});

test('PC route progress aligns recorded time and steps, with usable pagination and links',async({page},info)=>{
 const extra=line('long','很长的路线名称'+long,[{...item('long-step','练习','RUNNING'),accumulatedSeconds:3660}]);
 const negative=line('negative','累计边界',[{...item('negative-step','练习'),accumulatedSeconds:-60}]);
 const state=await open(page,{data:[fixtures[0],fixtures[1],fixtures[3],fixtures[4],negative,extra]});
 await go(page,'/route-progress');
 const summary=page.locator('.pc-progress-summary'), rows=page.locator('.pc-progress-row');
 await expect(summary.locator('.pc-progress-route-total dd').first()).toHaveText('6');
 await expect(summary.locator('.pc-progress-route-finished')).toHaveText('已完成 1 条');
 await expect(summary.locator('.pc-progress-steps')).toContainText('2 / 9');
 await expect(summary.getByText('22%',{exact:true})).toBeVisible();
 await expect(summary.locator('dd').last()).toHaveText('1 小时 15 分');
 await expect(page.getByRole('complementary',{name:'首次使用教学'})).toHaveClass(/pc-work-notice--learning/);
 const [summaryBox,listBox]=await page.locator('.pc-progress-summary,.pc-progress-list').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
 expect(listBox.top-summaryBox.bottom).toBeGreaterThanOrEqual(12);
 await expect(rows).toHaveCount(5);
 await expect(rows.filter({hasText:'尚未拆分的路线'})).toContainText('尚未添加步骤');
 await expect(rows.filter({hasText:'累计边界'})).toContainText('0 分');
 await expect(rows.filter({hasText:'已完成的路线'})).toContainText('100%');
 await expect(rows.filter({hasText:'正在推进的路线'})).toContainText('33%');
 await expect(rows.filter({hasText:'正在推进的路线'})).toContainText('6 分');
 const bar=rows.filter({hasText:'正在推进的路线'}).getByRole('progressbar');
 await expect(bar).toHaveAttribute('value','1');
 await expect(bar).toHaveAttribute('max','3');
 await expect(bar).toHaveCSS('height','11px');
 const nav=page.getByRole('navigation',{name:'各路线进度分页'});
 const prev=nav.getByRole('button',{name:'上一页'}),next=nav.getByRole('button',{name:'下一页'});
 await expect(prev).toBeDisabled();
 await page.screenshot({path:info.outputPath('route-progress-wide.png')});
 await next.press('Enter');
 await expect(next).toBeDisabled();
 await expect(rows).toHaveCount(1);
 await page.setViewportSize({width:420,height:680});
 await expect(rows.first()).toContainText('1 小时 1 分');
 await expect(rows.getByRole('heading')).toHaveAttribute('title',extra.name);
 await expect(rows.getByRole('heading').locator('span')).toHaveCSS('-webkit-line-clamp','2');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('route-progress-narrow.png')});
 await rows.getByRole('link',{name:/查看路线：/}).press('Enter');
 await expect(page).toHaveURL(/#\/mainlines\?line=long$/);
 expect(state.mutations).toBe(0);
});

test('PC route progress distinguishes reading, failure, empty and real cached data',async({page,context})=>{
 const state=await open(page);
 let release!:()=>void;
 state.hold=new Promise<void>(resolve=>{release=resolve;});
 state.fail=true;
 await go(page,'/route-progress');
 await expect(page.getByText('正在读取路线进展…')).toBeVisible();
 await expect(page.locator('.pc-progress-summary')).toHaveCount(0);
 release();state.hold=null;
 await expect(page.getByRole('alert')).toContainText('合成路线读取失败');
 state.fail=false;state.data=[];
 await page.getByRole('button',{name:'重新读取路线'}).press('Enter');
 await expect(page.getByRole('heading',{name:'还没有目标路线'})).toBeVisible();
 await go(page,'/help');
 await expect(page.getByRole('heading',{name:'帮助与版本',exact:true})).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 const reads=state.reads;
 await go(page,'/route-progress');
 await expect(page.getByRole('heading',{name:'缓存中没有目标路线'})).toBeVisible();
 await expect(page.getByText('正在查看本机缓存，路线进展可能尚未更新。')).toBeVisible();
 expect(state.reads).toBe(reads);
 await page.close();
 const offline=await context.newPage();
 const cached=await open(offline);
 await go(offline,'/route-progress');
 await expect(offline.locator('.pc-progress-row')).toHaveCount(5);
 await go(offline,'/help');
 await expect(offline.getByRole('heading',{name:'帮助与版本',exact:true})).toBeVisible();
 await offline.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await go(offline,'/route-progress');
 await expect(offline.locator('.pc-progress-row')).toHaveCount(5);
 await expect(offline.getByText('正在查看本机缓存，路线进展可能尚未更新。')).toBeVisible();
 expect(cached.reads).toBe(1);
});

test('PC route progress preserves near-complete and zero-step boundaries, and shortens exact hours',async({page,context})=>{
 const almost=line('almost','只差一步',Array.from({length:200},(_,i)=>({...item('s'+i,'练习 '+i,i===199?'PENDING':'COMPLETED'),accumulatedSeconds:i===0?3600:0})));
 await open(page,{data:[almost]});await go(page,'/route-progress');
 await expect(page.getByText('99%',{exact:true})).toHaveCount(2);
 await expect(page.locator('.pc-progress-summary dd').last()).toHaveText('1 小时');
 await expect(page.locator('.pc-progress-time')).toHaveText('1 小时',{useInnerText:true});
 const empty=await context.newPage();
 await open(empty,{data:[fixtures[4]]});await go(empty,'/route-progress');
 await expect(empty.locator('.pc-progress-summary')).toContainText('0 / 0');
 await expect(empty.locator('.pc-progress-route-finished')).toHaveText('已完成 0 条');
 await expect(empty.getByText('尚未添加步骤',{exact:true})).toHaveCount(2);
 await expect(empty.getByRole('progressbar')).toHaveCount(0);
});

test('stars retains original route progress cards and totals',async({page})=>{
 await open(page,{theme:'stars'});await go(page,'/route-progress');
 await expect(page.locator('.route-card')).toHaveCount(fixtures.length);
 await expect(page.locator('.pc-route-progress')).toHaveCount(0);
 await expect(page.getByRole('complementary',{name:'首次使用教学'})).not.toHaveClass(/learning-prompt-route-compact/);
 await expect(page.getByText('只统计目标路线，不包含周期计划任务，也不计算每日达标率。')).toBeVisible();
 await expect(page.locator('.route-card').first().getByRole('link')).toHaveAttribute('href','#/mainlines?line=pending');
});

test('star-themed browser keeps the original route progress layout',async({page})=>{
 const user={id:'01000000-0000-4000-8000-000000000003',role:'USER',email:'web-progress@example.test',displayName:'网页进展验收'};
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',showIp:false,chosen:true})),user.id);
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  const values:Record<string,unknown>={
   '/api/auth/config':{apiVersion:1,serverVersion:'0.1.26',invitationEnabled:true,registrationEnabled:false},
   '/api/auth/refresh':{accessToken:'synthetic-web-progress-session',user},
   '/api/auth/me':user,'/api/mainlines':fixtures,
  };
  return route.fulfill({json:values[path]??[]});
 });
 await page.goto('/route-progress');
 await expect(page.locator('.route-card')).toHaveCount(fixtures.length);
 await expect(page.locator('.pc-route-progress')).toHaveCount(0);
 await expect(page.locator('.route-card').first().getByRole('link')).toHaveAttribute('href','/mainlines?line=pending');
});
