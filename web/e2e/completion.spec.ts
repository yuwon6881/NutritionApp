import {randomUUID} from 'node:crypto';
import {expect,test,type Page} from '@playwright/test';
import {signInApi} from './signIn';
import {ensureAcceptedPlan} from './helpers/acceptedPlan';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
const current=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const shifted=(days:number)=>new Date(Date.parse(`${current}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);

async function seed(page:Page,proteinGrams:number|null=null){
  expect((await page.request.post('/api/auth/dev-reset',{headers})).ok()).toBeTruthy();
  expect((await signInApi(page.request,proteinGrams==null?'test-alice':'blocked-protein-user')).ok()).toBeTruthy();
  const state=await (await page.request.get('/api/state')).json();
  expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'settings',recordId:state.id,expectedRevision:state.settings.revision,delete:false,data:{...state.settings,missingDayAction:'not_logged'}}})).ok()).toBeTruthy();
  expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'profile',recordId:state.id,expectedRevision:state.profileRevision,delete:false,data:{dateOfBirth:'1996-03-14',age:30,heightCm:175,weightKg:80,sex:'male',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',proteinGrams}}})).ok()).toBeTruthy();
  for(const date of [shifted(-45),shifted(-1),current]){
    expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'weight',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date,kg:80,context:null}}})).ok()).toBeTruthy();
  }
  expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'day',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date:shifted(-1),status:'not_logged'}}})).ok()).toBeTruthy();
  expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'entry',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date:current,time:'12:00',name:'Review meal',calories:300,protein:20,carbs:40,fat:6,fiber:null,source:'manual',quantity:1,unit:'serving'}}})).ok()).toBeTruthy();
  if(proteinGrams==null)await ensureAcceptedPlan(page.request);
  await page.goto('/');
}

for(const width of [390,768,1440])for(const theme of ['light','dark'] as const){
  test(`retained weights and Close/Back stay honest at ${width}px ${theme}`,async({page,context})=>{
    await page.setViewportSize({width,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await seed(page);
    await page.locator('.weight-history-card').scrollIntoViewIfNeeded();
    await page.getByLabel('Weight history period',{exact:true}).selectOption('all');
    await expect(page.locator(`.weigh-in-list time[datetime="${shifted(-45)}"]`)).toBeVisible();
    await context.setOffline(true);
    await page.locator('.weigh-in-row').first().getByRole('button',{name:/^More actions for weigh-in from /}).click();await page.getByRole('button',{name:'Edit weigh-in',exact:true}).click();
    await page.getByLabel('Weight (kg)',{exact:true}).fill('80.2');
    await page.getByRole('button',{name:'Update weigh-in',exact:true}).click();
    await expect(page.locator('.weigh-in-list').getByText('80.2 kg')).toBeVisible();
    await expect(page.getByText('Pending sync').first()).toBeVisible();
    await expect(page.locator(`.weigh-in-list time[datetime="${shifted(-45)}"]`)).toBeVisible();
    await context.setOffline(false);
    await page.getByRole('button',{name:'Food Log',exact:true}).click();
    await page.getByRole('button',{name:'Day options',exact:true}).click();
    await page.getByRole('menuitem',{name:'Bulk select',exact:true}).click();
    await page.locator('.food-time-card').filter({hasText:'Review meal'}).first().click();
    await page.getByRole('button',{name:'Edit selected food',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Edit food',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading',{name:'Edit food',exact:true})).not.toBeVisible();
    const launcher=page.getByRole('button',{name:'Log food',exact:true});
    await launcher.click();
    await page.getByRole('button',{name:'Manual entry',exact:true}).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'Manual entry',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Manual entry',exact:true}).click();
    await page.getByRole('button',{name:'Close dialog',exact:true}).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(launcher).toBeFocused();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  });
}

async function queueLength(page:Page){return page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('nutrition-local');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  try{return await new Promise<number>((resolve,reject)=>{const r=db.transaction('mutations').objectStore('mutations').getAll();r.onsuccess=()=>resolve(r.result.reduce((n,row)=>n+(row.queue?.length??0),0));r.onerror=()=>reject(r.error);});}finally{db.close();}
});}

test('a new terminal rejection permits the next independent write in the same drain',async({page,context})=>{
  await seed(page);
  await page.locator('.weight-history-card').scrollIntoViewIfNeeded();
  await expect(page.getByRole('button',{name:/^More actions for weigh-in from /}).first()).toBeVisible();
  // The seed's not-logging preference makes the app queue a decision for each of the ~43 unlogged
  // days since the oldest weigh-in, sent one at a time. Let that backlog sync first, so the drain
  // below carries only the two weigh-in edits rather than a variable remainder of day decisions.
  await expect.poll(async()=>{
    const state=await (await page.request.get('/api/state')).json() as {days?:{date:string}[]};
    return (state.days??[]).some(day=>day.date===shifted(-2))&&await queueLength(page)===0;
  },{timeout:30000}).toBe(true);
  await context.setOffline(true);
  for(const index of [0,1]){
    await page.locator('.weigh-in-row').nth(index).getByRole('button',{name:/^More actions for weigh-in from /}).click();await page.getByRole('button',{name:'Edit weigh-in',exact:true}).click();
    await page.getByLabel('Weight (kg)',{exact:true}).fill('80.2');
    await page.getByRole('button',{name:'Update weigh-in',exact:true}).click();
  }
  const calls:string[]=[];
  // Offline edits are retained quietly rather than reported as a connection failure.
  await expect(page.getByText('Saved on this device',{exact:true})).toBeVisible();
  const frozenTime=new Date(Date.now()+10000);
  await page.clock.install({time:frozenTime});
  // The installed clock keeps running until paused, so pausing at the install instant races real
  // time ("Cannot fast-forward to the past"); pause one second ahead instead.
  await page.clock.pauseAt(new Date(frozenTime.getTime()+1000));
  await page.route('**/api/sync',async route=>{
    if(route.request().postDataJSON().kind!=='weight'){await route.continue();return;}
    calls.push(route.request().postDataJSON().recordId);
    if(calls.length===1)await route.fulfill({status:400,json:{message:'Test terminal rejection'}});
    else await route.continue();
  });
  // Reconnecting starts the drain; no retry control is needed.
  await context.setOffline(false);
  let elapsed=0;
  await expect.poll(async()=>{await page.clock.runFor(1);elapsed++;return calls.length;},{timeout:10000}).toBe(2);
  // Allow only event-loop ticks, far short of a foreground or periodic retry.
  expect(elapsed).toBeLessThan(100);
  expect(calls[1]).not.toBe(calls[0]);
  // The rejected edit is dropped with a brief notice; nothing waits for review.
  await expect(page.getByText(/^Couldn’t apply the weigh-in for .+ The saved version was kept\.$/)).toBeVisible();
  await expect(page.getByText(/needs review/)).toHaveCount(0);
});

test('cached training remains visible while a refresh is pending',async({page})=>{
  // Dashboard only requests training for a known connection; model that consent in bootstrap.
  await page.route('**/api/bootstrap',async route=>{
    // This fixture changes the JSON, so it needs a full response on conditional refreshes too.
    const requestHeaders={...route.request().headers()};
    delete requestHeaders['if-none-match'];
    const response=await route.fetch({headers:requestHeaders});
    const state=await response.json();
    await route.fulfill({response,json:{...state,workoutConnected:true}});
  });
  const summary={id:'cached',status:'completed',localDate:current,startedAt:null,finishedAt:null,workoutName:'Cached training',muscleGroups:[],workingSetCount:4,externalVolumeKg:null,systemVolumeKg:null,averageRpe:null};
  let complete:()=>void=()=>{};
  const waiting=new Promise<void>(resolve=>{complete=resolve;});
  await page.route(/\/api\/training\/summary(?:\?.*)?$/,async route=>{
    if(new URL(route.request().url()).searchParams.get('cacheOnly')!=='true')await waiting;
    await route.fulfill({status:200,json:{summaries:[summary],workoutConnected:true,workoutWarning:null}});
  });
  try{
    await seed(page);
    await page.locator('.activity-card').getByRole('button',{name:'Next view: Workouts',exact:true}).click();
    await expect(page.getByText('Cached training',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Food Log',exact:true}).click();
    await page.getByRole('button',{name:'Dashboard',exact:true}).click();
    await expect.poll(async()=>(await (await page.request.get('/api/state')).json()).settings.activityView).toBe('workouts');
    await expect(page.getByRole('status').filter({hasText:'Refreshing…'})).toBeVisible();
    complete();
    await expect(page.getByText('Refreshing…',{exact:true})).not.toBeVisible();
    await page.reload();
    await expect(page.locator('.activity-card .swipe-carousel-slide:not([inert])')).toContainText('Cached training');
  }finally{
    // Release a held summary even after an assertion fails, then finish route callbacks before
    // Playwright closes this page. Otherwise a late route.fetch error can fail the next test.
    complete();
    await page.unrouteAll({behavior:'wait'});
  }
});

test('a settled empty Workout card refreshes quietly and lists up-next program days',async({page})=>{
  await page.route('**/api/bootstrap',async route=>{
    const requestHeaders={...route.request().headers()};
    delete requestHeaders['if-none-match'];
    const response=await route.fetch({headers:requestHeaders});
    const state=await response.json();
    await route.fulfill({response,json:{...state,workoutConnected:true}});
  });
  const upNext=[
    {id:'upcoming:a',status:'upcoming',localDate:current,startedAt:null,finishedAt:null,workoutName:'Full Body 2',muscleGroups:[],workingSetCount:0,externalVolumeKg:null,systemVolumeKg:null,averageRpe:null},
    {id:'upcoming:b',status:'upcoming',localDate:current,startedAt:null,finishedAt:null,workoutName:'Full Body 3',muscleGroups:[],workingSetCount:0,externalVolumeKg:null,systemVolumeKg:null,averageRpe:null},
  ];
  let complete:()=>void=()=>{};
  const waiting=new Promise<void>(resolve=>{complete=resolve;});
  await page.route(/\/api\/training\/summary(?:\?.*)?$/,async route=>{
    // The stored answer is an empty week; the live read, held here, finds the active program.
    const live=new URL(route.request().url()).searchParams.get('cacheOnly')!=='true';
    if(live)await waiting;
    await route.fulfill({status:200,json:{summaries:live?upNext:[],workoutConnected:true,workoutWarning:null,lastSuccessAt:new Date().toISOString()}});
  });
  try{
    await seed(page);
    await page.locator('.activity-card').getByRole('button',{name:'Next view: Workouts',exact:true}).click();
    // A known answer stays on screen during the refresh instead of a loading state.
    await expect(page.getByText('No workouts',{exact:true})).toBeVisible();
    await expect(page.getByText('Loading workouts',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('status').filter({hasText:'Refreshing…'})).toBeVisible();
    complete();
    const card=page.locator('.training-summary');
    await expect(card.getByText('Full Body 2',{exact:true})).toBeVisible();
    await expect(card.locator('.training-summary-row small').first()).toHaveText('Up next');
    await expect(card.getByText('Full Body 3',{exact:true})).toBeVisible();
  }finally{
    complete();
    await page.unrouteAll({behavior:'wait'});
  }
});

test('a stale stored Workout warning stays hidden until the live read answers',async({page})=>{
  let refreshed=false;
  await page.route('**/api/bootstrap',async route=>{
    const requestHeaders={...route.request().headers()};
    delete requestHeaders['if-none-match'];
    delete requestHeaders['If-None-Match'];
    const response=await route.fetch({headers:{...requestHeaders,'cache-control':'no-cache'}});
    const state=await response.json();
    await route.fulfill({
      status:200,
      headers:{
        ...response.headers(),
        etag:refreshed?'"refreshed-etag"':'"initial-etag"',
        'cache-control':'no-store',
      },
      json:{
        ...state,
        displayName:refreshed?'Refreshed nutrition':state.displayName,
        workoutConnected:true,
        workoutWarning:'Workout training summaries are temporarily unavailable. Try again later.',
      },
    });
  });
  let complete:()=>void=()=>{};
  const waiting=new Promise<void>(resolve=>{complete=resolve;});
  await page.route(/\/api\/training\/summary(?:\?.*)?$/,async route=>{
    if(new URL(route.request().url()).searchParams.get('cacheOnly')!=='true')await waiting;
    await route.fulfill({status:200,json:{summaries:[],workoutConnected:true,workoutWarning:null}});
  });
  try{
    const initialBootstrap=page.waitForResponse(r=>r.url().includes('/api/bootstrap'));
    await seed(page);
    await initialBootstrap;
    await expect(page.getByText('Loading workouts',{exact:true})).toBeVisible();
    await expect(page.getByText('Workout sync needs attention',{exact:true})).toHaveCount(0);
    await expect(page.getByText('No workouts',{exact:true})).toHaveCount(0);
    complete();
    await expect(page.getByText('No workouts',{exact:true})).toBeVisible();
    await expect(page.getByText('Workout sync needs attention',{exact:true})).toHaveCount(0);
    // Imported weights refresh bootstrap independently of the peer read. Its stored
    // outcome must not replace a newer successful live response.
    refreshed=true;
    const refreshBootstrap=page.waitForResponse(r=>r.url().includes('/api/bootstrap'));
    await page.evaluate(()=>window.dispatchEvent(new Event('nutrition:imported-weights')));
    await refreshBootstrap;
    await expect(page.locator('.account-name')).toHaveText('Refreshed nutrition');
    await expect(page.getByText('Workout sync needs attention',{exact:true})).toHaveCount(0);
  }finally{
    complete();
    await page.unrouteAll({behavior:'wait'});
  }
});

test('a protein override exceeding the energy budget blocks plan progression',async({page})=>{
  await seed(page,600);
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  for(const next of ['Activity','Goal','Details','Macros'])
    await page.getByRole('button',{name:`Next: ${next}`,exact:true}).click();
  await expect(page.getByText('Protein and fat exceed the calorie target. Review your protein override.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Next: Distribution',exact:true})).toBeDisabled();
});
