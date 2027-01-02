import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {centerOf,swipe,withTouch} from './helpers/touch';

// Under a finger: what follows it, what stays where it is, and what answers as soon as it lifts.
let session:Awaited<ReturnType<typeof seedMobileUser>>;
test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'phone-touch-user',Array.from({length:8},(_,index)=>({name:`Snack ${index+1}`,time:`${String(8+index).padStart(2,'0')}:00`,calories:100+index})));
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const dayHeading=(page:Page)=>page.locator('.food-day-summary h2');
async function openFoodLog(page:Page){
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(dayHeading(page)).toHaveText('Today');
}

test('a chart with its whole period in view follows a sideways finger, and a scroll over it changes nothing',async({page})=>{
  await page.goto('/weight');
  const card=page.locator('.weight-progress-card');
  await card.getByLabel('Weight history period',{exact:true}).selectOption('week');
  const slide=card.locator('.swipe-carousel-slide:not([inert])');
  const plot=slide.locator('.bar-chart-scroller.is-whole');
  await expect(plot).toBeVisible();
  const date=slide.locator('.chart-readout time');
  await expect(date).toHaveAttribute('datetime',todayInTestZone());
  const center=await centerOf(plot);
  const box=(await plot.boundingBox())!;
  await withTouch(page,async send=>{
    await send('touchStart',center);
    const read:(string|null)[]=[];
    for(let x=center.x;x>=box.x+12;x-=12){await send('touchMove',{x,y:center.y+1});read.push(await date.getAttribute('datetime'));}
    // Each stretch of the way reads an earlier day, down to the first one.
    expect(new Set(read).size).toBeGreaterThan(2);
    expect([...read].sort().reverse()).toEqual(read);
    await send('touchEnd');
  });
  const chosen=(await date.getAttribute('datetime'))!;
  expect(chosen<todayInTestZone()).toBe(true);
  // The card's other views are still one tap away, and it has not been swiped to one of them.
  await expect(card.locator('.swipe-carousel-title')).toHaveText('Trend weight');
  const scrolled=await page.evaluate(()=>window.scrollY);
  const right={x:box.x+box.width-20,y:(await plot.boundingBox())!.y+120};
  await swipe(page,right,{x:right.x-4,y:right.y-110});
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).not.toBe(scrolled);
  await expect(date).toHaveAttribute('datetime',chosen);
});

test('the page stays where it was while a finger drags beside an open sheet',async({page})=>{
  await openFoodLog(page);
  await page.evaluate(()=>window.scrollTo({top:120,behavior:'instant'}));
  const before=await page.evaluate(()=>window.scrollY);
  expect(before).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Add',exact:true});
  await expect(sheet).toBeVisible();
  await expect.poll(()=>sheet.evaluate(element=>element.getAnimations({subtree:true}).length)).toBe(0);
  const top=(await sheet.locator('.modal-surface').boundingBox())!.y;
  await swipe(page,{x:200,y:top-40},{x:200,y:Math.max(20,top-260)});
  await page.waitForTimeout(300);
  expect(await page.evaluate(()=>window.scrollY)).toBe(before);
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await swipe(page,{x:200,y:520},{x:200,y:320});
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(before);
});

test('a notice let go too early can be dragged again, and away',async({page})=>{
  await openFoodLog(page);
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Quick add',exact:true}).click();
  const quick=page.getByRole('dialog',{name:'Quick add',exact:true});
  await quick.getByLabel('Calories (kcal)',{exact:true}).fill('50');
  await quick.getByRole('button',{name:'Add calories',exact:true}).click();
  await expect(quick).toHaveCount(0);
  const notice=page.locator('.undo-toast');
  await expect(notice).toBeVisible();
  const rest=(await notice.boundingBox())!;
  const grip={x:rest.x+70,y:rest.y+rest.height/2};
  const drag=(by:number)=>withTouch(page,async send=>{
    await send('touchStart',grip);
    for(let step=1;step<=6;step++){await send('touchMove',{x:grip.x+by*step/6,y:grip.y});await page.waitForTimeout(40);}
    const moved=(await notice.boundingBox())!.x-rest.x;
    await send('touchEnd');
    return moved;
  });
  expect(await drag(36)).toBeGreaterThan(25);
  await expect.poll(async()=>Math.round((await notice.boundingBox())!.x-rest.x)).toBe(0);
  expect(await drag(36)).toBeGreaterThan(25);
  await drag(260);
  await expect(notice).toHaveCount(0);
});

