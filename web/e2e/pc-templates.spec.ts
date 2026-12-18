import {test,expect,type Page} from '@playwright/test';
import type {Blueprint,PersonalTemplate,TemplateKind} from '../src/personalTemplates';

const server='http://127.0.0.1:43238',day='2026-11-28',base='/api/structure-templates';
const user={id:'pc-templates-synthetic',email:'pc-templates@example.test',displayName:'模板合成验收',role:'USER'};
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const names=['周期写作练习','吉他入门路线','摄影记录'];
type Req={path:string;method:string;query:string|null;body:string|null};
function blueprint(kind:TemplateKind,name:string,size=1):Blueprint{
  const item={id:'exercise',title:kind==='PLAN'?'写一段合成练习':'认识琴弦',description:'供布局验收的示例结构。',planned_minutes:25,sort_order:0,acceptance_json:'[]'};
  const rows=Array.from({length:size},(_,i)=>({...item,id:'exercise-'+i,title:size===1?item.title:`${item.title} ${String(i+1).padStart(2,'0')}`,sort_order:i}));
  return {schemaVersion:1,kind,parent:{name,description:'没有执行记录的可复用结构。',start_date:day,end_date:'2026-12-02',rest_days_mask:64,execution_mode:'SEQUENTIAL'},
    rows:kind==='PLAN'?{plan_tasks:rows.map(row=>({...row,required_task:true,task_date:day,tag_id:'t1'})),plan_tags:[{id:'t1',name:'练习',color:'#002FA7'}]}:{mainline_items:rows.map(row=>({...row,stage_id:'s1',dependency_mode:'NONE'})),mainline_stages:[{id:'s1',name:'基础',description:'从最小练习开始'}]}};
}
function make(n:number,kind:TemplateKind,name:string,category:string,favorite=false):PersonalTemplate{
  return {id:id(n),kind,name,category,favorite,version:2,description:'适合留作下一次练习。',updatedAt:day,blueprint:blueprint(kind,name),counts:{items:1,stages:Number(kind==='ROUTE'),tags:Number(kind==='PLAN'),milestones:0}};
}
async function fixture(page:Page,{theme='simple',empty=false,dense=false}={}){
  await page.clock.setFixedTime(new Date(day+'T04:00:00Z'));
  const reads:Req[]=[],writes:Req[]=[];
  const items=empty?[]:[make(1,'PLAN',names[0],'学习',true),make(2,'ROUTE',names[1],'音乐'),make(3,'PLAN',names[2],'日常')];
  if(dense&&!empty){
    for(const [idx,size] of [[0,22],[1,13]]){
      items[idx].blueprint=blueprint(items[idx].kind,items[idx].name,size);items[idx].counts.items=size;
    }
    for(let i=4;i<=13;i++)items.push(make(i,'PLAN','合成模板 '+String(i).padStart(2,'0'),i%2===0?'学习':'日常'));
  }
  let failList=false,failApply=false;
  const reply=(value:unknown,status=200)=>({status,headers:{'content-type':'application/json'},body:JSON.stringify(value)});
  await page.exposeBinding('pcTemplateApi',async(_,r:Req)=>{
    if(r.path==='/api/auth/config')return reply({registrationEnabled:false,invitationEnabled:true,todoEnabled:true});
    if(r.path==='/api/auth/refresh')return reply({accessToken:'synthetic-template-session',expiresInSeconds:3600,user});
    if(r.path==='/api/health')return reply({ok:true,service:'plan-platform-api',version:'0.1.30',apiVersion:1,capabilities:{structureTemplates:true}});
    if(r.path==='/api/dashboard/today')return reply({date:day,tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0});
    const q=new URLSearchParams(r.query??''),pg=Number(q.get('page')??0);
    if(r.path==='/api/plans'){reads.push(r);return reply([{id:id(4),name:'用于保存的周期计划'}]);}
    if(r.path==='/api/organize/routes'){reads.push(r);return reply({content:[{id:id(5),name:'用于保存的目标路线'}],page:pg,size:20,totalPages:1,totalElements:1});}
    if(r.path==='/api/ai/saved-drafts'){reads.push(r);return reply([{id:id(6),name:'已保存的完整 AI 草稿'}]);}
    if(!r.path.startsWith(base))return reply([]);
    if(r.method==='GET'){
      reads.push(r);
      if(r.path===base){
        if(failList)return reply({message:'模板列表暂时无法读取'},503);
        const data=items.filter(t=>(!q.get('search')||(t.name+' '+t.description).includes(q.get('search')!))&&
          (q.get('kind')==='ALL'||q.get('kind')===t.kind)&&(!q.get('category')||q.get('category')===t.category)&&
          (q.get('favorite')!=='true'||t.favorite));
        return reply({page:pg,size:12,totalElements:data.length,totalPages:Math.ceil(data.length/12),content:data.slice(pg*12,pg*12+12).map(t=>({...t,blueprint:null}))});
      }
      return reply(items.find(t=>r.path===base+'/'+t.id)??{message:'模板不存在'},items.some(t=>r.path===base+'/'+t.id)?200:404);
    }
    writes.push(r);
    const value=JSON.parse(r.body??'{}');
    const original=items.find(t=>r.path===base+'/'+t.id||r.path.startsWith(base+'/'+t.id+'/'));
    if(r.method==='PUT'&&original){
      if(value.version!==original.version)return reply({message:'模板版本已变化'},409);
      Object.assign(original,value,{version:original.version+1});return reply(original);
    }
    if(r.method==='DELETE'&&original){
      if(q.get('version')!==String(original.version))return reply({message:'模板版本已变化'},409);
      items.splice(items.indexOf(original),1);return reply(null,204);
    }
    const capture=r.path.startsWith(base+'/capture');
    const source=capture?(value.request??value).source:undefined;
    const kind:TemplateKind=(capture?(source==='ROUTE'?'ROUTE':'PLAN'):original?.kind)??'PLAN';
    if(r.path.endsWith('/preview')){
      const size=original?.counts.items??1;
      return reply({kind,checksum:'a'.repeat(64),counts:{items:size,stages:Number(kind==='ROUTE'),tags:Number(kind==='PLAN'),milestones:0},blueprint:blueprint(kind,value.name,size),warnings:['只生成结构，不带执行历史。']});
    }
    if(failApply){failApply=false;return reply({message:'本次提交结果暂时无法确认'},503);}
    if(!value.confirmed||value.checksum!=='a'.repeat(64))return reply({message:'缺少确认'},400);
    if(capture){
      const {targetId,name,category,description,favorite,version}=value.request;
      let saved=items.find(t=>t.id===targetId);
      if(saved){if(saved.version!==version)return reply({message:'模板版本已变化'},409);Object.assign(saved,{name,category,description,favorite,blueprint:blueprint(kind,name),version:version+1});}
      else{saved=make(items.length+1000,kind,name,category,favorite);items.push(saved);}
      return reply({id:saved.id,kind,count:1,path:'/templates?selected='+saved.id});
    }
    return reply({id:id(9),kind,count:1,path:kind==='PLAN'?'/plans?selected='+id(9):'/routes?selected='+id(9)});
  });
  await page.route('**/api/**',route=>route.abort());
  await page.addInitScript(({server,user,theme})=>{
    localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
    const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcTemplateApi:(req:Req)=>Promise<unknown>};
    w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Req})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:false}:cmd==='desktop_request'?w.pcTemplateApi(args.request):cmd==='reminder_status'?{enabled:false}:null};
  },{server,user,theme});
  await page.goto('/#/');await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();
  return {reads,writes,items,failList:(v:boolean)=>{failList=v;},failApply:()=>{failApply=true;},open:async(target='')=>{
    await page.evaluate(path=>{location.hash=path;},'/templates'+target);
    await expect(page.getByRole('heading',{name:theme==='simple'?'个人模板库':'个人整套模板库',exact:true})).toBeVisible();
  }};
}
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const entry=(page:Page,name:string)=>page.getByRole('button',{name:new RegExp('^'+name)});
const selected=(page:Page)=>page.getByRole('region',{name:'所选模板'});
const detailTitle=(page:Page,name:string)=>selected(page).getByRole('heading',{name,exact:true,level:2});
const confirm=(page:Page)=>page.getByRole('region',{name:'模板提交预览'});

