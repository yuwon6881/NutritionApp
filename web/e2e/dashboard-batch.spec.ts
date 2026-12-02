import {ensureAcceptedPlan} from './helpers/acceptedPlan';
import {test,expect,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';
import {todayInTestZone} from './helpers/seed';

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
  // Keep the missed-day prompt out of this batch-flow fixture even if it runs across local midnight.
  const today=todayInTestZone();
  const yesterday=new Date(Date.parse(today)-86_400_000).toISOString().slice(0,10);
  for(const date of [yesterday,today]){
    const logged=await request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:randomUUID(),kind:'entry',expectedRevision:0,delete:false,
      data:{date,name:'Fixture breakfast',calories:350,protein:12,carbs:55,fat:8,quantity:1,unit:'serving',time:'07:00'}}});
    expect(logged.ok(),await logged.text()).toBeTruthy();
  }
  session=await request.storageState();
});


for(const width of [390,768,1440])for(const theme of ['light','dark'])test(theme+' '+width+': compact batch, fresh searches, AI estimate and recipe',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width,height:900});
  await page.addInitScript(theme=>localStorage.setItem('nutrition-theme',theme),theme);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  // Quick-jump shortcuts link Dashboard cards to Food Log, Quick Add/Log Food, and Weight entry without embedding full logs.
  await expect(page.locator('.today-nutrition-card .swipe-carousel-slide:not([inert]) .energy-panel .button:not(.check-in-orb-button)')).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Open Food Log from Energy',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Add weigh-in',exact:true}).first()).toBeVisible();
  await expect(page.getByRole('button',{name:'Log weight',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Food entries',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Choose diary date'})).toHaveCount(0);
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log food'}).click();
  await page.getByLabel('Search term',{exact:true}).fill('old query');
  const foodMethods=page.getByRole('group',{name:'Food logging method',exact:true});
  await foodMethods.getByRole('button',{name:'Your foods',exact:true}).click();
  await expect(foodMethods.getByRole('button',{name:'Your foods',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByLabel('Find your food')).toHaveValue('');
  await page.getByLabel('Find your food').fill('Greek');
  await page.locator('.food-row.interactive').filter({hasText:'Greek Yogurt'}).click();
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  await expect(page.locator('.batch-food input')).toHaveCount(0);
  await page.screenshot({path:'artifacts/dashboard-batch/'+theme+'-'+width+'.png'});
  const card=await page.locator('.live-calorie-card').boundingBox();
  const value=await page.locator('.live-calorie-value').boundingBox();
  expect(Math.abs(card!.y+card!.height/2-value!.y-value!.height/2)).toBeLessThan(3);
  await page.getByLabel('Meal time',{exact:true}).fill('13:45');
  await page.getByRole('button',{name:'Add more food'}).click();
  await expect(page.getByLabel('Search term',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'Barcode',exact:true}).click();
  await expect(page.getByLabel('Barcode digits')).toHaveValue('');
  await page.getByLabel('Barcode digits').fill('12345678');
  await foodMethods.getByRole('button',{name:'Search',exact:true}).click();
  await expect(page.getByLabel('Search term',{exact:true})).toHaveValue('');
  await page.route('**/api/scans?inline=true',async route=>{
    const input=route.request().postDataJSON();expect(input.mode).toBe('description');expect(input.imageBase64).toBeNull();
    await route.fulfill({json:{id:input.id,status:'complete',resultJson:JSON.stringify({foods:[{name:'Text meal',quantity:1,unit:'serving',calories:230,protein:null,carbs:30,fat:7,fiber:null,notes:'Estimated portion'}],questions:[],explanation:'Estimate'})}});
  });
  await page.getByRole('button',{name:'Analyze',exact:true}).click();
  await page.getByLabel('Meal description and portions').fill('one bowl of rice');
  await page.getByRole('button',{name:'Analyze meal',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Batch (2 foods)'})).toBeVisible();
  await expect(page.getByLabel('Meal time',{exact:true})).toHaveValue('13:45');
  await expect(page.locator('.batch-food').filter({hasText:'Text meal'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Add reviewed meal/})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Resume estimate',exact:true})).toHaveCount(0);
  const textRow=page.locator('.batch-food').filter({hasText:'Text meal'});
  if(width<1024){
    const surface=textRow.locator('.batch-food-summary');
    await surface.evaluate(el=>el.scrollIntoView({block:'center'}));
    const box=(await surface.boundingBox())!;
    const touch=await context.newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width-100,y:box.y+25}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+box.width-200,y:box.y+25}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await touch.detach();
    await expect(textRow).toHaveClass(/actions-open/);
    await textRow.locator('.batch-food-actions').getByRole('button',{name:'Edit',exact:true}).click();
  }else{
    await textRow.getByRole('button',{name:'Edit',exact:true}).click();
  }
  await expect(page.getByLabel('Food name',{exact:true})).toBeFocused();
  await expect(page.getByLabel('Protein (g)',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  // Saving returns to the batch with the row back at rest, not still swiped open.
  await expect(textRow).not.toHaveClass(/actions-open/);
  if(width>=1024){
    await expect(textRow.getByRole('button',{name:'Edit',exact:true})).toBeFocused();
    await page.getByRole('button',{name:'Remove Text meal',exact:true}).click();
  }else{
    const surface=textRow.locator('.batch-food-summary');
    await surface.evaluate(el=>el.scrollIntoView({block:'center'}));
    const box=(await surface.boundingBox())!;
    const touch=await context.newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width-100,y:box.y+25}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+box.width-200,y:box.y+25}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await touch.detach();
    await expect(textRow).toHaveClass(/actions-open/);
    await textRow.locator('.batch-food-actions').getByRole('button',{name:'Remove Text meal',exact:true}).click();
  }
  await page.getByRole('button',{name:'Add more food'}).click();
  await page.getByRole('button',{name:'Analyze',exact:true}).click();
  await expect(page.getByLabel('Meal description and portions')).toHaveValue('');
  await page.getByRole('button',{name:'Your foods',exact:true}).click();
  await page.getByRole('button',{name:'New recipe',exact:true}).click();
  await page.route('**/api/foods/search?*',route=>route.fulfill({json:[{name:'API oats',basis:'per100g',source:'Test provider',calories:380,protein:12,carbs:60,fat:7,fiber:null,servingGrams:100}]}));
  await page.getByRole('button',{name:'Add ingredient',exact:true}).click();
  await expect.poll(async()=>page.locator('.food-modal .modal-body').evaluate(element=>element.scrollWidth<=element.clientWidth)).toBeTruthy();
  const ingredientSearch=page.getByLabel('Search ingredients');
  await expect(ingredientSearch).toHaveAttribute('autocomplete','off');
  // Nested method panels must not clip focus rings either.
  expect(await page.locator('.food-modal .motion-panel').evaluateAll(panels=>panels.every(panel=>getComputedStyle(panel).overflowX==='visible'))).toBe(true);
  await ingredientSearch.focus();
  await expect(ingredientSearch).toHaveCSS('outline-style','none');
  const horizontalMotion=await page.locator('.food-modal .motion-panel').evaluateAll(panels=>panels.some(element=>element.getAnimations().some(animation=>animation.effect?.getKeyframes().some(frame=>String(frame.transform??'').includes('translateX(')&&frame.transform!=='translateX(0)'))));
  expect(horizontalMotion).toBe(false);
  await ingredientSearch.fill('oats');
  await expect.poll(async()=>page.locator('.food-modal .modal-body').evaluate(element=>element.scrollWidth<=element.clientWidth)).toBeTruthy();
  await ingredientSearch.press('Enter');
  await page.locator('.food-row.interactive').filter({hasText:'API oats'}).click();
  await expect(page.getByRole('heading',{name:'Set ingredient quantity',exact:true})).toBeVisible();
  await expect(page.getByText('API oats',{exact:true})).toBeVisible();
  await page.getByLabel('Ingredient grams').fill('150');
  await page.getByRole('button',{name:'Add ingredient',exact:true}).click();
  const recipeName=page.getByLabel('Recipe name');
  await expect(recipeName).toHaveAttribute('autocomplete','off');
  await recipeName.fill('Oats recipe '+theme+width);
  let recipeWrites=0;
  page.on('request',request=>{if(request.url().endsWith('/api/sync')&&request.method()==='POST'&&request.postDataJSON()?.kind==='food')recipeWrites++;});
  await page.getByLabel('Cooked yield (grams)',{exact:true}).fill('2000');
  await page.getByLabel('Servings in cooked yield',{exact:true}).fill('0.1');
  await page.getByRole('button',{name:'Save recipe',exact:true}).click();
  await expect(page.getByText('Each recipe serving must weigh 0.1–10,000 g. Adjust servings or cooked yield.')).toBeVisible();
  expect(recipeWrites).toBe(0);
  await page.getByLabel('Cooked yield (grams)',{exact:true}).fill('500');
  await page.getByLabel('Servings in cooked yield',{exact:true}).fill('10000');
  await page.getByRole('button',{name:'Save recipe',exact:true}).click();
  await expect(page.getByText('Each recipe serving must weigh 0.1–10,000 g. Adjust servings or cooked yield.')).toBeVisible();
  expect(recipeWrites).toBe(0);
  await page.getByLabel('Servings in cooked yield',{exact:true}).fill('4');
  await page.getByRole('button',{name:'Save recipe',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Your foods',exact:true})).toBeVisible();
  await expect.poll(async()=>{const state=await (await context.request.get('/api/state')).json();const recipe=state.foods.find((food:{name:string})=>food.name==='Oats recipe '+theme+width);return recipe?{calories:Math.round(recipe.calories*1e6)/1e6,fiber:recipe.fiber,count:JSON.parse(recipe.ingredientsJson).length}:null;}).toEqual({calories:114,fiber:null,count:1});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test('page heading focus follows navigation modality without stealing first-render focus',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  const dashboard=page.locator('[data-page-heading]');
  await expect(dashboard).toHaveText('Dashboard');
  await expect.poll(()=>page.evaluate(()=>document.activeElement?.matches('[data-page-heading]')??false)).toBeFalsy();

  await page.getByRole('button',{name:'Food Log',exact:true}).last().click();
  const foodLog=page.locator('[data-page-heading]');
  await expect(foodLog).toHaveText('Food Log');
  await expect(foodLog).toBeFocused();
  await expect(foodLog).toHaveAttribute('data-focus-origin','programmatic');
  await expect.poll(()=>foodLog.evaluate(element=>getComputedStyle(element).outlineStyle)).toBe('none');

  const dashboardNav=page.getByRole('button',{name:'Dashboard',exact:true}).last();
  await dashboardNav.focus();
  await page.keyboard.press('Enter');
  await expect(dashboard).toHaveText('Dashboard');
  await expect(dashboard).toBeFocused();
  await expect(dashboard).toHaveAttribute('data-focus-origin','keyboard');
  await expect.poll(()=>dashboard.evaluate(element=>getComputedStyle(element).outlineWidth)).toBe('2px');
});
