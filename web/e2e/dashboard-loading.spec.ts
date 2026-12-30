import {readdirSync,readFileSync} from 'node:fs';
import {expect,test,type APIRequestContext,type Page,type Route} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {DETAIL_PAGES} from './helpers/boundary-support';

// Requests answered by a service worker never reach page.route, and a first visit has no worker yet.
test.use({serviceWorkers:'block'});

let session:Awaited<ReturnType<APIRequestContext['storageState']>>;
const daysAgo=(offset:number)=>{const day=new Date(`${todayInTestZone()}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);return day.toISOString().slice(0,10);};
const steps={status:'connected',connectedAt:'2026-01-01T00:00:00Z',lastSyncedAt:'2026-01-01T00:00:00Z',freshness:'fresh',
  days:Array.from({length:30},(_,index)=>({date:daysAgo(29-index),count:6000+index*100}))};
const measured={records:[0,14].map((age,index)=>({id:`00000000-0000-4000-8000-00000000000${index+1}`,revision:1,deleted:false,date:daysAgo(age),
  measurements:{bodyFatPercent:18+index,waistCm:80+index,hipsCm:95+index},photos:[],weightContext:null})),nextCursor:null,hasMore:false};

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'dashboard-loading',[{name:'Chicken bowl',time:'12:30',calories:640,protein:46,carbs:68,fat:18}]);
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

type Answer=(route:Route)=>Promise<void>;
/** Holds the answers the Dashboard's cards wait for until they are let go. */
async function hold(page:Page,answers:{steps?:Answer;body?:Answer;summary?:Answer}={}){
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const routes:[RegExp,Answer][]=[
    [/\/api\/integrations\/google-health\/sync$/,answers.steps??(route=>route.fulfill({json:steps}))],
    [/\/api\/body-records\?/,answers.body??(route=>route.fulfill({json:measured}))],
    [/\/api\/progress\/summary/,answers.summary??(route=>route.continue())],
  ];
  for(const [url,answer] of routes)await page.route(url,async route=>{await gate;await answer(route);});
  return release;
}

const heights=(page:Page)=>page.locator('.glance > .panel').evaluateAll(tiles=>tiles.map(tile=>Math.round(tile.getBoundingClientRect().height)));

for(const width of [390,1440])test(`the tiles keep their size while their figures load at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  const release=await hold(page);
  await page.goto('/');
  const activity=page.getByRole('button',{name:'Steps today: loading. Open details',exact:true});
  await expect(activity).toBeVisible();
  // A tile that waits already holds its seven columns, and never claims that nothing is connected or measured.
  await expect(activity.locator('.glance-bars > [data-status="waiting"]')).toHaveCount(7);
  await expect(page.getByRole('button',{name:'Trend weight: loading. Open details',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Body measurements and photos: loading. Open details',exact:true})).toBeVisible();
  await expect(page.locator('.glance')).not.toContainText(/Not connected|Not available|No measurements/);
  const waiting=await heights(page);
  release();
  await expect(page.getByRole('button',{name:/^Steps today: [\d,]+\. Open details$/})).toBeVisible();
  await expect(page.locator('.glance-body .glance-change').first()).toContainText('−1');
  await expect(page.locator('.glance .skeleton-block, .glance .line-outline, .glance [data-status="waiting"]')).toHaveCount(0);
  expect(await heights(page)).toEqual(waiting);
});

for(const [path,card] of [['/weight','.weight-progress-card .energy-stats dd'],['/energy','.energy-progress-card .energy-stats dd'],['/activity','.steps-card .energy-stats dd'],['/body','.body-figures dd']] as const)
for(const width of [390,1440])test(`${path} at ${width}: what arrives takes the place of its outline`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  const release=await hold(page);
  await page.goto(path);
  await expect(page.locator('main .skeleton-block').first()).toBeVisible();
  // The cards' own code is in before the answers are let go, so only the answers can move anything.
  await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible();
  await page.waitForLoadState('load');
  await page.evaluate(()=>document.fonts.ready);
  await expect(page.locator('main .dashboard-wide-card').first()).toBeVisible();
  await page.waitForTimeout(600);
  await page.evaluate(()=>{
    const page=window as unknown as {shifts:{value:number;nodes:string[]}[]};
    page.shifts=[];
    type Shift=PerformanceEntry&{value:number;sources?:{node?:Element;previousRect:DOMRect;currentRect:DOMRect}[]};
    new PerformanceObserver(list=>{for(const entry of list.getEntries() as Shift[])page.shifts.push({value:entry.value,
      nodes:(entry.sources??[]).map(({node,previousRect,currentRect})=>`${node?.nodeName} ${node?.className} ${Math.round(previousRect.y)}+${Math.round(previousRect.height)} to ${Math.round(currentRect.y)}+${Math.round(currentRect.height)}`)});}).observe({type:'layout-shift'});
  });
  release();
  await expect(page.locator(card).first()).toBeVisible();
  await expect(page.locator('main .skeleton-block')).toHaveCount(0);
  await page.waitForTimeout(400);
  const shifts=await page.evaluate(()=>(window as unknown as {shifts:{value:number;nodes:string[]}[]}).shifts);
  expect(shifts.reduce((sum,shift)=>sum+shift.value,0),JSON.stringify(shifts)).toBeLessThan(.02);
});

// A card's stylesheet and code are separate files, so on a slow phone the styles can land on its outline first.
for(const width of [390,768,1440])test(`the styles of a card that is still loading leave its outline as it was at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.route(/\/assets\/(HabitCalendars|WeekNutritionCard)-[^/]+\.js$/,()=>{ /* The code never arrives. */ });
  await page.goto('/energy');
  const outlines=page.locator('.detail-energy > :is(.week-nutrition,.habit-calendar)[aria-busy="true"]');
  await expect(outlines).toHaveCount(2);
  const sizes=()=>outlines.evaluateAll(cards=>cards.map(card=>[card,card.lastElementChild!].map(part=>Math.round(part.getBoundingClientRect().height))));
  await page.evaluate(()=>document.fonts.ready);
  const before=await sizes();
  const styles=readdirSync('dist/assets').filter(file=>/^(HabitCalendars|WeekNutritionCard)-.*\.css$/.test(file));
  expect(styles).toHaveLength(2);
  for(const file of styles)await page.addStyleTag({content:readFileSync(`dist/assets/${file}`,'utf8')});
  expect(await sizes()).toEqual(before);
});

test('nothing yet, and nothing reachable, are said apart from loading',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  // First what is out of reach: this device holds nothing yet that could stand in.
  (await hold(page,{steps:route=>route.abort('connectionfailed'),body:route=>route.abort('connectionfailed')}))();
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Activity: not available. Open details',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Body measurements and photos: not available. Open details',exact:true})).toBeVisible();
  await page.getByRole('button',{name:DETAIL_PAGES.Activity.tile}).click();
  await expect(page.locator('.steps-card')).toContainText('Steps could not load');
  await page.unrouteAll();
  (await hold(page,{
    steps:route=>route.fulfill({json:{...steps,days:[]}}),
    body:route=>route.fulfill({json:{records:[],nextCursor:null,hasMore:false}}),
  }))();
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Steps today: no steps yet. Open details',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Body measurements and photos: no measurements. Open details',exact:true})).toBeVisible();
});

test('the last Body figures stand on the tile from the next opening on, also when they cannot be read again',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  (await hold(page))();
  await page.goto('/');
  const change=page.locator('.glance-body .glance-change').first();
  await expect(change).toContainText('−1');
  await page.waitForLoadState('networkidle');
  await page.unrouteAll();
  // Held for good: only what the device kept can fill the tile.
  const release=await hold(page,{body:route=>route.abort('connectionfailed')});
  await page.reload();
  await expect(change).toContainText('−1');
  release();
  await page.waitForLoadState('networkidle');
  await expect(change).toContainText('−1');
  await expect(page.locator('.glance-body')).not.toContainText('Not available');
});

test('a tile opens straight onto its cards once their code is in',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const release=await hold(page);release();
  await page.goto('/');
  await expect(page.getByRole('button',{name:/^Trend weight: [\d.]+ kg/})).toBeVisible();
  await page.waitForLoadState('networkidle');
  for(const [name,first] of [['Weight','.weight-progress-card .bar-chart-plot'],['Energy','.week-nutrition .week-day'],['Activity','.steps-card .bar-chart-plot'],['Body','.body-figures .body-figure']] as const){
    const opened=await page.evaluate(([label,selector])=>new Promise<{here:boolean;outlines:number}>(resolve=>{
      const tile=[...document.querySelectorAll<HTMLElement>('.glance > .panel')].find(button=>new RegExp(label).test(button.getAttribute('aria-label')!))!;
      tile.click();
      // The page is committed within the click, before the browser draws anything of it.
      requestAnimationFrame(()=>resolve({here:Boolean(document.querySelector(selector)),outlines:document.querySelectorAll('main .chart-card-skeleton-bar').length}));
    }),[DETAIL_PAGES[name].tile.source,first] as const);
    expect(opened,name).toEqual({here:true,outlines:0});
    await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
    await expect(page.locator('[data-page-heading]')).toHaveText('Dashboard');
  }
});
