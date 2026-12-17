import {ensureAcceptedPlan} from './helpers/acceptedPlan';
import {test,expect,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async({request})=>{
  expect((await request.post('/api/auth/dev-reset',{headers})).ok()).toBeTruthy();
  const response=await signInApi(request,'test-batch');
  expect(response.ok(),await response.text()).toBeTruthy();
  const state=await (await request.get('/api/state')).json();
  const saved=await request.post('/api/sync',{headers,data:{
    id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,delete:false,data:{
      age:29,dateOfBirth:'1997-01-10',heightCm:180,weightKg:82,sex:'male',activity:1.5,goal:'maintain',maintenance:2700,
      proteinGrams:null,resistanceTraining:true,pregnancyOrBreastfeeding:false,medicalNutrition:false,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',energyAdjustmentPercent:0,
    }
  }});
  expect(saved.ok(),await saved.text()).toBeTruthy();

  // Seed two saved custom foods
  const food1=await request.post('/api/sync',{headers,data:{
    id:randomUUID(),recordId:randomUUID(),kind:'food',expectedRevision:0,delete:false,data:{
      name:'Greek Yogurt 0%',calories:59,protein:10,carbs:3.6,fat:0,fiber:0,servingGrams:100,favourite:true,source:'custom',ingredientsJson:'[]',cookedYieldGrams:null
    }
  }});
  expect(food1.ok(),await food1.text()).toBeTruthy();

  const food2=await request.post('/api/sync',{headers,data:{
    id:randomUUID(),recordId:randomUUID(),kind:'food',expectedRevision:0,delete:false,data:{
      name:'Blueberries Fresh',calories:57,protein:0.7,carbs:14.5,fat:0.3,fiber:2.4,servingGrams:100,favourite:true,source:'custom',ingredientsJson:'[]',cookedYieldGrams:null
    }
  }});
  expect(food2.ok(),await food2.text()).toBeTruthy();

  await ensureAcceptedPlan(request);
  session=await request.storageState();
});