test('Starbound templates preserve independent lists, semantic colors and accessible selection',async({page},info)=>{
 const f=await fixture(page,{theme:'stars',dense:true});
 await page.evaluate(()=>{location.hash='/templates';});
 await expect(page.getByRole('heading',{name:'个人模板库',exact:true})).toBeVisible();
 const root=page.locator('.pc-template--star'), lib=root.getByRole('region',{name:'我的模板'});
 const structure=selected(page).getByRole('region',{name:'完整模板结构'});
 const plan=entry(page,names[0]), route=entry(page,names[1]);
 await expect(lib.locator('form')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await expect(plan).toHaveAttribute('aria-pressed','true');
 await expect(plan).toHaveCSS('background-color','rgb(238, 227, 247)');
 await expect(plan).toHaveCSS('color','rgb(81, 50, 128)');
 await plan.hover();await expect(plan).toHaveCSS('background-color','rgb(230, 214, 241)');
 await expect(plan).toHaveCSS('color','rgb(81, 50, 128)');
 await expect(plan.getByText('已收藏')).toBeVisible();
 await expect(plan.locator('.plan-tag-pill i')).toHaveCSS('background-color','rgb(0, 47, 167)');
 await expect(route.locator('.plan-tag-pill i')).toHaveCSS('background-color','rgb(14, 116, 144)');
 await expect(button(page,'使用模板')).toHaveCSS('background-color','rgb(83, 52, 135)');
 await expect(structure.locator(':scope>header')).toHaveCSS('background-color','rgb(245, 237, 248)');
 await page.mouse.move(0,0);
 await page.screenshot({path:info.outputPath('star-templates-wide.png')});
 await structure.getByRole('button',{name:'下一页结构'}).press('Enter');
 await expect(structure.locator('article').first()).toContainText('写一段合成练习 07');
 await lib.getByRole('button',{name:'下一页模板'}).press('Enter');
 await expect(structure.locator('article').first()).toContainText('写一段合成练习 07');
 await lib.getByRole('button',{name:'上一页模板'}).press('Enter');
 await plan.focus();await page.keyboard.press('Tab');
 await expect(route).toBeFocused();await expect(route).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.keyboard.press('Enter');
 await expect(detailTitle(page,names[1])).toBeVisible();await expect(route).toHaveAttribute('aria-pressed','true');
 await expect(structure.locator('article').first()).toContainText('认识琴弦 01');
 await page.setViewportSize({width:410,height:810});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await selected(page).locator('header').first().scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath('star-templates-preview-410.png')});
 expect(f.writes).toEqual([]);
});

