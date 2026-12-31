import {expect,test,type Page} from '@playwright/test';
import {testOrigin,todayInTestZone} from './helpers/seed';

const headers={Origin:testOrigin,'X-Nutrition-Request':'1'};
const today=todayInTestZone();
const day=(ago:number)=>new Date(Date.parse(today)-ago*86400000).toISOString().slice(0,10);

type Seed={user:string;kg:(ago:number)=>number;profile?:Record<string,unknown>;planDaysAgo?:number;metric?:'scale'|'trend'};

/** A cut to 75 kg with four weeks of weigh-ins and food behind it, and 620 kcal logged today. */
async function open(page:Page,{user,kg,profile,planDaysAgo=1,metric}:Seed){
  const request=page.context().request;
  const past=Array.from({length:28},(_,index)=>27-index);
  const seeded=await request.post('/api/auth/dev-seed',{headers,data:{
    username:user,acceptPlan:true,planDaysAgo,
    profile:{dateOfBirth:'1996-03-14',age:30,heightCm:180,weightKg:80,sex:'male',activity:1.4,goal:'lose',maintenance:2600,goalRatePercent:-.5,timeZone:'Asia/Kuala_Lumpur',
      phaseMode:'weight',phaseStart:day(27),phaseStartWeightKg:80,targetWeightKg:75,distributionShares:null,...profile},
    weights:past.map(ago=>({date:day(ago),kg:kg(ago)})),
    entries:past.map(ago=>({date:day(ago),name:'Meals',calories:ago?2100:620,protein:40,carbs:60,fat:20,time:'08:00'})),
  }});
  expect(seeded.ok(),await seeded.text()).toBeTruthy();
  if(metric){
    const state=await (await request.get('/api/state')).json();
    const saved=await request.post('/api/sync',{headers,data:{id:crypto.randomUUID(),recordId:state.id,kind:'settings',expectedRevision:state.settings.revision,delete:false,data:{weightGoalMetric:metric}}});
    expect(saved.ok(),await saved.text()).toBeTruthy();
  }
  await page.goto('/');
  await expect(page.locator('.today-nutrition-card')).toBeVisible();
}

/** Steady above the target until one low reading today: there by the scale, not by the trend. */
const lowToday=(ago:number)=>ago?77:74.8;
const ring=(page:Page)=>page.locator('.today-nutrition-card .energy-ring');
const next=(page:Page)=>page.getByRole('button',{name:'Choose next goal',exact:true});
const figures=(page:Page)=>page.locator('.today-nutrition-card .day-figures');

test('a goal reached by the scale takes the ring over in place, with today’s calories beside it',async({page})=>{
  await open(page,{user:'ring-scale',kg:lowToday});
  await expect(next(page)).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'Goal reached',exact:true})).toBeAttached();
  await expect(figures(page)).toContainText('Left');
  await expect(figures(page)).toContainText('Target');
  await expect(page.getByRole('button',{name:'Goal reached, 100% done. Open Coach',exact:true})).toBeVisible();
  // It stands exactly where the calories do, at every width, once the Dashboard's entrance is over.
  await page.locator('.today-nutrition-card').evaluate(card=>Promise.all(card.getAnimations().map(animation=>animation.finished)).then(()=>undefined));
  const taken:Record<number,{x:number;y:number;width:number;height:number}>={};
  const widths=[320,390,768,1024,1440];
  const words=async()=>page.locator('.prompt-dial .energy-ring').evaluate(svg=>{
    // The furthest end of the words from the middle, as a share of the filled circle's radius.
    const all=svg.querySelector('.prompt-action > circle')!.getBoundingClientRect(),x=all.x+all.width/2,y=all.y+all.height/2,inner=all.width/2;
    return Math.max(...[...svg.querySelectorAll('text')].flatMap(text=>{const box=text.getBoundingClientRect();return [Math.hypot(box.left-x,(box.top+box.bottom)/2-y),Math.hypot(box.right-x,(box.top+box.bottom)/2-y)];}))/inner;
  });
  const box=async(width:number)=>{await page.setViewportSize({width,height:1000});return (await ring(page).boundingBox())!;};
  for(const width of widths){
    taken[width]=await box(width);
    expect(await words(),`words inside the circle at ${width}px`).toBeLessThan(.88);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  // Waiting for the trend gives the ring back to the calories, and the setting follows even when the decision is slow.
  let refused=0;
  await page.route('**/api/goal/complete',async route=>{
    await new Promise(resolve=>setTimeout(resolve,1200));
    const response=await route.fetch();if(!response.ok())refused++;await route.fulfill({response});
  });
  await next(page).click();
  await page.getByRole('button',{name:'Wait for trend',exact:true}).click();
  await page.getByRole('button',{name:'Wait for trend',exact:true}).click();
  await expect(page.locator('.energy-flip[aria-label^="Show what is"]')).toBeVisible();
  expect(refused).toBe(0);
  for(const width of widths){
    const calories=await box(width);
    for(const side of ['x','y','width','height'] as const)expect(Math.abs(calories[side]-taken[width][side]),`${side} at ${width}px`).toBeLessThanOrEqual(1);
  }
  await expect.poll(async()=>(await (await page.context().request.get('/api/state')).json()).settings.weightGoalMetric).toBe('trend');
});

