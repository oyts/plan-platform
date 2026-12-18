import {test,expect,type Page} from '@playwright/test';
const id='01000000-0000-4000-8000-000000000001',plan='02000000-0000-4000-8000-000000000001';
const file={format:'plan-cabin-private-backup',schemaVersion:4,records:{todos:[]}};
const checksum='a'.repeat(64);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function setup(page:Page,theme:'simple'|'stars'='simple'){
 const state={failure:false,previewFailure:false,requests:[] as {path:string;query:string}[],previews:0,restores:[] as Record<string,unknown>[]};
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
   if(path==='/api/data/preview'){state.previews++;return state.previewFailure?route.fulfill({status:422,json:{message:'合成预检失败'}}):ok({checksum,counts:{todos:1},warnings:['合成预检提示'],totalRecords:1});}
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
test('Windows star data center keeps formats, file preview and explicit restoration independent',async({page},info)=>{
 const state=await setup(page,'stars'),root=page.locator('.pc-data-center--star');
 const exportTab=button(page,'导出'),backupTab=button(page,'备份与恢复');
 await expect(root).toBeVisible();
 await expect(exportTab).toHaveCSS('background-color','rgb(83, 52, 135)');
 await exportTab.hover();await expect(exportTab).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(root.locator('.data-center-modes > section')).toHaveCount(3);
 const review=root.getByText('导出复盘',{exact:true});
 await review.press('Enter');
 await expect(root.getByRole('group',{name:'计划复盘导出格式'})).toBeVisible();
 await page.screenshot({path:info.outputPath('data-star-exports-wide.png')});
 await button(page,'导出 Markdown').click();
 await expect.poll(async()=>(await files(page)).some(f=>f.fileName.endsWith('.md'))).toBe(true);
 await backupTab.press('Enter');await expect(backupTab).toHaveCSS('color','rgb(255, 255, 255)');
 await backupTab.blur();await page.keyboard.press('Tab');await backupTab.focus();
 await expect(backupTab).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await button(page,'下载私有 JSON 备份').click();
 await expect.poll(async()=>(await files(page)).some(f=>f.fileName.endsWith('.json'))).toBe(true);
 const chooser=page.waitForEvent('filechooser');await button(page,'选择私有 JSON 备份').click();
 await (await chooser).setFiles({name:'synthetic-star.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))});
 expect(state.previews).toBe(0);
 const preview=button(page,'只读预检，不恢复数据');await expect(preview).toBeDisabled();
 await root.getByRole('checkbox',{name:/同意将文件发送/}).check();await preview.click();
 await expect(root.locator('.data-preview')).toHaveCSS('background-color','rgb(245, 237, 248)');
 const restore=button(page,'确认恢复为新副本');await expect(restore).toBeDisabled();
 await page.setViewportSize({width:410,height:730});
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await restore.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('data-star-preflight-narrow.png')});
 await root.getByRole('checkbox',{name:/确认恢复为新副本/}).check();
 await expect(restore).toHaveCSS('color','rgb(255, 255, 255)');expect(state.restores).toHaveLength(0);
 await restore.click();await expect(root.getByRole('status').filter({hasText:'恢复批次 synthetic-batch 已完成'})).toBeVisible();
 expect(state.restores[0]).toMatchObject({backup:file,checksum,confirmed:true});
 await page.evaluate(()=>{location.hash='/settings?tab=data';});
 await expect(page.locator('.pc-data-center--star')).toHaveCount(0);
});

test('ordinary star Web data center does not acquire the Windows surfaces',async({page})=>{
 await page.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),id);
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname,user={id,role:'USER',email:'test@example.test',displayName:'网页合成用户'};
  const replies:Record<string,unknown>={'/api/auth/config':{registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-data-test',user},'/api/auth/me':user,'/api/plans':[{id:plan,name:'合成周期计划'}]};
  await route.fulfill({json:replies[path]??[]});
 });
 await page.goto('/exports');await expect(page.locator('html')).toHaveAttribute('data-ui-theme','stars');
 await expect(page.getByRole('heading',{name:'个人数据中心'})).toBeVisible();
 await expect(page.locator('.pc-data-center--star')).toHaveCount(0);
});

