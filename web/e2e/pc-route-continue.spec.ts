import {expect,test,type Page} from '@playwright/test';
import type {Mainline,MainlineItem} from '../src/types';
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
 const state={data,reads:0,mutations:0,fail:false,hold:null as Promise<void>|null};
 const url='https://route.example.test',user={id:'01000000-0000-4000-8000-000000000001',role:'USER',email:'route@example.test',displayName:'路线合成验收'};
 const response=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 await page.exposeBinding('routeBridge',async(_,command:string,args:{request?:{path:string;method:string}})=>{
   if(command==='desktop_info')return {serverUrl:url,version:'0.1.30',updatesEnabled:false};
   if(command==='reminder_status')return {enabled:false};
   if(command!=='desktop_request')return null;
   const {path,method}=args.request!;
   switch(path){
    case '/api/auth/config':return response({apiVersion:1,serverVersion:'0.1.26',invitationEnabled:true,registrationEnabled:false});
    case '/api/auth/refresh':return response({accessToken:'synthetic-route-session',user});
    case '/api/auth/me':return response(user);
    case '/api/daily/reminders':return response({enabled:false});
    case '/api/reflection/guides/claim':return response(null);
    case '/api/mainlines':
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
 return state;
}
async function go(page:Page,path='/routes'){await page.evaluate(target=>{location.hash=target;},path);}
const list=(page:Page)=>page.getByRole('region',{name:/其他目标路线|我的目标路线/});
const feature=(page:Page)=>page.getByRole('region',{name:'接着做这一步'});

test('PC continue prioritizes a running step, preserves recommendations and pages routes',async({page},info)=>{
 const state=await open(page);await go(page);
 const primary=feature(page), rest=list(page);
 await expect(primary.getByRole('heading',{name:'当前进行的步骤'})).toBeVisible();
 await expect(primary.getByText('完成步骤 1 / 3')).toBeVisible();
 await expect(primary.getByRole('progressbar')).toHaveCSS('height','10px');
 const prompt=page.getByRole('complementary',{name:'首次使用教学'});
 await expect(prompt.getByText('4 步练习，使用示例数据。')).toBeVisible();
 await expect(prompt).toHaveCSS('padding-top','6px');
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
 await expect(feature(page).getByText('已记录 0 小时 5 分')).toBeVisible();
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

test('browser keeps the legacy route card layout',async({page})=>{
 const user={id:'01000000-0000-4000-8000-000000000002',role:'USER',email:'web-route@example.test',displayName:'网页路线验收'};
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
