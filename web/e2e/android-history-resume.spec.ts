import {expect,test,type Page} from '@playwright/test';
import {mockNativeDevice} from './helpers/nativeDevice';
import {seedMobileUser} from './helpers/seed';

const progressRoute='**/api/progress/summary?*';

async function setAndroidActive(page:Page,active:boolean){
  await page.evaluate(isActive=>{
    const {listeners}=(window as unknown as {__nativeDevice:{listeners:Record<string,(state:{isActive:boolean})=>void>}}).__nativeDevice;
    listeners['App:appStateChange']({isActive});
  },active);
}

test.beforeEach(async({page,request,context})=>{
  const session=await seedMobileUser(request,'android-history-resume',[{name:'Porridge',time:'08:00',calories:410}]);
  await context.addCookies(session.cookies);
  await mockNativeDevice(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/energy');
  await expect(page.locator('.energy-progress-card .energy-stats').first()).toBeVisible();
});

test('returning to Android gives a suspended history read a fresh deadline',async({page})=>{
  let reads=0;
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route(progressRoute,async route=>{
    if(++reads===1)await held;
    await route.continue().catch(()=>{});
  });
  await page.clock.install();
  const bootstrapped=page.waitForResponse(response=>response.url().includes('/api/bootstrap')&&response.status()<400);
  await page.reload();
  await bootstrapped;
  await expect.poll(()=>reads).toBe(1);
  await page.waitForFunction(()=>typeof (window as unknown as {__nativeDevice?:{listeners?:Record<string,unknown>}}).__nativeDevice?.listeners?.['App:appStateChange']==='function');

  try{
    await setAndroidActive(page,false);
    await page.clock.fastForward(30_000);
    expect(reads).toBe(1);
    await expect(page.getByText(/service is taking longer|saved history shown/i)).toHaveCount(0);
    const refreshed=page.waitForResponse(response=>response.url().includes('/api/progress/summary')&&response.ok());
    await setAndroidActive(page,true);
    await refreshed;
    expect(reads).toBe(2);
    await expect(page.locator('.energy-progress-card .energy-stats').first()).toBeVisible();
    await expect(page.getByRole('button',{name:'Retry connection',exact:true})).toHaveCount(0);
  }finally{release();}
});

test('a real connection failure shows one visible retry for the cached chart',async({page})=>{
  let recovered=false;
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route(progressRoute,async route=>{
    if(!recovered)return route.fulfill({status:503,json:{message:'History service unavailable.'}});
    await held;
    await route.continue();
  });
  await page.reload();
  const notice=page.getByRole('alert').filter({hasText:'Saved history shown.'});
  await expect(notice).toHaveCount(1);
  await expect(notice).toBeInViewport({ratio:1});
  await expect(page.locator('.energy-progress-card .energy-stats').first()).toBeVisible();
  await expect(page.getByRole('button',{name:'Retry connection',exact:true})).toHaveCount(1);
  recovered=true;
  try{
    await notice.getByRole('button',{name:'Retry connection',exact:true}).click();
    await expect(notice.getByRole('button',{name:'Reconnecting…'})).toBeDisabled();
    await expect(notice).toBeInViewport({ratio:1});
  }finally{release();}
  await expect(notice).toHaveCount(0);
});