test('batch multi-food logging: checkboxes, live totals rescaling, removal, atomic commit, and a batch kept on close',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();

  // Open Log food modal
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await expect(page.getByRole('heading',{name:'Log food'})).toBeVisible();

  // Search is the default tab; saved foods carry the batch checkboxes.
  await page.getByRole('button',{name:'Your foods',exact:true}).click();

  // Click Greek Yogurt row to review portion and add to batch
  await page.locator('.food-row.interactive').filter({hasText:'Greek Yogurt 0%'}).click();
  await expect(page.getByRole('heading',{name:'Review food'})).toBeVisible();
  await page.getByRole('button',{name:'Add to batch'}).click();
  await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();

  // Closing keeps the batch without asking, and the Dashboard card reopens it.
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const batchCard=page.getByRole('region',{name:'Food estimates'});
  await expect(batchCard).toContainText('1 food ready to log');
  await batchCard.getByRole('button',{name:'Review batch'}).click();
  await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();

  // Add more food to return to selection
  await page.getByRole('button',{name:'Add more food'}).click();
  await expect(page.getByLabel('Search term',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'Your foods',exact:true}).click();

  // Click Blueberries Fresh row to review and add to batch
  await page.locator('.food-row.interactive').filter({hasText:'Blueberries Fresh'}).click();
  await expect(page.getByRole('heading',{name:'Review food'})).toBeVisible();
  await page.getByRole('button',{name:'Add to batch'}).click();
  await expect(page.getByRole('heading',{name:'Batch (2 foods)'})).toBeVisible();

  // Live calorie card checks (59 + 57 = 116 kcal)
  const calorieCard=page.locator('.live-calorie-card');
  await expect(calorieCard).toBeVisible();
  await expect(calorieCard.getByText('116')).toBeVisible();
  await expect(page.getByRole('button',{name:'Log all 2 foods'})).toBeVisible();

  // Completed setup supplies the accepted target while the preview adds the batch to the empty day.
  const dayPreview=page.getByRole('region',{name:'Day total after logging'});
  // The batch total heads the review, so the preview shows only the day: its new total and what was logged before.
  await expect(dayPreview.getByText('+116 kcal')).toHaveCount(0);
  await expect(dayPreview.locator('.day-energy-preview-total strong')).toHaveText('116 kcal');
  await expect(dayPreview.getByText('0 kcal already logged')).toBeVisible();
  await expect(dayPreview).toContainText('2,700');
  await expect(dayPreview.getByRole('img')).toBeVisible();

  // Rescale quantity of Greek Yogurt from 100g to 200g (59 * 2 = 118 + 57 = 175 kcal)
  await expect(page.locator('.batch-food input')).toHaveCount(0);
  // A busy frame must not postpone editor focus and then steal it during quantity entry.
  const animationFrame=await page.evaluateHandle(()=>window.requestAnimationFrame);
  await page.evaluate(original=>{
    window.requestAnimationFrame=callback=>original(timestamp=>{window.setTimeout(()=>callback(timestamp),1000);});
  },animationFrame);
  await page.locator('.batch-food').filter({hasText:'Greek Yogurt 0%'}).getByRole('button',{name:'Edit',exact:true}).click();
  await expect(page.locator('.review-food-heading')).toContainText('Greek Yogurt 0%');
  await expect(page.getByLabel('Quantity',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.activeElement?.id)).toBe('food-quantity');
  await page.evaluate(original=>{window.requestAnimationFrame=original;},animationFrame);
  await animationFrame.dispose();
  const qtyInput=page.getByLabel('Quantity',{exact:true});
  await qtyInput.fill('200');
  await expect(qtyInput).toHaveValue('200');
  await expect(page.locator('.live-calorie-value')).toContainText('118');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Batch (2 foods)'})).toBeVisible();
  await expect(calorieCard.getByText('175')).toBeVisible();

  // Remove Blueberries Fresh from batch
  await page.getByRole('button',{name:'Remove Blueberries Fresh'}).click();
  await expect(page.getByRole('button',{name:'Log 1 food',exact:true})).toBeVisible();
  await expect(calorieCard.getByText('118')).toBeVisible();

  // Set the batch time to 15:30
  await page.getByLabel('Meal time',{exact:true}).fill('15:30');

  // Submit batch
  await page.getByRole('button',{name:'Log 1 food',exact:true}).click();

  // Check that the entry appears in timeline at 15:30
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  const row1530=page.locator('[data-time-row="15:30"]');
  await expect(row1530).toBeVisible();
  await expect(row1530.getByText('Greek Yogurt 0%')).toBeVisible();
  await expect(row1530.locator('.food-time-card').getByText('118 kcal')).toBeVisible();
});

test('unfinished food batch is restored after the app reloads',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await page.getByRole('button',{name:'Your foods',exact:true}).click();
  await page.locator('.food-row.interactive').filter({hasText:'Greek Yogurt 0%'}).click();
  await page.getByRole('button',{name:'Add to batch'}).click();
  await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await page.getByRole('button',{name:/View batch, 1 food/}).click();
  await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();
  await expect(page.locator('.batch-food')).toContainText('Greek Yogurt 0%');
});


test('a closed dialog keeps the batch and only Clear batch empties it',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await page.getByRole('button',{name:'Your foods',exact:true}).click();
  await page.locator('.food-row.interactive').filter({hasText:'Greek Yogurt 0%'}).click();
  await page.getByRole('button',{name:'Add to batch'}).click();
  await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();

  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await page.getByRole('button',{name:/View batch, 1 food/}).click();
  await page.getByRole('button',{name:'Clear batch',exact:true}).click();
  await page.getByRole('dialog',{name:'Clear this batch?'}).getByRole('button',{name:'Clear batch',exact:true}).click();
  await expect(page.locator('.batch-food')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Food estimates'})).toHaveCount(0);

  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await expect(page.getByRole('heading',{name:'Log food'})).toBeVisible();
  await expect(page.getByRole('button',{name:/View batch/})).toHaveCount(0);
});

