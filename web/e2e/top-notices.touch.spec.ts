import {test,expect,type Locator,type Page} from '@playwright/test';
import {waitSettled} from './helpers/boundary-support';
import {debugScreenshot} from './helpers/screenshots';
import {seedMobileUser} from './helpers/seed';
import {withTouch} from './helpers/touch';

// Brief messages come in at the top of a phone: clear of the thumb, the navigation and what is likely pressed next.
let session:Awaited<ReturnType<typeof seedMobileUser>>;
test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'top-notices-user',Array.from({length:8},(_,index)=>({name:`Snack ${index+1}`,time:`${String(8+index).padStart(2,'0')}:00`,calories:100+index})));
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const LONG_NAME='Grilled chicken rice with extra cucumber, two soft boiled eggs, house chili sauce and a large bowl of clear soup';
const SIZES=[{width:320,height:640},{width:360,height:740},{width:412,height:839},{width:800,height:900}];
const box=async(target:Locator)=>(await target.boundingBox())!;
const notice=(page:Page)=>page.locator('.undo-toast');

async function openFoodLog(page:Page){
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).first().click();
  await expect(page.locator('.food-day-summary h2')).toHaveText('Today');
}

async function quickAdd(page:Page,name:string){
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Quick add',exact:true}).click();
  const quick=page.getByRole('dialog',{name:'Quick add',exact:true});
  await quick.getByLabel('Calories (kcal)',{exact:true}).fill('50');
  await quick.getByLabel('Name',{exact:true}).fill(name);
  await quick.getByRole('button',{name:'Add entry',exact:true}).click();
  await expect(quick).toHaveCount(0);
  await expect(notice(page)).toBeVisible();
  await waitSettled(page);
}

test('a message on the page comes in under the top bar and leaves the bottom free',async({page})=>{
  await openFoodLog(page);
  for(const size of SIZES){
    await page.setViewportSize(size);
    await quickAdd(page,LONG_NAME);
    const card=await box(notice(page)),bar=await box(page.locator('.topbar'));
    expect(card.y,`under the bar at ${size.width}`).toBeGreaterThanOrEqual(bar.y+bar.height);
    expect(card.y-bar.y-bar.height).toBeLessThanOrEqual(12);
    // Three lines are the most a long name takes.
    expect(card.y+card.height).toBeLessThan(size.height*.3);
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x+card.width).toBeLessThanOrEqual(size.width);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const undo=await box(notice(page).getByRole('button',{name:'Undo',exact:true}));
    expect(undo.height).toBeGreaterThanOrEqual(43.99);
    await debugScreenshot(page,{path:test.info().outputPath(`page-${size.width}.png`)});
    // Undo still answers there, and the next size starts from the same day.
    await notice(page).getByRole('button',{name:'Undo',exact:true}).click();
    await expect(notice(page)).toContainText('Undone.');
    await notice(page).getByRole('button',{name:'Dismiss notice',exact:true}).click();
    await expect(notice(page)).toHaveCount(0);
  }
});

test('a push up sends a message away, and a short one lets it settle back',async({page})=>{
  await openFoodLog(page);
  await quickAdd(page,'Snack by guess');
  const rest=await box(notice(page));
  const grip={x:rest.x+60,y:rest.y+rest.height/2};
  const push=(by:number)=>withTouch(page,async send=>{
    await send('touchStart',grip);
    for(let step=1;step<=6;step++){await send('touchMove',{x:grip.x,y:grip.y+by*step/6});await page.waitForTimeout(60);}
    const moved=(await box(notice(page))).y-rest.y;
    await send('touchEnd');
    return moved;
  });
  expect(await push(-12)).toBeLessThan(-8);
  await expect.poll(async()=>Math.round((await box(notice(page))).y-rest.y)).toBe(0);
  // Downwards it stays where it is, and the page under it does not scroll.
  expect(Math.round(await push(60))).toBe(0);
  await push(-50);
  await expect(notice(page)).toHaveCount(0);
  // Sent away, not undone.
  await expect(page.locator('.food-time-card').filter({hasText:'Snack by guess'})).toBeVisible();
});

test('what "+" added is said under the Log food header, over nothing that is pressed next',async({page})=>{
  const plain=(index:number)=>({name:index?`Plain block ${index}`:LONG_NAME,calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 piece',grams:50}],code:null,basis:'per100g'});
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:Array.from({length:20},(_,index)=>plain(index))}));
  await openFoodLog(page);
  for(const size of SIZES){
    await page.setViewportSize(size);
    await page.getByRole('button',{name:'Log food',exact:true}).first().click();
    const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
    const search=dialog.getByLabel('Search term',{exact:true});
    await search.fill('block');
    const add=dialog.getByRole('button',{name:`Add ${LONG_NAME} to batch`,exact:true});
    await expect(add).toBeVisible();
    await waitSettled(page);
    const [searchBefore,addBefore]=[await box(search),await box(add)];
    await add.click();
    const added=dialog.locator('.batch-added');
    await expect(added).toBeVisible();
    await waitSettled(page);
    // Nothing moves for it.
    expect((await box(search)).y).toBeCloseTo(searchBefore.y,0);
    expect((await box(add)).y).toBeCloseTo(addBefore.y,0);
    const card=await box(added),header=await box(dialog.locator('.modal-header'));
    expect(card.y,`under the header at ${size.width}`).toBeGreaterThanOrEqual(header.y+header.height);
    expect(card.y+card.height,`above the search field at ${size.width}`).toBeLessThanOrEqual(searchBefore.y);
    await debugScreenshot(page,{path:test.info().outputPath(`log-food-${size.width}.png`)});
    // It goes along as the list scrolls, and the way back still works.
    await dialog.locator('.modal-body').evaluate(element=>element.scrollTo({top:400,behavior:'instant'}));
    await expect.poll(async()=>Math.abs((await box(added)).y-card.y)).toBeLessThanOrEqual(1);
    await added.getByRole('button',{name:'Undo',exact:true}).click();
    await expect(added).toHaveCount(0);
    await expect(dialog.getByRole('button',{name:/^View batch/})).toHaveCount(0);
    await dialog.getByRole('button',{name:'Close dialog',exact:true}).click();
    await expect(dialog).toHaveCount(0);
  }
});