test('Starbound templates surfaces stay off Windows simple and ordinary star Web',async({page,browser})=>{
 const f=await fixture(page);await f.open();
 await expect(page.locator('.pc-template')).toBeVisible();
 await expect(page.locator('.pc-template--star')).toHaveCount(0);
 const web=await browser.newPage({baseURL:new URL(page.url()).origin});
 try{
  await web.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
  await web.route('**/api/**',route=>{
   const replies:Record<string,unknown>={'/api/auth/config':{apiVersion:1,registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-templates',user},'/api/auth/me':user,'/api/health':{ok:true,service:'plan-platform-api',version:'0.1.32',apiVersion:1,capabilities:{structureTemplates:true}},[base]:{content:[],page:0,totalElements:0,totalPages:0}};
   return route.fulfill({json:replies[new URL(route.request().url()).pathname]??[]});
  });
  await web.goto('/templates');
  await expect(web.locator('html')).toHaveAttribute('data-ui-theme','stars');
  await expect(web.locator('.pc-template')).toBeVisible();
  await expect(web.locator('.pc-template--star')).toHaveCount(0);
 }finally{await web.close();}
});

test('filter controls align at their edges and checkbox center in wide and narrow windows',async({page},info)=>{
  const f=await fixture(page);await f.open();
  for(const width of [1280,430,340]){
    await page.setViewportSize({width,height:800});
    const box=async(selector:string)=>(await page.locator(selector).boundingBox())!;
    const match=(a:number,b:number)=>expect(Math.abs(a-b)).toBeLessThanOrEqual(2);
    const search=await box('.template-search input'),query=await box('.template-search .btn');
    const kind=await box('.template-refinements .select-trigger'),category=await box('.template-refinements input:not([type=checkbox])');
    const favorite=await box('.template-favorite-control'),checkbox=await box('.template-favorite-control input');
    match(search.y,query.y);match(search.height,query.height);
    match(kind.y,category.y);match(kind.height,category.height);match(category.height,favorite.height);
    match(checkbox.y+checkbox.height/2,favorite.y+favorite.height/2);
    if(width===1280)match(category.y,favorite.y);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(width>=430)await page.screenshot({path:info.outputPath(`template-controls-${width}.png`)});
  }
});
async function chooseOption(page:Page,label:string,name:string){
  await page.getByRole('combobox',{name:label,exact:true}).click();
  await page.getByRole('listbox',{name:label,exact:true}).getByRole('option',{name,exact:true}).click();
}
async function submit(page:Page,name:string){
  const preview=confirm(page);await expect(preview.getByRole('button',{name,exact:true})).toBeDisabled();
  await preview.getByRole('checkbox').check();await preview.getByRole('button',{name,exact:true}).click();
}

test('browse, correct pagination, filters and deep link show the selected detail first',async({page},info)=>{
  const f=await fixture(page);await f.open('?selected='+id(2));
  await expect(entry(page,names[1])).toHaveAttribute('aria-pressed','true');
  await expect(selected(page).getByText('认识琴弦')).toBeVisible();
  await expect(page.getByRole('region',{name:'保存整套结构'})).toBeHidden();
  expect(f.reads.some(r=>[ '/api/plans','/api/organize/routes','/api/ai/saved-drafts'].includes(r.path))).toBe(false);
  await page.screenshot({path:info.outputPath('templates-desktop.png'),fullPage:true});
  await expect(entry(page,names[2])).toBeVisible();
  await expect(button(page,'下一页模板')).toHaveCount(0);
  await chooseOption(page,'模板模式','周期计划');
  await page.getByLabel('分类筛选').fill('学习');await page.getByLabel('只看收藏').check();
  await page.getByLabel('搜索模板').fill('写作');await button(page,'查询模板').click();
  await expect(entry(page,names[1])).toHaveCount(0);await expect(entry(page,names[0])).toBeVisible();
  await entry(page,names[0]).click();await expect(selected(page).getByText('写一段合成练习')).toBeVisible();
  await page.getByLabel('搜索模板').fill('无匹配');await button(page,'查询模板').click();
  await expect(page.getByText('没有匹配的模板。试试其他筛选条件。')).toBeVisible();
  expect(f.writes).toHaveLength(0);
});

test('failed first read is not empty, empty can be retried, and narrow selection focuses the detail',async({page},info)=>{
  const f=await fixture(page,{empty:true});f.failList(true);await f.open();
  await expect(page.getByRole('alert')).toContainText('模板列表暂时无法读取');
  await expect(page.getByText('还没有模板。',{exact:false})).toHaveCount(0);
  f.failList(false);await button(page,'查询模板').click();
  await expect(page.getByText('还没有模板。',{exact:false})).toBeVisible();
  f.items.push(make(2,'ROUTE',names[1],'音乐'));
  await page.setViewportSize({width:430,height:700});
  await button(page,'查询模板').click();await entry(page,names[1]).click();
  const heading=detailTitle(page,names[1]);
  await expect(heading).toBeFocused();await expect(heading).toBeInViewport();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(button(page,'使用模板')).toBeInViewport();
  await button(page,'使用模板').click({trial:true});
  await page.screenshot({path:info.outputPath('templates-narrow.png')});
});

test('save a plan and an AI draft, then replace a route and read back its current version',async({page})=>{
  const f=await fixture(page);await f.open();await expect(entry(page,names[0])).toHaveAttribute('aria-pressed','true');
  await button(page,'保存为模板').click();
  await chooseOption(page,'来源对象','用于保存的周期计划');
  await page.getByLabel('模板名称',{exact:true}).fill('本轮周期模板');
  await button(page,'预览保存结构').click();await expect(confirm(page)).toContainText('本轮周期模板');
  await submit(page,'确认保存模板');
  await expect(button(page,'查看保存的模板')).toBeVisible();await button(page,'查看保存的模板').click();
  await expect(detailTitle(page,'本轮周期模板')).toBeVisible();
  await button(page,'保存为模板').click();await chooseOption(page,'结构来源','本人已保存 AI 草稿');await chooseOption(page,'来源对象','已保存的完整 AI 草稿');
  await page.getByLabel('模板名称',{exact:true}).fill('本轮 AI 模板');
  await button(page,'预览保存结构').click();await submit(page,'确认保存模板');
  await expect(button(page,'查看保存的模板')).toBeVisible();await button(page,'查看保存的模板').click();
  await expect(detailTitle(page,'本轮 AI 模板')).toBeVisible();
  await entry(page,names[1]).click();await button(page,'替换结构').click();
  await chooseOption(page,'结构来源','本人目标路线');await chooseOption(page,'来源对象','用于保存的目标路线');
  await page.getByLabel('模板名称',{exact:true}).fill('替换后的吉他路线');
  await button(page,'预览保存结构').click();await submit(page,'确认保存模板');
  await expect(detailTitle(page,'替换后的吉他路线')).toBeVisible();
  await expect(selected(page)).toContainText('版本 4');
  const applied=f.writes.filter(r=>r.path===base+'/capture').map(r=>JSON.parse(r.body??'{}').request);
  expect(applied.map(({source,sourceId,targetId,version})=>[source,sourceId,targetId,version])).toEqual([
    ['PLAN',id(4),null,null],['AI_DRAFT',id(6),null,null],['ROUTE',id(5),id(2),2],
  ]);
});

test('edit metadata and use either template mode with explicit previews and original request versions',async({page},info)=>{
  const f=await fixture(page);await f.open();await button(page,'编辑资料').click();
  await page.getByLabel('修改模板说明').fill('新说明，模板结构不变。');
  await button(page,'保存模板资料').click();
  await expect(selected(page)).toContainText('版本 4');
  await button(page,'返回结构预览').click();await button(page,'使用模板').click();
  await expect(page.getByRole('button',{name:/新计划开始日期/})).toBeVisible();
  await button(page,'预览建立新副本').click();
  await expect(confirm(page)).toContainText('新周期：2026-11-28 至 2026-12-02');
  await page.screenshot({path:info.outputPath('templates-confirm.png')});
  await submit(page,'确认建立新副本');await expect(page.getByRole('link',{name:'打开本次结果'})).toHaveAttribute('href',/#\/plans/);
  await entry(page,names[1]).click();await button(page,'使用模板').click();
  await expect(page.getByRole('button',{name:/新计划开始日期/})).toHaveCount(0);
  await button(page,'预览建立新副本').click();await expect(confirm(page)).toContainText('不设置结束期限');
  await submit(page,'确认建立新副本');await expect(page.getByRole('link',{name:'打开本次结果'})).toHaveAttribute('href',/#\/routes/);
  const requests=f.writes.filter(r=>r.path.endsWith('/apply')).map(r=>JSON.parse(r.body??'{}').request);
  expect(requests).toEqual([
    {name:names[0]+'（新副本）',startDate:day,endDate:'2026-12-02',restDaysMask:64,version:3},
    {name:names[1]+'（新副本）',startDate:null,endDate:null,restDaysMask:null,version:2},
  ]);
});

test('unknown result survives reload without replay, original retry key is reused, and offline cannot submit',async({page,context})=>{
  const f=await fixture(page);await f.open();
  await button(page,'使用模板').click();await button(page,'预览建立新副本').click();f.failApply();
  await submit(page,'确认建立新副本');await expect(page.getByRole('alert')).toContainText('本次提交结果暂时无法确认');
  const apply=()=>f.writes.filter(r=>r.path.endsWith('/apply')).map(r=>JSON.parse(r.body??'{}'));
  expect(apply()).toHaveLength(1);
  await page.goto('/#/');await page.reload();
  await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();await f.open();
  await expect(page.getByRole('heading',{name:'上次提交结果待核对'})).toBeVisible();
  await expect(button(page,'原样重试确认结果')).toBeEnabled();
  const group=page.getByRole('region',{name:'待核对的模板提交'}).locator('.pending-actions');
  for(const width of [1280,410]){
    await page.setViewportSize({width,height:820});
    const spaced=await group.evaluate(el=>{
      const [first,next]=Array.from(el.querySelectorAll('button'),child=>child.getBoundingClientRect());
      return Math.max(next.left-first.right,next.top-first.bottom);
    });
    expect(spaced).toBeGreaterThanOrEqual(8);
  }
  await context.setOffline(true);await expect(button(page,'原样重试确认结果')).toBeDisabled();expect(apply()).toHaveLength(1);
  await context.setOffline(false);await page.goto('/#/');await page.reload();
  await expect(page.getByRole('heading',{name:'今日控制台'})).toBeVisible();await f.open();
  await button(page,'原样重试确认结果').click();await expect(page.getByRole('heading',{name:'上次提交结果待核对'})).toBeHidden();
  expect(apply()).toHaveLength(2);expect(apply()[1]).toEqual(apply()[0]);
});

test('a private capture input survives reopen without submission and a local edit blocks template writes',async({page})=>{
  const f=await fixture(page);
  await page.evaluate(async({owner,day})=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const r=indexedDB.open('plan-platform-offline',3);
      r.onupgradeneeded=()=>{r.result.createObjectStore('operations',{keyPath:'id'}).createIndex('ownerId','ownerId');r.result.createObjectStore('metadata',{keyPath:'key'});};
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('operations','readwrite');
      tx.objectStore('operations').put({id:'synthetic-template-queue',ownerId:owner,url:'/todos/local-sample',method:'PUT',status:'PENDING',createdAt:day,updatedAt:day,data:{version:1,title:'离线合成事项'}});
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
    });
    db.close();
  },{owner:`${server}|${user.id}`,day:day+'T04:00:00Z'});
  await f.open();
  await expect(page.getByText('本设备有 1 项本地操作',{exact:false})).toBeVisible();
  await button(page,'保存为模板').click();
  await chooseOption(page,'来源对象','用于保存的周期计划');
  await page.getByLabel('模板名称',{exact:true}).fill('暂存于本机的模板');
  await expect(button(page,'预览保存结构')).toBeDisabled();
  await page.getByRole('link',{name:'备份与恢复'}).click();
  await expect(page).toHaveURL(/#\/exports/);
  await f.open();
  await button(page,'保存为模板').click();
  await expect(page.getByLabel('模板名称',{exact:true})).toHaveValue('暂存于本机的模板');
  await expect(button(page,'预览保存结构')).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});

test('a desktop alternate theme still uses the original form and source loading',async({page})=>{
  const f=await fixture(page,{theme:'stars',dense:true});await f.open('?selected='+id(1));
  await expect(page.locator('.pc-template')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'保存一套结构'})).toBeVisible();
  await expect(page.getByRole('combobox',{name:/^结构来源/})).toHaveJSProperty('tagName','SELECT');
  await expect(page.locator('input[type=date]').first()).toBeVisible();
  expect(f.reads.some(r=>r.path==='/api/plans')).toBe(true);
  await expect(page.getByRole('region',{name:'我的模板'}).locator('article')).toHaveCount(12);
  const structure=selected(page).getByRole('region',{name:'完整模板结构'});
  await expect(structure.locator('article')).toHaveCount(20);
  await expect(structure).toContainText('每页20项');
  await structure.getByRole('button',{name:'下一页结构'}).click();
  await expect(structure.locator('article')).toHaveCount(2);
});

