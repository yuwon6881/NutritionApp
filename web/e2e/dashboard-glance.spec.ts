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
  test(`${theme} ${width}: the Dashboard shows each measure with how it compares, and stays short`,async({page},testInfo)=>{
    await page.setViewportSize({width,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.goto('/');
    await expect(page.locator('.energy-ring .ring-value')).toHaveText('1,860');
    await expect(tile(page,'Weight').locator('.glance-figure')).toHaveText(/^80\.\d kg$/);
    await expect(tile(page,'Activity').locator('.glance-figure')).toHaveText('9,000');
    await expect(tile(page,'Activity').locator('.glance-note')).toHaveText('7,250 daily average');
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
    expect(words).toBeLessThanOrEqual(75);
    // Charts are drawn in the theme's own colours, never in grey.
    const [bars,accent]=await page.evaluate(()=>{
      const probe=document.body.appendChild(document.createElement('i'));
      probe.style.color='var(--primary)';
      const accent=getComputedStyle(probe).color;
      probe.remove();
      return [[...new Set([...document.querySelectorAll('.glance-bars i')].map(bar=>getComputedStyle(bar).backgroundColor))],accent] as const;
    });
    expect(bars).toEqual([accent]);

    // From 900 px the tiles share a row and a height; below it they are the rows of one card.
    const boxes=await page.locator(':is(.glance-week,.glance-weight,.glance-activity)').evaluateAll(tiles=>tiles.map(element=>{const {x,y,height}=element.getBoundingClientRect();return {x,y,height};}));
    expect(boxes).toHaveLength(3);
    for(const box of boxes.slice(1)){
      if(width>=900){
        expect(Math.abs(box.y-boxes[0].y)).toBeLessThanOrEqual(1);
        expect(Math.abs(box.height-boxes[0].height)).toBeLessThanOrEqual(1);
      }else expect(Math.abs(box.x-boxes[0].x)).toBeLessThanOrEqual(1);
    }
    if(width<900){
      const rows=await page.locator('.glance > .panel:not(.glance-goal)').evaluateAll(all=>all.map(element=>{const {top,bottom}=element.getBoundingClientRect();return {top,bottom};}));
      for(const [index,row] of rows.slice(1).entries())expect(Math.abs(row.top-rows[index].bottom)).toBeLessThanOrEqual(1);
    }
    await expect(tile(page,'Energy').locator('.glance-bars > span')).toHaveCount(7);
    // The average named beside the steps is the line across them, and the target is the line across the energy.
    await expect(tile(page,'Activity').locator('.glance-target')).toHaveCount(1);
    await expect(tile(page,'Energy').locator('.glance-target')).toHaveCount(1);
    await expect(tile(page,'Weight').locator('.sparkline polyline')).toBeVisible();
    await debugScreenshot(page,{path:testInfo.outputPath(`glance-${theme}-${width}.png`),fullPage:true,animations:'disabled'});
  });
}

test('a target that changed during the week is one line that steps between the two days',async({page},testInfo)=>{
  // A bulk until three days ago, then a cut.
  const plan=(start:string,end:string,calories:number)=>({start,end,calories,weeklyCalories:calories*7,dailyCalories:null,protein:null,carbs:null,fat:null});
  await page.route('**/api/bootstrap',async route=>{
    const headers={...route.request().headers()};
    delete headers['if-none-match'];
    const response=await route.fetch({headers});
    await route.fulfill({response,json:{...await response.json(),acceptedTargetIntervals:[plan(daysAgo(30),daysAgo(3),2800),plan(daysAgo(2),daysAgo(-30),2000)]}});
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  const line=tile(page,'Energy').locator('.glance-target path');
  for(const [width,theme] of [[320,'dark'],[390,'light'],[768,'dark'],[1440,'light']] as const){
    await page.setViewportSize({width,height:900});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.goto('/');
    await expect(line).toHaveCount(1);
    await expect(line).toHaveAttribute('d',/^M[^M]+$/);
    const drawn=await line.evaluate((path:SVGPathElement)=>{
      const matrix=path.getScreenCTM()!;
      const length=path.getTotalLength();
      const points=Array.from({length:401},(_,index)=>path.getPointAtLength(length*index/400).matrixTransform(matrix));
      const columns=[...path.closest('.glance-bars')!.querySelectorAll('.glance-column')].map(column=>{const {left,right,top,bottom}=column.getBoundingClientRect();return {left,right,top,bottom};});
      // The line's height over each column: one level from edge to edge.
      const levels=columns.map(({left,right})=>{const inside=points.filter(point=>point.x>=left&&point.x<=right).map(point=>point.y);return [Math.min(...inside),Math.max(...inside)];});
      return {columns,levels,from:points[0].x,to:points.at(-1)!.x};
    });
    for(const [low,high] of drawn.levels)expect(high-low).toBeLessThanOrEqual(.5);
    const [before,after]=[drawn.levels[3][0],drawn.levels[4][0]];
    for(const [index,[level]] of drawn.levels.entries())expect(Math.abs(level-(index<4?before:after))).toBeLessThanOrEqual(.5);
    // The higher target leaves its usual room above, the lower one stands in proportion, both over the same baseline.
    const {top,bottom}=drawn.columns[0];
    const plot=bottom-1-top;
    expect(Math.abs(bottom-1-before-plot/1.2)).toBeLessThanOrEqual(.75);
    expect(Math.abs(bottom-1-after-plot/1.2*2000/2800)).toBeLessThanOrEqual(.75);
    // It covers the first and the last column whole.
    expect(drawn.from).toBeLessThanOrEqual(drawn.columns[0].left);
    expect(drawn.to).toBeGreaterThanOrEqual(drawn.columns[6].right);
    await debugScreenshot(page,{path:testInfo.outputPath(`target-change-${theme}-${width}.png`),fullPage:true,animations:'disabled'});
  }
});

test('on the narrowest phone every figure stays on one line with its unit',async({page})=>{
  await page.setViewportSize({width:320,height:844});
  await page.goto('/');
  await expect(tile(page,'Weight').locator('.glance-figure')).toHaveText(/^80\.\d kg$/);
  await expect(tile(page,'Activity').locator('.glance-figure')).toHaveText('9,000');
  const heights=await page.locator(':is(.glance-week,.glance-weight,.glance-activity) .glance-figure').evaluateAll(all=>all.map(element=>element.getBoundingClientRect().height));
  expect(Math.max(...heights)-Math.min(...heights)).toBeLessThanOrEqual(1);
});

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

for(const size of ['150%','200%'])test(`with text at ${size} the day stays inside its card, its three bars on one line`,async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.locator('.energy-ring .ring-value')).toHaveText('1,860');
  await page.evaluate(value=>{document.documentElement.style.fontSize=value;},size);
  const {card,figures,bars}=await page.evaluate(()=>{
    const box=(element:Element)=>{const {left,right,top}=element.getBoundingClientRect();return {left,right,top};};
    return {card:box(document.querySelector('.today-nutrition-card')!),figures:box(document.querySelector('.day-figures')!),bars:[...document.querySelectorAll('.today-nutrition-card .macro-bar')].map(bar=>box(bar).top)};
  });
  expect(figures.left).toBeGreaterThanOrEqual(card.left);
  expect(figures.right).toBeLessThanOrEqual(card.right);
  expect(bars).toHaveLength(3);
  expect(Math.max(...bars)-Math.min(...bars)).toBeLessThanOrEqual(1);
  // Nor do the names over the bars run into each other, on the narrowest phone either.
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});
    const spill=await page.locator('.today-nutrition-card .macro-name').evaluateAll(names=>names.map(name=>{
      const text=document.createRange();text.selectNodeContents(name);
      return text.getBoundingClientRect().right-name.closest('.macro')!.getBoundingClientRect().right;
    }));
    expect(spill).toHaveLength(3);
    expect(Math.max(...spill)).toBeLessThanOrEqual(0);
  }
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

