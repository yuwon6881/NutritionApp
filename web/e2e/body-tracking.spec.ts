import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';
import {bodyRecords,mockBodyRecords} from './helpers/bodyRecords';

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
  await expect(page.getByText('Change from Aug 15, 2026 to Sep 26, 2026.',{exact:true})).toBeVisible();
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
  await expect(page.getByText('Change from Jul 20, 2026 to Sep 26, 2026.',{exact:true})).toBeVisible();
});

test('AI body-fat estimate needs three photos and fills the field only when used',async({page})=>{
  await page.goto('/body');
  await page.getByRole('button',{name:'Add body record',exact:true}).click();
  const add=page.getByRole('dialog',{name:'Add body record'});
  await expect(add.getByRole('button',{name:'Estimate body fat',exact:true})).toBeDisabled();
  await expect(add.getByText('Add front, side, and back photos to estimate.',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button',{name:'Open history',exact:true}).click();
  await page.getByRole('button',{name:'Edit',exact:true}).first().click();
  const dialog=page.getByRole('dialog',{name:'Edit body record'});
  const estimate=dialog.getByRole('button',{name:'Estimate body fat',exact:true});
  await expect(estimate).toBeEnabled();
  const request=page.waitForRequest('**/api/body-records/body-fat-estimate');
  await estimate.click();
  const body=(await request).postDataJSON();
  expect(body.photos).toEqual([{angle:'front',photoId:'body-newest-front'},{angle:'side',photoId:'body-newest-side'},{angle:'back',photoId:'body-newest-back'}]);
  expect(body.measurements).toEqual({neckCm:37.5,waistCm:81,hipsCm:96});
  await expect(dialog.getByRole('heading',{name:'AI estimate: 17.5%'})).toBeFocused();
  await expect(dialog.getByText('Likely 15.5–19.5% · Medium confidence',{exact:true})).toBeVisible();
  await expect(dialog.getByLabel('Body fat (%)',{exact:true})).toHaveValue('18.5');
  await dialog.getByRole('button',{name:'Use 17.5%',exact:true}).click();
  await expect(dialog.getByLabel('Body fat (%)',{exact:true})).toHaveValue('17.5');
  await expect(dialog.getByRole('button',{name:'Choose body fat method'})).toHaveText('AI photo estimate');
  await dialog.getByRole('button',{name:'Choose body fat method'}).click();
  await page.getByRole('option',{name:'DEXA',exact:true}).click();
  await expect(dialog.getByRole('button',{name:'Choose body fat method'})).toHaveText('DEXA');
  await dialog.getByLabel('Waist (cm)',{exact:true}).fill('80');
  await expect(dialog.getByText(/Based on earlier data/)).toBeVisible();
});

test('AI body-fat estimate errors stay beside the action and keep manual entry available',async({page})=>{
  await page.route('**/api/body-records/body-fat-estimate',route=>route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({message:'The photos could not be assessed. Use clear, well-lit front, side, and back photos.'})}));
  await openNewestRecord(page);
  await page.getByRole('button',{name:'Edit record',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Edit body record'});
  await dialog.getByRole('button',{name:'Estimate body fat',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('The photos could not be assessed.');
  await dialog.getByLabel('Body fat (%)',{exact:true}).fill('19');
  await expect(dialog.getByLabel('Body fat (%)',{exact:true})).toHaveValue('19');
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
