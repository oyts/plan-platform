import {expect,test,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const packageVersion=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version as string;

async function open(page:Page,{path='/help',theme='simple',signedIn=true,installed='0.1.30'}:{path?:string;theme?:string;signedIn?:boolean;installed?:string}={}){
 const user={id:'01000000-0000-4000-8000-000000000001',role:'USER',email:'help@example.test',displayName:'帮助合成验收'};
 const url='https://help.example.test',json=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const state={healthReads:0,available:true,writes:[] as string[]};
 await page.exposeBinding('pcHelpBridge',(_,cmd:string,args:{request?:{path:string;method:string}})=>{
   const request=args?.request;
   if(request&&request.method!=='GET'&&request.path!=='/api/auth/refresh'&&request.path!=='/api/reflection/guides/claim')state.writes.push(request.path);
   switch(cmd){
    case 'desktop_info':return {version:installed,serverUrl:url,updatesEnabled:false};
    case 'reminder_status':return {enabled:false};
    case 'desktop_request':switch(args.request?.path){
     case '/api/auth/config':return json({apiVersion:1,serverVersion:'0.1.26',invitationEnabled:true,registrationEnabled:false});
     case '/api/auth/login':return json({message:'合成登录未通过'},401);
     case '/api/auth/refresh':return signedIn?json({accessToken:'synthetic-help-token',user}):json({},401);
     case '/api/auth/me':return signedIn?json(user):json({},401);
     case '/api/health':state.healthReads++;return state.available?json({ok:true,service:'plan-platform-api',apiVersion:1,version:'0.1.26'}):json({message:'合成服务器暂不可用'},503);
     case '/api/daily/reminders':return json({enabled:false});
     default:return json([]);
    }
    default:return null;
   }
 });
 await page.addInitScript(({id,url,theme,installed})=>{
  localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(url)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
  localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native',installed,''])]));
  const win=window as unknown as {pcHelpBridge:(cmd:string,args:unknown)=>unknown};
  Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.pcHelpBridge(cmd,args)}});
 },{id:user.id,url,theme,installed});
 await page.goto('/#'+path);
 return state;
}

test('Windows star help keeps guide links, history focus and early pages usable',async({page},info)=>{
 await open(page,{theme:'stars'});
 const root=page.locator('.pc-help-page--star'),history=root.getByRole('region',{name:'版本说明与历史'});
 await expect(root).toBeVisible();
 await expect(root.getByRole('link',{name:'反馈与诊断'})).toHaveAttribute('href','#/feedback');
 await expect(root.getByRole('link',{name:'开始 3—5 分钟演示'})).toHaveAttribute('href','#/help/demo');
 const guide=root.getByText('功能指南',{exact:true});await guide.press('Enter');
 await expect(guide).toHaveCSS('background-color','rgb(245, 237, 248)');
 const guideLink=root.locator('.help-guide-link').first();await guideLink.hover();
 await expect(guideLink).toHaveCSS('text-decoration-line','none');
 await page.screenshot({path:info.outputPath('help-star-guide-wide.png')});
 await root.getByRole('link',{name:'查看版本说明与历史',exact:true}).click();
 await expect(history).toBeFocused();await expect(history.getByRole('heading')).toBeInViewport();
 await expect(history.locator('summary')).toHaveCount(3);
 await history.getByRole('button',{name:'查看更多版本'}).press('Enter');
 const collapse=history.getByRole('button',{name:'收起更早版本'});await expect(collapse).toHaveCSS('color','rgb(255, 255, 255)');
 await page.setViewportSize({width:410,height:730});
 const pager=history.getByRole('group',{name:'更早版本分页'});
 await pager.getByRole('button',{name:'下一页'}).press('Enter');
 await expect(pager.getByRole('status')).toHaveText('第 2 / 2 页');
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('help-star-history-narrow.png')});
});

