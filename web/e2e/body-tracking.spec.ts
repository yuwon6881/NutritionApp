import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';
import {bodyRecords,mockBodyRecords} from './helpers/bodyRecords';
import {debugScreenshot} from './helpers/screenshots';

let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'body-tracking-user',[]);
});

test.beforeEach(async({context,page})=>{
  await context.addCookies(session.cookies);
  await mockBodyRecords(page);
});

async function openNewestRecord(page:Page){
  await page.goto('/body');
  await page.getByRole('button',{name:'Open history',exact:true}).click();
  await page.getByRole('button',{name:/^Sep 26, 2026/}).click();
  await expect(page.getByRole('heading',{name:'Body record',exact:true})).toBeVisible();
}

test('record viewer steps between cycles with buttons and arrow keys, keeping the angle',async({page})=>{
  await openNewestRecord(page);
  const navigation=page.getByRole('navigation',{name:'Record navigation'});
  await expect(navigation).toContainText('Sep 26, 2026');await expect(navigation).toContainText('Record 1 of 4');
  await expect(page.getByRole('button',{name:'Newer record',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Side',exact:true}).click();
  await page.getByRole('button',{name:'Older record',exact:true}).click();
  await expect(navigation).toContainText('Sep 5, 2026');
  await expect(page.getByRole('button',{name:'Side',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByText('Not uploaded',{exact:true})).toBeVisible();

  const frame=page.getByRole('group',{name:/Side physique photo from Sep 5, 2026/});
  await frame.focus();await page.keyboard.press('ArrowRight');
  await expect(navigation).toContainText('Sep 26, 2026');
  await expect(page.getByRole('img',{name:'Side physique photo from Sep 26, 2026'})).toBeVisible();
  await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');
  await expect(navigation).toContainText('Jul 20, 2026');
  await expect(page.getByRole('button',{name:'Older record',exact:true})).toBeDisabled();
});

test('compare pickers step one record at a time and keep one Back button',async({page})=>{
  await openNewestRecord(page);
  await page.getByRole('button',{name:'Compare',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Compare',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Back',exact:true})).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Older past record',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Newer past record',exact:true}).click();
  for(const date of ['Aug 15, 2026','Sep 26, 2026'])await expect(page.getByRole('columnheader',{name:date,exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Newer present record',exact:true})).toBeDisabled();
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  }
  await page.getByRole('button',{name:'Back to Body history',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Body history',exact:true})).toBeVisible();
});

test('a photo-only record opens its available angle and keeps previous measurements available',async({page})=>{
  const photoOnly={...bodyRecords[0],measurements:{},photos:bodyRecords[0].photos.filter(photo=>photo.angle==='side')};
  await page.route(/\/api\/body-records\?/,route=>route.fulfill({json:{records:[photoOnly,...bodyRecords.slice(1)],hasMore:false,nextCursor:null}}));
  await page.goto('/body');
  await page.getByRole('button',{name:'Add body record',exact:true}).click();
  await page.getByRole('button',{name:'Copy previous measurements'}).click();
  await expect(page.getByLabel('Waist (cm)',{exact:true})).toHaveValue('83.5');
  await openNewestRecord(page);
  await expect(page.getByRole('img',{name:'Side physique photo from Sep 26, 2026'})).toBeVisible();
});

test('a record that cannot be saved says why above Save, wherever the form was scrolled',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/body');
  await page.getByRole('button',{name:'Add body record',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Add body record',exact:true});
  // Save stays pinned to the edge of the sheet, so it can be pressed with the end of the form out of sight.
  await dialog.getByRole('button',{name:'Save body record',exact:true}).click();
  const notice=dialog.getByRole('alert');
  await expect(notice).toHaveText('Add at least one measurement or photo before saving.');
  await expect(notice).toBeInViewport({ratio:1});
  const box=async()=>({notice:(await notice.boundingBox())!,actions:(await dialog.locator('.modal-actions').boundingBox())!});
  await expect.poll(async()=>{const {notice,actions}=await box();return notice.y+notice.height<=actions.y;}).toBe(true);
  // One line of text stands level with its mark.
  await page.setViewportSize({width:768,height:844});
  const mark=(await notice.locator('.card-feedback-icon').boundingBox())!,text=(await notice.locator('p').boundingBox())!;
  expect(Math.abs(mark.y+mark.height/2-(text.y+text.height/2))).toBeLessThanOrEqual(1.5);
  await page.setViewportSize({width:390,height:844});
  await dialog.getByRole('button',{name:'Save body record',exact:true}).click();
  await debugScreenshot(page,{path:'artifacts/body-record-error.png'});
  await dialog.getByLabel('Waist (cm)',{exact:true}).fill('80');
  await dialog.getByRole('button',{name:'Save body record',exact:true}).click();
  await expect(dialog).toHaveCount(0);
});

test('a comparison opened from the Body page returns to it, and Back leaves for the Dashboard',async({page})=>{
  await page.goto('/body');
  await page.getByRole('button',{name:/^Compare/}).click();
  await page.getByRole('button',{name:'Back to Body',exact:true}).click();
  await expect(page.getByRole('button',{name:'Open gallery',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true,level:1})).toBeVisible();
});

test('oldest record opens a comparison with a distinct newer record',async({page})=>{
  await page.goto('/body');
  await page.getByRole('button',{name:'Open history',exact:true}).click();
  await page.getByRole('button',{name:/^Jul 20, 2026/}).click();
  await page.getByRole('button',{name:'Compare',exact:true}).click();
  for(const date of ['Jul 20, 2026','Sep 26, 2026'])await expect(page.getByRole('columnheader',{name:date,exact:true})).toBeVisible();
});

test('body fat is one number the person types',async({page})=>{
  await openNewestRecord(page);
  await page.getByRole('button',{name:'Edit record',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Edit body record'});
  const field=dialog.getByLabel('Body fat (%)',{exact:true});
  await expect(field).toHaveValue('18.5');
  await expect(dialog.getByRole('button',{name:/method|estimate/i})).toHaveCount(0);
  await field.fill('19');
  const saved=page.waitForRequest(request=>request.method()==='POST'&&/\/api\/body-records\/[^/]+$/.test(new URL(request.url()).pathname));
  await dialog.getByRole('button',{name:'Save body record',exact:true}).click();
  const {data}=(await saved).postDataJSON();
  expect(data.measurements).toEqual({bodyFatPercent:19});
  expect(data).not.toHaveProperty('bodyFatMethod');
});

test('changing only a weight-snapshot omission requires dirty dismissal confirmation',async({page})=>{
  await openNewestRecord(page);await page.getByRole('button',{name:'Edit record',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Edit body record'});
  await dialog.getByRole('switch',{name:'Omit scale snapshot'}).click();await page.keyboard.press('Escape');
  await expect(page.getByRole('heading',{name:'Discard changes?',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Keep editing',exact:true}).click();await expect(dialog).toBeVisible();
});

test('creates, edits, and deletes a measurement record through the real API',async({page})=>{
  await page.unroute(/\/api\/body-records(\?.*)?$/);
  await page.goto('/body');
  // With nothing recorded the card offers the first record; the way to the history arrives with it.
  const card=page.locator('.body-measurements');
  await expect(card.getByText('No measurements yet',{exact:true})).toBeVisible();
  await expect(card.getByRole('button',{name:'Open history',exact:true})).toHaveCount(0);
  await card.getByRole('button',{name:'Add body record',exact:true}).click();
  const add=page.getByRole('dialog',{name:'Add body record'});
  await add.getByLabel('Waist (cm)',{exact:true}).fill('81.2');
  await add.getByRole('button',{name:'Save body record'}).click();
  await expect(add).toBeHidden();
  await card.getByRole('button',{name:'Open history',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Body history',exact:true})).toBeVisible();
  const record=page.getByRole('button',{name:/Waist 81.2 cm/});
  await record.click();
  await page.getByRole('button',{name:'Edit record',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Edit body record'});
  await editor.getByRole('button',{name:'in',exact:true}).click();
  await expect(editor.getByLabel('Waist (in)',{exact:true})).toHaveValue('32');
  await editor.getByLabel('Body fat (%)',{exact:true}).fill('18.5');
  await editor.getByRole('button',{name:'Save body record'}).click();
  await expect(page.locator('.body-measurement-summary')).toContainText('81.2');
  await expect(page.locator('.body-measurement-summary')).toContainText('18.5%');
  await page.getByRole('button',{name:'Edit record',exact:true}).click();
  await editor.getByLabel('Body fat (%)',{exact:true}).fill('');
  await editor.getByRole('button',{name:'Save body record'}).click();
  await expect(page.locator('.body-measurement-summary')).not.toContainText('18.5%');
  await expect(page.locator('.body-measurement-summary')).toContainText('81.2');
  await page.getByRole('button',{name:'Edit record',exact:true}).click();
  await editor.getByRole('button',{name:'Delete record',exact:true}).click();
  const confirm=page.getByRole('dialog',{name:'Delete Body record?'});
  await confirm.getByRole('button',{name:'Keep record'}).click();
  await expect(confirm).toBeHidden();
  await expect(editor).toBeVisible();
  await editor.getByRole('button',{name:'Delete record',exact:true}).click();
  await confirm.getByRole('button',{name:'Delete record',exact:true}).click();
  await expect(page.getByRole('status').getByText('No body records yet',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to Body history',exact:true}).click();
  await expect(record).toHaveCount(0);
});
