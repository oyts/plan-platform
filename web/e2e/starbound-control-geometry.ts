import {expect,type Locator} from '@playwright/test';

export async function rect(control:Locator){
 await expect(control).toBeVisible();
 return (await control.boundingBox())!;
}

export async function sameCenter(field:Locator,action:Locator){
 const a=await rect(field),b=await rect(action);
 expect.soft(Math.abs(a.y+a.height/2-b.y-b.height/2)).toBeLessThanOrEqual(1);
}
