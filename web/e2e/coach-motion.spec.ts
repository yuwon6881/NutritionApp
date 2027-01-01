import {test,expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';
import {debugScreenshot} from './helpers/screenshots';
import {todayInTestZone} from './helpers/seed';

const headers={Origin:process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088','X-Nutrition-Request':'1'};
const profile={dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',goalRatePercent:0,distributionShares:null,energyAdjustmentPercent:0};
test.setTimeout(120000);
test.describe.configure({mode:'serial'});
test.beforeEach(async({page,context})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  const seeded=await context.request.post('/api/auth/dev-seed',{headers,data:{username:'coach-motion',profile,acceptPlan:true}});
  expect(seeded.ok(),await seeded.text()).toBeTruthy();
  await page.goto('/');await page.getByRole('button',{name:'Coach',exact:true}).click();
});
async function settled(page:Page){
  await page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
}
test('Coach destination controls and focus do not wait for animation completion',async({page})=>{
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await settled(page);
  await page.evaluate(()=>{
    const original=Element.prototype.animate;
    Element.prototype.animate=function(...args:Parameters<Element['animate']>){
      const animation=original.apply(this,args);animation.pause();return animation;
    };
  });
  await page.getByRole('button',{name:/^Next: Activity/}).click();
  await expect(page.locator('[data-step-heading]')).toHaveText('Activity');
  await expect(page.locator('[data-step-heading]')).toBeFocused();
  await expect(page.getByRole('radio',{name:/^Lifting\b/})).toBeEnabled();
  const keptControlFocus=await page.getByRole('button',{name:'Back',exact:true}).evaluate(button=>new Promise<boolean>(resolve=>{
    const stage=document.querySelector('.coach-step-stage')!;
    const observer=new MutationObserver(()=>{
      observer.disconnect();
      const height=document.getElementById('coach-height');
      height?.focus();
      requestAnimationFrame(()=>resolve(document.activeElement===height));
    });
    observer.observe(stage,{attributes:true,attributeFilter:['data-step']});
    (button as HTMLButtonElement).click();
  }));
  expect(keptControlFocus).toBe(true);
  await page.evaluate(()=>document.getAnimations().forEach(animation=>animation.cancel()));
});
async function step(page:Page,name:string){
  const order=['Body','Activity','Goal','Goal details','Pace','Macros','Adjust','Distribution','Review'];
  const heading=page.locator('[data-step-heading]');
  let current=(await heading.textContent())?.trim()??'';
  while(order.indexOf(current)<order.indexOf(name)){
    const previous=current;
    await page.getByRole('button',{name:/^Next:/}).click();
    await expect(heading).not.toHaveText(previous);
    await settled(page);
    current=(await heading.textContent())?.trim()??'';
  }
  while(order.indexOf(current)>order.indexOf(name)){
    const previous=current;
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await expect(heading).not.toHaveText(previous);
    await settled(page);
    current=(await heading.textContent())?.trim()??'';
  }
  await expect(page.locator('[data-step-heading]')).toHaveText(name);await settled(page);
}
async function reviewMacros(page:Page){
  await step(page,'Macros');
  await page.getByRole('button',{name:'Custom',exact:true}).click();
  await page.getByRole('button',{name:/^Next: Adjust/}).click();
  await page.getByRole('button',{name:/^Next: Distribution/}).click();
  await page.getByRole('button',{name:/^Next: Review/}).click();
}
async function savePlan(page:Page){
  await reviewMacros(page);await page.getByRole('button',{name:'Save profile',exact:true}).click();
}

test('maintenance asks for a weight and saves the edited target',async({page,context})=>{
  await page.getByRole('button',{name:'Set maintenance weight',exact:true}).click();
  const weight=page.getByRole('spinbutton',{name:'What weight do you want to maintain? (kg)'});
  await expect(weight).toHaveValue('81');
  for(const width of [390,768,1440])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.dataset.theme=value;},theme);
    await settled(page);
    const bounds=await weight.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
    if(width<1024)expect(bounds!.height).toBeGreaterThanOrEqual(44);
  }
  await weight.fill('80.5');
  await savePlan(page);
  await page.getByRole('button',{name:'Accept this plan',exact:true}).click();
  await expect(page.getByText('Maintenance range',{exact:true})).toBeVisible();
  const state=await (await context.request.get('/api/state')).json();
  expect(state.profile.targetWeightKg).toBe(80.5);
  expect(JSON.parse(state.plans[0].resultJson).goalProgress.targetWeight).toBe(80.5);
});

