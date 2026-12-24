import {expect,test,type BrowserContext,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';

const headers={Origin:process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088','X-Nutrition-Request':'1'};
const cachedPlan={dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',goalRatePercent:0,targetWeightKg:81,distributionShares:null,energyAdjustmentPercent:0};
const newerPlan={...cachedPlan,heightCm:171,goal:'lose',phaseMode:'duration',durationWeeks:8,phaseStart:new Date().toISOString().slice(0,10),goalRatePercent:-0.5,targetWeightKg:null,energyAdjustmentPercent:15};

async function savedState(context:BrowserContext){
  return (await context.request.get('/api/state')).json();
}

/** Opens Coach from the plan cached on this device while another device's newer plan is still on its way. */
async function openCoachBeforeRefresh(page:Page,context:BrowserContext){
  const seeded=await context.request.post('/api/auth/dev-seed',{headers,data:{username:'coach-refresh',profile:cachedPlan,acceptPlan:true}});
  expect(seeded.ok(),await seeded.text()).toBeTruthy();
  await page.goto('/');
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await expect(planRow(page,'Goal')).toContainText('Maintenance');

  const before=await savedState(context);
  const changed=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'profile',recordId:before.id,expectedRevision:before.profileRevision,data:newerPlan}});
  expect(changed.ok(),await changed.text()).toBeTruthy();
  const after=await savedState(context);
  expect(after.profileRevision).toBeGreaterThan(before.profileRevision);

  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/bootstrap',async route=>{await gate;await route.continue();});
  await page.goto('/');
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await expect(planRow(page,'Goal')).toContainText('Maintenance');
  await expect(planRow(page,'Pace')).toHaveCount(0);
  return {cachedRevision:before.profileRevision as number,newerRevision:after.profileRevision as number,
    refresh:async()=>{const refreshed=page.waitForResponse('**/api/bootstrap');release();await refreshed;}};
}

function planRow(page:Page,label:string){
  return page.locator('.plan-row').filter({has:page.locator('dt',{hasText:new RegExp(`^${label}$`)})});
}

async function goToReview(page:Page){
  const heading=page.locator('[data-step-heading]');
  while((await heading.textContent())?.trim()!=='Review'){
    const previous=(await heading.textContent())!.trim();
    await page.getByRole('button',{name:/^Next:/}).click();
    await expect(heading).not.toHaveText(previous);
  }
}

function profileSaves(page:Page){
  const saves:{expectedRevision:number;data:Record<string,unknown>}[]=[];
  page.on('request',request=>{
    if(!request.url().endsWith('/api/sync')||request.method()!=='POST')return;
    const body=request.postDataJSON();
    if(body.kind==='profile')saves.push(body);
  });
  return saves;
}

test('Coach opened from cache takes up a newer saved plan and saves on top of it',async({page,context})=>{
  const {newerRevision,refresh}=await openCoachBeforeRefresh(page,context);
  await refresh();
  await expect(planRow(page,'Goal')).toContainText('Fat loss');
  await expect(planRow(page,'Pace')).toHaveCount(1);
  await expect(planRow(page,'Body')).toContainText('171');

  const saves=profileSaves(page);
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await expect(page.getByLabel('Height (cm)',{exact:true})).toHaveValue('171');
  await goToReview(page);
  await page.getByRole('button',{name:'Save profile',exact:true}).click();
  await expect(page.getByRole('button',{name:'Accept this plan',exact:true})).toBeEnabled();
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({expectedRevision:newerRevision,data:{goal:'lose',heightCm:171,goalRatePercent:-0.5}});
  expect((await savedState(context)).profile).toMatchObject({goal:'lose',heightCm:171});
});

test('an untouched plan editor takes up a newer saved plan without leaving the editor',async({page,context})=>{
  const {refresh}=await openCoachBeforeRefresh(page,context);
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await expect(page.getByLabel('Height (cm)',{exact:true})).toHaveValue('170');
  await refresh();
  await expect(page.getByLabel('Height (cm)',{exact:true})).toHaveValue('171');
  await expect(page.locator('[data-step-heading]')).toHaveText('Body');
  await expect(page.getByText('Plan changed on another device',{exact:true})).toHaveCount(0);
});

test('unsaved plan edits survive a newer saved plan and cannot overwrite it',async({page,context})=>{
  const {cachedRevision,newerRevision,refresh}=await openCoachBeforeRefresh(page,context);
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await page.getByLabel('Height (cm)',{exact:true}).fill('165');
  await refresh();
  const notice=page.getByRole('alert').filter({hasText:'Plan changed on another device'});
  await expect(notice).toBeVisible();
  await expect(page.getByLabel('Height (cm)',{exact:true})).toHaveValue('165');

  const saves=profileSaves(page);
  await goToReview(page);
  await page.getByRole('button',{name:'Save profile',exact:true}).click();
  await expect(page.getByRole('button',{name:'Review 1 change',exact:true})).toBeVisible();
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({expectedRevision:cachedRevision,data:{goal:'maintain',heightCm:165}});
  const saved=await savedState(context);
  expect(saved.profileRevision).toBe(newerRevision);
  expect(saved.profile).toMatchObject({goal:'lose',heightCm:171});
  await expect(page.getByRole('button',{name:'Accept this plan',exact:true})).toHaveCount(0);

  // The edits stay in the form until the person lets them go.
  await page.getByRole('button',{name:'Back to edit',exact:true}).click();
  await expect(page.locator('.summary-metrics-grid')).toContainText('Maintenance');
  await notice.getByRole('button',{name:'Discard edits',exact:true}).click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator('.summary-metrics-grid')).toContainText('Fat loss');
});
