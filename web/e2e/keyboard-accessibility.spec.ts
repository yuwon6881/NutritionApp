import {test,expect,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async({request})=>{
  const response=await signInApi(request,'test-keyboard');
  expect(response.ok(),await response.text()).toBeTruthy();

  const state=await (await request.get('/api/state')).json();
  const profile=await request.post('/api/sync',{headers,data:{
    id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,delete:false,data:{
      age:30,dateOfBirth:'1996-03-14',heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,
      proteinGrams:null,resistanceTraining:true,pregnancyOrBreastfeeding:false,medicalNutrition:false,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',energyAdjustmentPercent:0,
    },
  }});
  expect(profile.ok(),await profile.text()).toBeTruthy();
  const preview=await (await request.get('/api/coach/preview')).json();
  const accepted=await request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision:preview.revision}});
  expect(accepted.ok(),await accepted.text()).toBeTruthy();

  const food=await request.post('/api/sync',{headers,data:{
    id:randomUUID(),recordId:randomUUID(),kind:'food',expectedRevision:0,delete:false,data:{
      name:'Keyboard saved food',calories:210,protein:12,carbs:24,fat:7,fiber:3,servingGrams:100,favourite:true,source:'custom',ingredientsJson:'[]',cookedYieldGrams:null,
    },
  }});
  expect(food.ok(),await food.text()).toBeTruthy();
  session=await request.storageState();
});

test('keyboard actions submit forms and activate only the focused control',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.route('**/api/foods/search*',route=>route.fulfill({contentType:'application/json',body:JSON.stringify([
    {name:'Keyboard nasi goreng',calories:81,protein:5.3,carbs:12.1,fat:0.6,fiber:null,source:'Open Food Facts / ODbL / 20422677',servingGrams:100,basis:'per100g'},
  ])}));
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();

  const search=page.getByLabel('Search term',{exact:true});
  await search.fill('nasi goreng');
  await search.press('Enter');
  await expect(page.getByRole('heading',{name:'Log food',exact:true})).toBeVisible();
  await expect(page.getByText('Keyboard nasi goreng',{exact:true})).toBeVisible();

  const result=page.locator('.food-row.interactive').filter({hasText:'Keyboard nasi goreng'});
  const saveResult=result.getByRole('button',{name:/Save Keyboard nasi goreng/});
  await saveResult.focus();
  await saveResult.press('Enter');
  await expect(page.getByRole('heading',{name:'Log food',exact:true})).toBeVisible();

  // Choosing is a real button named by the food; the Save control is a sibling, not nested inside it.
  const chooseResult=result.getByRole('button',{name:'Keyboard nasi goreng',exact:true});
  await expect(saveResult.locator('xpath=ancestor::button')).toHaveCount(0);
  await chooseResult.focus();
  await chooseResult.press('Enter');
  await expect(page.getByRole('heading',{name:'Review food',exact:true})).toBeVisible();
  await expect(page.getByRole('dialog',{name:'Review food',exact:true})).toBeVisible();
  await expect(page.getByLabel('Quantity',{exact:true})).not.toBeFocused();

  const timeTrigger=page.locator('.custom-time-trigger');
  await timeTrigger.press('Enter');
  await expect(page.locator('.custom-time-popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.custom-time-popover')).toHaveCount(0);
  await expect(page.getByRole('dialog',{name:'Review food',exact:true})).toBeVisible();
});

test('mobile back dismisses the active sheet without leaving the diary',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:390,height:800});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();

  const launcher=page.getByRole('button',{name:'Add entry',exact:true});
  await launcher.click();
  const sheet=page.getByRole('dialog',{name:'Add',exact:true});
  await expect(sheet).toBeVisible();
  expect(await page.locator('.topbar').evaluate(element=>getComputedStyle(element).position)).toBe('sticky');
  expect(await page.locator('.sidebar').evaluate(element=>getComputedStyle(element).position)).toBe('fixed');
  expect(await page.locator('.modal-surface').evaluate(element=>getComputedStyle(element,'::before').content)).toBe('""');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();

  const currentUrl=page.url();
  await page.evaluate(()=>window.history.back());
  await expect(sheet).toHaveCount(0);
  expect(page.url()).toBe(currentUrl);
  await expect(launcher).toBeFocused();
});

