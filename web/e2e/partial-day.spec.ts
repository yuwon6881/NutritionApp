import {randomUUID} from 'node:crypto';
import {expect,test,type Page} from '@playwright/test';
import {signInApi} from './signIn';
import {ensureAcceptedPlan} from './helpers/acceptedPlan';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
const current=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const yesterday=new Date(Date.parse(`${current}T00:00:00Z`)-86400000).toISOString().slice(0,10);

async function seed(page:Page){
  expect((await page.request.post('/api/auth/dev-reset',{headers})).ok()).toBeTruthy();
  expect((await signInApi(page.request,'test-alice')).ok()).toBeTruthy();
  const state=await (await page.request.get('/api/state')).json();
  expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'profile',recordId:state.id,expectedRevision:state.profileRevision,delete:false,data:{dateOfBirth:'1996-03-14',age:30,heightCm:175,weightKg:80,sex:'male',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open'}}})).ok()).toBeTruthy();
  expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'weight',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date:yesterday,kg:80,context:null}}})).ok()).toBeTruthy();
  expect((await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'entry',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date:yesterday,time:'08:00',name:'Breakfast only',calories:400,protein:20,carbs:50,fat:10,fiber:null,source:'manual',quantity:1,unit:'serving'}}})).ok()).toBeTruthy();
  await ensureAcceptedPlan(page.request);
}

for(const width of [390,768,1440])test(`day decisions are limited to empty past days at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),width===768?'light':'dark');
  await seed(page);
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await page.getByRole('group',{name:'Choose a food day'}).locator(`[data-date="${yesterday}"]`).click();
  const status=page.getByRole('group',{name:'Mark this day as'});
  await expect(status).toHaveCount(0);
  await expect(page.locator('.food-day-summary').getByText('Complete',{exact:true})).toBeVisible();
  await expect(page.locator('.food-time-card').filter({hasText:'Breakfast only'})).toBeVisible();
  const rejectNotLogged=await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'day',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date:yesterday,status:'not_logged'}}});
  expect(rejectNotLogged.status()).toBe(400);
  expect(await rejectNotLogged.text()).toContain('A day with logged food cannot be marked as not logged.');
  const rejectFasting=await page.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'day',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date:yesterday,status:'fasting'}}});
  expect(rejectFasting.status()).toBe(400);
  expect(await rejectFasting.text()).toContain('A fasting day cannot contain calories.');

  const emptyDay=new Date(Date.parse(`${yesterday}T00:00:00Z`)-86400000).toISOString().slice(0,10);
  await page.getByRole('group',{name:'Choose a food day'}).locator(`[data-date="${emptyDay}"]`).click();
  await expect(status.getByRole('button')).toHaveCount(2);
  const notLogged=status.getByRole('button',{name:'Not logged',exact:true});
  const fasting=status.getByRole('button',{name:'Fasting',exact:true});
  if(width<1024)expect((await fasting.boundingBox())!.height).toBeGreaterThanOrEqual(43.99);
  await notLogged.click();
  await expect(notLogged).toHaveAttribute('aria-pressed','true');
  await expect.poll(async()=>{
    const state=await (await page.request.get('/api/state')).json();
    return state.days.find((day:{date:string;deleted:boolean})=>day.date===emptyDay&&!day.deleted)?.status;
  }).toBe('not_logged');
  await fasting.click();
  await expect(fasting).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
});
