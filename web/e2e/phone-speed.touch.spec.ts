import {test,expect,type Page,type Route} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';
import {bodyRecords} from './helpers/bodyRecords';

// What a phone shows while the network, or an animation, is still busy. The first visit has no worker that could answer.
test.use({serviceWorkers:'block'});

let session:Awaited<ReturnType<typeof seedMobileUser>>;
test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'phone-speed-user',[{name:'Oats',time:'08:00',calories:410}]);
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

/** Holds every answer for `url` until it is let go. */
async function hold(page:Page,url:string|RegExp,answer:(route:Route)=>Promise<void>=route=>route.continue()){
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route(url,async route=>{await gate;await answer(route).catch(()=>{/* The page has moved on. */});});
  return release;
}
const measured={records:bodyRecords,nextCursor:null,hasMore:false};

test('the first opening draws the Dashboard where its outline stood',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const release=await hold(page,'**/api/bootstrap');
  await page.goto('/');
  const outline=page.locator('.dashboard-skeleton .dashboard-heading');
  await expect(outline).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const tops=(root:string)=>page.evaluate(selector=>['.dashboard-heading','.dashboard-today'].map(part=>Math.round(document.querySelector(`${selector} ${part}`)!.getBoundingClientRect().top)),root);
  const waiting=await tops('.dashboard-skeleton');
  release();
  await expect(page.locator('.dashboard-skeleton')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true,level:1})).toBeVisible();
  const arrived=await tops('main');
  arrived.forEach((top,index)=>expect(Math.abs(top-waiting[index]),`part ${index}: ${waiting} to ${arrived}`).toBeLessThanOrEqual(1));
});

test('the Body tile opens with its figures, never with an outline of them',async({page})=>{
  await page.route(/\/api\/body-records\?/,route=>route.fulfill({json:measured}));
  await page.goto('/');
  await expect(page.locator('.glance-body .glance-change').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.unroute(/\/api\/body-records\?/);
  await hold(page,/\/api\/body-records\?/);
  await page.addInitScript(()=>{
    const seen=window as unknown as {outlines:number};
    seen.outlines=0;
    new MutationObserver(()=>{if(document.querySelector('main .glance-body[aria-busy="true"]'))seen.outlines+=1;}).observe(document,{childList:true,subtree:true,attributes:true});
  });
  await page.reload();
  await expect(page.locator('.glance-body .glance-change').first()).toBeVisible();
  expect(await page.evaluate(()=>(window as unknown as {outlines:number}).outlines)).toBe(0);
});

test('a choice from the Add menu opens while the menu is still leaving, and Back closes only that',async({page})=>{
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Add',exact:true});
  await expect(sheet).toBeVisible();
  const together=await sheet.getByRole('button',{name:'Log weight',exact:true}).evaluate(async button=>{
    button.click();
    for(let frame=0;frame<120;frame++){
      await new Promise(requestAnimationFrame);
      const names=[...document.querySelectorAll('dialog[open]')].map(dialog=>document.getElementById(dialog.getAttribute('aria-labelledby')??'')?.textContent);
      if(names.includes('Log weight'))return names.includes('Add');
    }
    return null;
  });
  expect(together).toBe(true);
  const weight=page.getByRole('dialog',{name:'Log weight',exact:true});
  await expect(weight).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await page.goBack();
  await expect(weight).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true,level:1})).toBeVisible();
});

test('a body record is saved at once, and says how its upload is going',async({page})=>{
  await page.goto('/body');
  await page.locator('.body-measurements').getByRole('button',{name:'Add body record',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Add body record',exact:true});
  await dialog.getByLabel('Waist (cm)',{exact:true}).fill('79.4');
  const release=await hold(page,/\/api\/body-records\/(?!weight-context)[^/?]+$/);
  await dialog.getByRole('button',{name:'Save body record',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  const notice=page.locator('.body-draft-notice');
  await expect(notice).toContainText('on its way to the server');
  await expect(notice.getByRole('button')).toHaveCount(0);
  release();
  await expect(notice).toHaveCount(0);
  await expect(page.locator('.body-measurements')).toContainText('79.4');
});