test('completing a cut asks which goal comes next, with none picked',async({page,context})=>{
  const state=await (await context.request.get('/api/state')).json();
  const phaseStart=new Date(Date.parse(state.end)-14*86400000).toISOString().slice(0,10);
  const cut={...profile,goal:'lose',phaseMode:'duration',phaseStart,durationWeeks:1,goalRatePercent:-0.5,energyAdjustmentPercent:15};
  expect((await context.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'profile',recordId:state.id,expectedRevision:state.profileRevision,data:cut}})).ok()).toBeTruthy();
  const preview=await (await context.request.get('/api/coach/preview')).json();
  expect((await context.request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision:preview.revision}})).ok()).toBeTruthy();
  await page.reload();
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await page.getByRole('button',{name:'Choose next goal',exact:true}).click();
  await page.getByRole('button',{name:'Complete goal',exact:true}).click();
  const heading=page.locator('[data-step-heading]');
  await expect(heading).toHaveText('Goal');
  await expect(page.getByRole('radio')).toHaveCount(3);
  await expect(page.getByRole('radio',{checked:true})).toHaveCount(0);
  // Nothing after the goal opens before one is picked, by the button or by a shortcut.
  await page.getByRole('button',{name:'Next: Details'}).click();
  const steps=page.getByRole('navigation',{name:'Jump to plan step'});
  await steps.getByRole('button',{name:'Macros'}).click();
  await expect(heading).toHaveText('Goal');
  // From another step the shortcut comes back to the choice, which says itself what is missing; the page adds no notice of its own.
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(heading).toHaveText('Activity');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await steps.getByRole('button',{name:'Macros'}).click();
  await expect(heading).toHaveText('Goal');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveText('Choose a goal to continue.');
  await expect(page.getByRole('radio').first()).toBeFocused();
  // Until then Targets shows the finished plan, and Edit plan returns to the choice.
  await page.getByRole('button',{name:'Back to Targets',exact:true}).click();
  await expect(page.locator('.plan-row').filter({hasText:'Goal'})).toContainText('Fat loss');
  await page.getByRole('button',{name:'Edit macros',exact:true}).click();
  await expect(heading).toHaveText('Goal');
  await page.getByRole('button',{name:'Back to Targets',exact:true}).click();
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await expect(heading).toHaveText('Goal');
  await page.getByRole('radio',{name:/^Bulking/}).check();
  await step(page,'Goal details');
  await expect(page.getByRole('slider',{name:'Target weight (kg)'})).toBeVisible();
  // Changing the mind for maintenance still has the weight ready.
  await step(page,'Goal');
  await page.getByRole('radio',{name:/^Maintenance/}).check();
  await step(page,'Goal details');
  await expect(page.getByRole('spinbutton',{name:'What weight do you want to maintain? (kg)'})).toHaveValue('81');
  const saved=await (await context.request.get('/api/state')).json();
  expect(JSON.parse(saved.plans[0].resultJson).effectiveGoal).toBe('lose');
});

async function changeGoal(page:Page){
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();await step(page,'Goal');
  await page.getByRole('radio',{name:'Fat loss',exact:true}).check();
  await step(page,'Goal details');
  await page.getByRole('slider',{name:'Target weight (kg)'}).press('ArrowLeft');
  await savePlan(page);
}

