import {debugScreenshot} from './helpers/screenshots';
import {test,expect,type Page,type APIRequestContext} from '@playwright/test';
import {openDetailPage} from './helpers/boundary-support';
import {seedMobileUser,todayInTestZone} from './helpers/seed';

let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async({request})=>{
  const current=todayInTestZone();
  const extraWeights=[];
  const extraEntries=[];
  for(let offset=13;offset>=7;offset--){
    const day=new Date(`${current}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);
    const date=day.toISOString().slice(0,10);
    extraWeights.push({date,kg:80.5+offset*.06+(offset%3)*.12});
    extraEntries.push({date,name:'Greek yogurt, berries and rolled oats',calories:420,protein:28,carbs:52,fat:12,fiber:7,quantity:1,unit:'serving',time:'08:00'});
  }
  session=await seedMobileUser(request,'ui-review',[
    {name:'Greek yogurt, berries and rolled oats',calories:420,protein:28,carbs:52,fat:12,fiber:7,quantity:1,unit:'serving',time:'08:00'},
    {name:'Grilled chicken with brown rice and vegetables',calories:640,protein:46,carbs:68,fat:18,fiber:9,quantity:1,unit:'serving',time:'12:30'},
  ],{extraWeights,extraEntries});
});

async function contained(page:Page){
  const width=page.viewportSize()!.width;
  await expect.poll(async()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
}

async function capture(page:Page,name:string){
  await contained(page);
  for(const body of await page.locator('.modal-body:visible').all()){
    expect(await body.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBeTruthy();
  }
  await page.evaluate(async()=>{
    const anims=document.getAnimations().filter(a=>{
      const t=a.effect?.getTiming();
      return !t||t.iterations!==Infinity;
    });
    await Promise.all(anims.map(a=>a.finished.catch(()=>{})));
  });
  await debugScreenshot(page,{path:`artifacts/ui-uplift/${name}.png`,fullPage:true,animations:'disabled'});
  await debugScreenshot(page,{path:`artifacts/ui-uplift/${name}-viewport.png`,animations:'disabled'});
}

for(const [width,theme] of [[390,'light'],[768,'dark'],[1440,'dark']] as const){
  test(`${theme} ${width}: navigation, pages and entry surfaces`,async({page,context})=>{
    test.setTimeout(120000);
    await context.addCookies(session.cookies);
    await page.setViewportSize({width,height:900});
    await page.addInitScript(theme=>localStorage.setItem('nutrition-theme',theme),theme);
    await page.goto('/');
    await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
    const launcher=page.getByRole('button',{name:'Add entry',exact:true});
    const nav=page.getByRole('navigation',{name:'Main navigation'});
    const sidebar=await page.locator('.sidebar').boundingBox();
    if(width<640){
      await expect(nav.locator('button:visible')).toHaveCount(5);
      const add=await launcher.boundingBox();
      expect(Math.abs(add!.x+add!.width/2-width/2)).toBeLessThanOrEqual(1);
      // The phone dock floats just above the bottom edge (and the safe area).
      const dockGap=900-(sidebar!.y+sidebar!.height);
      expect(dockGap).toBeGreaterThanOrEqual(0);
      expect(dockGap).toBeLessThanOrEqual(16);
      if(theme==='dark'){
        const alpha=await page.locator('.sidebar').evaluate(el=>{
          const bg=getComputedStyle(el).backgroundColor;
          const slash=bg.match(/\/\s*([0-9.]+)(%?)\s*\)/);
          if(slash)return slash[2]?Number(slash[1])/100:Number(slash[1]);
          const rgba=bg.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\s*\)$/);
          if(rgba)return Number(rgba[1]);
          return 1;
        });
        expect(alpha).toBeGreaterThanOrEqual(0.93);
      }
    }else{
      // Add entry, four pages, and Ask AI.
      await expect(nav.locator('button:visible')).toHaveCount(6);
      expect(sidebar!.x).toBe(0);
      expect(sidebar!.height).toBe(900);
      expect(sidebar!.width).toBe(width<1024?88:224);
      await page.evaluate(()=>window.scrollTo(0,400));
      const scrolledSidebar=await page.locator('.sidebar').boundingBox();
      expect(Math.abs(scrolledSidebar!.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(scrolledSidebar!.height - 900)).toBeLessThanOrEqual(1);
      await page.evaluate(()=>window.scrollTo(0,0));
    }
    for(const name of ['Dashboard','Food Log','Coach','Settings']){
      await page.getByRole('button',{name,exact:true}).click();
      await expect(page.locator('[data-page-heading]')).toHaveText(name);
      if(name==='Dashboard'){
        const activeRing=page.locator('.today-nutrition-card .energy-ring');
        await expect(activeRing).not.toHaveClass(/energy-ring-intro/);
        await expect(activeRing.locator('.ring-value')).toHaveText('1,440');
      }
      if(name==='Food Log'){
        await expect(page.locator('[data-time-row="08:00"]')).toBeVisible();
        await expect(page.locator('.food-day-skeleton, [aria-busy="true"].food-day-summary')).toHaveCount(0);
      }
      if(name==='Dashboard'){
        await expect(page.getByRole('button',{name:/^Trend weight: /})).toBeVisible();
        await expect(page.locator('.glance .skeleton-block')).toHaveCount(0);
      }
      await capture(page,`${theme}-${width}-${name.replaceAll(' ','-')}`);
      if(name==='Food Log'){
        await expect(page.locator('[data-time-row="08:00"] .food-macro-summary')).toHaveAttribute('aria-label','Macros: Protein 28 g, Carbs 52 g, Fat 12 g');
        const trigger=page.getByRole('button',{name:'Choose food date',exact:true});
        await trigger.click();
        const calendar=page.locator('.custom-calendar-popover');
        await expect(calendar).toBeVisible();await contained(page);
        const box=await calendar.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x+box!.width).toBeLessThanOrEqual(width);
        await capture(page,`${theme}-${width}-${name.replaceAll(' ','-')}-calendar`);
        await page.keyboard.press('Escape');await expect(calendar).toHaveCount(0);await expect(trigger).toBeFocused();
      }
      if(name==='Food Log'&&width<640){
        const firstMeal=page.locator('[data-time-row="08:00"]');
        const time=await firstMeal.locator('.food-time-label-main').boundingBox();
        const card=await firstMeal.locator('.food-time-card').boundingBox();
        const macros=await page.locator('.food-time-card .food-macro-summary').evaluateAll(all=>all.map(el=>Math.round(el.getBoundingClientRect().x)));
        const labelMeta=await firstMeal.locator('.food-time-label').evaluate(el=>{
          return {lineHeight:parseFloat(getComputedStyle(el).lineHeight)};
        });
        // On a phone the time heads its foods: they start under it, on the same edge, with their macros in line.
        expect(card!.y).toBeGreaterThanOrEqual(time!.y+time!.height-1);
        expect(Math.abs(card!.x-time!.x)).toBeLessThanOrEqual(1);
        expect(new Set(macros).size).toBe(1);
        // One food needs no total under it.
        await expect(firstMeal.locator('.food-time-summary')).toHaveCount(0);
        // Any time including two-digit hours like 12:30 PM stays on one line on phones.
        const secondMeal=page.locator('[data-time-row="12:30"] .food-time-label-main');
        const secondBox=await secondMeal.boundingBox();
        expect(secondBox!.height).toBeLessThanOrEqual(labelMeta.lineHeight*1.35);
      }
      // Shared selection rows must not wrap or give short labels shorter buttons; ignore inert off-screen carousel slides.
      for(const control of await page.locator('.segmented-control:visible:not([inert] *)').all()){
        const boxes=await control.getByRole('button').evaluateAll(buttons=>buttons.map(button=>{const {top,height,width}=button.getBoundingClientRect();return {top,height,width};}));
        const spread=(key:'top'|'height'|'width')=>Math.max(...boxes.map(box=>box[key]))-Math.min(...boxes.map(box=>box[key]));
        expect(spread('top')).toBeLessThanOrEqual(1);
        expect(spread('height')).toBeLessThanOrEqual(1);
        if(await control.getAttribute('data-layout')==='equal')expect(spread('width')).toBeLessThanOrEqual(1);
      }
      if(width<1024){
        // Below 640 px the carousel arrows are deliberately screen-reader-only (swipe is the gesture).
        const small=await page.locator(width<640?'button:visible':'button:visible').evaluateAll(buttons=>buttons.filter(button=>{const box=button.getBoundingClientRect();return box.height<43||box.width<43;}).map(button=>button.textContent));
        expect(small).toEqual([]);
      }
      if(name==='Settings'&&width<640){
        await expect(page.locator('.nav-mobile-items').getByRole('button',{name:'Settings'})).toHaveAttribute('aria-current','page');
        await expect(page.locator('.nav-mobile-items .selection-indicator-marker')).toBeVisible();
      }
    }
    await page.getByRole('button',{name:'Dashboard',exact:true}).click();
    for(const section of ['Weight','Energy','Activity','Body'] as const){
      await openDetailPage(page,section);
      if(section==='Weight'){
        await expect(page.locator('.weight-progress-card .swipe-carousel-slide:not([inert]) .energy-stats')).toBeVisible();
        // The weight plot scrolls inside its frame, so the frame (not the plot) must fit the window.
        const chart=page.locator('.weight-progress-card .bar-chart-scroller').first();
        await expect.poll(()=>chart.evaluate(element=>element.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
      }
      if(section==='Body'){
        await expect(page.getByRole('button',{name:'Add photo set',exact:true})).toBeVisible();
        await expect(page.locator('.physique-photo-home [aria-busy="true"]')).toHaveCount(0);
      }
      if(section==='Energy'){
        // The chosen view is remembered, so an earlier test may have left another one showing.
        const title=page.locator('.energy-progress-card .swipe-carousel-title');
        await page.locator('.energy-progress-card').getByRole('button',{name:'Intake',exact:true}).dispatchEvent('click');
        await expect(title).toHaveText('Intake');
        await expect(page.locator('.energy-progress-card .swipe-carousel-slide:not([inert]) .energy-stats')).toBeVisible();
        await expect(page.locator('.energy-progress-card .swipe-carousel-slide:not([inert]) .energy-readout')).toBeVisible();
        await expect(page.locator('.energy-history .skeleton[aria-busy="true"], [role="status"][aria-busy="true"]')).toHaveCount(0);
      }
      await capture(page,`${theme}-${width}-${section}`);
      if(section!=='Body')await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
    }
    await page.getByRole('button',{name:'Add photo set',exact:true}).click();
    const photoDialog=page.getByRole('dialog',{name:'Add photo set',exact:true});
    await expect(photoDialog).toBeVisible();
    await expect(photoDialog.getByRole('heading',{name:'Add photo set',exact:true})).toBeVisible();
    await capture(page,`${theme}-${width}-Photo-dialog`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await launcher.click();
    const addDialog=page.getByRole('dialog',{name:'Add',exact:true});
    await expect(addDialog).toBeVisible();
    await expect(addDialog.getByRole('button',{name:'Log food'})).toBeVisible();
    await capture(page,`${theme}-${width}-Add-dialog`);

    await addDialog.getByRole('button',{name:'Log food'}).click();
    const foodDialog=page.getByRole('dialog',{name:'Log food',exact:true});
    await expect(foodDialog).toBeVisible();
    await expect(foodDialog.getByRole('button',{name:'Manual entry',exact:true})).toBeVisible();
    await capture(page,`${theme}-${width}-Food-dialog`);

    await foodDialog.getByRole('button',{name:'Manual entry',exact:true}).click();
    const reviewDialog=page.getByRole('dialog',{name:'Review food',exact:true});
    await expect(reviewDialog.getByLabel('Food name')).toBeVisible();
    await capture(page,`${theme}-${width}-Manual-entry`);

    await page.keyboard.press('Escape');
    await expect(foodDialog.getByRole('button',{name:'Manual entry',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(launcher).toBeFocused();

    await launcher.click();
    await addDialog.getByRole('button',{name:'Log weight'}).click();
    const weightDialog=page.getByRole('dialog',{name:'Log weight',exact:true});
    await expect(weightDialog).toBeVisible();
    await expect(weightDialog.getByRole('button',{name:'Update weigh-in',exact:true})).toBeVisible();
    await capture(page,`${theme}-${width}-Weight-dialog`);
    await page.keyboard.press('Escape');
    await expect(launcher).toBeFocused();
  });
}

test('phone navigation remains centered at narrow widths and after resizing from the rail',async({page,context})=>{
  await context.addCookies(session.cookies);await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  for(const width of [320,639,640,1023,1024,390]){
    await page.setViewportSize({width,height:800});await contained(page);
    const launcher=page.getByRole('button',{name:'Add entry',exact:true});
    const box=await launcher.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    if(width<640)expect(Math.abs(box!.x+box!.width/2-width/2)).toBeLessThanOrEqual(1);
    await launcher.click();await expect(page.getByRole('dialog',{name:'Add',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');await expect(launcher).toBeFocused();
  }
});
