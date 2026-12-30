import {expect,test,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';

let session:Awaited<ReturnType<typeof seedMobileUser>>;
const rice={name:'Rice, white, cooked',calories:130,protein:2.7,carbs:28.2,fat:.3,fiber:.4,source:'USDA',servingGrams:100,portions:[],code:null,basis:'per100g'};
// Each test that logs has a food of its own, so no earlier serving is on offer for it.
const called=(name:string)=>({...rice,name});
const egg={name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'USDA',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g'};

test.beforeAll(async({request})=>{session=await seedMobileUser(request,'serving-size-user',[{name:'Oats',time:'08:00',calories:410}]);});
test.beforeEach(async({context,page})=>{
  await context.addCookies(session.cookies);
  await page.route('**/api/foods/search?**',route=>{
    const query=new URL(route.request().url()).searchParams.get('q');
    return route.fulfill({json:[query==='egg'?egg:query==='rice'?rice:called(query!)]});
  });
});

const field=(page:Page,label:string)=>page.getByLabel(label,{exact:true});
const unit=(page:Page)=>page.locator('#food-unit option:checked');
const calories=(page:Page)=>page.locator('.live-calorie-value strong');

async function openReview(page:Page,food:typeof rice|typeof egg,query='rice'){
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log food',exact:true}).click();
  await field(page,'Search term').fill(query);
  await page.getByRole('button',{name:food.name,exact:true}).click();
  await expect(field(page,'Quantity')).toBeVisible();
}

for(const width of [390,768,1440])test(`a serving size of one's own is used as it is typed and stays with the food at ${width}`,async({page,context})=>{
  await page.setViewportSize({width,height:900});
  const food=called(`Rice pot ${width}`);
  await openReview(page,food,food.name);
  await page.getByRole('button',{name:'Add a serving size',exact:true}).click();
  const weight=field(page,'Serving weight (g)');
  await expect(weight).toBeFocused();
  await field(page,'Serving label').fill(`bowl ${width}`);
  await weight.fill('180');
  await expect(field(page,'Quantity')).toHaveValue('1');
  await expect(unit(page)).toContainText(`bowl ${width}`);
  await expect(calories(page)).toHaveText('234');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  // Enter in the serving's own field adds the food with it; nothing typed is dropped.
  await weight.press('Enter');
  const row=page.locator('.batch-food');
  await expect(row).toContainText(`bowl ${width}`);
  await expect(row).toContainText('234');

  // Counting the same food in grams, then in the serving again, keeps the serving on offer.
  const edit=async()=>{
    if(width>=1024)await row.getByRole('button',{name:'Edit',exact:true}).click();
    else{await row.locator('.batch-food-summary').click();await row.locator('.batch-food-actions').getByRole('button',{name:'Edit',exact:true}).click();}
  };
  await edit();
  await page.locator('#food-unit').selectOption('g');
  await expect(field(page,'Quantity')).toHaveValue('180');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(row).toContainText('180 g');
  await edit();
  await page.locator('#food-unit').selectOption({label:(await page.locator('#food-unit option').allTextContents()).find(text=>text.includes(`bowl ${width}`))!});
  await expect(field(page,'Quantity')).toHaveValue('1');
  await expect(calories(page)).toHaveText('234');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.getByRole('button',{name:'Log 1 food',exact:true}).click();
  await expect.poll(async()=>{
    const state=await (await context.request.get('/api/state')).json() as {entries:{name:string;portionLabel:string|null;portionGrams:number|null;calories:number}[]};
    const entry=state.entries.find(item=>item.portionLabel===`bowl ${width}`);
    return entry&&{name:entry.name,grams:entry.portionGrams,calories:Math.round(entry.calories)};
  },{timeout:30_000}).toEqual({name:food.name,grams:180,calories:234});
});

test('a declared serving can be corrected, and Cancel puts it back',async({page})=>{
  await openReview(page,egg,'egg');
  await expect(unit(page)).toContainText('1 egg');
  await expect(page.getByRole('button',{name:'Add a serving size',exact:true})).toHaveCount(0);
  const change=page.getByRole('button',{name:'Change serving size',exact:true});
  await change.click();
  await expect(field(page,'Serving label')).toHaveValue('1 egg');
  await expect(field(page,'Serving weight (g)')).toHaveValue('50');
  await field(page,'Serving weight (g)').fill('60');
  await expect(calories(page)).toHaveText('93');
  await page.getByRole('group',{name:'Serving size'}).getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(calories(page)).toHaveText('78');
  await expect(change).toBeFocused();
});

test('an unfinished serving size stops the food from being added without it',async({page})=>{
  await openReview(page,called('Noodles'),'Noodles');
  await page.getByRole('button',{name:'Add a serving size',exact:true}).click();
  await field(page,'Serving label').fill('plate');
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  await expect(page.getByText('Enter the weight of one serving, or cancel it.')).toBeVisible();
  await expect(page.locator('.batch-food')).toHaveCount(0);
  await expect(field(page,'Serving weight (g)')).toBeFocused();
});

test('a recipe ingredient takes a serving size too',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log food',exact:true}).click();
  await page.getByRole('button',{name:'Your foods',exact:true}).click();
  await page.getByRole('button',{name:'New recipe',exact:true}).click();
  await page.getByRole('button',{name:'Add ingredient',exact:true}).click();
  await field(page,'Search ingredients').fill('rice');
  await field(page,'Search ingredients').press('Enter');
  await page.locator('.food-row.interactive').filter({hasText:rice.name}).click();
  await expect(field(page,'Quantity')).toHaveValue('100');
  await page.getByRole('button',{name:'Add a serving size',exact:true}).click();
  await field(page,'Serving label').fill('cup');
  await field(page,'Serving weight (g)').fill('160');
  await field(page,'Quantity').fill('2');
  await expect(calories(page)).toHaveText('416');
  await page.getByRole('button',{name:'Add ingredient',exact:true}).click();
  await expect(field(page,'Recipe name')).toBeVisible();
  // A recipe is weighed, so its row holds what two cups weigh.
  await expect(field(page,`Grams for ${rice.name}`)).toHaveValue('320');
});

test('the batch keeps each bin inside the dialog, and Clear batch stands after the foods',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await openReview(page,rice);
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  const row=page.locator('.batch-food');
  const bin=row.getByRole('button',{name:`Remove ${rice.name}`,exact:true});
  await bin.hover();
  const [button,dialog]=await Promise.all([bin.boundingBox(),page.locator('.food-modal .modal-body').boundingBox()]);
  expect(button!.x+button!.width).toBeLessThanOrEqual(dialog!.x+dialog!.width);
  // Nothing in the row is cut off or can be scrolled out of it.
  expect(await row.evaluate(element=>{element.scrollLeft=40;return element.scrollLeft;})).toBe(0);
  expect(await row.evaluate((element,name)=>{
    const tile=element.querySelector(`[aria-label="Remove ${name}"]`)!.getBoundingClientRect();
    return document.elementFromPoint(tile.right-2,tile.top+tile.height/2)?.closest('button')?.getAttribute('aria-label');
  },rice.name)).toBe(`Remove ${rice.name}`);
  const clear=(await page.getByRole('button',{name:'Clear batch',exact:true}).boundingBox())!;
  const food=(await row.boundingBox())!;
  expect(clear.y).toBeGreaterThanOrEqual(food.y+food.height);
});