test('body corrections refresh the live maintenance estimate and server proposal',async({page,context})=>{
  // 25 on every day of the year, so the expected maintenance does not change with the calendar.
  const dateOfBirth=`${Number(todayInTestZone().slice(0,4))-25}-01-01`;
  const before={...profile,dateOfBirth,age:25,heightCm:180,weightKg:80,sex:'male',maintenance:null,activityLevel:'lifting',goal:'lose',goalRatePercent:-0.5,energyAdjustmentPercent:15,phaseMode:'duration',durationWeeks:8,phaseStart:new Date().toISOString().slice(0,10)};
  expect((await context.request.post('/api/auth/dev-seed',{headers,data:{username:'coach-body',profile:before,acceptPlan:true}})).ok()).toBeTruthy();
  const seeded=await (await context.request.get('/api/state')).json();
  await page.goto('/');
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await page.getByLabel('Height (cm)',{exact:true}).fill('173');
  await page.getByLabel('Starting weight (kg)',{exact:true}).fill('66');
  await step(page,'Pace');
  await expect(page.locator('.live-calorie-meta')).toContainText('maintenance (~2,229 kcal)');
  await savePlan(page);
  await expect(page.getByRole('button',{name:'Accept this plan'})).toBeEnabled();
  const corrected=await (await context.request.get('/api/coach/preview')).json();
  expect(corrected.result.expenditure).toBeCloseTo(2229.21875);
  const retained=await (await context.request.get('/api/state')).json();
  expect(retained.plans).toHaveLength(1);
  expect(retained.plans[0].resultJson).toBe(seeded.plans[0].resultJson);
});

test('activity step offers the four activity choices and omits removed controls',async({page,context})=>{
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await step(page,'Activity');
  for(const name of [/^None or relaxed activity\b/,/^Lifting\b/,/^Cardio\b(?! &)/,/^Cardio & lifting\b/])
    await expect(page.getByRole('radio',{name})).toBeVisible();
  await expect(page.getByLabel('Resistance training',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Usual activity (approximate)',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Pregnant or breastfeeding',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Medically managed nutrition',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Known maintenance calories (optional)',{exact:true})).toHaveCount(0);
  await step(page,'Body');
  await page.getByLabel('Sex',{exact:true}).selectOption('male');
  await step(page,'Activity');
  await page.getByRole('radio',{name:/^Cardio & lifting\b/}).check();
  await expect(page.getByRole('radio',{name:/^Cardio & lifting\b/})).toBeChecked();
  await expect(page.getByLabel('Pregnant or breastfeeding',{exact:true})).toHaveCount(0);
});
async function transitionFrames(page:Page,name:string){
  return page.getByRole('button',{name,exact:true}).evaluate(button=>new Promise<string[]>(resolve=>{
    const stage=document.querySelector('.coach-step-stage')!;
    const observer=new MutationObserver(()=>{
      observer.disconnect();
      const animations=stage.getAnimations({subtree:true}).filter(a=>(a.effect as KeyframeEffect).target===stage.querySelector('.step-content')&&!(a instanceof CSSTransition));
      const transforms=animations.flatMap(a=>(a.effect as KeyframeEffect).getKeyframes()).map(k=>String(k.transform));
      for(const animation of animations){animation.pause();animation.currentTime=Number(animation.effect!.getTiming().duration)/2;}
      resolve(transforms);
    });
    observer.observe(stage,{attributes:true,attributeFilter:['data-step']});
    (button as HTMLButtonElement).click();
  }));
}

