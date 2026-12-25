import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';
import {swipe} from './helpers/touch';

// The dialog shell on a phone: a sheet that a pull on its header closes, that asks before it drops
// typed work, and whose inner steps go back from the header.
let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'dialog-sheet-user',[{name:'Overnight oats',time:'08:00',calories:410}]);
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const sheet=(page:Page,name:string)=>page.getByRole('dialog',{name,exact:true});

async function openAdd(page:Page){
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await expect(sheet(page,'Add')).toBeVisible();
  await page.waitForTimeout(400);
}

/** A slow pull on the title, so distance decides rather than speed. */
async function pull(page:Page,name:string,distance:number){
  const box=(await sheet(page,name).getByRole('heading',{name,exact:true}).first().boundingBox())!;
  const from={x:box.x+20,y:box.y+box.height/2};
  await swipe(page,from,{x:from.x,y:from.y+distance});
}

test('pulling the header down closes a clean sheet, and a short pull springs back',async({page})=>{
  await openAdd(page);
  await pull(page,'Add',14);
  await page.waitForTimeout(350);
  await expect(sheet(page,'Add')).toBeVisible();
  expect(await sheet(page,'Add').locator('.modal-surface').evaluate(element=>new DOMMatrix(getComputedStyle(element).transform).f)).toBe(0);
  await pull(page,'Add',240);
  await expect(sheet(page,'Add')).toHaveCount(0);
});

test('pulling a sheet with typed work asks first and keeps the work',async({page})=>{
  await openAdd(page);
  await sheet(page,'Add').getByRole('button',{name:'Log weight',exact:true}).click();
  await expect(sheet(page,'Log weight')).toBeVisible();
  await page.locator('#weight-entry-kg').fill('77.2');
  await page.locator('#weight-entry-kg').blur();
  await page.waitForTimeout(400);
  await pull(page,'Log weight',260);
  await expect(page.getByRole('alertdialog')).toContainText('Discard changes?');
  await page.getByRole('button',{name:'Keep editing'}).click();
  await expect(page.locator('#weight-entry-kg')).toHaveValue('77.2');
});

test('an inner step goes back from the header without closing the sheet',async({page})=>{
  await openAdd(page);
  await sheet(page,'Add').getByRole('button',{name:'Log food',exact:true}).click();
  await sheet(page,'Log food').getByRole('button',{name:'Manual entry',exact:true}).click();
  const back=sheet(page,'Review food').locator('.modal-header').getByRole('button',{name:'Back',exact:true});
  await expect(back).toBeVisible();
  await back.click();
  await expect(sheet(page,'Log food')).toBeVisible();
});

test('Clear day opens from the menu and stays open until answered',async({page})=>{
  await page.goto('/food-log');
  await page.locator('.food-diary-menu-trigger').click();
  await page.getByText('Clear day',{exact:true}).click();
  const confirm=page.getByRole('dialog',{name:/Clear day/});
  await expect(confirm).toBeVisible();
  await page.waitForTimeout(600);
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(confirm).toHaveCount(0);
});