test('six-row library uses the committed filters, keeps its page on failure, and resets on search',async({page})=>{
  const f=await fixture(page,{dense:true});await f.open();
  const lib=page.getByRole('region',{name:'我的模板'}),list=lib.locator('article'),next=button(page,'下一页模板'),prev=button(page,'上一页模板');
  const queries=()=>f.reads.filter(r=>r.path===base).map(r=>new URLSearchParams(r.query??''));
  await expect(list).toHaveCount(6);await expect(lib.getByText('第 1 / 3 页')).toBeVisible();
  await next.click();await expect(lib.getByText('第 2 / 3 页')).toBeVisible();
  await expect(list).toHaveCount(6);await expect(list.first()).toContainText('合成模板 07');
  expect(queries().map(q=>q.get('page'))).toEqual(['0']);
  await page.getByLabel('搜索模板').fill('合成');
  f.failList(true);await next.click();
  await expect(page.getByRole('alert')).toContainText('模板列表暂时无法读取');
  await expect(lib.getByText('第 2 / 3 页')).toBeVisible();await expect(list.first()).toContainText('合成模板 07');
  f.failList(false);await next.click();
  await expect(lib.getByText('第 3 / 3 页')).toBeVisible();await expect(list).toHaveCount(1);await expect(next).toBeDisabled();
  expect(queries().map(q=>[q.get('page'),q.get('search'),q.has('size')])).toEqual([['0','',false],['1','',false],['1','',false]]);
  await prev.click();await expect(lib.getByText('第 2 / 3 页')).toBeVisible();
  await next.click();await expect(lib.getByText('第 3 / 3 页')).toBeVisible();
  await page.getByLabel('搜索模板').press('Enter');
  await expect(lib.getByText('第 1 / 2 页')).toBeVisible();
  await expect(list.first()).toContainText('合成模板 04');
  await expect(list).toHaveCount(6);
  expect(queries().map(q=>q.get('page'))).toEqual(['0','1','1','0','1','0']);
  expect(queries().at(-1)?.get('search')).toBe('合成');expect(f.writes).toHaveLength(0);
});

