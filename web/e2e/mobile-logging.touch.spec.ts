import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';
import {ADDED_NOTICE_MS} from '../src/lib/heldMutations';
import {swipe} from './helpers/touch';

// Fast logging keeps the batch review: a recent food reaches "Log" in one tap
// from the dialog. Dashboard stays focused on daily summaries.
let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'mobile-logging-user',[
    {name:'Overnight oats',time:'08:00',calories:410},
    {name:'Chicken rice bowl',time:'13:00',calories:620},
  ]);
});

test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const foodCards=(page:Page,name:string)=>page.locator('.food-time-card').filter({has:page.getByRole('heading',{name})});

async function openFoodLog(page:Page){
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Food Log',exact:true,level:1})).toBeVisible();
}

test('a recent food opens the portion review at its last portion before joining the batch',async({page})=>{
  await openFoodLog(page);
  const before=await foodCards(page,'Porridge').count();
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  // Porridge is a habit at 07:00 or, at other hours, simply the latest food: either section offers it.
  await expect(dialog.getByRole('region',{name:/picks$|^Recent and frequent$/}).first()).toBeVisible();

  await dialog.getByRole('button',{name:/^Porridge,/}).click();
  // Like a search result, it is reviewed first; nothing is queued or logged yet.
  const review=page.getByRole('dialog',{name:'Review food',exact:true});
  await expect(review).toBeVisible();
  await expect(review.getByLabel('Food name')).toHaveValue('Porridge');
  await expect(page.getByRole('dialog',{name:/^Batch \(/})).toHaveCount(0);
  await review.getByRole('button',{name:'Add to batch',exact:true}).click();
  const batch=page.getByRole('dialog',{name:'Batch (1 food)',exact:true});
  await expect(batch).toBeVisible();
  const logButton=batch.getByRole('button',{name:'Log 1 food',exact:true});
  await expect(logButton).toBeFocused();
  await logButton.click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(foodCards(page,'Porridge')).toHaveCount(before+1);
});

test('the plus on a food adds it to the batch in one tap and Undo takes it back',async({page})=>{
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  const add=dialog.getByRole('button',{name:'Add Porridge to batch',exact:true}).first();
  const box=(await add.boundingBox())!;
  expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(43.99);
  await add.click();
  // No review opens: the dialog stays on the list and says what it added.
  await expect(page.getByRole('dialog',{name:'Review food',exact:true})).toHaveCount(0);
  const added=dialog.getByRole('status').filter({hasText:'Added Porridge'});
  await expect(added).toBeVisible();
  await expect(dialog.getByRole('button',{name:'View batch, 1 food',exact:true})).toBeVisible();
  await added.getByRole('button',{name:/^Undo/}).click();
  await expect(added).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:/^View batch/})).toHaveCount(0);
  // The same tap still leads to a batch that can be logged.
  await page.waitForTimeout(500);
  await add.click();
  await expect(added).toBeVisible();
  // It wears the card of the page's own messages, leaves by itself, and does not come back with the batch.
  const look=(selector:string)=>page.locator(selector).evaluate(element=>{
    const {backgroundColor,color,borderTopColor,borderRadius,fontSize,boxShadow}=getComputedStyle(element);
    return {backgroundColor,color,borderTopColor,borderRadius,fontSize,boxShadow};
  });
  const inDialog=await look('.batch-added');
  await expect(added).toHaveCount(0,{timeout:ADDED_NOTICE_MS+3000});
  await dialog.getByRole('button',{name:'View batch, 1 food',exact:true}).click();
  await page.getByRole('button',{name:'Log 1 food',exact:true}).click();
  await expect(page.locator('.undo-toast')).toContainText('Logged 1 food');
  expect(await look('.undo-toast')).toEqual(inDialog);
  await page.locator('.undo-toast').getByRole('button',{name:'Undo',exact:true}).click();
  await expect(page.locator('.undo-toast')).toContainText('Undone.');
});

