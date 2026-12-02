import {expect,type Locator,type Page} from '@playwright/test';

/** Check the actual panel geometry, then the native-dialog retargeting edge case. */
export async function keepSheetOpenAcrossPointerMoves(page:Page,sheet:Locator){
 await expect(sheet).toBeVisible();
 const box=(await sheet.boundingBox())!;
 const inner={x:box.x+8,y:box.y+box.height-9};
 const outer={x:box.x-40,y:box.y+box.height-32};
 expect(outer.x).toBeGreaterThan(0);
 await page.mouse.click(inner.x,inner.y);
 await expect(sheet).toBeVisible();
 await sheet.dispatchEvent('click',{clientX:inner.x,clientY:inner.y,detail:1});
 await expect(sheet).toBeVisible();
 for(const [start,end] of [[inner,outer],[outer,inner]]){
   await page.mouse.move(start.x,start.y);await page.mouse.down();
   await page.mouse.move(end.x,end.y,{steps:5});await page.mouse.up();
   await expect(sheet).toBeVisible();
 }
 return outer;
}
