import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';

// What the food search and the barcode lookup say while they wait, without a connection, and with a long library.
let session:Awaited<ReturnType<typeof seedMobileUser>>;
test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'food-search-answers-user',[
    {name:'Overnight oats',time:'08:00',calories:410},
    {name:'Chicken rice bowl',time:'13:00',calories:620},
  ]);
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const food=(name:string,extra:Record<string,unknown>={})=>({name,calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 piece',grams:50}],code:null,basis:'per100g',...extra});

async function openLogFood(page:Page){
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await expect(dialog.getByLabel('Search term',{exact:true})).toBeVisible();
  return dialog;
}

test('without a connection a search answers from this device, and asks again once it is back',async({page,context})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[food('Chicken rice, hawker style')]}));
  const dialog=await openLogFood(page);
  await context.setOffline(true);
  await dialog.getByLabel('Search term',{exact:true}).fill('chicken rice');
  await expect(dialog.getByRole('region',{name:'Logged before'}).getByRole('button',{name:/^Chicken rice bowl/})).toBeVisible();
  await expect(dialog.getByText('You’re offline. These are the foods on this device.',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  // Words this device does not know say so, and say why.
  await dialog.getByLabel('Search term',{exact:true}).fill('dragonfruit tart');
  await expect(dialog.locator('.food-no-match')).toContainText('No saved foods match “dragonfruit tart”');
  await expect(dialog.locator('.food-no-match')).toContainText('You’re offline');
  await dialog.getByLabel('Search term',{exact:true}).fill('chicken');
  await expect(dialog.getByRole('region',{name:'Logged before'})).toBeVisible();
  await context.setOffline(false);
  await expect(dialog.getByRole('button',{name:'Chicken rice, hawker style',exact:true})).toBeVisible();
  await expect(dialog.getByText(/You’re offline/)).toHaveCount(0);
});

test('a search that fails says so above the foods this device still finds',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.abort('internetdisconnected'));
  const dialog=await openLogFood(page);
  await dialog.getByLabel('Search term',{exact:true}).fill('chicken');
  const problem=dialog.getByRole('alert');
  await expect(problem).toContainText('Food lookup failed');
  const logged=dialog.getByRole('region',{name:'Logged before'});
  await expect(logged).toBeVisible();
  expect((await problem.boundingBox())!.y).toBeLessThan((await logged.boundingBox())!.y);
});

test('a "+" that cannot add says why over the list, not under it',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[food('Impossible block',{calories:900,portions:[{label:'1 crate',grams:9999}]}),...Array.from({length:20},(_,index)=>food(`Plain block ${index}`))]}));
  const dialog=await openLogFood(page);
  await dialog.getByLabel('Search term',{exact:true}).fill('block');
  await dialog.getByRole('button',{name:'Add Impossible block to batch',exact:true}).click();
  const notice=dialog.locator('.batch-added');
  await expect(notice).toBeInViewport({ratio:1});
  await expect(dialog.getByText('Food lookup failed')).toHaveCount(0);
  await notice.getByRole('button',{name:'Dismiss notice',exact:true}).click();
  await expect(notice).toHaveCount(0);
});

test('a barcode being looked up shows its digits and holds the next scan',async({page})=>{
  let release=()=>{};
  await page.route('**/api/foods/barcode/**',async route=>{
    await new Promise<void>(resolve=>{release=resolve;});
    await route.fulfill({json:food('Canned soup',{code:'5012345678924'})});
  });
  const dialog=await openLogFood(page);
  await dialog.getByRole('button',{name:'Barcode',exact:true}).click();
  await dialog.getByLabel('Barcode digits',{exact:true}).fill('5012345678924');
  await dialog.getByLabel('Barcode digits',{exact:true}).press('Enter');
  await expect(dialog.getByText('Looking up 5012345678924…',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Scan barcode with camera'})).toBeDisabled();
  release();
  await expect(dialog.getByRole('button',{name:'Canned soup',exact:true})).toBeVisible();
  await expect(dialog.getByText(/^Looking up/)).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Scan barcode with camera'})).toBeEnabled();
});

test('a library of hundreds of foods is drawn as it is scrolled, and keeps its place through a review',async({page})=>{
  const saved=(index:number)=>({id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`,revision:1,deleted:false,name:`Saved food ${String(index).padStart(3,'0')}`,source:'manual',calories:120,protein:10,carbs:12,fat:3,fiber:1,servingGrams:100,favourite:false,ingredientsJson:'[]',cookedYieldGrams:null,portionsJson:'[]',barcode:null,measure:'g'});
  await page.route('**/api/foods',route=>route.fulfill({json:{foods:Array.from({length:400},(_,index)=>saved(index)),revision:999,foodRevision:999}}));
  const dialog=await openLogFood(page);
  await dialog.getByRole('button',{name:'Your foods',exact:true}).click();
  const rows=dialog.locator('.food-row');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeLessThan(120);
  const body=dialog.locator('.modal-body');
  const target=dialog.getByRole('button',{name:'Saved food 150 Custom',exact:true});
  await expect(async()=>{await body.evaluate(node=>{node.scrollTop=node.scrollHeight;});expect(await target.count()).toBe(1);}).toPass();
  await target.scrollIntoViewIfNeeded();
  // Read as the tap lands: bringing the row to where it can be tapped may scroll a little further.
  await body.evaluate(node=>node.addEventListener('click',()=>{node.dataset.tappedAt=String(node.scrollTop);},{capture:true,once:true}));
  await target.click();
  await expect(page.getByRole('dialog',{name:'Review food',exact:true})).toBeVisible();
  await page.goBack();
  await expect(target).toBeInViewport();
  const [now,tapped]=await body.evaluate(node=>[node.scrollTop,Number(node.dataset.tappedAt)]);
  expect(Math.abs(now-tapped),`at ${now}, tapped at ${tapped}`).toBeLessThan(4);
  // The search still looks through all of them.
  await dialog.getByLabel('Find your food',{exact:true}).fill('food 399');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Saved food 399');
});