test('PC groups exports by source and preserves formats, range and cancel feedback',async({page},info)=>{
 const state=await setup(page);
 await expect(button(page,'导出')).toHaveAttribute('aria-pressed','true');
 const planRegion=page.getByRole('region',{name:'周期计划',exact:true});
 const scope=page.getByRole('region',{name:'周期计划导出范围'});
 await expect(scope.getByRole('combobox',{name:'计划'})).toHaveText('合成周期计划');
 await expect(planRegion.getByRole('combobox',{name:'计划'})).toHaveCount(0);
 await expect(button(page,'下载私有 JSON 备份')).toBeHidden();
 const cards=page.locator('.data-center-modes>.data-center-card');
 const alignment=await cards.evaluateAll(elements=>elements.map(card=>({top:card.getBoundingClientRect().top,bottom:card.getBoundingClientRect().bottom,actions:card.querySelector('.data-center-downloads')!.getBoundingClientRect().bottom})));
 expect(new Set(alignment.map(c=>c.top)).size).toBe(1);expect(new Set(alignment.map(c=>c.bottom)).size).toBe(1);
 expect(new Set(alignment.map(c=>c.actions)).size).toBe(1);
 const savedMessage=page.getByRole('status').filter({hasText:'导出文件已交给系统保存。'});
 for(const name of ['下载任务 CSV','下载统计 CSV']){await button(page,name).click();await expect(savedMessage).toBeVisible();}
 const menu=planRegion.locator('summary'),formats=planRegion.getByRole('group',{name:'计划复盘导出格式'});
 await expect(formats).toBeHidden();await menu.focus();await page.keyboard.press('Enter');
 await expect(formats).toBeVisible();await page.keyboard.press('Tab');await expect(formats.getByRole('button',{name:'导出 CSV',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(formats).toBeHidden();await expect(menu).toBeFocused();expect(state.requests).toHaveLength(2);
 for(const format of ['导出 CSV','导出 Markdown']){
   await menu.focus();await page.keyboard.press('Enter');await formats.getByRole('button',{name:format,exact:true}).click();
   await expect(savedMessage).toBeVisible();await expect(formats).toBeHidden();
 }
 for(const name of ['导出目标路线 CSV','导出今日待办 CSV','导出日复盘 CSV','导出周复盘 CSV']){await button(page,name).click();await expect(savedMessage).toBeVisible();}
 expect(state.requests.slice(0,4).map(item=>item.path)).toEqual(['/api/plans/'+plan+'/tasks/export','/api/plans/'+plan+'/stats/export','/api/plans/'+plan+'/reflections/export','/api/plans/'+plan+'/reflections/export']);
 expect(state.requests.slice(0,4).every(item=>item.query.includes('from=2026-11-01')&&item.query.includes('to=2026-11-30'))).toBe(true);
 expect(state.requests.slice(2,4).map(item=>new URLSearchParams(item.query).get('format'))).toEqual(['CSV','MARKDOWN']);
 expect(state.requests.slice(4).map(item=>item.path)).toEqual(['/api/data/export/routes','/api/data/export/todos','/api/data/export/daily','/api/data/export/weekly']);
 expect(state.requests.slice(4).every(item=>item.query==='')).toBe(true);
 const saved=await files(page);expect(saved).toHaveLength(8);expect(saved[0].fileName).toMatch(/\.csv$/);expect(saved[0].body).toBe('\uFEFF合成,内容');expect(saved[3].fileName).toMatch(/\.md$/);expect(saved[3].body).toBe('# 合成复盘');
 await page.evaluate(()=>{(window as unknown as {dataProbe:{cancel:boolean}}).dataProbe.cancel=true;});
 await menu.click();await formats.getByRole('button',{name:'导出 CSV',exact:true}).click();
 await expect(page.locator('.data-center-exports').getByRole('status').filter({hasText:'已取消保存，未写入文件。'})).toBeVisible();expect(await files(page)).toHaveLength(8);
 state.failure=true;await button(page,'下载统计 CSV').click();await expect(page.getByRole('alert')).toHaveText('合成文件生成失败');
 await page.screenshot({path:info.outputPath('exports-wide.png')});
});
test('backup tab keeps selection and preflight when switching and requires explicit confirmation',async({page},info)=>{
 const state=await setup(page);await button(page,'备份与恢复').click();
 const limits=page.locator('.data-disclosure').filter({hasText:'备份内容与限制'});
 await expect(limits.locator('p').first()).toBeHidden();await limits.locator('summary').click();
 await expect(limits).toContainText('每份文件最多 5 MiB');await limits.locator('summary').click();
 await button(page,'下载私有 JSON 备份').click();await expect(page.getByRole('status').filter({hasText:'私有备份文件已交给系统保存'})).toBeVisible();
 expect((await files(page))[0].fileName).toMatch(/\.json$/);
 const picker=button(page,'选择私有 JSON 备份');
 const name='synthetic-private-'+ 'backup-'.repeat(15)+'.json';
 const payload={name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))};
 const chooser=page.waitForEvent('filechooser');await picker.focus();await page.keyboard.press('Enter');await (await chooser).setFiles(payload);
 await expect(page.getByText(name,{exact:true})).toHaveAttribute('title',name);
 expect(state.previews).toBe(0);expect(state.restores).toHaveLength(0);
 const preview=button(page,'只读预检，不恢复数据');await expect(preview).toBeDisabled();
 await page.getByRole('checkbox',{name:/同意将文件发送/}).check();await preview.click();
 await expect(page.getByRole('heading',{name:'预检通过 · 1 条记录'})).toBeVisible();
 const fingerprint=page.locator('.data-disclosure').filter({hasText:'查看完整数量和文件指纹'});
 await expect(fingerprint.locator('p')).toBeHidden();await expect(page.getByText('任务模板',{exact:true})).toBeHidden();
 await fingerprint.locator('summary').click();await expect(fingerprint.locator('p')).toHaveText(checksum);
 await expect(page.getByText('任务模板',{exact:true})).toBeVisible();await fingerprint.locator('summary').click();
 await button(page,'导出').click();await expect(picker).toBeHidden();
 await button(page,'备份与恢复').click();
 await expect(page.getByText(name,{exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'预检通过 · 1 条记录'})).toBeVisible();
 const restore=button(page,'确认恢复为新副本');await expect(restore).toBeDisabled();
 const canceled=page.waitForEvent('filechooser');await picker.click();await (await canceled).setFiles([]);
 await expect(page.getByText(name,{exact:true})).toBeVisible();await expect(restore).toBeVisible();
 const sameFile=page.waitForEvent('filechooser');await picker.click();await (await sameFile).setFiles(payload);
 await expect(restore).toHaveCount(0);await expect(preview).toBeDisabled();
 await page.getByRole('checkbox',{name:/同意将文件发送/}).check();await preview.click();await expect(restore).toBeVisible();
 state.previewFailure=true;await preview.click();await expect(page.getByRole('alert')).toHaveText('合成预检失败');await expect(restore).toHaveCount(0);
 state.previewFailure=false;await preview.click();await expect(restore).toBeDisabled();
 await page.getByRole('checkbox',{name:/确认恢复为新副本/}).check();
 expect(state.previews).toBe(4);expect(state.restores).toHaveLength(0);
 await restore.click();await expect(page.getByRole('status').filter({hasText:'恢复批次 synthetic-batch 已完成'})).toBeVisible();
 expect(state.restores[0]).toMatchObject({backup:file,checksum,confirmed:true});
 await expect(page.getByRole('heading',{name:'恢复批次',exact:true})).toBeVisible();
 await expect(page.getByText('共 1 批',{exact:true})).toBeVisible();
 await expect(button(page,'前一页批次')).toHaveCount(0);
 await expect(button(page,'后一页批次')).toHaveCount(0);
 await button(page,'读取周复盘副本').click();await expect(page.getByText('共 0 份',{exact:true})).toBeVisible();
 await button(page,'读取日复盘副本').click();await expect(page.getByText('共 0 份日复盘',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/[前后]一页(副本|日复盘)/})).toHaveCount(0);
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