test('quick add logs directly when batch is empty and joins the batch when foods are already queued',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();

  // 1. Empty batch: Quick add skips batch review and logs directly
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await expect(page.getByRole('heading',{name:'Log food'})).toBeVisible();
  await page.getByRole('button',{name:'Quick add',exact:true}).click();
  const emptyQuickDialog=page.getByRole('dialog',{name:'Quick add',exact:true});
  await expect(emptyQuickDialog.getByLabel('Meal time',{exact:true})).toBeVisible();
  await emptyQuickDialog.getByLabel('Calories (kcal)',{exact:true}).fill('180');
  await emptyQuickDialog.getByLabel('Meal time',{exact:true}).fill('09:15');
  await emptyQuickDialog.getByRole('button',{name:'Add calories',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  const row0915=page.locator('[data-time-row="09:15"]');
  await expect(row0915.getByText('Quick add')).toBeVisible();
  await expect(row0915.locator('.food-time-card').getByText('180 kcal')).toBeVisible();

  // 2. Non-empty batch: Quick add joins the batch instead of logging by itself
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await page.getByRole('button',{name:'Your foods',exact:true}).click();
  await page.locator('.food-row.interactive').filter({hasText:'Greek Yogurt 0%'}).click();
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();

  // Set batch time to 14:00, return to selection, and choose Quick add
  await page.getByLabel('Meal time',{exact:true}).fill('14:00');
  await page.getByRole('button',{name:'Add more food',exact:true}).click();
  await page.getByRole('button',{name:'Quick add',exact:true}).click();
  const quickDialog=page.getByRole('dialog',{name:'Quick add',exact:true});
  await expect(quickDialog.getByRole('heading',{name:'Quick add',exact:true})).toBeVisible();
  await expect(quickDialog.getByLabel('Meal time',{exact:true})).toHaveCount(0);
  await expect(quickDialog.getByText('Joins your current batch. Meal time is set on the batch review.')).toBeVisible();
  await quickDialog.getByLabel('Calories (kcal)',{exact:true}).fill('240');

  // Escape while dirty confirms discard and returns to selection without wiping the batch
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(page.getByRole('button',{name:/View batch, 1 food/})).toBeVisible();

  // Re-open Quick add with optional label and macros and add into the existing batch
  await page.getByRole('button',{name:'Quick add',exact:true}).click();
  await quickDialog.getByLabel('Calories (kcal)',{exact:true}).fill('240');
  await quickDialog.getByLabel('Label (optional)',{exact:true}).fill('Protein coffee');
  const macrosToggle=quickDialog.getByRole('button',{name:'Macros (optional)',exact:true});
  await expect(macrosToggle).toHaveAttribute('aria-expanded','false');
  await macrosToggle.click();
  await expect(quickDialog.getByRole('button',{name:'Hide macros',exact:true})).toHaveAttribute('aria-controls','quick-add-macros-panel');
  await quickDialog.getByLabel('Protein (g)',{exact:true}).fill('20');
  await quickDialog.getByRole('button',{name:'Add to batch',exact:true}).click();

  // Returns to Batch review with both foods (59 + 240 = 299 kcal) and established time 14:00 preserved
  await expect(page.getByRole('heading',{name:'Batch (2 foods)'})).toBeVisible();
  await expect(page.locator('.live-calorie-card').getByText('299')).toBeVisible();
  await expect(page.getByLabel('Meal time',{exact:true})).toHaveValue('14:00');
  await expect(page.locator('.batch-food').filter({hasText:'Protein coffee'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Log all 2 foods',exact:true})).toBeFocused();

  await page.getByRole('button',{name:'Log all 2 foods',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const row1400=page.locator('[data-time-row="14:00"]');
  await expect(row1400.getByText('Greek Yogurt 0%')).toBeVisible();
  await expect(row1400.getByText('Protein coffee')).toBeVisible();
  await expect(row1400.locator('.food-time-card').filter({hasText:'Protein coffee'}).getByText('240 kcal')).toBeVisible();
});