test('the batch review previews the day total with the batch drawn after logged food',async({page})=>{
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const recents=page.getByRole('dialog',{name:'Log food',exact:true});
  await recents.getByRole('button',{name:/^Porridge,/}).click();
  await page.getByRole('dialog',{name:'Review food',exact:true}).getByRole('button',{name:'Add to batch',exact:true}).click();
  const preview=page.getByRole('dialog',{name:'Batch (1 food)',exact:true}).getByRole('region',{name:'Day total after logging'});
  await expect(preview.getByText('Today after logging')).toBeVisible();
  // The batch total heads the review; the preview reads only as the day and never repeats it.
  await expect(preview.getByText('+350 kcal')).toHaveCount(0);
  await expect(preview.locator('.day-energy-preview-total strong')).toHaveText(/ kcal$/);
  await expect(preview.getByText(/ kcal already logged$/)).toBeVisible();
  await expect(preview.locator('.ring-label')).toHaveText(/^(left|over)$/);
  // The small ring's caption stays legible.
  expect(await preview.locator('.ring-label').evaluate(element=>element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(9);
  await expect(preview.getByRole('img',{name:/ kcal after logging, including 350 kcal from this batch$/})).toBeVisible();
  await expect(preview.locator('.ring-pending')).toHaveCount(1);
});

test('Dashboard omits Log again while recent foods remain in the picker',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Log again'})).toHaveCount(0);
});

test('search runs after a pause in typing and reuses a repeated query',async({page})=>{
  let calls=0;
  await page.route('**/api/foods/search?**',async route=>{
    calls+=1;
    await route.fulfill({json:[{name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g'}]});
  });
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const search=page.getByRole('dialog').getByLabel('Search term',{exact:true});
  await search.fill('eg');
  await page.waitForTimeout(1100);
  expect(calls).toBe(0);

  await search.fill('egg');
  await expect(page.getByRole('button',{name:'Boiled egg',exact:true})).toBeVisible();
  expect(calls).toBe(1);

  await search.fill('eggs');
  await search.fill('egg');
  await page.waitForTimeout(1100);
  expect(calls).toBe(1);
});

test('the search field shows that a search is in flight',async({page})=>{
  let release=()=>{};
  const answered=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/foods/search?**',async route=>{
    await answered;
    await route.fulfill({json:[{name:'Rolled oats',calories:379,protein:13,carbs:68,fat:6.5,fiber:10,source:'Open Food Facts',servingGrams:100,portions:[],code:null,basis:'per100g'}]});
  });
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const search=page.getByRole('dialog').getByLabel('Search term',{exact:true});
  await search.fill('oats');
  // Remounting the input when the indicator appears would close the on-screen keyboard.
  await search.evaluate(input=>{(window as unknown as {searchInput:Element}).searchInput=input;});
  const spinner=page.getByRole('status',{name:'Searching',exact:true});
  await expect(spinner).toBeVisible();
  await expect(search).toBeFocused();
  release();
  await expect(page.getByRole('button',{name:'Rolled oats',exact:true})).toBeVisible();
  await expect(spinner).toHaveCount(0);
  await expect(search).toBeFocused();
  expect(await search.evaluate(input=>input===(window as unknown as {searchInput:Element}).searchInput)).toBe(true);
});

test('one tap empties the search after a food is added, ready for the next one',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[{name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g'}]}));
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  const search=dialog.getByLabel('Search term',{exact:true});
  const clear=dialog.getByRole('button',{name:'Clear search',exact:true});
  await expect(clear).toHaveCount(0);
  await search.fill('egg');
  const box=(await clear.boundingBox())!;
  expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(43.99);
  await dialog.getByRole('button',{name:'Add Boiled egg to batch',exact:true}).click();
  await expect(dialog.getByText('Added Boiled egg',{exact:true})).toBeVisible();
  // The added food stays in the batch; only the words and their results go.
  await clear.click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(clear).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Boiled egg',exact:true})).toHaveCount(0);
  await expect(dialog.getByRole('region',{name:/picks$|^Recent and frequent$/}).first()).toBeVisible();
  await expect(dialog.getByText('Added Boiled egg',{exact:true})).toBeVisible();

  await dialog.getByRole('button',{name:'Your foods',exact:true}).click();
  await dialog.getByLabel('Find your food',{exact:true}).fill('no such food');
  await expect(dialog.getByText('No matching saved foods',{exact:true})).toBeVisible();
  await clear.click();
  await expect(dialog.getByLabel('Find your food',{exact:true})).toHaveValue('');
  await expect(dialog.getByText('No matching saved foods',{exact:true})).toHaveCount(0);
});

test('a reviewed provider food starts at its declared serving without shortcut chips',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[{name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g'}]}));
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  await page.getByRole('dialog').getByLabel('Search term',{exact:true}).fill('egg');
  await page.getByRole('button',{name:'Boiled egg',exact:true}).click();
  await expect(page.getByLabel('Quantity',{exact:true})).toHaveValue('1');
  await expect(page.locator('.live-calorie-value')).toContainText('78');
  await expect(page.getByRole('group',{name:/Quick .* amounts/})).toHaveCount(0);
  // Nutrients are per 100 g, so a serving without a weight is not offered for a provider food.
  await expect(page.locator('#food-unit option',{hasText:'Serving (weight unknown)'})).toHaveCount(0);
});

test('Back steps out of review, batch line edit, and batch without closing the food dialog',async({page})=>{
  let calls=0;
  await page.route('**/api/foods/search?**',route=>{calls+=1;return route.fulfill({json:[{name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g'}]});});
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const logDialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await logDialog.getByLabel('Search term',{exact:true}).fill('egg');
  await page.getByRole('button',{name:'Boiled egg',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Review food',exact:true})).toBeVisible();

  await page.goBack();
  await expect(logDialog).toBeVisible();
  // The query and its answers come back as they were, without another search.
  await expect(logDialog.getByLabel('Search term',{exact:true})).toHaveValue('egg');
  await expect(page.getByRole('button',{name:'Boiled egg',exact:true})).toBeVisible();
  await page.waitForTimeout(1100);
  expect(calls).toBe(1);

  await page.getByRole('button',{name:'Boiled egg',exact:true}).click();
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  const batch=page.getByRole('dialog',{name:'Batch (1 food)',exact:true});
  await expect(batch).toBeVisible();
  const row=batch.locator('.batch-food').filter({hasText:'Boiled egg'});
  const revealActions=async()=>{
    const box=(await row.locator('.batch-food-summary').boundingBox())!;
    await swipe(page,{x:box.x+box.width-60,y:box.y+25},{x:box.x+box.width-180,y:box.y+25});
    await expect(row).toHaveClass(/actions-open/);
  };
  await revealActions();
  await row.locator('.batch-food-actions').getByRole('button',{name:'Edit',exact:true}).click();
  await expect(batch.locator('.review-food-heading')).toContainText('Boiled egg');
  await expect(batch.getByLabel('Quantity',{exact:true})).toBeFocused();

  await page.goBack();
  await expect(batch.locator('.review-food-heading')).toHaveCount(0);
  await expect(batch.getByRole('button',{name:'Log 1 food',exact:true})).toBeVisible();

  await page.goBack();
  await expect(logDialog).toBeVisible();
  await expect(logDialog.getByRole('button',{name:'View batch, 1 food',exact:true})).toBeVisible();

  // Leave no batch behind for the tests that follow.
  await logDialog.getByRole('button',{name:'View batch, 1 food',exact:true}).click();
  await revealActions();
  await row.locator('.batch-food-actions').getByRole('button',{name:'Remove Boiled egg',exact:true}).click();
  await expect(page.getByRole('button',{name:'Remove Boiled egg',exact:true})).toHaveCount(0);
});

// Earlier tests in this file log food today, so read the true totals from the ring's accessible name.
async function ringRemaining(page:Page){
  const ring=page.locator('.today-nutrition-card').getByRole('img',{name:/^[\d,]+ kcal (?:left|over), [\d,]+ of [\d,]+ kcal logged$/});
  await expect(ring).toBeVisible();
  const [remaining,logged,target]=(await ring.getAttribute('aria-label'))!.match(/\d[\d,]*/g)!.map(value=>Number(value.replace(/,/g,'')));
  expect(logged).toBeGreaterThanOrEqual(1030);
  expect(remaining).toBe(Math.abs(target-logged));
  return {ring,expected:remaining.toLocaleString('en-MY')};
}

test('the Dashboard ring shows its true remaining value at once with reduced motion',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  const {ring,expected}=await ringRemaining(page);
  await expect(ring.locator('text').first()).toHaveText(expected,{timeout:100});
});

test('the Dashboard landing count settles on the true remaining value',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/');
  const {ring,expected}=await ringRemaining(page);
  await expect(ring.locator('text').first()).toHaveText(expected,{timeout:3000});
  // The cascade leaves no transform behind on the cards once it finishes.
  await expect.poll(()=>page.locator('.dashboard-intro .panel').first().evaluate(el=>getComputedStyle(el).transform)).toBe('none');
});