test('PC Help separates its three versions and checks the server only on request',async({page},info)=>{
 const state=await open(page);
 await expect(page.getByRole('heading',{name:'帮助与版本',exact:true})).toBeVisible();
 const facts=page.getByRole('region',{name:'设备与服务器'});
 await expect(facts.locator('div').filter({has:page.getByText('本机安装 · Windows',{exact:true})}).locator('strong')).toHaveText('0.1.30');
 await expect(facts.locator('div').filter({has:page.getByText('页面资源',{exact:true})}).locator('strong')).toHaveText(packageVersion);
 await expect(facts.getByText('尚未检查')).toBeVisible();expect(state.healthReads).toBe(0);
 const check=facts.getByRole('button',{name:'检查服务器版本'});
 await check.click();await expect(facts.getByText('0.1.26',{exact:true})).toBeVisible();
 state.available=false;await check.click();await expect(facts.getByRole('alert')).toBeVisible();
 await expect(facts.getByText('0.1.26',{exact:true})).toHaveCount(0);
 state.available=true;await check.click();await expect(facts.getByText('0.1.26',{exact:true})).toBeVisible();
 expect(state.healthReads).toBe(3);
 for(const [label,href] of [['打开使用教学','#/learn'],['开始 3—5 分钟演示','#/help/demo'],['客户端连接与更新','#/desktop'],['反馈与诊断','#/feedback'],['查看产品介绍','#/welcome']]){
   await expect(page.getByRole('link',{name:label,exact:true})).toHaveAttribute('href',href);
 }
 const feedback=page.getByRole('link',{name:'反馈与诊断',exact:true});
 await expect(feedback).toHaveCount(1);
 await expect(page.locator('.page-head').getByRole('link',{name:'反馈与诊断'})).toBeInViewport();
 const faq=page.getByRole('region',{name:'常见问题'});
 await expect(faq.locator('summary').first()).toHaveText('页面显示连接失败怎么办？');
 await expect(faq.locator('summary').nth(1)).toHaveText('离线操作会自动同步吗？');
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:info.outputPath('help-start-wide.png')});
 const guide=page.locator('summary').filter({hasText:'功能指南'});
 await expect(page.getByRole('heading',{name:'跨工作区复盘'})).toBeHidden();
 await guide.focus();await page.keyboard.press('Enter');await expect(page.getByRole('heading',{name:'跨工作区复盘'})).toBeVisible();
 const guideLinks=page.locator('.help-capabilities a');
 await expect(guideLinks).toHaveCount(10);
 for(const link of await guideLinks.all())await expect(link).toHaveCSS('text-decoration-line','none');
 const reflection=page.getByRole('link',{name:'前往跨工作区复盘'});
 await expect(reflection).toHaveAttribute('href','#/reflection');
 for(const width of [1280,430]){
   await page.setViewportSize({width,height:740});
   const rows=await guideLinks.evaluateAll(links=>links.map(link=>{
     const description=link.previousElementSibling!;
     const b=link.getBoundingClientRect(),p=description.getBoundingClientRect();
     return {gap:b.top-p.bottom,bottom:b.bottom,descriptionHeight:p.height};
   }));
   if(width===1280){
     expect(rows.every(row=>row.gap>=7)).toBe(true);
     expect(rows.some((row,index)=>index%2===0&&row.descriptionHeight!==rows[index+1].descriptionHeight)).toBe(true);
     for(let i=0;i<rows.length;i+=2)expect(Math.abs(rows[i].bottom-rows[i+1].bottom)).toBeLessThanOrEqual(1);
   }else expect(rows.every(row=>Math.abs(row.gap-8)<=1)).toBe(true);
   await guideLinks.first().locator('..').screenshot({path:info.outputPath(`help-guide-spacing-${width}.png`)});
 }
 await reflection.focus();await expect(reflection).toBeFocused();
 await reflection.press('Enter');await expect(page).toHaveURL(/#\/reflection$/);
});

test('PC consistency: compact demo uses distinct scenarios and resets only its local proposal on switch',async({page},info)=>{
 const f=await open(page,{path:'/help/demo'});
 await page.setViewportSize({width:410,height:630});
 const back=page.getByRole('link',{name:'返回帮助'});
 await expect(back).toHaveCSS('text-decoration-line','none');
 await expect(page.getByRole('heading',{name:'演示：两周阅读'})).toBeVisible();
 const preview=page.getByRole('button',{name:'查看本地示例建议'}),apply=page.getByRole('button',{name:'仅应用到演示'});
 await preview.click();await expect(page.getByText(/20 分钟减到 15 分钟/)).toBeVisible();await apply.click();
 await expect(page.getByText('整理章节提纲（15 分钟）')).toBeVisible();
 await page.getByRole('button',{name:'目标路线',exact:true}).click();await expect(apply).toBeHidden();
 await preview.click();await expect(page.getByText(/先练一次换指/)).toBeVisible();await apply.click();
 await expect(page.getByText('练习一次开放和弦换指')).toBeVisible();
 await page.getByRole('button',{name:'今日待办',exact:true}).click();await expect(apply).toBeHidden();
 await preview.click();await apply.click();await expect(page.getByText('检查资料后再寄出')).toBeVisible();
 await page.screenshot({path:info.outputPath('compact-demo-narrow.png')});
 expect(f.writes).toEqual([]);
});

