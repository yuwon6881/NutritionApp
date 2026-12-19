import {randomUUID} from 'node:crypto';
import {expect,test,type APIRequestContext,type Locator} from '@playwright/test';
import {signInApi} from './signIn';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
const current=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const daysAgo=(offset:number)=>{const d=new Date(`${current}T12:00:00Z`);d.setUTCDate(d.getUTCDate()-offset);return d.toISOString().slice(0,10);};

async function saveProfileAndAccept(request:APIRequestContext,userId:string,expectedRevision:number,profile:Record<string,unknown>){
  const saved=await request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'profile',recordId:userId,expectedRevision,delete:false,data:profile}});
  expect(saved.ok(),await saved.text()).toBeTruthy();
  const preview=await (await request.get('/api/coach/preview')).json();
  const accepted=await request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision:preview.revision}});
  expect(accepted.ok(),await accepted.text()).toBeTruthy();
}

const activeSlide=(card:Locator)=>card.locator('.swipe-carousel-slide:not([inert])');
const showView=async(card:Locator,index:number)=>{
  await card.locator('.swipe-carousel-track').evaluate((track,n)=>track.scrollTo({left:track.clientWidth*n,behavior:'instant'}),index);
  await expect(card.locator('.swipe-carousel-slide').nth(index)).not.toHaveAttribute('inert');
};

test('Energy card Coaching guidance choice survives mid-tween tap, resize, navigation, and reload',async({page,request,context})=>{
  expect((await request.post('/api/auth/dev-reset',{headers})).ok()).toBeTruthy();
  const session=await signInApi(request,'energy-view-persist');
  expect(session.ok(),await session.text()).toBeTruthy();
  const state=await (await request.get('/api/state')).json();
  await saveProfileAndAccept(request,state.id,state.profileRevision,{
    dateOfBirth:'1996-05-10',age:30,heightCm:175,weightKg:80,sex:'male',activity:1.4,goal:'lose',
    goalRatePercent:-0.5,targetWeightKg:75,phaseStartWeightKg:80,maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'weight',
  });
  for(let offset=7;offset>=0;offset--){
    const date=daysAgo(offset);
    await request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'weight',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date,kg:80-offset*0.05}}});
    await request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'entry',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date,name:'Meal',calories:2000,protein:130,carbs:200,fat:70,quantity:1,unit:'serving',time:'12:00'}}});
  }
  await context.addCookies((await request.storageState()).cookies);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');

  const energy=page.locator('.energy-progress-card');
  await expect(energy).toBeVisible();
  await energy.scrollIntoViewIfNeeded();
  // Walk to Coaching guidance using the Previous arrow (wraps cleanly from Intake to Coaching guidance).
  await energy.getByRole('button',{name:'Previous view: Coaching guidance'}).click();
  await expect(energy.locator('.swipe-carousel-title')).toHaveText('Coaching guidance');
  // Tap inside the chart immediately while the tween may still be in flight; it must not cancel and revert.
  const box=(await energy.locator('.coaching-progress').boundingBox())!;
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  await expect(energy.locator('.swipe-carousel-title')).toHaveText('Coaching guidance');
  await expect.poll(async()=>(await (await request.get('/api/state')).json()).settings?.energyChartView).toBe('coaching');

  for(const width of [768,390,1440]){
    await page.setViewportSize({width,height:844});
    await expect(energy.locator('.swipe-carousel-title')).toHaveText('Coaching guidance');
  }
  await page.getByRole('button',{name:'Food Log',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Food Log',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
  await expect(energy.locator('.swipe-carousel-title')).toHaveText('Coaching guidance');

  await page.reload();
  await expect(energy).toBeVisible();
  await expect(energy.locator('.swipe-carousel-title')).toHaveText('Coaching guidance');
});

test('all charts and goal history stay intact across cut, bulk, and maintenance transitions',async({page,request,context})=>{
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});

  expect((await request.post('/api/auth/dev-reset',{headers})).ok()).toBeTruthy();
  const session=await signInApi(request,'goal-transitions');
  expect(session.ok(),await session.text()).toBeTruthy();
  let state=await (await request.get('/api/state')).json();
  const baseProfile={
    dateOfBirth:'1995-03-14',age:31,heightCm:178,weightKg:78,sex:'male',activity:1.4,
    maintenance:2550,timeZone:'Asia/Kuala_Lumpur',
  };
  await saveProfileAndAccept(request,state.id,state.profileRevision,{
    ...baseProfile,goal:'lose',goalRatePercent:-0.5,phaseMode:'weight',targetWeightKg:74,phaseStartWeightKg:78,
  });
  for(let offset=10;offset>=0;offset--){
    const date=daysAgo(offset);
    await request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'weight',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date,kg:78-(10-offset)*0.1}}});
    await request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'entry',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date,name:'Rice bowl',calories:2100,protein:135,carbs:230,fat:65,quantity:1,unit:'serving',time:'13:00'}}});
  }

  state=await (await request.get('/api/state')).json();
  await saveProfileAndAccept(request,state.id,state.profileRevision,{
    ...baseProfile,goal:'gain',goalRatePercent:0.25,phaseMode:'weight',targetWeightKg:82,phaseStartWeightKg:77,
  });
  state=await (await request.get('/api/state')).json();
  await saveProfileAndAccept(request,state.id,state.profileRevision,{
    ...baseProfile,goal:'maintain',goalRatePercent:0,phaseMode:'open',targetWeightKg:77,
  });

  await context.addCookies((await request.storageState()).cookies);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');

  const weight=page.locator('.weight-progress-card');
  const energy=page.locator('.energy-progress-card');
  await expect(weight).toBeVisible();
  await expect(energy).toBeVisible();
  await expect(page.locator('.dashboard-goal-panel')).toContainText('Maintenance weight');
  await expect(activeSlide(weight).getByText('Current maintenance range')).toBeVisible();

  for(const width of [1440,390]){
    await page.setViewportSize({width,height:844});
    for(const index of [0,1,2]){
      await showView(weight,index);
      await expect(activeSlide(weight).locator('.bar-chart-plot')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
    }
    for(const index of [0,1,2,3]){
      await showView(energy,index);
      await expect(activeSlide(energy).locator('.bar-chart-plot')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
    }
  }

  await page.getByRole('button',{name:'Coach',exact:true}).first().click();
  await page.getByRole('button',{name:'History',exact:true}).click();
  await expect(page.locator('.goal-history-card').first()).toBeVisible();
  expect(errors).toEqual([]);
});
