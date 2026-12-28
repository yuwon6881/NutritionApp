import {test,expect,type APIRequestContext} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {randomUUID} from 'node:crypto';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'test-selection',[
    {name:'Labelled packaged food',time:'09:54',calories:380},
    {name:'Banana, raw',time:'12:18',calories:122},
    {name:'Milk tea with pearls',time:'12:31',calories:1090},
    {name:'Quick add meal',time:'18:45',calories:1200},
  ]);
  // A long portion label or 4-digit calorie total must not push the macros out of line with shorter rows.
  const saved=await request.post('/api/sync',{headers:{Origin:origin,'X-Nutrition-Request':'1'},data:{
    id:randomUUID(),kind:'entry',recordId:randomUUID(),expectedRevision:0,delete:false,data:{
      date:todayInTestZone(),name:'White Rice',calories:469,protein:9.7,carbs:101.4,fat:1,fiber:1,quantity:2.3,unit:'serving',portionLabel:'cup cooked',portionGrams:158,time:'15:31',
    }
  }});
  expect(saved.ok(),await saved.text()).toBeTruthy();
});

for(const width of [768,1280])test(`bulk selection at ${width}px keeps the checkbox clear of the name, aligns macros, and Edit opens the editor`,async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width,height:900});
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log'}).first().click();
  // A dialog opened and closed once has loaded its code, so Edit opens it without delay.
  await page.getByRole('button',{name:'Log food'}).first().click();
  await expect(page.getByRole('dialog',{name:'Log food',exact:true})).toBeVisible();
  await page.getByRole('dialog',{name:'Log food',exact:true}).getByRole('button',{name:'Close'}).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const macroColumn=async(name:string,letter:string)=>{
    const box=await page.locator('.food-time-card').filter({hasText:name}).locator(`.food-macro.${letter}`).boundingBox();
    return Math.round(box!.x);
  };
  for(const letter of ['protein','carbs','fat']){
    const expected=await macroColumn('Labelled packaged food',letter);
    expect(await macroColumn('White Rice',letter)).toBe(expected);
    expect(await macroColumn('Banana, raw',letter)).toBe(expected);
    expect(await macroColumn('Quick add meal',letter)).toBe(expected);
  }
  const before={labelled:await macroColumn('Labelled packaged food','protein')};

  await page.getByRole('button',{name:'Day options'}).first().click();
  await page.getByRole('menuitem',{name:'Bulk select'}).click();
  // Clicking the real checkbox fails if the name sits on top of it.
  await page.getByRole('checkbox',{name:'Select Labelled packaged food'}).click();
  const checkbox=await page.getByRole('checkbox',{name:'Select Labelled packaged food'}).boundingBox();
  const title=await page.locator('.food-time-card').filter({hasText:'Labelled packaged food'}).locator('.food-time-card-title-text').boundingBox();
  expect(checkbox!.x+checkbox!.width).toBeLessThanOrEqual(title!.x);
  expect(await macroColumn('Labelled packaged food','protein')).toBe(before.labelled);

  await page.getByRole('button',{name:'Edit selected food'}).click();
  const editor=page.getByRole('dialog',{name:'Edit food',exact:true});
  await expect(editor).toBeVisible();
  await page.waitForTimeout(500);
  await expect(editor).toBeVisible();
  await expect(editor.getByLabel('Food name')).toHaveValue('Labelled packaged food');
});

for(const width of [320,390])test(`macros stand in one place on every food at ${width}px`,async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width,height:800});
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).first().click();
  await expect(page.locator('.food-time-card')).toHaveCount(5);
  const columns=(rows='.food-time-card')=>page.locator(rows).evaluateAll(cards=>cards.map(card=>
    [...card.querySelectorAll('.food-macro')].map(macro=>Math.round(macro.getBoundingClientRect().x)).join(' ')));
  // The seeded foods mix short and long portions, one and three digit grams, and three and four digit calories.
  expect(new Set(await columns()).size).toBe(1);
  // A sitting's total stands on its time's own line, clear of "+", in the columns of the foods below it.
  expect(await columns('.food-time-summary')).toEqual([(await columns())[0]]);
  const sitting=page.locator('.food-time-row').filter({hasText:'Banana, raw'});
  const [row,time,sum,energy,add]=await Promise.all(['.food-time-cards','.food-time-label-main','.food-time-summary','.food-time-summary-energy','.food-slot-add']
    .map(async part=>(await sitting.locator(part).boundingBox())!));
  expect(sum.y,`the total keeps the time's line in ${row.width}px: ${JSON.stringify({time,sum,energy})}`).toBeLessThan(time.y+time.height);
  expect(time.x+time.width).toBeLessThanOrEqual(energy.x);
  expect(sum.x+sum.width).toBeLessThanOrEqual(add.x+4);
  // Larger browser text moves the macros under the portion, but on every food alike.
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  await expect.poll(async()=>new Set(await columns()).size).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
});