test('PC consistency: login failure announces and secondary links stay keyboard reachable',async({page})=>{
 await open(page,{path:'/login',signedIn:false});
 await expect(page.locator('.auth-mark > strong')).toBeHidden();
 const help=page.getByRole('link',{name:'帮助与本地演示'});
 await expect(help).toHaveCSS('text-decoration-line','none');
 await page.getByLabel('邮箱',{exact:true}).fill('synthetic@example.test');await page.getByLabel('密码',{exact:true}).fill('synthetic');
 await page.getByRole('button',{name:'登录',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('合成登录未通过');
 await help.focus();await expect(help).toBeFocused();await help.press('Enter');
 await expect(page.getByRole('heading',{name:'帮助与版本'})).toBeVisible();
});

test('the client and direct version links place keyboard focus at visible history, including on a narrow window',async({page},info)=>{
 await open(page,{path:'/desktop'});
 await page.getByRole('link',{name:'查看本机版本说明与历史'}).click();
 const history=page.getByRole('region',{name:'版本说明与历史'});
 await expect(page).toHaveURL(/#\/help#release-history$/);await expect(history).toBeFocused();
 await expect(history.getByRole('heading',{name:'版本说明与历史'})).toBeInViewport();
 await expect(history.getByText('当前安装',{exact:true})).toBeVisible();
 await expect(history.locator('summary')).toHaveCount(3);
 await expect(history.getByText(/本版修复：今日页/)).toBeVisible();
 const more=history.getByRole('button',{name:'查看更多版本'});
 await more.focus();await page.keyboard.press('Enter');
 const less=history.getByRole('button',{name:'收起更早版本'});
 await expect(less).toBeFocused();
 await expect(history.locator('summary')).toHaveCount(7);
 const pager=history.getByRole('group',{name:'更早版本分页'});
 const previous=pager.getByRole('button',{name:'上一页'}),next=pager.getByRole('button',{name:'下一页'});
 await expect(previous).toBeDisabled();
 await expect(pager.getByRole('status')).toHaveText('第 1 / 2 页');
 await expect(history.locator('summary',{hasText:'0.1.27'})).toBeVisible();
 await next.press('Enter');
 await expect(pager.getByRole('status')).toHaveText('第 2 / 2 页');
 await expect(next).toBeDisabled();await expect(history.locator('summary')).toHaveCount(6);
 await expect(history.locator('summary',{hasText:'0.1.21'})).toBeVisible();
 await previous.click();await expect(history.locator('summary',{hasText:'0.1.27'})).toBeVisible();
 await next.click();await less.click();await expect(history.locator('summary')).toHaveCount(3);
 await expect(more).toBeFocused();
 await more.click();await expect(pager.getByRole('status')).toHaveText('第 1 / 2 页');
 await less.click();
 const former=history.locator('summary',{hasText:'0.1.29'});
 await expect(former).toContainText('本地体验');await former.focus();await page.keyboard.press('Enter');
 await expect(history.getByText(/桌面侧栏使用各功能独立图标/)).toBeVisible();
 await page.setViewportSize({width:430,height:700});
 await page.reload();await expect(history).toBeFocused();
 await expect(history.getByRole('heading',{name:'版本说明与历史'})).toBeInViewport();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('help-history-narrow.png')});
});

test('stars retains the existing help presentation',async({page})=>{
 await open(page,{theme:'stars'});
 await expect(page.locator('.pc-help-page')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'先看一段本地演示'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'功能与边界'})).toBeVisible();
 const history=page.getByRole('region',{name:'版本说明与历史'});
 await expect(history.locator('summary')).toHaveCount(10);
 await expect(history.getByRole('button',{name:'查看更多版本'})).toHaveCount(0);
});

test('signed-out compact help preserves the login gate and omits the toggle with only three releases',async({page})=>{
 await open(page,{signedIn:false,installed:'0.1.23'});
 await expect(page.getByRole('link',{name:'登录后打开教学'})).toHaveAttribute('href','#/login');
 await expect(page.getByRole('link',{name:'反馈与诊断'})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'开始 3—5 分钟演示'})).toHaveAttribute('href','#/help/demo');
 const history=page.getByRole('region',{name:'版本说明与历史'});
 await expect(history.locator('summary')).toHaveCount(3);
 await expect(history.getByRole('button',{name:'查看更多版本'})).toHaveCount(0);
});