test('directional navigation, interrupted exits, focus, layouts and reduced motion',async({page})=>{
  test.setTimeout(300000);
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  // Between check-ins the Dashboard shows no check-in card; only a due check-in replaces the calorie ring.
  await expect(page.locator('.prompt-dial')).toHaveCount(0);
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  for(const [theme,width] of [['light',390],['light',768],['dark',1440]] as const){
    await page.setViewportSize({width,height:900});
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
    for(const name of ['Body','Activity','Goal','Goal details','Pace','Macros','Adjust','Distribution','Review']){
      if(name==='Adjust')await page.getByRole('button',{name:'Custom',exact:true}).click();
      await step(page,name);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
      if(width<1024)expect(await page.locator('.coach-tab-scene button:visible').evaluateAll(nodes=>nodes.filter(n=>!n.classList.contains('mini-unit-btn')&&n.getBoundingClientRect().height<43).map(n=>n.textContent))).toEqual([]);
      await debugScreenshot(page,{path:`artifacts/coach-${theme}-${width}-${name}.png`,fullPage:true});
      if(name==='Body'){
        await expect(page.getByRole('button',{name:'Choose date of birth'})).toHaveAccessibleDescription(/\d+ years old/);
        await page.locator('.custom-date-trigger').click();
        const calendar=page.getByRole('dialog',{name:'Date of birth'});await expect(calendar).toBeVisible();
        const bounds=await calendar.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
        await calendar.getByRole('button',{name:'Choose year'}).click();
        const yearMenu=calendar.getByRole('listbox',{name:'Choose year'});await expect(yearMenu).toBeVisible();
        expect(await yearMenu.evaluate(element=>getComputedStyle(element).scrollbarColor)).not.toBe('auto');
        if(width===390)await debugScreenshot(page,{path:`artifacts/date-picker-${theme}-${width}-year.png`,fullPage:true});
        await page.keyboard.press('Escape');
        await page.getByRole('button',{name:'Close',exact:true}).click();
      }
      if(name==='Goal'){
        await page.getByRole('radio',{name:'Fat loss',exact:true}).check();
      }
      if(name==='Goal details'){
        await page.getByLabel('Track my goal by',{exact:true}).selectOption('duration');await settled(page);
        await expect(page.getByRole('slider',{name:'How long should this phase run?'})).toBeVisible();
        await page.getByLabel('Track my goal by',{exact:true}).selectOption('weight');await settled(page);
        await page.getByRole('slider',{name:'Target weight (kg)'}).press('ArrowLeft');
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
        await debugScreenshot(page,{path:`artifacts/coach-${theme}-${width}-weight-goal.png`,fullPage:true});
      }
    }
  }
  await step(page,'Body');
  await page.getByLabel('Starting weight (kg)').fill('82.5');
  // Capture keyframes before the short animations finish; positive is forward, negative back.
  expect(await transitionFrames(page,'Next: Activity')).toContain('translateX(24px)');
  await expect(page.locator('[data-step-heading]')).toHaveText('Activity');
  // Only the step's own fields travel: the line and names above them hold still, one step marked at a time.
  expect(await page.locator('.coach-step-stage').evaluate(stage=>stage.getAnimations().length)).toBe(0);
  await expect(page.locator('.coach-step-heading')).toHaveCSS('opacity','1');
  await expect(page.locator('.plan-step-name[aria-current="step"]')).toHaveText('Activity');
  await debugScreenshot(page,{path:'artifacts/coach-forward-midpoint.png',fullPage:true,animations:'allow'});
  await page.locator('.coach-step-stage').evaluate(node=>node.getAnimations({subtree:true}).forEach(a=>a.finish()));
  await settled(page);
  expect(await transitionFrames(page,'Back')).toContain('translateX(-24px)');
  await expect(page.locator('[data-step-heading]')).toHaveText('Body');
  await debugScreenshot(page,{path:'artifacts/coach-back-midpoint.png',fullPage:true,animations:'allow'});
  await page.locator('.coach-step-stage').evaluate(node=>node.getAnimations({subtree:true}).forEach(a=>a.finish()));
  await settled(page);
  await expect(page.getByLabel('Starting weight (kg)')).toHaveValue('82.5');
  await expect(page.locator('[data-step-heading]')).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.coach-step-progress').getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('progressbar',{name:'Plan completion'})).toHaveAttribute('aria-valuenow','1');
  await expect(page.locator('.coach-step-stage')).toHaveCSS('opacity','1');
  await page.emulateMedia({reducedMotion:'reduce'});await step(page,'Goal');
  await page.getByRole('radio',{name:'Fat loss',exact:true}).focus();
  await page.keyboard.press('ArrowRight');await expect(page.getByRole('radio',{name:/^Maintenance\b/})).toBeChecked();
  expect(await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length)).toBe(0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await step(page,'Goal');
  await page.getByRole('radio',{name:'Fat loss',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio',{name:/^Maintenance\b/})).toBeChecked();
  await step(page,'Macros');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('[data-step-heading]')).toHaveText('Macros');
  await expect(page.locator('[data-step-heading]')).toBeFocused();
  await expect(page.locator('.coach-step-stage')).toHaveCSS('opacity','1');
  await page.emulateMedia({reducedMotion:'no-preference'});
});

test('custom macro slider supports a held mouse drag',async({page})=>{
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await step(page,'Macros');
  await expect(page.locator('.macro-range')).toHaveCount(0);
  await page.getByRole('button',{name:'Custom',exact:true}).click();
  await page.getByRole('button',{name:/^Next: Adjust/}).click();
  const slider=page.getByRole('slider',{name:'Protein share of daily energy'});
  const before=Number(await slider.getAttribute('aria-valuenow'));
  const box=await slider.boundingBox();
  expect(box).not.toBeNull();
  const startX=box!.x+box!.width*(before-10)/50;
  const y=box!.y+box!.height/2;
  await page.mouse.move(startX,y);
  await page.mouse.down();
  await page.mouse.move(box!.x+box!.width*.85,y,{steps:8});
  await page.mouse.up();
  await expect.poll(async()=>Number(await slider.getAttribute('aria-valuenow'))).toBeGreaterThan(before);
  expect(Number((await page.locator('.macro-row-percent').first().textContent())?.replace('%',''))).toBeGreaterThan(before);
});

test('weekly check-in opens immediately, waits in the modal, and retries',async({page,context})=>{
  test.setTimeout(90000);
  const current=await (await context.request.get('/api/state')).json();
  const update=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:current.id,kind:'profile',expectedRevision:current.profileRevision,delete:false,data:current.profile}});
  expect(update.ok(),await update.text()).toBeTruthy();
  await page.reload();await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await expect(page.locator('.prompt-dial[data-prompt="check-in"]').first()).toBeVisible();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let calls=0;
  await page.route('**/api/coach/preview',async route=>{
    calls++;
    const response=await route.fetch();
    if(calls===1)await gate;
    await route.fulfill({response});
  });
  await page.getByRole('button',{name:'Check in',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Weekly check-in'});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Preparing your check-in…',{exact:true})).toBeVisible();
  await expect(dialog.locator('.coach-wait-arc')).toBeVisible();
  await expect(dialog.getByText('Taking longer than usual.',{exact:true})).toBeVisible({timeout:12000});
  await debugScreenshot(page,{path:'artifacts/coach-check-in-calculating.png',fullPage:true});
  release();
  await expect(dialog.locator('[data-check-in-calorie]')).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Decline',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();

  await page.unroute('**/api/coach/preview');
  await page.route('**/api/coach/preview',route=>route.fulfill({status:503,json:{message:'Preview temporarily unavailable.'}}));
  await page.getByRole('button',{name:'Check in',exact:true}).click();
  const failed=page.getByRole('dialog',{name:'Weekly check-in'});
  await expect(failed.getByRole('alert')).toContainText('Could not prepare this check-in');
  await expect(failed.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
  await page.unroute('**/api/coach/preview');
  await failed.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(failed.locator('[data-check-in-calorie]')).toBeVisible();
  await failed.getByRole('button',{name:'Decline',exact:true}).click();
  expect(calls).toBeGreaterThanOrEqual(1);
});

