import {debugScreenshot} from './helpers/screenshots';
import {test,expect,request as playwrightRequest,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';
import {todayInTestZone} from './helpers/seed';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async({request})=>{
  const response=await signInApi(request,'today-views');
  expect(response.ok(),await response.text()).toBeTruthy();
  const state=await (await request.get('/api/state')).json();
  const save=async(kind:string,data:unknown,recordId=randomUUID())=>{
    const saved=await request.post('/api/sync',{headers,data:{id:randomUUID(),kind,recordId,expectedRevision:0,delete:false,data}});
    expect(saved.ok(),await saved.text()).toBeTruthy();
  };
  await save('profile',{dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',energyAdjustmentPercent:0},state.id);
  const preview=await (await request.get('/api/coach/preview')).json();
  expect((await request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision:preview.revision}})).ok()).toBeTruthy();
  const current=todayInTestZone();
  const yesterday=new Date(Date.parse(`${current}T12:00:00Z`)-86_400_000).toISOString().slice(0,10);
  await save('entry',{date:yesterday,name:'Oats',calories:400,protein:20,carbs:50,fat:10,quantity:1,unit:'serving',time:'08:00'});
  await save('entry',{date:current,name:'Chicken bowl',calories:1320,protein:41,carbs:28,fat:5,quantity:1,unit:'serving',time:'12:30'});
  session=await request.storageState();
});

test.beforeEach(async()=>{
  const api=await playwrightRequest.newContext({baseURL:origin,storageState:session});
  try{
    const state=await (await api.get('/api/state')).json();
    if(state.settings?.todayNutritionView&&state.settings.todayNutritionView!=='remaining'){
      await api.post('/api/sync',{headers,data:{id:randomUUID(),kind:'settings',recordId:state.id,expectedRevision:state.settings.revision,delete:false,data:{todayNutritionView:'remaining'}}});
    }
  }finally{
    await api.dispose();
  }
});

