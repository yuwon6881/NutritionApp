import {debugScreenshot} from './helpers/screenshots';
import {expect,test,type APIRequestContext,type Page} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {assertContained,assertDashboardTiles,DETAIL_PAGES} from './helpers/boundary-support';

let session:Awaited<ReturnType<APIRequestContext['storageState']>>;
const daysAgo=(offset:number)=>{const day=new Date(`${todayInTestZone()}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);return day.toISOString().slice(0,10);};

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'dashboard-glance',[{name:'Chicken bowl',time:'12:30',calories:640,protein:46,carbs:68,fat:18}]);
});

test.beforeEach(async({context,page})=>{
  await context.addCookies(session.cookies);
  await page.route('**/api/integrations/google-health/sync',route=>route.fulfill({json:{
    status:'connected',connectedAt:'2026-01-01T00:00:00Z',lastSyncedAt:new Date().toISOString(),freshness:'fresh',
    days:Array.from({length:7},(_,index)=>({date:daysAgo(6-index),count:6000+index*500})),
  }}));
});

const tile=(page:Page,name:keyof typeof DETAIL_PAGES)=>page.getByRole('button',{name:DETAIL_PAGES[name].tile});

for(const [width,theme] of [[320,'light'],[390,'dark'],[768,'light'],[900,'dark'],[1440,'dark']] as const){
  test(`${theme} ${width}: the Dashboard shows one figure per measure and nothing to read`,async({page},testInfo)=>{
    await page.setViewportSize({width,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.goto('/');
    await expect(page.locator('.energy-ring .ring-value')).toHaveText('1,860');
    await expect(tile(page,'Weight').locator('.glance-figure')).toHaveText(/^80\.\d kg$/);
    await expect(tile(page,'Activity').locator('.glance-figure')).toHaveText('9,000');
    await assertDashboardTiles(page);

    // Charts, lists, calendars and pickers are on the pages behind the tiles.
    await expect(page.locator('main').locator('table, select, .bar-chart-plot, .weigh-in-row, .habit-calendar, .view-tabs')).toHaveCount(0);
    // The words that are drawn, spoken-only text left out.
    const words=await page.locator('.dashboard-cards').evaluate(root=>{
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      let count=0;
      while(walker.nextNode()){
        const node=walker.currentNode;
        if(node.parentElement!.closest('.sr-only'))continue;
        count+=node.textContent!.match(/\p{L}+/gu)?.length??0;
      }
      return count;
    });
    expect(words).toBeLessThanOrEqual(36);

    // From 900 px the tiles share a row and a height; below it they are one list.
    const boxes=await page.locator('.glance-tile').evaluateAll(tiles=>tiles.map(element=>{const {x,y,height}=element.getBoundingClientRect();return {x,y,height};}));
    expect(boxes).toHaveLength(3);
    for(const box of boxes.slice(1)){
      if(width>=900){
        expect(Math.abs(box.y-boxes[0].y)).toBeLessThanOrEqual(1);
        expect(Math.abs(box.height-boxes[0].height)).toBeLessThanOrEqual(1);
      }else expect(Math.abs(box.x-boxes[0].x)).toBeLessThanOrEqual(1);
    }
    await expect(tile(page,'Energy').locator('.glance-bars > span')).toHaveCount(7);
    await expect(tile(page,'Weight').locator('.glance-line polyline')).toBeVisible();
    await debugScreenshot(page,{path:testInfo.outputPath(`glance-${theme}-${width}.png`),fullPage:true,animations:'disabled'});
  });
}

test('enlarged text stays inside every tile',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(tile(page,'Weight').locator('.glance-figure')).toHaveText(/^80\.\d kg$/);
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
  const outside=await page.locator('.glance > .panel').evaluateAll(tiles=>tiles.flatMap(element=>{
    const edge=element.getBoundingClientRect();
    return [...element.querySelectorAll('span, small, strong, svg')].filter(part=>{
      const box=part.getBoundingClientRect();
      return box.width>0&&(box.right>edge.right||box.left<edge.left);
    }).map(part=>`${element.className}: ${part.textContent||part.tagName}`);
  }));
  expect(outside).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('each tile opens its page from the keyboard, and Back returns to the Dashboard',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  for(const name of ['Energy','Weight','Activity','Body'] as const){
    await tile(page,name).focus();
    await page.keyboard.press('Enter');
    const heading=page.locator('[data-page-heading]');
    await expect(heading).toHaveText(name);
    await expect(heading).toBeFocused();
    await expect(page.locator(DETAIL_PAGES[name].card)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}$`));
    await expect(page.getByRole('button',{name:'Dashboard',exact:true}).first()).toHaveAttribute('aria-current','page');
    await assertContained(page);
    // An address of its own: the same page opens again after a reload.
    await page.reload();
    await expect(heading).toHaveText(name);
    await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
    await expect(heading).toHaveText('Dashboard');
  }
});

test('a page opened by its address goes back to the Dashboard, not out of the app',async({page})=>{
  await page.goto('/weight');
  await expect(page.locator('[data-page-heading]')).toHaveText('Weight');
  await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
  await expect(page.locator('[data-page-heading]')).toHaveText('Dashboard');
  await expect(page).toHaveURL(/\/$/);
});