test('deleting the only item on the last page returns to the previous batch without a stale selection',async({page})=>{
  const f=await fixture(page,{dense:true});await f.open();
  const lib=page.getByRole('region',{name:'我的模板'}),next=button(page,'下一页模板');
  await next.click();await next.click();
  await expect(lib.getByText('第 3 / 3 页')).toBeVisible();
  await entry(page,'合成模板 13').click();await button(page,'编辑资料').click();
  page.once('dialog',d=>d.accept());await button(page,'删除此模板').click();
  await expect(page.getByRole('status').filter({hasText:'模板已删除'})).toBeVisible();
  await expect(lib.getByText('第 2 / 2 页')).toBeVisible();
  await expect(lib.locator('article')).toHaveCount(6);await expect(lib.locator('article').last()).toContainText('合成模板 12');
  await expect(next).toBeDisabled();await expect(selected(page)).toBeHidden();
  expect(f.reads.filter(r=>r.path===base).map(r=>new URLSearchParams(r.query??'').get('page'))).toEqual(['0','1','1','0']);
  expect(f.writes.map(r=>[r.path,r.method,new URLSearchParams(r.query??'').get('version')])).toEqual([[base+'/'+id(13),'DELETE','2']]);
});

test('dense right preview resets independently and compact actions stay reachable in wide, short and narrow windows',async({page},info)=>{
  await page.setViewportSize({width:1280,height:960});
  const f=await fixture(page,{dense:true});await f.open();
  const lib=page.getByRole('region',{name:'我的模板'}),use=button(page,'使用模板');
  const detail=selected(page),structure=detail.getByRole('region',{name:'完整模板结构'});
  await expect(structure.locator('article')).toHaveCount(6);
  await expect(structure).toContainText('第 1 页 · 每页6项');
  const group=detail.getByRole('group',{name:'管理这份模板'});
  await expect(use).toHaveClass(/primary/);await expect(group.locator('.primary')).toHaveCount(0);
  await expect(group.getByRole('button')).toHaveCount(2);
  const search=(await page.getByLabel('搜索模板').boundingBox())!,query=(await button(page,'查询模板').boundingBox())!;
  expect(Math.abs(search.y+search.height-query.y-query.height)).toBeLessThanOrEqual(2);
  expect(query.x-search.x-search.width).toBeLessThanOrEqual(10);
  const libBox=(await lib.boundingBox())!,detailBox=(await detail.boundingBox())!;
  expect(Math.abs(libBox.y-detailBox.y)).toBeLessThanOrEqual(2);
  await expect(lib).toHaveCSS('position','sticky');
  await expect(lib).toHaveCSS('overflow-y','visible');
  await expect(structure).toHaveCSS('overflow-y','visible');
  await page.screenshot({path:info.outputPath('templates-dense.png')});
  await structure.getByRole('button',{name:'下一页结构'}).click();await expect(structure.locator('article').first()).toContainText('写一段合成练习 07');
  await structure.getByRole('button',{name:'下一页结构'}).click();
  await structure.getByRole('button',{name:'下一页结构'}).click();await expect(structure.locator('article')).toHaveCount(4);
  await expect(structure.getByRole('button',{name:'下一页结构'})).toBeDisabled();
  await entry(page,names[1]).click();
  await expect(structure.locator('article').first()).toContainText('认识琴弦 01');
  await expect(structure).toContainText('第 1 页 · 每页6项');
  for (const [width,height] of [[1280,630],[380,710]]){
    await page.setViewportSize({width,height});
    await expect(lib).toHaveCSS('position','static');
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await use.click({trial:true});await group.getByRole('button',{name:'替换结构'}).click({trial:true});
  }
  await page.screenshot({path:info.outputPath('templates-narrow-actions.png')});
  await use.click();await button(page,'预览建立新副本').click();
  const submitted=confirm(page).getByRole('region',{name:'完整模板结构'});
  await expect(submitted.locator('article')).toHaveCount(6);await expect(submitted).toContainText('第 1 页 · 每页6项');
  await submitted.getByRole('button',{name:'下一页结构'}).click();await expect(submitted.locator('article').first()).toContainText('认识琴弦 07');
  await button(page,'预览建立新副本').click();await expect(submitted.locator('article').first()).toContainText('认识琴弦 01');
  expect(f.writes.every(req=>req.path.endsWith('/preview'))).toBe(true);
});
