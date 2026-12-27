import {debugScreenshot} from './helpers/screenshots';
import {test,expect,type APIRequestContext,type Locator} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';
import {ensureAcceptedPlan} from './helpers/acceptedPlan';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;
const current=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
/** Counts matching days across the current and previous month, one page at a time. */
const countAcrossMonths=async(dialog:Locator,text:RegExp)=>{
  // count() does not wait, so settle on the rendered month before each count.
  const heading=dialog.locator('.habit-month-nav h3');
  const days=()=>dialog.locator('.habit-months').getByRole('listitem').filter({hasText:text}).count();
  await expect(dialog.locator('.habit-day[data-today]')).toHaveCount(1);
  const month=(await heading.textContent())??'';
  let total=await days();
  const previous=dialog.getByRole('button',{name:'Previous month'});
  if(await previous.isEnabled()){
    await previous.click();
    await expect(heading).not.toHaveText(month);
    total+=await days();
    await dialog.getByRole('button',{name:'Next month'}).click();
    await expect(heading).toHaveText(month);
  }
  return total;
};
const daysAgo=(offset:number)=>{const day=new Date(`${current}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);return day.toISOString().slice(0,10);};

test.beforeAll(async({request})=>{
  const seedRes=await request.post('/api/auth/dev-seed',{headers,data:{
    username:'habits-review',
    profile:{dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',energyAdjustmentPercent:0},
    acceptPlan:true,
    entries:[1,2,3,4,5,8,9,10].map(offset=>({date:daysAgo(offset),name:'Rolled oats',calories:380,protein:13,carbs:66,fat:7,quantity:1,unit:'serving',time:'08:00'})),
    weights:[0,2,4,6,8,10].map(offset=>({date:daysAgo(offset),kg:80+offset*.05}))
  }});
  expect(seedRes.ok(),await seedRes.text()).toBeTruthy();
  const save=async(kind:string,data:unknown,recordId=randomUUID())=>{
    const saved=await request.post('/api/sync',{headers,data:{id:randomUUID(),kind,recordId,expectedRevision:0,delete:false,data}});
    expect(saved.ok(),await saved.text()).toBeTruthy();
  };
  await save('day',{date:daysAgo(6),status:'fasting'});
  await save('day',{date:daysAgo(7),status:'not_logged'});
  session=await request.storageState();
});

/** The food calendar sits on the Energy page, the weigh-in calendar on the Weight page. */
const CALENDARS=[
  {path:'/energy',title:'Food logging',days:[[/Food logged/,8],[/Fasting day/,1]]},
  {path:'/weight',title:'Weigh-ins',days:[[/Weighed in/,6]]},
] as const;

for(const [width,theme] of [[320,'light'],[390,'light'],[768,'dark'],[1440,'dark']] as const){
  for(const {path,title,days} of CALENDARS)test(`${theme} ${width}: the ${title} calendar shows thirty days and opens by month`,async({page,context})=>{
    await context.clearCookies();
    await context.addCookies(session.cookies);
    await page.setViewportSize({width,height:900});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.goto(path);

    const card=page.getByRole('button',{name:new RegExp(`^${title}: `)});
    await expect(card).toHaveAccessibleName(`${title}: Last 30 days. Open full calendar`);
    await expect(card.locator('.habit-calendar-title')).toHaveText(title);
    await expect(card.locator('.habit-calendar-subtitle')).toHaveText('Last 30 days');
    await expect(card).not.toHaveText(/streak|so far/i);
    await page.evaluate(()=>document.fonts.ready);
    expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // The compact grid is the last thirty days ending today, as round dots; the dialog holds the month calendar.
    await expect(card.locator('.habit-cell')).toHaveCount(30);
    await expect(card.locator('.habit-cell').last()).toHaveAttribute('data-today','true');
    await expect(card.locator('.habit-cell[data-status="logged"]')).not.toHaveCount(0);
    await expect(card.locator('.habit-cell').first()).toHaveCSS('border-radius','50%');
    expect(await card.evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await debugScreenshot(page,{path:`artifacts/ui-uplift/dashboard-habits-${theme}-${width}${path.replace('/','-')}.png`,fullPage:true,animations:'disabled'});

    // The card opens the full calendar; Escape closes it and returns focus.
    await card.click();
    const dialog=page.getByRole('dialog',{name:title});
    await expect(dialog).toBeVisible();
    // One month at a time, opening on the current month.
    await expect(dialog.locator('.habit-grid-full')).toHaveCount(1);
    await expect(dialog.getByRole('button',{name:'Next month'})).toBeDisabled();
    await expect(dialog.locator('.habit-day[data-today]')).toHaveCount(1);
    for(const [text,count] of days)expect(await countAcrossMonths(dialog,text)).toBe(count);
    // Adjacent days of one kind in a week row form a streak: every join has a partner on the other side.
    const joins=dialog.locator('.habit-day[data-join-next]');
    await expect(dialog.locator('.habit-day[data-join-prev]')).toHaveCount(await joins.count());
    for(const day of await joins.all())await expect(day).toHaveAttribute('data-status',/^(logged|fasting|not_logged)$/);
    expect(await dialog.locator('.modal-body').evaluate(element=>element.scrollWidth<=element.clientWidth)).toBeTruthy();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(card).toBeFocused();
  });
}
