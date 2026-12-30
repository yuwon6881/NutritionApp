import {expect,test,type APIRequestContext,type Page} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';

// Requests answered by a service worker never reach page.route.
test.use({serviceWorkers:'block'});

let session:Awaited<ReturnType<APIRequestContext['storageState']>>;
const daysAgo=(offset:number)=>{const day=new Date(`${todayInTestZone()}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);return day.toISOString().slice(0,10);};

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'dashboard-refresh',[{name:'Chicken bowl',time:'12:30',calories:640,protein:46,carbs:68,fat:18}]);
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

/** Saves a copy from before yesterday on the device, then opens it with the server still to answer. */
async function openSavedCopy(page:Page){
  let saved=false,release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/bootstrap',async route=>{
    const headers={...route.request().headers()};
    delete headers['if-none-match'];
    const response=await route.fetch({headers});
    const answer=await response.json() as {entries:{date:string}[];revision:number};
    if(saved)await gate;
    else{answer.entries=answer.entries.filter(entry=>entry.date<daysAgo(1));answer.revision-=1;}
    await route.fulfill({response,json:answer});
  });
  await page.goto('/');
  const ring=page.locator('.today-nutrition-card .energy-ring');
  await expect(ring).toHaveAttribute('aria-label',/, 0 of [\d,]+ kcal logged$/);
  // The copy without yesterday's food asks about yesterday once the server has given that answer.
  await expect(page.locator('.missed-days')).toBeVisible();
  saved=true;
  await page.reload();
  await expect(ring).toHaveAttribute('aria-label',/, 0 of [\d,]+ kcal logged$/);
  return {release,ring};
}

for(const width of [390,1440])test(`a saved copy says it is being checked, then moves to the new figures at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const {release,ring}=await openSavedCopy(page);
  const card=page.locator('.today-nutrition-card');
  await expect(card.locator('.working-line')).toBeVisible();
  await expect(page.locator('.dashboard-date')).toHaveAttribute('data-updating','true');
  await expect(page.locator('.dashboard-updating')).toHaveCSS('opacity','1');
  await expect(page.locator('.dashboard-heading').getByRole('status')).toHaveText('Updating your figures');
  // One sign is enough: the top bar's own indicator stays out of it.
  await expect(page.locator('.topbar-activity-indicator')).toHaveCount(0);
  // No past day is asked about from a copy that may lack its food.
  await expect(page.locator('.missed-days')).toHaveCount(0);

  const height=(await card.boundingBox())!.height;
  await ring.evaluate(element=>{
    const seen:string[]=[];
    (window as unknown as {seen:string[]}).seen=seen;
    new MutationObserver(()=>seen.push(element.querySelector('.ring-value')!.textContent!)).observe(element,{subtree:true,characterData:true,childList:true});
  });
  release();
  // The spoken figures are the answer at once; the drawn one passes through the numbers between.
  await expect(ring).toHaveAttribute('aria-label',/, 640 of [\d,]+ kcal logged$/);
  await expect(card.locator('.working-line')).toHaveCount(0);
  const left=(await ring.getAttribute('aria-label'))!.split(' ')[0];
  await expect(ring.locator('.ring-value')).toHaveText(left);
  const seen=await page.evaluate(()=>(window as unknown as {seen:string[]}).seen);
  expect(new Set(seen).size).toBeGreaterThan(3);
  await expect(page.locator('.dashboard-date')).not.toHaveAttribute('data-updating');
  await expect(page.locator('.dashboard-updating')).toHaveCSS('opacity','0');
  await expect(page.locator('.missed-days')).toHaveCount(0);
  expect((await card.boundingBox())!.height).toBe(height);
});

test('reduced motion shows the new figures without counting to them',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const {release,ring}=await openSavedCopy(page);
  await expect(page.locator('.dashboard-heading').getByRole('status')).toHaveText('Updating your figures');
  await ring.evaluate(element=>{
    const seen:string[]=[];
    (window as unknown as {seen:string[]}).seen=seen;
    new MutationObserver(()=>seen.push(element.querySelector('.ring-value')!.textContent!)).observe(element,{subtree:true,characterData:true,childList:true});
  });
  release();
  await expect(ring).toHaveAttribute('aria-label',/, 640 of [\d,]+ kcal logged$/);
  await page.waitForTimeout(300);
  expect(new Set(await page.evaluate(()=>(window as unknown as {seen:string[]}).seen)).size).toBe(1);
});

test('a server that cannot be reached leaves the saved copy, without the sign, and still asks about a past day',async({page})=>{
  await openSavedCopy(page);
  await page.unrouteAll({behavior:'ignoreErrors'});
  await page.route('**/api/bootstrap',route=>route.abort());
  await page.route('**/api/revisions',route=>route.abort());
  await page.reload();
  await expect(page.locator('.missed-days')).toBeVisible();
  await expect(page.locator('.today-nutrition-card .working-line')).toHaveCount(0);
  await expect(page.locator('.dashboard-heading').getByRole('status')).toHaveText('');
});

test('coming back after a while says so too, and an ordinary check stays silent',async({page})=>{
  await page.clock.install();
  let checks=0,release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let held=false;
  await page.route('**/api/revisions',async route=>{checks++;if(held)await gate;await route.continue();});
  await page.goto('/');
  const status=page.locator('.dashboard-heading').getByRole('status');
  await expect(page.locator('.today-nutrition-card .energy-ring')).toHaveAttribute('aria-label',/, 640 of [\d,]+ kcal logged$/);
  await expect(status).toHaveText('');
  held=true;
  // Half a minute later the figures are still known to be right, so the check runs unseen.
  await page.clock.fastForward(31_000);
  await expect.poll(()=>checks).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  await expect(status).toHaveText('');
  await page.clock.fastForward(6*60_000);
  await expect(status).toHaveText('Updating your figures');
  release();
  await expect(status).toHaveText('');
  await expect(page.locator('.today-nutrition-card .working-line')).toHaveCount(0);
});