test.describe('with the Workout app connected',()=>{
  test.beforeEach(async({page})=>{
    await page.route('**/api/bootstrap',async route=>{
      const headers={...route.request().headers()};
      delete headers['if-none-match'];
      const response=await route.fetch({headers});
      await route.fulfill({response,json:{...await response.json(),workoutConnected:true}});
    });
    await page.route(/\/api\/training\/summary/,route=>route.fulfill({json:{workoutConnected:true,workoutWarning:null,lastSuccessAt:new Date().toISOString(),
      summaries:['Upper','Lower','Full body'].map((workoutName,index)=>({id:workoutName,status:index?'upcoming':'completed',localDate:daysAgo(1),actualDate:index?null:daysAgo(1),startedAt:null,finishedAt:index?null:`${daysAgo(1)}T08:00:00Z`,workoutName,muscleGroups:[],workingSetCount:index?0:14,externalVolumeKg:null,systemVolumeKg:null,averageRpe:null,programWeek:1,programPosition:index+1}))}}));
    await page.emulateMedia({reducedMotion:'reduce'});
  });

  test('the Steps tile lands on the steps and the Workouts tile on the workouts',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto('/');
    const workouts=page.getByRole('button',{name:'Workouts: Lower, up next, 1 of 3 done. Open details',exact:true});
    await expect(workouts).toBeVisible();
    await tile(page,'Activity').click();
    await expect(page.locator('.steps-card .chart-readout')).toContainText('9,000');
    await expect(page.locator('.steps-card')).toBeInViewport({ratio:.5});
    await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
    await workouts.click();
    const card=page.locator('.training-summary');
    await expect(card.locator('.workout-row')).toHaveCount(3);
    await expect(card.getByRole('heading',{name:'Workouts',exact:true})).toBeInViewport();
    await expect(card.locator('.workout-progress')).toBeInViewport();
  });
});
