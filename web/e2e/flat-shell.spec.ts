import {test,expect,type APIRequestContext} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';

let session:Awaited<ReturnType<APIRequestContext['storageState']>>;
const current=todayInTestZone();
const daysAgo=(offset:number)=>{const day=new Date(`${current}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);return day.toISOString().slice(0,10);};
const iso=/\b20\d{2}-\d{2}-\d{2}\b/;

test.beforeAll(async({request})=>{
  const extraWeights=[];
  const extraEntries=[];
  for(let offset=8;offset>=7;offset--){
    extraWeights.push({date:daysAgo(offset),kg:81-offset*.1});
    extraEntries.push({date:daysAgo(offset),name:'Rolled oats',calories:380,protein:13,carbs:66,fat:7,quantity:1,unit:'serving',time:'08:00'});
  }
  session=await seedMobileUser(request,'flat-shell',[
    {name:'Rolled oats',calories:380,protein:13,carbs:66,fat:7,quantity:1,unit:'serving',time:'08:00'}
  ],{extraWeights,extraEntries});
});

async function noHorizontalOverflow(page:import('@playwright/test').Page){
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

for(const [width,theme] of [[390,'light'],[768,'dark'],[1440,'dark']] as const){
  test(`${theme} ${width}: shell, dates and flat grouping`,async({page,context})=>{
    await context.addCookies(session.cookies);
    await page.setViewportSize({width,height:900});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.goto('/');
    await expect(page.locator('.account-name')).toHaveText('flat-shell');

    // The account lives in the side navigation from 640 px; phones show the brand in the top bar instead.
    if(width>=640){
      // Ask AI opens a dialog, but it reads as one of the menu: same colour at rest, never the page marker.
      const menu=page.locator('.nav-desktop-items'),ask=menu.getByRole('button',{name:'Ask AI',exact:true});
      const color=(name:string)=>menu.getByRole('button',{name,exact:true}).evaluate(button=>getComputedStyle(button).color);
      expect(await color('Ask AI')).toBe(await color('Coach'));
      expect(await color('Ask AI')).not.toBe(await color('Dashboard'));
      const marker=()=>menu.locator('.selection-indicator-marker').evaluate(element=>(element as HTMLElement).style.transform);
      const before=await marker();
      await ask.click();
      const assistant=page.getByRole('dialog',{name:'Ask AI',exact:true});
      await expect(assistant).toBeVisible();
      expect(await marker()).toBe(before);
      await page.keyboard.press('Escape');
      await expect(assistant).toBeHidden();
      await expect(page.locator('.sidebar-account')).toBeVisible();
      await expect(page.locator('.topbar .topbar-ai')).toBeHidden();
      if(width>=1024)await expect(page.locator('.sidebar-account .account-name')).toBeVisible();
    }else{
      await expect(page.locator('.sidebar-account')).toBeHidden();
      await expect(page.locator('.topbar-brand')).toBeVisible();
    }
    await noHorizontalOverflow(page);

    // The Food Log date field spells the month; a numeric date reads as two different days.
    await page.locator('nav button:visible',{hasText:/^Food Log$/}).first().click();
    await expect(page.getByRole('heading',{name:'Food Log',level:1})).toBeVisible();
    const dateTrigger=page.getByRole('button',{name:'Choose food date'});
    await expect(dateTrigger).toContainText(/^[A-Z][a-z]{2} \d{1,2}, 20\d{2}/);
    await expect(dateTrigger).not.toContainText(/\d{2}\/\d{2}\/\d{4}/);
    // A slot's "+" never overlaps its time: under it beside the rail, at the end of its line on a phone.
    const slotRow=page.locator('.food-time-row').first();
    await slotRow.hover();
    const slotAdd=slotRow.locator('.food-slot-add').first();
    await expect(slotAdd).toBeVisible();
    await expect(slotAdd).toHaveCSS('opacity','1');
    const [labelBox,addBox]=[await slotRow.locator('.food-time-label-main').boundingBox(),await slotAdd.boundingBox()];
    if(width<640)expect(addBox!.x).toBeGreaterThanOrEqual(labelBox!.x+labelBox!.width);
    else expect(addBox!.y).toBeGreaterThanOrEqual(labelBox!.y+labelBox!.height-1);
    await noHorizontalOverflow(page);

    // Weigh-ins: flat rows in their own card, and the more icon is not red at rest.
    await page.locator('nav button:visible',{hasText:/^Dashboard$/}).first().click();
    await page.getByRole('button',{name:/^(Trend weight|Weight): /}).click();
    const row=page.locator('.weight-history-card .weigh-in-row').first();
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeVisible();
    expect(await row.evaluate(element=>getComputedStyle(element).borderLeftWidth)).toBe('0px');
    const more=await page.getByRole('button',{name:/^More actions for weigh-in from /}).first().evaluate(element=>getComputedStyle(element).color);
    const edit=await page.locator('.weigh-in-actions .button').first().evaluate(element=>getComputedStyle(element).color);
    expect(more).toBe(edit);
    await noHorizontalOverflow(page);

    // Body: with nothing on file each card says what it is for and offers the one action that starts it.
    await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
    await page.getByRole('button',{name:/^Body measurements and photos/}).click();
    await expect(page.getByText('No measurements yet',{exact:true})).toBeVisible();
    await expect(page.getByText('No photos yet',{exact:true})).toBeVisible();
    for(const name of ['Add body record','Add photo set'])await expect(page.getByRole('button',{name})).toBeVisible();
    // Comparing needs two records, so with none on file it is not offered.
    await expect(page.getByRole('button',{name:/^Compare/})).toHaveCount(0);
    await noHorizontalOverflow(page);

    // No visible text on the Dashboard shows an ISO date.
    await page.locator('nav button:visible',{hasText:/^Dashboard$/}).first().click();
    await expect(page.getByRole('heading',{name:'Dashboard',level:1})).toBeVisible();
    expect(await page.locator('main').innerText()).not.toMatch(iso);
    await noHorizontalOverflow(page);
  });
}

test('Quick add and Manual entry are quiet text actions beside the method tabs',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.locator('nav button:visible',{hasText:/^Food Log$/}).first().click();
  await page.getByRole('button',{name:/Log food/}).first().click();
  const quick=page.getByRole('button',{name:'Quick add'});
  const manual=page.getByRole('button',{name:'Manual entry'});
  await expect(quick).toBeVisible();
  // One row, 44 px targets, no filled background competing with the method tabs. The sheet slides in, so poll until it settles.
  await expect.poll(async()=>{const [q,m]=[await quick.boundingBox(),await manual.boundingBox()];return q&&m?Math.abs(q.y-m.y):Infinity;}).toBeLessThan(2);
  expect((await quick.boundingBox())!.height).toBeGreaterThanOrEqual(43.99);
  await page.mouse.move(0,0);
  await expect(quick).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
});