test('the button in the ring reads clearly in both themes, and answers a pointer anywhere on the ring',async({page})=>{
  const contrast=()=>page.locator('.prompt-action').evaluate(group=>{
    const context=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d',{willReadFrequently:true})!;
    const light=(element:Element)=>{context.fillStyle=getComputedStyle(element).fill;context.fillRect(0,0,1,1);
      const [r,g,b]=[...context.getImageData(0,0,1,1).data].map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
    const [low,high]=[light(group.querySelector('circle')!),light(group.querySelector('text')!)].sort((a,b)=>a-b);return (high+.05)/(low+.05);
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const [user,seed] of [['ring-read-goal',{kg:()=>74.6}],['ring-read-week',{kg:()=>78,planDaysAgo:14}]] as const){
    await open(page,{user,...seed});
    await expect(page.locator('.prompt-action')).toBeVisible();
    for(const theme of ['light','dark']){
      await page.evaluate(value=>{document.documentElement.dataset.theme=value;},theme);
      await expect.poll(contrast,`${user} in ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  }
  const still=await page.locator('.prompt-action').evaluate(group=>getComputedStyle(group).transform);
  const circle=(await ring(page).boundingBox())!;
  await page.mouse.move(circle.x+circle.width/2,circle.y+circle.height*.9);
  await expect.poll(()=>page.locator('.prompt-action').evaluate(group=>getComputedStyle(group).transform)).not.toBe(still);
  await page.mouse.click(circle.x+circle.width/2,circle.y+circle.height*.9);
  await expect(page.getByRole('dialog',{name:'Weekly check-in'})).toBeVisible();
});

test('with the trend chosen the scale alone leaves the calories, and the trend itself takes the ring',async({page})=>{
  await open(page,{user:'ring-trend-open',kg:lowToday,metric:'trend'});
  await expect(ring(page).locator('.ring-value')).toHaveText(/^[\d,]+$/);
  await expect(next(page)).toHaveCount(0);
  await open(page,{user:'ring-trend-reached',kg:()=>74.6,metric:'trend',planDaysAgo:14});
  // The goal comes before the check-in that is due the same day, and the Food Log keeps the target as well.
  await expect(next(page)).toBeVisible();
  await expect(page.getByRole('button',{name:'Check in',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Food Log',exact:true}).first().click();
  await expect(page.locator('.food-day-summary')).toBeVisible();
  await expect(page.locator('.food-day-summary .food-day-target').first()).toContainText(/^of [\d,]+/);
});

/** Three weeks up from 75 kg, over since last week. */
const bulk={weightKg:75,goal:'gain',maintenance:null,goalRatePercent:.25,phaseMode:'duration',phaseStart:day(27),durationWeeks:3,phaseStartWeightKg:75,targetWeightKg:null};
const climbing=(ago:number)=>75+(27-ago)*.05;

test('Coach shows what came of a finished goal, over the calories each next one starts at',async({page})=>{
  await open(page,{user:'ring-next',kg:climbing,profile:bulk});
  // The words stand as close under the card's name as a figure does in the tiles below.
  const goal=page.locator('.glance-goal');
  const under=async(tile:string)=>page.locator(tile).evaluate(card=>{
    const range=document.createRange();range.selectNodeContents(card.querySelector('.glance-figure strong')!);
    return range.getBoundingClientRect().top-card.querySelector('.glance-name')!.getBoundingClientRect().bottom;});
  await expect(goal).toContainText('Bulking finished');
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    expect(Math.abs(await under('.glance-goal')-await under('.glance-week')),`the gap under the name at ${width}px`).toBeLessThanOrEqual(5);
  }
  await next(page).click();
  await page.getByRole('button',{name:'Complete goal',exact:true}).click();
  const finished=page.getByRole('region',{name:'Bulking finished',exact:true});
  await expect(finished).toContainText('+1.4 kg');
  await expect(finished).toContainText('3 weeks');
  await expect(finished.locator('polyline')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'Next goal',exact:true})).toBeVisible();
  await page.getByRole('radio',{name:'Fat loss',exact:true}).check();
  // What a goal is said to start at is what its pace then gives.
  const started=(await page.locator('#goal-target-lose strong').textContent())!;
  await page.getByRole('button',{name:'Next: Details'}).click();
  await page.getByLabel('Track my goal by',{exact:true}).selectOption('duration');
  await page.getByRole('button',{name:'Next: Pace'}).click();
  await expect(page.locator('.live-calorie-value strong')).toHaveText(started);
});

test('the ring’s circle goes along to Coach and becomes the mark, with nothing waiting for it',async({page})=>{
  await open(page,{user:'ring-flight',kg:climbing,profile:bulk});
  await next(page).click();
  await page.getByRole('button',{name:'Complete goal',exact:true}).click();
  await expect(page.locator('.next-goal')).toBeVisible();
  // Pressed again, the circle is on its way from the ring while the choices can already be used, and lands on the mark at its size.
  await page.goto('/');
  await expect(next(page)).toBeVisible();
  await page.waitForTimeout(900);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');await cdp.send('Animation.setPlaybackRate',{playbackRate:.05});
  const circle=(await page.locator('.prompt-action > circle').boundingBox())!;
  await next(page).click();
  const flying=page.locator('.mark-flight');
  await expect(flying).toHaveCount(1);
  const mark=page.locator('.finished-goal-mark');
  const [size,left]=await flying.evaluate(node=>[node.getBoundingClientRect().width,node.getBoundingClientRect().x]);
  expect(size).toBeGreaterThan(44);expect(size).toBeLessThanOrEqual(circle.width+1);
  expect(left).toBeLessThanOrEqual(Math.max(circle.x,(await mark.boundingBox())!.x)+1);
  expect(await flying.evaluate(node=>(node as HTMLElement).offsetWidth)).toBe(await mark.evaluate(node=>(node as HTMLElement).offsetWidth));
  // Forced, because Playwright would otherwise wait until the choice stands still.
  await page.getByRole('radio',{name:'Fat loss',exact:true}).check({force:true});
  await expect(flying).toHaveCount(1);
  await cdp.send('Animation.setPlaybackRate',{playbackRate:1});
  await expect(flying).toHaveCount(0);
  await expect(mark).toBeVisible();

  // With reduced motion everything is simply there.
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  await next(page).click();
  await expect(mark).toBeVisible();
  await expect(flying).toHaveCount(0);
  expect(await page.locator('.next-goal').evaluate(node=>node.getAnimations({subtree:true}).filter(animation=>animation.playState==='running').length)).toBe(0);
  for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`no sideways scroll at ${width}px`).toBe(true);
    for(const option of await page.locator('.goal-option').all())expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test('a completed cut keeps the ring until the next goal, and a due check-in shows what is logged',async({page})=>{
  await open(page,{user:'ring-completed',kg:()=>74.6});
  await next(page).click();
  await page.getByRole('button',{name:'Complete goal',exact:true}).click();
  await expect(page.locator('[data-step-heading]')).toHaveText('Goal');
  await page.goto('/');
  await next(page).click();
  await expect(page.locator('[data-step-heading]')).toHaveText('Goal');
  await expect(page.getByRole('radio',{checked:true})).toHaveCount(0);
  // The new plan starts from today's weight, not from the one the cut began at.
  await page.getByRole('navigation',{name:'Jump to plan step'}).getByRole('button',{name:'Body'}).click();
  await expect(page.getByLabel('Starting weight (kg)',{exact:true})).toHaveValue('74.6');
  await open(page,{user:'ring-check-in',kg:()=>78,planDaysAgo:14});
  await expect(page.locator('.prompt-dial[data-prompt="check-in"]')).toBeVisible();
  await expect(figures(page)).toHaveText('Logged620');
});
