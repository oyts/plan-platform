import {expect,test,type Page} from '@playwright/test';
import type {FeedbackDetail,FeedbackDraft,FeedbackStatus} from '../src/feedbackModel';

const createdAt='2026-12-01T00:00:00Z';
const btn=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const inbox=(page:Page)=>page.getByRole('region',{name:'我的反馈'});
const confirmation='我已核对内容不含敏感信息，同意将以上内容发送给管理员。';
function example(id:string,title:string,status:FeedbackStatus='OPEN'):FeedbackDetail{
 return {ticket:{id,title,status,version:1,category:'BUG',createdAt,updatedAt:createdAt},
   steps:'使用合成日期打开教学',expectedResult:'显示天数',actualResult:'说明过短',diagnostic:null,messages:[]};
}
async function open(page:Page,{theme='simple',id='10000000-0000-4000-8000-000000000001',admin=false,path='/feedback',history=false}={}){
 const user={id,role:admin?'ADMIN':'USER',email:'feedback@example.test',displayName:'反馈合成用户'},url='https://feedback.example.test';
 const fixture={submitted:[] as Omit<FeedbackDraft,'uncertain'>[],lose:false,listFail:false,detailFail:false,details:new Map<string,FeedbackDetail>(),listPages:[] as number[],otherWrites:[] as string[]};
 if(history)for(let i=1;i<=11;i++)fixture.details.set(String(i),example(String(i),'合成记录 '+i,i===11?'IN_PROGRESS':'OPEN'));
 const response=(body:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 await page.exposeBinding('feedbackBridge',(_,cmd:string,args:{request?:{path:string;method:string;query:string|null;body:string|null}})=>{
  if(cmd==='desktop_info')return {version:'0.1.30',serverUrl:url,updatesEnabled:false};
  if(cmd==='reminder_status')return {enabled:false};
  if(cmd!=='desktop_request')return null;
  const {path,method,query,body}=args.request!;
  switch(path){
   case '/api/auth/config':return response({apiVersion:1,serverVersion:'0.1.30',invitationEnabled:true,registrationEnabled:false});
   case '/api/auth/refresh':return response({accessToken:'synthetic-feedback-session',user});
   case '/api/auth/me':return response(user);
   case '/api/admin/access':return response({allowed:admin});
   case '/api/daily/reminders':return response({enabled:false});
   case '/api/reflection/guides/claim':return response(null);
  }
  const match=/^\/api\/(?:admin\/)?feedback(?:\/([^/]+))?(\/replies)?$/.exec(path);
  if(!match){if(method!=='GET')fixture.otherWrites.push(path);return response([]);}
  if(method==='POST'&&!match[1]){
    const submitted=JSON.parse(body!) as Omit<FeedbackDraft,'uncertain'>;
    fixture.submitted.push(submitted);
    let item=fixture.details.get(submitted.operationKey);
    if(!item){
      item={...example(submitted.operationKey,submitted.title),steps:submitted.steps,expectedResult:submitted.expectedResult,actualResult:submitted.actualResult,diagnostic:submitted.diagnostic};
      fixture.details.set(submitted.operationKey,item);
    }
    return fixture.lose?response({message:'合成返回中断'},500):response(item,201);
  }
  if(method==='POST'&&match[2]){
    const item=fixture.details.get(match[1])!;
    item.messages.push({id:'member-reply',authorKind:'MEMBER',body:JSON.parse(body!).body,createdAt});
    return response(item);
  }
  if(match[1])return fixture.detailFail?response({message:'详情暂不可读'},503):response(fixture.details.get(match[1]));
  const params=new URLSearchParams(query??''),index=Number(params.get('page')),status=params.get('status');
  fixture.listPages.push(index);
  if(fixture.listFail)return response({message:'列表暂不可读'},503);
  const list=[...fixture.details.values()].map(item=>item.ticket).filter(item=>status==='ALL'||item.status===status);
  return response({content:list.slice(index*10,index*10+10),page:index,size:10,totalElements:list.length,totalPages:Math.ceil(list.length/10)});
 });
 await page.addInitScript(({url,id,theme})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(url)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   localStorage.setItem('plan-platform:release-highlights-seen',JSON.stringify([JSON.stringify(['native','0.1.30',''])]));
   const win=window as unknown as {feedbackBridge:(cmd:string,args:unknown)=>unknown};
   Object.assign(win,{isTauri:true,__TAURI_INTERNALS__:{invoke:(cmd:string,args:unknown)=>win.feedbackBridge(cmd,args)}});
 },{url,id,theme});
 await enter(page,path);
 return fixture;
}
async function enter(page:Page,path='/feedback'){
 await page.goto('/#/help');
 await expect(page.getByRole('link',{name:'反馈与诊断',exact:true})).toBeVisible();
 await page.evaluate(target=>{location.hash=target;},path);
 await expect(page.getByRole('heading',{name:path.startsWith('/admin')?'反馈处理':'反馈与诊断',exact:true})).toBeVisible();
}
async function fill(page:Page){
 for(const [name,value] of [['问题摘要','合成反馈'],['操作步骤','打开教学'],['期望的结果','显示说明'],['实际的结果','未显示']]){
   await page.getByLabel(name,{exact:true}).fill(value);
 }
}
async function preview(page:Page){
 await btn(page,'预览待发送内容').click();
 return page.getByRole('region',{name:'发送前预览'});
}

