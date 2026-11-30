import {test,expect,type Page} from '@playwright/test';
const id='01000000-0000-4000-8000-000000000001',plan='02000000-0000-4000-8000-000000000001';
const file={format:'plan-cabin-private-backup',schemaVersion:4,records:{todos:[]}};
const checksum='a'.repeat(64);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function setup(page:Page,theme:'simple'|'stars'='simple'){
 const state={failure:false,requests:[] as {path:string;query:string}[],previews:0,restores:[] as Record<string,unknown>[]};
 await page.clock.setFixedTime(new Date('2026-11-30T12:00:00+08:00'));
 await page.addInitScript(({id,theme})=>{
   const origin='http://127.0.0.1:43289';
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(origin)}:${encodeURIComponent(id)}`,JSON.stringify({version:1,chosen:true,theme,showIp:false}));
   const probe={cancel:false,files:[] as {fileName:string;body:string}[]};
   Object.assign(window,{dataProbe:probe,isTauri:true,__TAURI_INTERNALS__:{async invoke(command:string,args:{fileName:string;body:string;request:{path:string;query:string|null;method:string;body:string|null;headers:Record<string,string>}}){
     if(command==='desktop_info')return {serverUrl:origin,version:'0.1.30',updatesEnabled:false};
     if(command==='reminder_status')return {enabled:false};
     if(command==='desktop_save_file'){if(probe.cancel)return false;probe.files.push({fileName:args.fileName,body:args.body});return true;}
     if(command!=='desktop_request')return null;
     const {path,query,method,body,headers}=args.request;
     const result=await fetch(query?`${path}?${query}`:path,{method,body,headers});
     const raw=await result.arrayBuffer();
     return {status:result.status,body:new TextDecoder('utf-8',{ignoreBOM:true}).decode(raw),headers:Object.fromEntries(result.headers)};
   }}});
 },{id,theme});
 await page.route('**/api/**',async route=>{
   const request=route.request(),url=new URL(request.url()),path=url.pathname;
   const ok=(json:unknown)=>route.fulfill({json});
   if(path==='/api/auth/config')return ok({apiVersion:1,serverVersion:'0.1.30',registrationEnabled:false,invitationEnabled:true});
   if(path==='/api/auth/refresh')return ok({accessToken:'synthetic-data-test',user:{id,role:'USER',email:'test@example.test',displayName:'合成数据用户'}});
   if(path==='/api/plans')return ok([{id:plan,name:'合成周期计划'}]);
   if(path.startsWith('/api/data/export/')||path.endsWith('/export')||path==='/api/data/backup'){
     state.requests.push({path,query:url.search});
     if(state.failure)return route.fulfill({status:429,json:{message:'合成文件生成失败'}});
     return route.fulfill({contentType:'text/plain;charset=utf-8',body:path==='/api/data/backup'?JSON.stringify(file):url.searchParams.get('format')==='MARKDOWN'?'# 合成复盘':'\uFEFF合成,内容'});
   }
   if(path==='/api/data/preview'){state.previews++;return ok({checksum,counts:{todos:1},warnings:['合成预检提示'],totalRecords:1});}
   const batch={batchId:'synthetic-batch',createdAt:'2026-10-18T00:00:00Z',counts:{todos:1},planIds:[],routeIds:[]};
   if(path==='/api/data/restore'){state.restores.push(request.postDataJSON());return ok(batch);}
   if(path==='/api/data/restores'||path.startsWith('/api/data/restored-')){
     const content=path==='/api/data/restores'&&state.restores.length?[batch]:[];
     return ok({content,page:0,size:10,totalPages:content.length?1:0,totalElements:content.length});
   }
   return ok([]);
 });
 await page.goto('/#/');
 await expect(page.getByRole('button',{name:/合成数据用户.*退出/})).toBeVisible();
 await page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}).click();
 await page.getByRole('dialog',{name:'更多功能'}).getByRole('link',{name:'数据中心',exact:true}).click();
 return state;
}
const files=(page:Page)=>page.evaluate(()=>(window as unknown as {dataProbe:{files:{fileName:string;body:string}[]}}).dataProbe.files);
test('PC groups exports by source and preserves formats, range and cancel feedback',async({page},info)=>{
 const state=await setup(page);
 await expect(button(page,'导出')).toHaveAttribute('aria-pressed','true');
 const planRegion=page.getByRole('region',{name:'周期计划',exact:true});
 await expect(planRegion.getByRole('combobox',{name:'计划'})).toHaveText('合成周期计划');
 await expect(button(page,'下载私有 JSON 备份')).toBeHidden();
 for(const name of ['下载任务 CSV','下载统计 CSV','下载计划复盘 CSV','下载计划复盘 Markdown','导出目标路线 CSV','导出今日待办 CSV','导出日复盘 CSV','导出周复盘 CSV']){
   await button(page,name).click();await expect(page.getByRole('status').filter({hasText:'导出文件已交给系统保存。'})).toBeVisible();
 }
 expect(state.requests.slice(0,4).map(item=>item.path)).toEqual(['/api/plans/'+plan+'/tasks/export','/api/plans/'+plan+'/stats/export','/api/plans/'+plan+'/reflections/export','/api/plans/'+plan+'/reflections/export']);
 expect(state.requests.slice(0,4).every(item=>item.query.includes('from=2026-11-01')&&item.query.includes('to=2026-11-30'))).toBe(true);
 expect(state.requests.slice(4).map(item=>item.path)).toEqual(['/api/data/export/routes','/api/data/export/todos','/api/data/export/daily','/api/data/export/weekly']);
 const saved=await files(page);expect(saved).toHaveLength(8);expect(saved[0].fileName).toMatch(/\.csv$/);expect(saved[0].body).toBe('\uFEFF合成,内容');expect(saved[3].fileName).toMatch(/\.md$/);expect(saved[3].body).toBe('# 合成复盘');
 await page.evaluate(()=>{(window as unknown as {dataProbe:{cancel:boolean}}).dataProbe.cancel=true;});await button(page,'下载任务 CSV').click();
 await expect(page.getByRole('status')).toHaveText('已取消保存，未写入文件。');expect(await files(page)).toHaveLength(8);
 state.failure=true;await button(page,'下载统计 CSV').click();await expect(page.getByRole('alert')).toHaveText('合成文件生成失败');
 await page.screenshot({path:info.outputPath('exports-wide.png')});
});
test('backup tab keeps selection and preflight when switching and requires explicit confirmation',async({page},info)=>{
 const state=await setup(page);await button(page,'备份与恢复').click();
 await button(page,'下载私有 JSON 备份').click();await expect(page.getByRole('status')).toContainText('私有备份文件已交给系统保存');
 expect((await files(page))[0].fileName).toMatch(/\.json$/);
 const picker=page.getByLabel('选择私有 JSON 备份');
 await picker.setInputFiles({name:'synthetic-private.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))});
 await expect(page.getByText('synthetic-private.json',{exact:true})).toBeVisible();
 expect(state.previews).toBe(0);expect(state.restores).toHaveLength(0);
 const preview=button(page,'只读预检，不恢复数据');await expect(preview).toBeDisabled();
 await page.getByRole('checkbox',{name:/同意将文件发送/}).check();await preview.click();
 await expect(page.getByRole('heading',{name:'预检通过 · 1 条记录'})).toBeVisible();
 await button(page,'导出').click();await expect(picker).toBeHidden();
 await button(page,'备份与恢复').click();
 await expect(page.getByText('synthetic-private.json',{exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'预检通过 · 1 条记录'})).toBeVisible();
 const restore=button(page,'确认恢复为新副本');await expect(restore).toBeDisabled();
 await page.getByRole('checkbox',{name:/确认恢复为新副本/}).check();
 expect(state.previews).toBe(1);expect(state.restores).toHaveLength(0);
 await restore.click();await expect(page.getByRole('status')).toContainText('恢复批次 synthetic-batch 已完成');
 expect(state.restores[0]).toMatchObject({backup:file,checksum,confirmed:true});
 await expect(page.getByRole('heading',{name:'恢复批次',exact:true})).toBeVisible();
 await page.setViewportSize({width:420,height:730});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('backup-narrow.png')});
});
test('star theme retains original data and file routes',async({page})=>{
 await setup(page,'stars');
 await expect(page.getByRole('navigation',{name:'数据中心功能'})).toHaveCount(0);
 await expect(button(page,'下载私有 JSON 备份')).toBeVisible();
 await expect(button(page,'导出三模式日复盘 CSV')).toBeVisible();
 await expect(page.locator('.export-controls select')).toHaveValue(plan);
});
