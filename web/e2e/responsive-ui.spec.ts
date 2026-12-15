import {test,expect,type Page,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

test.beforeAll(async({request})=>{
  expect((await request.post('/api/auth/dev-reset',{headers})).ok()).toBeTruthy();
  const response=await signInApi(request,'ui-review');
  expect(response.ok(),await response.text()).toBeTruthy();
  const state=await (await request.get('/api/state')).json();
  const save=async(kind:string,data:unknown,recordId=randomUUID())=>{
    const saved=await request.post('/api/sync',{headers,data:{id:randomUUID(),kind,recordId,expectedRevision:0,delete:false,data}});
    expect(saved.ok(),await saved.text()).toBeTruthy();
  };
  await save('profile',{dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',energyAdjustmentPercent:0},state.id);
  const preview=await (await request.get('/api/coach/preview')).json();
  expect((await request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision:preview.revision}})).ok()).toBeTruthy();
  const current=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(let offset=13;offset>=0;offset--){
    const day=new Date(`${current}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);
    const date=day.toISOString().slice(0,10);
    await save('weight',{date,kg:80.5+offset*.06+(offset%3)*.12});
    await save('entry',{date,name:'Greek yogurt, berries and rolled oats',calories:420,protein:28,carbs:52,fat:12,fiber:7,quantity:1,unit:'serving',time:'08:00'});
  }
  await save('entry',{date:current,name:'Grilled chicken with brown rice and vegetables',calories:640,protein:46,carbs:68,fat:18,fiber:9,quantity:1,unit:'serving',time:'12:30'});
  session=await request.storageState();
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
  await page.screenshot({path:`artifacts/ui-uplift/${name}.png`,fullPage:true,animations:'disabled'});
  await page.screenshot({path:`artifacts/ui-uplift/${name}-viewport.png`,animations:'disabled'});
}

for(const width of [390,768,1440])for(const theme of ['light','dark']){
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
    await expect(page.locator('.activity-card')).toBeVisible();
    for(const name of ['Dashboard','Food Log','Coach','Settings']){
      await page.getByRole('button',{name,exact:true}).click();
      await expect(page.locator('[data-page-heading]')).toHaveText(name);
      if(name==='Dashboard'){
        const activeRing=page.locator('.today-nutrition-card .swipe-carousel-slide:not([inert]) .energy-ring');
        await expect(activeRing).not.toHaveClass(/energy-ring-intro/);
        await expect(activeRing.locator('.ring-value')).toHaveText('1,440');
      }
      if(name==='Food Log'){
        await expect(page.locator('[data-time-row="08:00"]')).toBeVisible();
        await expect(page.locator('.food-day-skeleton, [aria-busy="true"].food-day-summary')).toHaveCount(0);
      }
      if(name==='Dashboard'){
        await expect(page.locator('.weight-progress-card .swipe-carousel-slide:not([inert]) .energy-stats')).toBeVisible();
        await expect(page.locator('.skeleton[aria-busy="true"]')).toHaveCount(0);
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
      if(name==='Dashboard'){
        // The weight plot scrolls inside its frame, so the frame (not the plot) must fit the window.
        const chart=page.locator('.weight-progress-card .bar-chart-scroller').first();
        await expect.poll(()=>chart.evaluate(element=>element.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
        const weightDetails=page.locator('.weight-progress-card details.history-range-disclosure').first();
        const triggerSummary=weightDetails.locator('summary.history-range-trigger');
        const closedState=await triggerSummary.evaluate(el=>{
          const box=el.getBoundingClientRect();
          const parent=el.parentElement!.getBoundingClientRect();
          const chevron=el.querySelector('.disclosure-chevron')!;
          return {listStyle:getComputedStyle(el).listStyleType,height:box.height,width:box.width,parentWidth:parent.width,chevronTransform:getComputedStyle(chevron).transform};
        });
        expect(closedState.listStyle).toBe('none');
        expect(closedState.chevronTransform).toBe('none');
        if(width<1024)expect(closedState.height).toBeGreaterThanOrEqual(43);
        if(width<640)expect(Math.abs(closedState.width-closedState.parentWidth)).toBeLessThanOrEqual(2);
        await triggerSummary.click();
        const range=weightDetails.locator('.history-range');
        await expect(range).toBeVisible();
        await contained(page);
        await expect.poll(()=>triggerSummary.locator('.disclosure-chevron').evaluate(el=>getComputedStyle(el).transform)).not.toBe('none');
        const layout=await range.evaluate(el=>{
          const style=getComputedStyle(el);
          const box=el.getBoundingClientRect();
          const fields=[...el.querySelectorAll('.field')].map(f=>{
            const fb=f.getBoundingClientRect();
            const label=f.querySelector('label');
            const lb=label?.getBoundingClientRect();
            return {left:fb.left,width:fb.width,labelLeft:lb?.left??fb.left};
          });
          const apply=el.querySelector(':scope > .button')!.getBoundingClientRect();
          return {display:style.display,boxLeft:box.left,boxWidth:box.width,fields,applyLeft:apply.left,applyWidth:apply.width};
        });
        if(width<640){
          expect(layout.display).toBe('grid');
          for(const f of layout.fields){
            expect(Math.abs(f.width-layout.boxWidth)).toBeLessThanOrEqual(2);
            expect(Math.abs(f.labelLeft-layout.boxLeft)).toBeLessThanOrEqual(2);
          }
          expect(Math.abs(layout.applyWidth-layout.boxWidth)).toBeLessThanOrEqual(2);
          expect(Math.abs(layout.applyLeft-layout.boxLeft)).toBeLessThanOrEqual(2);
        }else{
          expect(layout.display).toBe('flex');
        }
        await triggerSummary.click();
        await expect(range).toHaveCount(0);
      }
      if(name==='Food Log'&&width<640){
        const firstMeal=page.locator('[data-time-row="08:00"]');
        const time=await firstMeal.locator('.food-time-label-main').boundingBox();
        const summary=await firstMeal.locator('.food-time-summary').boundingBox();
        const labelMeta=await firstMeal.locator('.food-time-label').evaluate(el=>{
          const dot=getComputedStyle(el,'::after');
          const label=el.getBoundingClientRect();
          const main=el.querySelector('.food-time-label-main')!.getBoundingClientRect();
          return {dotCenterY:label.top+parseFloat(dot.top)+parseFloat(dot.height)/2,mainHeight:main.height,lineHeight:parseFloat(getComputedStyle(el).lineHeight)};
        });
        expect(Math.abs((time!.y+time!.height/2)-(summary!.y+summary!.height/2))).toBeLessThanOrEqual(4);
        expect(Math.abs((time!.y+time!.height/2)-labelMeta.dotCenterY)).toBeLessThanOrEqual(4);
        // Any time including two-digit hours like 12:30 PM stays on one line on phones.
        const secondMeal=page.locator('[data-time-row="12:30"] .food-time-label-main');
        const secondBox=await secondMeal.boundingBox();
        expect(secondBox!.height).toBeLessThanOrEqual(labelMeta.lineHeight*1.35);
      }
      if(width<1024){
        // Below 640 px the carousel arrows are deliberately screen-reader-only (swipe is the gesture).
        const small=await page.locator(width<640?'button:visible:not(.swipe-carousel-arrow)':'button:visible').evaluateAll(buttons=>buttons.filter(button=>{const box=button.getBoundingClientRect();return box.height<43||box.width<43;}).map(button=>button.textContent));
        expect(small).toEqual([]);
      }
      if(name==='Settings'&&width<640){
        await expect(page.locator('.nav-mobile-items').getByRole('button',{name:'Settings'})).toHaveAttribute('aria-current','page');
        await expect(page.locator('.nav-mobile-items .selection-indicator-marker')).toBeVisible();
      }
    }
    await page.getByRole('button',{name:'Dashboard',exact:true}).click();
    for(const section of ['Energy','Body']){
      await page.locator(section==='Energy'?'.energy-progress-card':'.dashboard-section-body').scrollIntoViewIfNeeded();
      if(section==='Body'){
        await expect(page.getByRole('button',{name:'Add photo set',exact:true})).toBeVisible();
        await expect(page.locator('.body-hub-skeleton, .physique-photo-home[aria-busy="true"]')).toHaveCount(0);
      }
      if(section==='Energy'){
        // The chosen view is remembered, so an earlier test may have left another one showing.
        const title=page.locator('.energy-progress-card .swipe-carousel-title');
        for(let i=0;i<4&&(await title.textContent())!=='Intake';i++){
          await page.locator('.energy-progress-card').getByRole('button',{name:/^Previous view/}).dispatchEvent('click');
        }
        await expect(title).toHaveText('Intake');
        await expect(page.locator('.energy-progress-card .swipe-carousel-slide:not([inert]) .energy-stats')).toBeVisible();
        await expect(page.locator('.energy-progress-card .swipe-carousel-slide:not([inert]) .energy-readout')).toBeVisible();
        await expect(page.locator('.energy-history .skeleton[aria-busy="true"], [role="status"][aria-busy="true"]')).toHaveCount(0);
      }
      await capture(page,`${theme}-${width}-Dashboard-${section}`);
    }
    await page.getByRole('button',{name:'Add photo set',exact:true}).click();
    const photoDialog=page.getByRole('dialog',{name:'Upload physique photo set',exact:true});
    await expect(photoDialog).toBeVisible();
    await expect(photoDialog.getByRole('heading',{name:'Upload physique photo set',exact:true})).toBeVisible();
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
