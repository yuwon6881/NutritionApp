import {ensureAcceptedPlan} from './helpers/acceptedPlan';
import {test,expect,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;
let todayDate='';

function shift(date:string,days:number){
  const [year,month,day]=date.split('-').map(Number);
  return new Date(Date.UTC(year,month-1,day+days)).toISOString().slice(0,10);
}

test.beforeAll(async({request})=>{
  const signedIn=await signInApi(request,'test-weight-context');
  expect(signedIn.ok(),await signedIn.text()).toBeTruthy();
  let state=await (await request.get('/api/state')).json();
  const saved=await request.post('/api/sync',{headers,data:{
    id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,delete:false,
    data:{age:30,dateOfBirth:'1996-03-14',heightCm:170,weightKg:80,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,
      proteinGrams:null,resistanceTraining:false,pregnancyOrBreastfeeding:false,medicalNutrition:false,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open'},
  }});
  expect(saved.ok(),await saved.text()).toBeTruthy();
  state=await (await request.get('/api/state')).json();
  todayDate=state.end;
  for(const daysAgo of [3,2,1]){
    const weightDate=shift(todayDate,-daysAgo);
    const weight=await request.post('/api/sync',{headers,data:{
      id:randomUUID(),recordId:randomUUID(),kind:'weight',expectedRevision:0,delete:false,
      data:{date:weightDate,kg:80},
    }});
    expect(weight.ok(),await weight.text()).toBeTruthy();
    const day=await request.post('/api/sync',{headers,data:{
      id:randomUUID(),recordId:randomUUID(),kind:'day',expectedRevision:0,delete:false,
      data:{date:weightDate,status:'not_logged'},
    }});
    expect(day.ok(),await day.text()).toBeTruthy();
  }
  await ensureAcceptedPlan(request);
  session=await request.storageState();
});

test('unusual weigh-ins collect an optional context and let the user revise it',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/weight');
  await page.getByRole('button',{name:'Add entry',exact:true}).last().click();
  await page.getByRole('button',{name:/Log weight/}).click();

  const dialog=page.getByRole('dialog',{name:'Log weight',exact:true});
  await expect(dialog.getByRole('button',{name:'Save weigh-in'})).toBeVisible();
  await expect(dialog).not.toContainText(/last weigh-in|from expected|existing weigh-in/i);
  await dialog.getByLabel('Weight (kg)',{exact:true}).fill('82');
  // The note leads with the difference and offers the reasons straight away, with no step to open them.
  await expect(dialog.getByRole('heading',{name:'Up 2 kg from expected'})).toBeVisible();
  // A spike offers retention causes first; not-logging days never appear as intake evidence, but an
  // unlogged day before the weigh-in is named because its food may explain the change.
  await expect(dialog.locator('.weight-context-evidence')).toHaveText('Day before not logged');
  // The likeliest causes are one tap away; tapping the chosen one again clears it.
  const chips=dialog.getByRole('group',{name:'Possible reason'});
  const salty=chips.getByRole('button',{name:'Salty food',exact:true});
  await expect(chips.getByRole('button',{name:'Dehydration'})).toHaveCount(0);
  await expect(salty).toHaveAttribute('aria-pressed','false');
  // The note ends with what the trend will do, and follows the chosen reason.
  const outcome=dialog.locator('.weight-context-outcome');
  await expect(outcome).toHaveText('Left out of your trend until it lasts a few days.');
  await salty.click();
  await expect(salty).toHaveAttribute('aria-pressed','true');
  await expect(outcome).toHaveText('Left out of your trend unless it lasts a few days.');
  await salty.click();
  await expect(salty).toHaveAttribute('aria-pressed','false');
  await salty.click();
  await expect(salty).toHaveAttribute('aria-pressed','true');
  // The remaining reasons join the chips in place behind "More reasons".
  await expect(chips.getByRole('button',{name:'Bloating or water retention',exact:true})).toHaveCount(0);
  await chips.getByRole('button',{name:'More reasons'}).click();
  await expect(chips.getByRole('button',{name:'Bloating or water retention',exact:true})).toBeVisible();
  await expect(chips.getByRole('button',{name:'Fewer reasons'})).toBeVisible();

  for(const width of [390,768,1440])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }

  await dialog.getByRole('button',{name:'Save weigh-in'}).click();
  const savedWeight=async()=>{
    const state=await (await context.request.get('/api/state')).json();
    return state.weights.find((weight:{date:string})=>weight.date===todayDate);
  };
  await expect.poll(savedWeight).toMatchObject({kg:82,context:'high_sodium'});

  const row=page.locator('.weigh-in-list .weigh-in-row').filter({has:page.locator(`time[datetime="${todayDate}"]`)});
  await row.scrollIntoViewIfNeeded();
  await expect(row.getByRole('button',{name:/^More actions for weigh-in from /})).toBeVisible();
  await row.getByRole('button',{name:/^More actions for weigh-in from /}).click();await page.getByRole('button',{name:'Edit weigh-in',exact:true}).click();
  const edit=page.getByRole('dialog',{name:'Edit weigh-in',exact:true});
  const replacement=edit.getByText('Replaces the weigh-in on this date.',{exact:true});
  const dateInput=edit.locator('#weight-entry-date');
  await expect(replacement).toHaveCount(0);
  await dateInput.fill(shift(todayDate,-1),{force:true});
  await expect(replacement).toBeVisible();
  await dateInput.fill(todayDate,{force:true});
  await expect(replacement).toHaveCount(0);
  await edit.getByLabel('Weight (kg)',{exact:true}).fill('82.2');
  const genuine=edit.getByRole('group',{name:'Possible reason'}).getByRole('button',{name:'A genuine change',exact:true});
  await expect(genuine).toHaveAttribute('aria-pressed','false');
  await genuine.click();
  await expect(genuine).toHaveAttribute('aria-pressed','true');
  await edit.getByRole('button',{name:'Update weigh-in'}).click();
  await expect.poll(savedWeight).toMatchObject({kg:82.2,context:'genuine_change'});
});
