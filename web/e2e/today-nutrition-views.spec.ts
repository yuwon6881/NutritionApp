import {test,expect,request as playwrightRequest,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';
import {todayInTestZone} from './helpers/seed';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async({request})=>{
  expect((await request.post('/api/auth/dev-reset',{headers})).ok()).toBeTruthy();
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
  test(`${theme} ${width}: Today nutrition card toggles between Remaining and Current and persists`,async({page,context},testInfo)=>{
    await context.addCookies(session.cookies);
    await page.setViewportSize({width,height:900});
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.goto('/');

    const card=page.locator('.today-nutrition-card');
    const carousel=card.getByRole('group',{name:'Today nutrition view',exact:true});
    const title=carousel.locator('.swipe-carousel-title');
    await expect(title).toHaveText('Remaining');

    const remainingSlide=carousel.locator('.swipe-carousel-slide').nth(0);
    await expect(remainingSlide).not.toHaveAttribute('inert');
    await expect(remainingSlide.locator('.energy-ring .ring-value')).toHaveText('1,180');
    await expect(remainingSlide.locator('.energy-ring .ring-label')).toHaveText('kcal left');
    await expect(remainingSlide.locator('.energy-logged strong')).toHaveText('1,320');
    await expect(remainingSlide.locator('.energy-target strong')).toHaveText('2,500');
    await expect(remainingSlide.locator('.macro.protein .macro-ring-centre strong')).toHaveText('89');
    await expect(remainingSlide.locator('.macro.protein .macro-ring-centre small')).toHaveText('g left');
    await expect(remainingSlide.locator('.macro.protein .macro-eaten')).toContainText('41 / 130 g');

    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    if(width<1024){
      for(const button of [carousel.getByRole('button',{name:/^Previous view:/}),carousel.getByRole('button',{name:/^Next view:/})]){
        const box=(await button.boundingBox())!;
        expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(43);
      }
    }
    await page.screenshot({path:testInfo.outputPath(`today-remaining-${theme}-${width}.png`),animations:'disabled'});

    await carousel.getByRole('button',{name:'Next view: Current',exact:true}).click();
    await expect(title).toHaveText('Current');
    const currentSlide=carousel.locator('.swipe-carousel-slide').nth(1);
    await expect(currentSlide).not.toHaveAttribute('inert');
    await expect(remainingSlide).toHaveAttribute('inert','');
    await expect(currentSlide.locator('.energy-ring .ring-value')).toHaveText('1,320');
    await expect(currentSlide.locator('.energy-ring .ring-label')).toHaveText('kcal logged');
    await expect(currentSlide.locator('.energy-left strong')).toHaveText('1,180');
    await expect(currentSlide.locator('.energy-target strong')).toHaveText('2,500');
    await expect(currentSlide.locator('.macro.protein .macro-ring-centre strong')).toHaveText('41');
    await expect(currentSlide.locator('.macro.protein .macro-ring-centre small')).toHaveText('g logged');
    await expect(currentSlide.locator('.macro.protein .macro-eaten')).toHaveText('of 130 g');
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await page.screenshot({path:testInfo.outputPath(`today-current-${theme}-${width}.png`),animations:'disabled'});

    await expect.poll(async()=>{
      const state=await (await page.request.get('/api/state')).json();
      return state.settings?.todayNutritionView;
    }).toBe('current');

    await page.reload();
    await expect(page.locator('.today-nutrition-card .swipe-carousel-title')).toHaveText('Current');
    await expect(page.locator('.today-nutrition-card .swipe-carousel-slide:not([inert]) .energy-ring .ring-value')).toHaveText('1,320');

    // Cycling past Current wraps back to Remaining.
    await page.locator('.today-nutrition-card').getByRole('button',{name:'Next view: Remaining',exact:true}).click();
    await expect(page.locator('.today-nutrition-card .swipe-carousel-title')).toHaveText('Remaining');
  });
}

test('Today nutrition views stay usable with reduced motion and visible focus',async({browser})=>{
  const context=await browser.newContext({baseURL:origin,reducedMotion:'reduce',storageState:session});
  const page=await context.newPage();
  await page.goto('/');
  const card=page.locator('.today-nutrition-card');
  const next=card.getByRole('button',{name:'Next view: Current',exact:true});
  await next.focus();
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card.locator('.swipe-carousel-title')).toHaveText('Current');
  await expect(card.locator('.swipe-carousel-slide:not([inert]) .energy-ring .ring-value')).toHaveText('1,320');
  await context.close();
});
