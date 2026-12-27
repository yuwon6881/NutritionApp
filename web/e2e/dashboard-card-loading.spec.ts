import {expect,test,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';

// Requests answered by a service worker never reach page.route, and a first visit has no worker yet.
test.use({serviceWorkers:'block'});

const weightScript=/\/assets\/WeightProgressCard-[^/]*\.js/;
const weighInStyles=/\/assets\/WeightEntryDialog-[^/]*\.css/;

async function openWeightPage(page:Page,username:string){
  const session=await seedMobileUser(page.context().request,username,[]);
  await page.context().addCookies(session.cookies);
  await page.goto('/weight');
  await expect(page.getByRole('heading',{name:'Weight',exact:true,level:1})).toBeVisible();
}

/**
 * The other cards, and the food dialog fetched ahead of use, share files with the blocked card. One still on its way
 * when a test takes its block away, or goes offline, can stay unanswered, and every import that needs it then waits.
 */
const otherFilesLoaded=(page:Page)=>page.waitForLoadState('networkidle');

/** Marks this document, so a reload the person did not ask for is caught. */
const markDocument=(page:Page)=>page.evaluate(()=>{(window as {sameDocument?:boolean}).sameDocument=true;});
const isSameDocument=(page:Page)=>page.evaluate(()=>(window as {sameDocument?:boolean}).sameDocument===true);

const failedCard=(page:Page,title:string)=>page.locator('.lazy-card-failed').filter({hasText:`${title} could not load`});

test('a card whose code cannot be downloaded fails alone and loads on Try again',async({page})=>{
  await page.route(weightScript,route=>route.abort('connectionfailed'));
  await openWeightPage(page,'card-script');
  await otherFilesLoaded(page);
  const card=failedCard(page,'Weight');
  await expect(card).toBeVisible();
  await markDocument(page);
  await expect(page.locator('.weight-history-card')).toBeVisible();
  await expect(page.getByRole('button',{name:'Food Log',exact:true})).toBeVisible();
  await card.getByRole('button',{name:'Try again'}).click();
  await expect(card.getByRole('button',{name:'Try again'})).toBeEnabled();

  await page.unroute(weightScript);
  await card.getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('.weight-progress-card')).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(await isSameDocument(page)).toBe(true);
});

test('a card recovers with its styles after its stylesheet could not be downloaded',async({page})=>{
  await page.route(weighInStyles,route=>route.abort('connectionfailed'));
  await openWeightPage(page,'card-styles');
  await otherFilesLoaded(page);
  const card=failedCard(page,'Latest weigh-ins');
  await expect(card).toBeVisible();

  await page.unroute(weighInStyles);
  await card.getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('.weight-history-card')).toBeVisible();
  const styles=await page.evaluate(()=>[...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
    .filter(link=>link.href.includes('WeightEntryDialog')).map(link=>link.sheet?.cssRules.length??0));
  expect(styles).toHaveLength(1);
  expect(styles[0]).toBeGreaterThan(0);
});

test('cards that failed offline load by themselves on reconnecting',async({page,context})=>{
  const blocked=/\/assets\/(WeightProgressCard|WeightHistoryCard|HabitCalendars|FoodScanInbox)-/;
  await page.route(blocked,route=>route.abort('internetdisconnected'));
  await openWeightPage(page,'card-offline');
  await otherFilesLoaded(page);
  await context.setOffline(true);
  for(const title of ['Weight','Latest weigh-ins','Calendar'])await expect(failedCard(page,title)).toBeVisible();
  await page.unroute(blocked);
  await context.setOffline(false);
  await expect(page.locator('.weight-progress-card')).toBeVisible();
  await expect(page.locator('.weight-history-card')).toBeVisible();
  await expect(page.getByText('could not load')).toHaveCount(0);
});

test('a card missing because a newer version is live reloads the page once',async({page})=>{
  let opened=0;
  page.on('request',request=>{if(request.isNavigationRequest())opened++;});
  await page.route(weightScript,route=>route.fulfill({status:404,body:''}));
  // The page asks hosting which build is current; only that background read sees the newer one.
  await page.route(url=>url.pathname==='/',async route=>{
    if(route.request().isNavigationRequest())return route.fallback();
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace(/\/assets\/index-[^"']+\.js/g,'/assets/index-newer.js')});
  });
  const session=await seedMobileUser(page.context().request,'card-outdated',[]);
  await page.context().addCookies(session.cookies);
  await page.goto('/weight');
  await expect.poll(()=>opened).toBe(2);
  await expect(failedCard(page,'Weight')).toBeVisible();
  // Still missing after the reload, so asking again must not reload a second time.
  await failedCard(page,'Weight').getByRole('button',{name:'Try again'}).click();
  await expect(failedCard(page,'Weight').getByRole('button',{name:'Reload app'})).toBeVisible();
  expect(opened).toBe(2);
});