test('a short, quick flick on a batch food opens its actions',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[{name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g'}]}));
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await dialog.getByLabel('Search term',{exact:true}).fill('egg');
  await dialog.getByRole('button',{name:'Add Boiled egg to batch',exact:true}).click();
  await dialog.getByRole('button',{name:'View batch, 1 food',exact:true}).click();
  const row=page.getByRole('dialog',{name:'Batch (1 food)',exact:true}).locator('.batch-food');
  const box=(await row.locator('.batch-food-summary').boundingBox())!;
  const from={x:box.x+box.width-90,y:box.y+25};
  // Well under half of the actions' width, in a few quick moves: the speed is what opens them.
  const flick=(by:number,start:{x:number;y:number})=>withTouch(page,async send=>{
    await send('touchStart',start);
    for(const share of [.4,.7,1])await send('touchMove',{x:start.x+by*share,y:start.y});
    await send('touchEnd');
  });
  // The speed is the machine's as much as the finger's, so a flick that a busy one sent slowly is tried again.
  await expect(async()=>{await flick(-64,from);await expect(row).toHaveClass(/actions-open/,{timeout:1000});}).toPass({timeout:15000});
  // The open row has moved off its actions (156 px), so the finger that closes it starts on what is left of the food.
  await expect(async()=>{await flick(64,{...from,x:from.x-156});await expect(row).not.toHaveClass(/actions-open/,{timeout:1000});}).toPass({timeout:15000});
});

test('the swiped-to day is there as soon as the finger lifts',async({page})=>{
  await openFoodLog(page);
  await page.evaluate(()=>{
    const seen=window as unknown as {heading?:string|null};
    window.addEventListener('pointerup',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{seen.heading=document.querySelector('.food-day-summary h2')?.textContent;})),{once:true});
  });
  const center=await centerOf(page.locator('.food-day-summary'));
  await swipe(page,{x:center.x-100,y:center.y},{x:center.x+100,y:center.y});
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {heading?:string|null}).heading)).toBe('Yesterday');
});

for(const [name,width,height] of [['on its side',740,360],['small and on its side',568,320],['in half of a split screen',360,420]] as const)
test(`the date picker fits a phone ${name}`,async({page})=>{
  await page.goto('/');
  await page.setViewportSize({width,height});
  await page.getByRole('button',{name:'Add entry',exact:true}).filter({visible:true}).first().click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log weight',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log weight',exact:true});
  await dialog.getByRole('button',{name:'Choose weigh-in date',exact:true}).click();
  const picker=page.getByRole('dialog',{name:'Weigh-in date',exact:true});
  await expect(picker).toBeVisible();
  const box=(await picker.boundingBox())!;
  for(const [edge,limit] of [[box.x,0],[box.y,0],[width,box.x+box.width],[height,box.y+box.height]])expect(edge,JSON.stringify(box)).toBeGreaterThanOrEqual(limit);
  // Everything in it can be reached: the last row of days, and the button under them.
  for(const part of [picker.locator('.calendar-day-btn').last(),picker.getByRole('button',{name:'Close',exact:true})]){
    await part.scrollIntoViewIfNeeded();
    await expect(part).toBeInViewport({ratio:.99});
  }
  if(width>=560)expect(await picker.evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
  await picker.getByRole('button',{name:'Choose month',exact:true}).click();
  await expect(picker.getByRole('listbox',{name:'Choose month',exact:true}).getByRole('option',{name:'January',exact:true})).toBeVisible();
});