test('PC compact feedback requires preview and consent, invalidates edits, and shows the exact diagnostic',async({page},info)=>{
 const state=await open(page);
 await expect(inbox(page).getByText('这个列表还没有反馈。')).toBeVisible();
 await expect(btn(page,'预览待发送内容')).toBeDisabled();
 await page.screenshot({path:info.outputPath('feedback-wide.png')});
 await fill(page);
 const pane=await preview(page);
 await expect(pane.getByRole('heading')).toBeFocused();
 await expect(pane.getByText('不附带',{exact:true})).toBeVisible();
 await expect(btn(page,'确认发送反馈')).toBeDisabled();
 await pane.getByLabel(confirmation).check();
 await page.getByLabel('实际的结果',{exact:true}).fill('填写后更新');
 await expect(pane).toBeHidden();expect(state.submitted).toHaveLength(0);
 await btn(page,'生成并查看诊断摘要').click();
 const diagnostic=JSON.parse(await page.getByTestId('diagnostic-preview').innerText());
 expect(diagnostic).toMatchObject({platform:'WINDOWS',queueCount:0});
 for(const key of ['serverUrl','email','title','accessToken','deviceId'])expect(diagnostic).not.toHaveProperty(key);
 await preview(page);await expect(pane.getByLabel('即将附带的诊断摘要')).toHaveText(JSON.stringify(diagnostic,null,2),{useInnerText:true});
 await btn(page,'关闭预览').click();await expect(btn(page,'预览待发送内容')).toBeFocused();
 await preview(page);await expect(pane.getByLabel(confirmation)).not.toBeChecked();
 await pane.getByLabel(confirmation).check();await btn(page,'确认发送反馈').click();
 await expect(page.getByRole('article',{name:'反馈详情'})).toBeVisible();
 expect(state.submitted).toHaveLength(1);expect(state.submitted[0].diagnostic).toEqual(diagnostic);
 expect(state.submitted[0].actualResult).toBe('填写后更新');expect(state.otherWrites).toEqual([]);
});