test('lost acceptance response replays the exact identity and revision',async({page})=>{
  await changeGoal(page);await expect(page.getByRole('button',{name:'Accept this plan',exact:true})).toBeEnabled();
  const requests:unknown[]=[];
  await page.route('**/api/coach/accept',async route=>{
    requests.push(route.request().postDataJSON());
    if(requests.length===1){await route.fetch();await route.abort('failed');}
    else await route.continue();
  });
  await page.getByRole('button',{name:'Accept this plan',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Activation could not be confirmed');
  await expect(page.getByRole('button',{name:'Back to edit',exact:true})).toBeDisabled();
  // Reconcile state between attempts: retry must still use the original input revision.
  const refreshed=page.waitForResponse(/\/api\/(state|bootstrap)/);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await refreshed;
  await page.getByRole('button',{name:'Accept this plan',exact:true}).click();
  await expect(page.getByText('Plan active.',{exact:true})).toBeVisible();
  expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);
});

test('offline profile retention and acceptance refresh failure recover without duplicate acceptance',async({page,context})=>{
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();await step(page,'Goal');
  await page.getByRole('radio',{name:'Fat loss',exact:true}).check();await step(page,'Goal details');
  await page.getByRole('slider',{name:'Target weight (kg)'}).press('ArrowLeft');await reviewMacros(page);
  await context.setOffline(true);await page.getByRole('button',{name:'Save profile',exact:true}).click();
  await expect(page.getByText('Profile retained on this device. Waiting for a connection.')).toBeVisible();
  await expect(page.locator('.coach-wait-arc')).toHaveCount(0);
  await context.setOffline(false);await expect(page.getByRole('button',{name:'Accept this plan',exact:true})).toBeEnabled({timeout:25000});
  let failRefresh=false,accepts=0;
  await page.route('**/api/coach/accept',async route=>{
    accepts++;const response=await route.fetch();failRefresh=true;await route.fulfill({response});
  });
  await page.route(/\/api\/(state|bootstrap)/,route=>failRefresh?route.fulfill({status:503,json:{message:'Unavailable'}}):route.continue());
  await page.getByRole('button',{name:'Accept this plan',exact:true}).click();
  await expect(page.getByText('Plan active.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Retry loading targets',exact:true})).toBeVisible();
  failRefresh=false;await page.getByRole('button',{name:'Retry loading targets',exact:true}).click();
  await expect(page.getByRole('button',{name:'Retry loading targets',exact:true})).toHaveCount(0);
  expect(accepts).toBe(1);
});