test('batch rows, pickers, action sheets, and segmented controls preserve keyboard and ARIA semantics',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();

  // ActionSheet keeps concise exact labels when no description is provided.
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  const addSheet=page.getByRole('dialog',{name:'Add',exact:true});
  const quickOption=addSheet.getByRole('button',{name:'Quick add',exact:true});
  await expect(quickOption).not.toHaveAttribute('aria-describedby',/.+/);
  await expect(addSheet).not.toContainText('Log calories without searching');
  await addSheet.getByRole('button',{name:'Log food',exact:true}).click();

  // On a phone the food filters are one menu, whole in the row of the two ways to add.
  await page.getByRole('button',{name:'Your foods',exact:true}).click();
  const filterMenu=page.getByRole('button',{name:'Choose foods to show',exact:true});
  await expect(filterMenu).toHaveText('All foods');
  await filterMenu.focus();
  await filterMenu.press('Enter');
  await expect(page.getByRole('listbox',{name:'Foods to show'}).getByRole('option')).toHaveText(['All foods','Favourites','Custom','Recipes','Recent']);
  await filterMenu.press('ArrowDown');
  await filterMenu.press('Enter');
  await expect(filterMenu).toHaveText('Favourites');
  await expect(filterMenu).toBeFocused();
  for(const width of [320,360]){
    await page.setViewportSize({width,height:844});
    expect(await page.locator('.food-entry-shortcuts').evaluate(row=>row.scrollWidth<=row.clientWidth+1)).toBe(true);
  }

  // Wider windows show them as segments: controls without an explicit id keep unique button IDs and scope arrow keys to their own group.
  await page.setViewportSize({width:768,height:844});
  const methodGroup=page.getByRole('group',{name:'Food logging method'});
  const filterGroup=page.getByRole('group',{name:'Filter your foods'});
  const segmentIds=await page.locator('.segmented-control button[id]').evaluateAll(buttons=>buttons.map(button=>button.id));
  expect(new Set(segmentIds).size).toBe(segmentIds.length);
  const allFilter=filterGroup.getByRole('button',{name:'All',exact:true});
  // Arrow keys move on from the chosen filter, which the menu left on Favourites.
  await expect(filterGroup.getByRole('button',{name:'Favourites',exact:true})).toHaveAttribute('aria-pressed','true');
  await allFilter.click();
  await allFilter.press('ArrowRight');
  await expect(filterGroup.getByRole('button',{name:'Favourites',exact:true})).toBeFocused();
  await expect(methodGroup.getByRole('button',{name:'Your foods',exact:true})).toHaveAttribute('aria-pressed','true');
  await filterGroup.getByRole('button',{name:'All',exact:true}).click();
  await page.setViewportSize({width:390,height:844});

  await page.locator('.food-row.interactive').filter({hasText:'Keyboard saved food'}).click();
  await expect(page.getByRole('heading',{name:'Review food',exact:true})).toBeVisible();

  // Select exposes aria-activedescendant and Home/End keyboard navigation when open.
  const unitTrigger=page.getByRole('button',{name:'Choose unit',exact:true});
  await unitTrigger.focus();
  await unitTrigger.press('ArrowDown');
  await expect(unitTrigger).toHaveAttribute('aria-expanded','true');
  await expect(unitTrigger).toHaveAttribute('aria-activedescendant',/-opt-\d+$/);
  await unitTrigger.press('End');
  const lastActive=await unitTrigger.getAttribute('aria-activedescendant');
  await unitTrigger.press('Home');
  const firstActive=await unitTrigger.getAttribute('aria-activedescendant');
  expect(firstActive).toMatch(/-opt-0$/);
  expect(lastActive).not.toBeNull();
  await unitTrigger.press('Escape');
  await expect(unitTrigger).toHaveAttribute('aria-expanded','false');

  // TimePicker exposes accessible trigger label, aria-describedby, and aria-controls when open.
  const timeTrigger=page.getByRole('button',{name:'Choose meal time',exact:true});
  await expect(timeTrigger).toHaveAttribute('aria-describedby',/food-time-value/);
  await timeTrigger.click();
  const timePopover=page.getByRole('dialog',{name:'Choose Meal time',exact:true});
  await expect(timePopover).toBeVisible();
  await expect(timeTrigger).toHaveAttribute('aria-controls','food-time-popover');
  await page.keyboard.press('Escape');
  await expect(timeTrigger).toBeFocused();

  // Mobile/tablet batch row actions are reachable by tap/keyboard without swiping, Escape closes only the row, and saving restores focus.
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  const batchDialog=page.getByRole('dialog',{name:'Batch (1 food)',exact:true});
  const row=batchDialog.locator('.batch-food').filter({hasText:'Keyboard saved food'});
  const summary=row.locator('.batch-food-summary');
  await expect(summary).toHaveAttribute('aria-expanded','false');
  await summary.click();
  await expect(row).toHaveClass(/actions-open/);
  await expect(summary).toHaveAttribute('aria-expanded','true');

  // Pressing Escape while focused inside revealed row actions closes only the row and returns focus to the row.
  const editButton=row.locator('.batch-food-actions').getByRole('button',{name:'Edit',exact:true});
  await editButton.focus();
  await page.keyboard.press('Escape');
  await expect(row).not.toHaveClass(/actions-open/);
  await expect(batchDialog).toBeVisible();
  await expect(summary).toBeFocused();

  // Opening via keyboard Enter, editing, and saving restores focus back to the row summary.
  await summary.press('Enter');
  await expect(row).toHaveClass(/actions-open/);
  await editButton.click();
  await expect(page.getByLabel('Quantity',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(batchDialog).toBeVisible();
  await expect(summary).toBeFocused();

  // Clean up batch item so no leftover batch remains.
  await summary.click();
  await row.locator('.batch-food-actions').getByRole('button',{name:'Remove Keyboard saved food',exact:true}).click();
  await expect(row).toHaveCount(0);
});
