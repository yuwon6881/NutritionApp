import {test,expect,type Page} from '@playwright/test';

const headers={Origin:process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088','X-Nutrition-Request':'1'};
const timeZone='Asia/Kuala_Lumpur';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone}).format(new Date());
const daysAgo=(count:number)=>new Date(Date.parse(today())-count*86400000).toISOString().slice(0,10);
const wobble=[.2,-.1,.15,-.25,.05,.1,-.15,.25,-.05,-.2,.1,0,.15,-.1];

/** Eight weeks of made-up food and weigh-ins behind a plan that is due its check-in. */
async function openWithHistory(page:Page,{profile,calories,kg}:{profile:Record<string,unknown>;calories:number;kg:(daysAgo:number)=>number}){
  await page.emulateMedia({reducedMotion:'no-preference'});
  const past=Array.from({length:56},(_,index)=>56-index);
  const seeded=await page.context().request.post('/api/auth/dev-seed',{headers,data:{
    username:'weekly-adjustment',acceptPlan:true,planDaysAgo:14,
    profile:{dateOfBirth:'1996-03-14',age:30,heightCm:180,sex:'male',activity:1.4,timeZone,phaseMode:'open',distributionShares:null,...profile},
    weights:past.map((ago,index)=>({date:daysAgo(ago),kg:Math.round((kg(ago)+wobble[index%wobble.length])*10)/10})),
    entries:past.map(ago=>({date:daysAgo(ago),name:'Meals',calories,protein:150,carbs:200,fat:60,time:'12:00'})),
  }});
  expect(seeded.ok(),await seeded.text()).toBeTruthy();
  await page.goto('/');
}

const activeCalories=async(page:Page)=>{
  const state=await (await page.context().request.get('/api/state')).json();
  return JSON.parse(state.plans[0].resultJson).calories as number;
};

test('a check-in lowers the target from real logs, counting down from the current one',async({page})=>{
  // The plan starts from 2,700 kcal. Losing 0.45 kg a week on 2,100 kcal means the true need is nearer 2,600.
  await openWithHistory(page,{profile:{weightKg:85,goal:'lose',maintenance:2700,goalRatePercent:-.5},calories:2100,kg:ago=>82.2+ago*.065});
  const before=await activeCalories(page);
  const review=page.getByRole('button',{name:'Review this week',exact:true});
  // The button sits inside a ring, so it stays a circle whatever radius other buttons take.
  await expect(review).toHaveCSS('border-radius','50%');
  const [ring,button]=[await page.locator('.check-in-orb').boundingBox(),await review.boundingBox()];
  expect(button!.width/ring!.width).toBeGreaterThan(.65);
  await review.click();
  const dialog=page.getByRole('dialog',{name:'Weekly check-in'});
  await expect(dialog.getByText('Current daily calories',{exact:true})).toBeVisible();
  await expect(dialog.locator('.check-in-calorie')).toHaveClass(/is-counted/);
  await expect(dialog.getByText('New daily calories',{exact:true})).toBeVisible();
  await expect(dialog.locator('.check-in-calorie-delta')).toHaveText(/^Down \d+ kcal$/);
  const change=Number((await dialog.locator('.check-in-calorie-delta').textContent())!.replace(/\D/g,''));
  expect(change).toBeGreaterThanOrEqual(25);
  expect(change).toBeLessThanOrEqual(100);
  await expect(dialog.locator('.check-in-context')).toHaveText('Updated from your recent food logs and weigh-ins.');
  await dialog.getByRole('button',{name:'How this was worked out',exact:true}).click();
  await expect(dialog.getByText(/^Down [\d,]+ kcal since your last plan$/)).toBeVisible();
  await dialog.getByRole('button',{name:'Accept',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(await activeCalories(page)).toBe(before-change);
});

test('maintenance shows the range everywhere and a check-in says why it leaves maintenance',async({page})=>{
  await openWithHistory(page,{profile:{weightKg:80,goal:'maintain',maintenance:2600,goalRatePercent:0,energyAdjustmentPercent:0,targetWeightKg:80},calories:2600,kg:()=>81.4});
  const tile=page.getByRole('button',{name:/^Maintaining 80 kg, .* above range\. Open Coach$/});
  await expect(tile).toBeVisible();
  await expect(tile).toContainText('kg to hold');
  for(const width of [360,1440]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  }
  await page.getByRole('button',{name:'Review this week',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Weekly check-in'});
  await expect(dialog.locator('.check-in-context')).toContainText('Your trend weight is above your range, so this is a small deficit to bring it back.');
  await dialog.getByRole('button',{name:'Accept',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button',{name:'Coach',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Maintain 80 kg',exact:true})).toBeVisible();
  await expect(page.getByText('Maintenance range',{exact:true})).toBeVisible();
  await expect(page.getByText('Your target already asks for a little less than maintenance until your trend is back in range.')).toBeVisible();
});

test('a finished maintenance phase asks for the next goal',async({page})=>{
  await openWithHistory(page,{profile:{weightKg:80,goal:'maintain',maintenance:2600,goalRatePercent:0,energyAdjustmentPercent:0,targetWeightKg:80,phaseMode:'duration',durationWeeks:4,phaseStart:daysAgo(30)},calories:2600,kg:()=>80});
  await page.getByRole('button',{name:'Goal complete',exact:true}).click();
  await page.getByRole('button',{name:'Complete goal',exact:true}).click();
  await expect(page.locator('[data-step-heading]')).toHaveText('Goal');
  await expect(page.getByRole('radio',{name:/^Maintenance/})).toBeChecked();
});
