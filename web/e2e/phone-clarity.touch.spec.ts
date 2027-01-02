import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {mockBodyRecords} from './helpers/bodyRecords';
import {openSettingsSection} from './helpers/settings';

// What a phone shows plainly, and what a keyboard or a screen reader can do with it.
let session:Awaited<ReturnType<typeof seedMobileUser>>;
test.beforeAll(async({request})=>{session=await seedMobileUser(request,'phone-clarity-user',[]);});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const shifted=(iso:string,days:number)=>new Date(Date.parse(`${iso}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);

test('the Add menu names each of its five choices for what it opens',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Add',exact:true});
  await expect(sheet.locator('.action-sheet-item strong')).toHaveText(['Log food','Log weight','Scan barcode','Photo or label','Quick add']);
  await sheet.getByRole('button',{name:'Scan barcode',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Log food'}).getByLabel('Barcode digits',{exact:true})).toBeVisible();
});

test('a disconnect that fails says so in its dialog, and Workout stays connected',async({page})=>{
  await page.route('**/api/integrations/connected',route=>route.fulfill({json:[{peer:'workout',status:'active',connectionState:'connected',syncWarning:null,scopes:['workout.training_summary.read'],grantedAt:'2026-09-01T00:00:00Z',revokedAt:null}]}));
  let fail=true;
  await page.route('**/api/integrations/connected/workout',route=>fail?route.fulfill({status:503,contentType:'application/problem+json',body:JSON.stringify({title:'Workout could not be reached. Try again.'})}):route.fulfill({status:204,body:''}));
  await page.goto('/');
  await openSettingsSection(page,'Connected apps');
  await page.locator('.connected-apps-panel').getByRole('button',{name:'Disconnect',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Disconnect Workout?'});
  await dialog.getByRole('button',{name:'Disconnect',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('Still connected');
  // Opened again, the dialog starts clean, and the second try goes through.
  await dialog.getByRole('button',{name:'Keep connected',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await page.locator('.connected-apps-panel').getByRole('button',{name:'Disconnect',exact:true}).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  fail=false;
  await dialog.getByRole('button',{name:'Disconnect',exact:true}).click();
  await expect(dialog).toHaveCount(0);
});

test('a keyboard reaches every day of the calendar and chooses one',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log weight',exact:true}).click();
  const trigger=page.getByRole('button',{name:'Choose weigh-in date',exact:true});
  await expect(trigger).toBeVisible();
  const today=todayInTestZone();
  const focusedDay=()=>page.evaluate(()=>(document.activeElement as HTMLElement|null)?.dataset.day);
  await trigger.focus();
  await page.keyboard.press('Enter');
  const calendar=page.getByRole('dialog',{name:'Weigh-in date'});
  await expect(calendar).toBeVisible();
  await expect.poll(focusedDay).toBe(today);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(focusedDay).toBe(shifted(today,-1));
  await page.keyboard.press('ArrowUp');
  await expect.poll(focusedDay).toBe(shifted(today,-8));
  // Tab goes around inside the calendar and never closes it.
  for(let index=0;index<6;index++){
    await page.keyboard.press('Tab');
    await expect(calendar).toBeVisible();
    expect(await calendar.evaluate(element=>element.contains(document.activeElement))).toBe(true);
  }
  await calendar.locator(`[data-day="${shifted(today,-8)}"]`).focus();
  await page.keyboard.press('Enter');
  await expect(calendar).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByLabel('Weigh-in date',{exact:true})).toHaveValue(shifted(today,-8));
});

test("Body's inner pages each have a main heading that takes the focus",async({page})=>{
  await mockBodyRecords(page);
  await page.goto('/body');
  const heading=page.getByRole('heading',{level:1});
  const arrived=async(name:string)=>{await expect(heading).toHaveText(name);await expect(heading).toBeFocused();};
  await page.getByRole('button',{name:'Open history',exact:true}).click();
  await arrived('Body history');
  await page.getByRole('button',{name:/^Sep 26, 2026/}).click();
  await arrived('Body record');
  await page.getByRole('button',{name:'Back to Body history',exact:true}).click();
  await arrived('Body history');
  await page.getByRole('button',{name:'Back to Body',exact:true}).click();
  await arrived('Body');
});

async function openAskAi(page:Page){
  await page.goto('/');
  await page.locator('.topbar').getByRole('button',{name:'Ask AI',exact:true}).click();
  return page.getByRole('dialog',{name:'Ask AI'});
}

test('the Ask AI box is large enough that a phone does not zoom in on it',async({page})=>{
  const box=(await openAskAi(page)).getByLabel('Message',{exact:true});
  await expect(box).toBeVisible();
  expect(await box.evaluate(element=>parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
});
