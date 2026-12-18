import {test,expect,type Page} from '@playwright/test';
import {navigationGroups} from '../src/navigationCatalog';
type Req={path:string};
const server='http://127.0.0.1:43251';
async function fixture(page:Page,{role='USER',required=false,theme='simple'}={}){
 const user={id:'more-synthetic',email:'menu@example.test',displayName:'更多验收',role};
 await page.exposeBinding('pcMoreApi',async(_,r:Req)=>{
  const body=r.path==='/api/auth/config'?{registrationEnabled:false}:r.path==='/api/auth/refresh'?{accessToken:'synthetic-menu-session',expiresInSeconds:3600,user}:
    r.path==='/api/dashboard/today'?{date:'2026-11-28',tasks:[],total:0,completed:0,actualSeconds:0,plannedMinutes:0}:[];
  return {status:200,headers:{'content-type':'application/json'},body:JSON.stringify(body)};
 });
 await page.route('**/api/**',route=>route.abort());
 await page.addInitScript(({server,user,required,theme})=>{
   localStorage.setItem(`plan-platform:ui:v1:${encodeURIComponent(server)}:${user.id}`,JSON.stringify({version:1,theme,showIp:false,chosen:true}));
   const w=window as typeof window&{isTauri:boolean;__TAURI_INTERNALS__:unknown;pcMoreApi:(r:Req)=>Promise<unknown>};
   w.isTauri=true;w.__TAURI_INTERNALS__={invoke:async(cmd:string,args:{request:Req})=>cmd==='desktop_info'?{version:'0.1.30',serverUrl:server,updatesEnabled:required,updateChannel:'isolated-test-channel'}
     :cmd==='desktop_request'?w.pcMoreApi(args.request):cmd==='reminder_status'?{enabled:false}:cmd==='desktop_check_update'?{version:'0.1.31',notes:'合成验收',mandatory:true}:null};
 },{server,user,required,theme});
 await page.goto(required?'/#/desktop':'/#/');
 if(!required)await expect(page.getByRole('heading',{name:'今日控制台',exact:true})).toBeVisible();
 const trigger=page.locator('.desktop-navigation').getByRole('button',{name:'更多',exact:true}),menu=page.getByRole('dialog',{name:'更多功能'});
 await expect(trigger).toBeVisible();
 return {trigger,menu,open:async()=>{await trigger.click();await expect(menu).toBeVisible();}};
}
test('Starbound more styles the same links in wide and narrow Windows sheets',async({page},info)=>{
 const f=await fixture(page,{theme:'stars'});
 await page.evaluate(()=>{location.hash='/stats';});
 await expect(page).toHaveURL(/#\/stats$/);
 await f.open();
 const group=f.menu.getByRole('navigation',{name:'当前工作区'});
 const current=group.getByRole('link',{name:'统计',exact:true});
 await expect(current).toHaveAttribute('aria-current','page');
 await expect(current).toHaveCSS('color','rgb(81, 50, 128)');
 await expect(current).toHaveCSS('background-color','rgb(238, 227, 247)');
 await current.hover();await expect(current).toHaveCSS('background-color','rgb(230, 214, 241)');
 await expect(f.menu.locator('.navigation-group--star-more')).toHaveCount(4);
 await expect(group.locator('svg,img').first()).toBeVisible();
 await f.menu.getByRole('button',{name:'关闭面板'}).focus();await page.keyboard.press('Tab');
 await expect(current).toBeFocused();await expect(current).toHaveCSS('outline-color','rgb(37, 87, 189)');
 await page.screenshot({path:info.outputPath('star-more-wide.png')});
 await page.keyboard.press('Escape');await expect(f.menu).toBeHidden();await expect(f.trigger).toBeFocused();
 await page.setViewportSize({width:390,height:760});
 const narrow=page.locator('.mobile-navigation').getByRole('button',{name:'更多',exact:true});
 await expect(narrow).toBeVisible();await narrow.press('Enter');
 await expect(f.menu.locator('.navigation-group--star-more')).toHaveCount(4);
 await expect(f.menu.getByRole('link',{name:'统计',exact:true})).toHaveCSS('background-color','rgb(238, 227, 247)');
 expect(await f.menu.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('star-more-390.png')});
 await f.menu.getByRole('link',{name:'设置',exact:true}).press('Enter');
 await expect(page).toHaveURL(/#\/settings$/);await expect(f.menu).toBeHidden();
});

test('Starbound more keeps required-update restrictions and leaves ordinary star Web unchanged',async({page,browser})=>{
 const f=await fixture(page,{role:'ADMIN',required:true,theme:'stars'});await f.open();
 await expect(f.menu.locator('.navigation-group--star-more').first()).toBeVisible();
 await expect(f.menu.locator('[aria-disabled=true]').first()).toContainText('更新客户端后可用');
 await expect(f.menu.getByRole('link',{name:'管理中心',exact:true})).toHaveCount(0);
 await expect(f.menu.getByRole('link',{name:'客户端',exact:true})).toHaveAttribute('href','#/desktop');
 const web=await browser.newPage({baseURL:new URL(page.url()).origin,viewport:{width:390,height:760}});
 try{
  const user={id:'web-more-star',email:'menu-web@example.test',displayName:'网页验收',role:'USER'};
  await web.addInitScript(id=>localStorage.setItem(`plan-platform:ui:v1:web%3A%2Fapi:${id}`,JSON.stringify({version:1,theme:'stars',chosen:true})),user.id);
  await web.route('**/api/**',route=>{
   const replies:Record<string,unknown>={'/api/auth/config':{apiVersion:1,registrationEnabled:false},'/api/auth/refresh':{accessToken:'synthetic-menu',user},'/api/auth/me':user};
   return route.fulfill({json:replies[new URL(route.request().url()).pathname]??[]});
  });
  await web.goto('/help');await expect(web.locator('html')).toHaveAttribute('data-ui-theme','stars');
  await web.locator('.mobile-navigation').getByRole('button',{name:'更多',exact:true}).click();
  const menu=web.getByRole('dialog',{name:'更多功能'});
  await expect(menu.locator('.navigation-group').first()).toBeVisible();
  await expect(menu.locator('.navigation-group--star-more')).toHaveCount(0);
 }finally{await web.close();}
});

test('PC more restores the standard menu and keeps keyboard, backdrop and route navigation',async({page},info)=>{
 const f=await fixture(page);await f.open();
 await expect(f.menu.locator('h3')).toHaveText(['当前工作区','规划与回顾','数据与连接','帮助与账号']);
 await expect(f.menu.locator('.pc-more-menu, .pc-more-details, .navigation-group--star-more, summary')).toHaveCount(0);
 const current=f.menu.getByRole('navigation',{name:'当前工作区'});
 expect(await current.getByRole('link').evaluateAll(links=>links.map(l=>l.getAttribute('href')))).toEqual(['#/stats','#/reviews','#/records']);
 await expect(f.menu.getByRole('link',{name:'设置',exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('more-desktop.png')});
 const actual=await f.menu.getByRole('link').evaluateAll(links=>links.map(l=>l.getAttribute('href')?.replace(/^#/,'')).sort());
 expect(actual).toEqual(navigationGroups('plan',false,true,true).flatMap(g=>g.items.map(i=>i.path)).sort());
 await expect(f.menu.getByRole('link',{name:'管理中心'})).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(f.menu).toBeHidden();await expect(f.trigger).toBeFocused();
 await f.open();await page.mouse.click(20,150);await expect(f.menu).toBeHidden();await expect(f.trigger).toBeFocused();
 await page.setViewportSize({width:820,height:420});await f.open();
 const scrolling=await f.menu.evaluate(el=>[el.scrollWidth,el.clientWidth,(el.querySelector('.sheet-content') as HTMLElement).scrollHeight,(el.querySelector('.sheet-content') as HTMLElement).clientHeight]);
 expect(scrolling[0]).toBeLessThanOrEqual(scrolling[1]);expect(scrolling[2]).toBeGreaterThan(scrolling[3]);
 await f.menu.getByRole('link',{name:'设置',exact:true}).scrollIntoViewIfNeeded();
 await expect(f.menu.getByRole('link',{name:'设置',exact:true})).toBeInViewport();
 await page.screenshot({path:info.outputPath('more-short.png')});
 await f.menu.getByRole('link',{name:'统计',exact:true}).click();await expect(page).toHaveURL(/#\/stats/);await expect(f.menu).toBeHidden();
 for(const [path,name] of [['/routes','记录'],['/todos',null]] as const){
   await page.evaluate(path=>{location.hash=path;},path);await expect(page).toHaveURL(new RegExp(path+'$'));
   await f.open();
   if(name)await expect(f.menu.getByRole('navigation',{name:'当前工作区'}).getByRole('link',{name})).toHaveAttribute('href','#/route-records');
   else await expect(f.menu.getByRole('navigation',{name:'当前工作区'})).toHaveCount(0);
   await expect(f.menu.getByRole('link',{name:'统计',exact:true})).toHaveCount(0);
   await f.menu.getByRole('button',{name:'关闭面板'}).click();await expect(f.trigger).toBeFocused();
 }
 await page.reload();await f.open();
 await expect(f.menu.getByRole('link',{name:'统计',exact:true})).toHaveCount(0);
 await expect(f.menu.getByRole('link',{name:'设置',exact:true})).toBeVisible();
});

test('PC sidebar picks one active entry for shortcuts and nested more routes',async({page})=>{
 const {trigger}=await fixture(page);
 const nav=page.locator('.desktop-navigation');
 for(const [path,label] of [['/settings','设置'],['/templates','个人模板库'],['/overview','今日与提醒']]){
  await page.evaluate(p=>{location.hash=p;},path);
  await expect(page).toHaveURL(url=>url.hash==='#'+path);
  await expect(nav.getByRole('link',{name:label,exact:true})).toHaveClass(/is-current/);
  await expect(trigger).not.toHaveClass(/\bactive\b/);
  await expect(nav.locator('a.is-current')).toHaveCount(1);
 }
 await page.evaluate(()=>{location.hash='/help/demo';});
 await expect(trigger).toHaveClass(/\bactive\b/);
 await expect(nav.locator('a.is-current')).toHaveCount(0);
});

test('PC more preserves admin entry but never exposes a blocked link during a required update',async({page})=>{
 const f=await fixture(page,{role:'ADMIN',required:true});await expect(page.getByRole('heading',{name:/必须更新至/}).first()).toBeVisible();
 await f.open();const menu=f.menu;
 await expect(menu.getByRole('link',{name:'统计',exact:true})).toHaveCount(0);
 await expect(menu.getByText('更新客户端后可用').first()).toBeVisible();
 await expect(menu.getByRole('link',{name:'数据中心',exact:true})).toHaveAttribute('href','#/exports');
 await expect(menu.getByRole('navigation',{name:'管理员'}).getByText('管理中心')).toBeVisible();
 await expect(menu.getByRole('link',{name:'管理中心',exact:true})).toHaveCount(0);
 await expect(menu.getByRole('link',{name:'客户端',exact:true})).toHaveAttribute('href','#/desktop');
 const stars=await page.context().newPage(),other=await fixture(stars,{role:'ADMIN',theme:'stars'});await other.open();
 await expect(other.menu.locator('.pc-more-menu')).toHaveCount(0);
 await expect(other.menu.getByRole('link',{name:'管理中心',exact:true})).toHaveAttribute('href','#/admin');
});