for(const [width,theme] of [[390,'light'],[390,'dark'],[768,'light'],[1440,'dark']] as const){
  test(`${theme} ${width}: Today nutrition card turns between what is left and what is logged, and remembers it`,async({page,context},testInfo)=>{
    await context.addCookies(session.cookies);
    await page.setViewportSize({width,height:900});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.goto('/');

    const card=page.locator('.today-nutrition-card');
    const value=card.locator('.energy-ring .ring-value');
    const caption=card.locator('.energy-ring .ring-label');
    const protein=card.locator('.macro.protein .macro-figure');
    await expect(value).toHaveText('1,180');
    await expect(caption).toHaveText('kcal left');
    // What is left leads, with what is logged against the target small beside it; the ring swaps the two.
    const other=card.locator('.macro.protein .macro-other');
    await expect(protein).toHaveText(/^89\s*g left$/);
    await expect(other).toHaveText('41 / 130 g');
    // The ring holds one figure and its name; the day's other two stand beside it at every width.
    const stats=card.locator('.day-figures > div');
    await expect(card.locator('.energy-ring text')).toHaveCount(2);
    await expect(stats.first()).toBeVisible();
    await expect(stats).toHaveText(['Logged1,320','Target2,500']);
    await expect(card.getByRole('img',{name:'1,180 kcal left, 1,320 of 2,500 kcal logged'})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();

    const showLogged=card.getByRole('button',{name:'Show what is logged',exact:true});
    const target=(await showLogged.boundingBox())!;
    expect(Math.min(target.width,target.height)).toBeGreaterThanOrEqual(44);
    const place=(await card.boundingBox())!;
    await debugScreenshot(page,{path:testInfo.outputPath(`today-remaining-${theme}-${width}.png`),animations:'disabled'});

    await showLogged.click();
    await expect(value).toHaveText('1,320');
    await expect(caption).toHaveText('kcal logged');
    await expect(protein).toHaveText(/^41\s*\/ 130 g$/);
    await expect(other).toHaveText('89 g left');
    await expect(stats).toHaveText(['Left1,180','Target2,500']);
    // Turning the card moves nothing around it.
    const turned=(await card.boundingBox())!;
    expect(Math.abs(turned.height-place.height)).toBeLessThanOrEqual(1);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await debugScreenshot(page,{path:testInfo.outputPath(`today-current-${theme}-${width}.png`),animations:'disabled'});

    await expect.poll(async()=>{
      const state=await (await page.request.get('/api/state')).json();
      return state.settings?.todayNutritionView;
    }).toBe('current');

    await page.reload();
    await expect(value).toHaveText('1,320');
    await card.getByRole('button',{name:'Show what is left',exact:true}).click();
    await expect(value).toHaveText('1,180');
  });
}

for(const width of [320,373,768]){
  test(`${width}: the ring and its figures stand on the macros' columns`,async({page,context})=>{
    await context.addCookies(session.cookies);
    await page.setViewportSize({width,height:900});
    await page.goto('/');
    const card=page.locator('.today-nutrition-card');
    await expect(card.locator('.energy-ring .ring-value')).toHaveText('1,180');
    const box=async(selector:string)=>(await card.locator(selector).boundingBox())!;
    const [drawing,logged,target,protein,carbs,fat]=await Promise.all(['.energy-ring','.day-figures > div:first-child','.day-figures > div:last-child','.macro.protein','.macro.carbs','.macro.fat'].map(box));
    // The drawing keeps 6.5 of its 120 units clear all round; the ring itself is what lines up.
    const clear=drawing.width*6.5/120,ring={x:drawing.x+clear,y:drawing.y+clear,width:drawing.width-2*clear,height:drawing.height-2*clear};
    const at=JSON.stringify({ring,logged,target,protein,carbs,fat});
    expect(Math.abs(ring.x-protein.x),at).toBeLessThanOrEqual(1);
    expect(ring.x+ring.width,at).toBeLessThan(logged.x);
    expect(ring.y+ring.height,at).toBeLessThan(protein.y);
    if(width<640){
      for(const figure of [logged,target])expect(Math.abs(figure.x-fat.x),at).toBeLessThanOrEqual(1);
      expect(target.y,at).toBeGreaterThanOrEqual(logged.y+logged.height-1);
    }else{
      expect(Math.abs(logged.x-carbs.x),at).toBeLessThanOrEqual(1);
      expect(Math.abs(target.x-fat.x),at).toBeLessThanOrEqual(1);
    }
    for(const figure of [logged,target])expect(figure.y+figure.height/2,at).toBeLessThan(ring.y+ring.height);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
}

test('1440: the ring keeps its figure, name and switch apart, and the day’s figures head the macros beside it',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  const card=page.locator('.today-nutrition-card');
  await expect(card.locator('.energy-ring .ring-value')).toHaveText('1,180');
  const box=async(selector:string)=>(await card.locator(selector).boundingBox())!;
  const [ring,value,label,swap,logged,target,macros]=await Promise.all(['.energy-ring','.ring-value','.ring-label','.energy-flip svg:not(.energy-ring)','.day-figures > div:first-child','.day-figures > div:last-child','.macros'].map(box));
  const at=JSON.stringify({ring,value,label,swap,logged,target,macros});
  // Text boxes include their own leading, so neighbours may touch by a hair but never sit on each other.
  expect(label.y+3,at).toBeGreaterThanOrEqual(value.y+value.height-3);
  expect(value.width,at).toBeLessThan(ring.width*(120-2*16)/120);
  // The switch sits in the drawing's top corner, clear of the figure.
  expect(swap.y+swap.height,at).toBeLessThan(value.y);
  expect(swap.x+swap.width/2,at).toBeGreaterThan(value.x+value.width/2);
  // Logged and Target stand at the two ends of the macros, over them, and the ring is level with the pair.
  expect(logged.y+logged.height,at).toBeLessThanOrEqual(macros.y);
  expect(Math.abs(logged.x-macros.x),at).toBeLessThanOrEqual(1);
  expect(Math.abs(target.x+target.width-macros.x-macros.width),at).toBeLessThanOrEqual(1);
  expect(Math.abs(ring.y+ring.height/2-(logged.y+macros.y+macros.height)/2),at).toBeLessThanOrEqual(6);
});

test('the Today card turns from the keyboard and keeps its place with reduced motion',async({browser})=>{
  const context=await browser.newContext({baseURL:origin,reducedMotion:'reduce',storageState:session});
  const page=await context.newPage();
  await page.goto('/');
  const card=page.locator('.today-nutrition-card');
  await card.getByRole('button',{name:'Show what is logged',exact:true}).focus();
  await page.keyboard.press('Enter');
  await expect(card.locator('.energy-ring .ring-value')).toHaveText('1,320');
  await expect(card.getByRole('button',{name:'Show what is left',exact:true})).toBeFocused();
  await context.close();
});