test('PC draft is private and robust to offline mode and retry of a lost response',async({page},info)=>{
 const state=await open(page);
 await fill(page);await btn(page,'保存本机草稿').click();
 await expect(page.getByText(/反馈草稿已保存在当前设备/)).toBeVisible();
 const other=await page.context().newPage();await open(other,{id:'10000000-0000-4000-8000-000000000002'});
 await expect(other.getByLabel('问题摘要',{exact:true})).toHaveValue('');await other.close();
 await page.goto('/#/help');await page.reload();await enter(page);
 await expect(page.getByLabel('问题摘要',{exact:true})).toHaveValue('合成反馈');
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await expect(page.getByText(/当前离线：可编辑/)).toBeVisible();
 const pane=await preview(page);await pane.getByLabel(confirmation).check();await expect(btn(page,'确认发送反馈')).toBeDisabled();
 expect(state.submitted).toHaveLength(0);
 await page.goto('/#/help');await page.reload();await enter(page);
 state.lose=true;await (await preview(page)).getByLabel(confirmation).check();await btn(page,'确认发送反馈').click();
 await expect(page.getByText(/上次发送结果尚未确认，内容已锁定/)).toBeVisible();
 await expect(page.getByLabel('问题摘要',{exact:true})).toBeDisabled();
 state.lose=false;await (await preview(page)).getByLabel(confirmation).check();await btn(page,'重试同一份反馈').click();
 await expect(page.getByText(/反馈已发送/)).toBeVisible();
 expect(state.submitted).toHaveLength(2);
 expect(state.submitted[0]).toEqual(state.submitted[1]);expect(state.details.size).toBe(1);
});

test('PC history distinguishes list and detail errors, filters and pages, and displays long replies in narrow windows',async({page},info)=>{
 const state=await open(page,{history:true});
 await expect(inbox(page).getByText(/第 1 \/ 2 页/)).toBeVisible();
 await expect(btn(page,'上一页')).toBeDisabled();
 state.listFail=true;await btn(page,'下一页').click();
 await expect(inbox(page).getByRole('alert')).toContainText('未能读取反馈列表');
 await expect(inbox(page).getByText('这个列表还没有反馈。')).toHaveCount(0);
 state.listFail=false;await btn(page,'刷新列表').click();await expect(btn(page,'下一页')).toBeDisabled();
 expect(state.listPages.slice(-2)).toEqual([1,1]);
 const record=inbox(page).getByRole('button',{name:/合成记录 11/});
 await record.press('Enter');
 const detail=page.getByRole('article',{name:'反馈详情'});
 await expect(detail.getByRole('heading',{name:'合成记录 11'})).toBeVisible();
 state.detailFail=true;await btn(page,'读取最新记录（保留输入）').click();
 await expect(inbox(page).getByRole('alert')).toContainText('未能读取反馈详情');
 state.detailFail=false;
 const long='管理员长回复：'+'W'.repeat(350);
 state.details.get('11')!.messages.push({id:'admin-reply',authorKind:'ADMIN',body:long,createdAt});
 await btn(page,'重试读取详情').click();await expect(detail.getByText(long,{exact:true})).toBeVisible();
 await page.setViewportSize({width:430,height:730});
 await detail.getByText(long,{exact:true}).scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('feedback-detail-narrow.png')});
 await detail.getByLabel('补充信息').fill('合成补充');await btn(page,'发送补充').click();await expect(detail.getByText('合成补充')).toBeVisible();
 await inbox(page).getByLabel('处理状态').selectOption('RESOLVED');
 await expect(inbox(page).getByText('没有符合所选状态的反馈。')).toBeVisible();
});

test('stars and admin retain the legacy presentation and access conditions',async({page})=>{
 await open(page,{theme:'stars'});
 await expect(page.locator('.pc-feedback-page')).toHaveCount(0);
 await expect(page.getByText('一起改进计划舱')).toBeVisible();
 await expect(page.getByRole('link',{name:'前往管理中心处理反馈'})).toHaveCount(0);
 const admin=await page.context().newPage();await open(admin,{admin:true,id:'10000000-0000-4000-8000-000000000003',path:'/admin/feedback',history:true});
 await expect(admin.locator('.pc-feedback-page')).toHaveCount(0);
 await expect(admin.getByRole('heading',{name:'管理员处理'})).toBeVisible();
 await expect(admin.getByLabel('问题摘要')).toBeHidden();
 await admin.close();
});