test('weekly check-in counts a changed target from the current value to the proposal',async({page,context})=>{
  const state=await (await context.request.get('/api/state')).json();
  const edit=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,data:state.profile}});
  expect(edit.ok(),await edit.text()).toBeTruthy();
  await page.route('**/api/coach/preview',async route=>{
    const response=await route.fetch();const body=await response.json();
    const previous=body.changes?.previousCalories??body.result?.calories??2000;
    body.changes={...(body.changes??{}),previousCalories:previous,proposedCalories:previous+150};
    await route.fulfill({response,json:body});
  });
  await page.reload();await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await page.getByRole('button',{name:'Check in',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Weekly check-in'});
  await expect(dialog.getByText('Current daily calories',{exact:true})).toBeVisible();
  await expect(dialog.locator('.check-in-calorie')).toHaveClass(/is-revealed/,{timeout:1500});
  await expect(dialog.getByText('New daily calories',{exact:true})).toBeVisible();
  await expect(dialog.locator('.check-in-calorie-delta')).toContainText('Up 150 kcal');
  await expect(dialog.getByText(/^Was [0-9,]+ kcal$/)).toBeVisible();
  await expect(dialog.getByRole('status').filter({hasText:'New daily calories'})).toContainText('Up 150 kcal');
  await debugScreenshot(page,{path:'artifacts/check-in-changed-dialog.png'});
});

test('weekly check-in card and dialog settle across themes and responsive widths',async({page,context})=>{
  const state=await (await context.request.get('/api/state')).json();
  const edit=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,data:state.profile}});
  expect(edit.ok(),await edit.text()).toBeTruthy();
  await page.reload();await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await expect(page.getByRole('button',{name:'Check in',exact:true})).toBeVisible();
  await expect(page.locator('.prompt-dial[data-prompt="check-in"]').first()).toBeVisible();
  for(const [theme,width] of [['light',390],['dark',768],['dark',1440]] as const){
    await page.setViewportSize({width,height:900});await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);await settled(page);
    await debugScreenshot(page,{path:`artifacts/check-in-${theme}-${width}-card.png`,fullPage:true});
    const launcher=page.getByRole('button',{name:'Check in',exact:true});await launcher.click();
    const dialog=page.getByRole('dialog',{name:'Weekly check-in'});await expect(dialog).toBeVisible();await settled(page);
    // An unchanged target settles immediately; only a real change counts.
    await expect(dialog.locator('.check-in-calorie')).toHaveClass(/is-revealed/);
    await expect(dialog.getByText('New daily calories',{exact:true})).toBeVisible();
    await expect(dialog.locator('.check-in-calorie-delta')).toContainText('Unchanged');
    // This account has almost no diary, so the estimate was held: the dialog says what is missing.
    await expect(dialog.locator('.check-in-context')).toHaveText('Coach needs more logged days.');
    await debugScreenshot(page,{path:`artifacts/check-in-${theme}-${width}-dialog.png`,fullPage:true});
    await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(launcher).toBeFocused();
  }
});
