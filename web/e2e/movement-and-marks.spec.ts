import {expect,test,type Page} from '@playwright/test';
import {bodyRecords,mockBodyRecords} from './helpers/bodyRecords';
import {seedMobileUser} from './helpers/seed';

type Entrance={on:string;from:string};
declare global{interface Window{entrances:Entrance[]}}

/** Notes the first frame of every scripted entrance, and on what it played. */
async function recordEntrances(page:Page){
  await page.addInitScript(()=>{
    window.entrances=[];
    const original=Element.prototype.animate;
    Element.prototype.animate=function(...args:Parameters<Element['animate']>){
      const first=Array.isArray(args[0])?args[0][0]:undefined;
      const node=this as HTMLElement;
      window.entrances.push({on:node.dataset.entryId?`food:${node.innerText.split('\n')[0]}`:node.dataset.timeRow?`time:${node.dataset.timeRow}`:node.className,from:String(first?.transform??first?.translate??'')});
      return original.apply(this,args);
    };
  });
}
const lastOn=(page:Page,part:string)=>page.evaluate(name=>window.entrances.filter(entry=>entry.on.includes(name)).at(-1)?.from,part);
const clear=(page:Page)=>page.evaluate(()=>{window.entrances=[];});

test.beforeEach(async({page,context,request},info)=>{
  const session=await seedMobileUser(request,`marks-${info.testId}`,[
    {name:'Overnight oats',time:'08:00',calories:410},
    {name:'Chicken rice',time:'12:30',calories:650},
    {name:'Baked salmon',time:'19:00',calories:520}
  ]);
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:390,height:844});
});

test('a page behind a tile comes from the right, the way back from the left, and pages side by side rise',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await recordEntrances(page);
  await page.goto('/');
  await page.getByRole('button',{name:/^Trend weight/}).click();
  await expect(page.getByRole('heading',{name:'Weight',exact:true})).toBeVisible();
  await expect.poll(()=>lastOn(page,'motion-scene')).toBe('translateX(24px)');
  await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
  await expect.poll(()=>lastOn(page,'motion-scene')).toBe('translateX(-24px)');
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await expect.poll(()=>lastOn(page,'motion-scene')).toBe('translateY(10px)');
  // Nothing stays on the page afterwards: a lasting transform would put popovers behind the dock.
  await expect.poll(()=>page.locator('.motion-scene').evaluate(node=>getComputedStyle(node).transform)).toBe('none');
});

test('deleting a food slides the later ones up, and reduced motion moves nothing',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await recordEntrances(page);
  await page.goto('/');
  const remove=async(name:string)=>{
    await page.getByRole('button',{name:'Day options',exact:true}).click();
    await page.getByRole('menuitem',{name:'Bulk select',exact:true}).click();
    await page.locator('.food-time-card').filter({hasText:name}).first().click();
    await clear(page);
    await page.getByRole('button',{name:'Delete selected food',exact:true}).click();
    await expect(page.locator('.food-time-card').filter({hasText:name})).toHaveCount(0);
  };
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(page.locator('.food-time-card').filter({hasText:'Baked salmon'})).toBeVisible();
  await remove('Overnight oats');
  await expect.poll(()=>page.evaluate(()=>window.entrances.filter(entry=>entry.on.startsWith('time:')&&/^0 \d/.test(entry.from)).length)).toBe(2);
  await page.emulateMedia({reducedMotion:'reduce'});
  await remove('Chicken rice');
  expect(await page.evaluate(()=>window.entrances.filter(entry=>/^(time|food):/.test(entry.on)))).toEqual([]);
});

test('Quick add shows the day filling as the calories are typed, and Log weight the change',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:/quick add/i}).click();
  const line=page.locator('.day-energy-line');
  const left=async()=>Number((await line.innerText()).replace(/[^\d]/g,''));
  await expect(line).toContainText('kcal left');
  const before=await left();
  await page.getByLabel('Calories (kcal)',{exact:true}).fill('300');
  await expect.poll(left).toBe(before-300);
  await page.getByLabel('Calories (kcal)',{exact:true}).fill('5000');
  await expect(line).toContainText('kcal over');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Quick add'})).toHaveCount(0);
  await page.goto('/');

  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:/weigh/i}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Weight (kg)',{exact:true}).fill('80');
  await expect(dialog.getByText(/^−0\.6 kg since /)).toBeVisible();
});

test('the Compare divider is one slider for the pointer and the keyboard',async({page})=>{
  expect(bodyRecords.length).toBeGreaterThan(1);
  await mockBodyRecords(page);
  await page.goto('/body');
  await page.getByRole('button',{name:/^Compare/}).click();
  const divider=page.getByRole('slider',{name:'Photo divider'});
  await expect(divider).toHaveAttribute('aria-valuenow','50');
  await divider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuetext','52% past, 48% present');
  const frame=page.locator('.compare-overlay-frame');
  await frame.scrollIntoViewIfNeeded();
  const box=(await frame.boundingBox())!;
  const handle=divider.locator('.compare-overlay-grip');
  // At either edge of the photo the handle stays whole, so it can be taken hold of again.
  for(const [key,value] of [['End','100'],['Home','0']]){
    await page.keyboard.press(key);
    await expect(divider).toHaveAttribute('aria-valuenow',value);
    const held=(await handle.boundingBox())!;
    expect(held.x).toBeGreaterThanOrEqual(box.x);
    expect(held.x+held.width).toBeLessThanOrEqual(box.x+box.width);
  }
  await page.keyboard.press('PageUp');
  await expect(divider).toHaveAttribute('aria-valuenow','10');
  // Only the main button drags: a right click opens a menu and may never report its release.
  await page.mouse.move(box.x+box.width*.5,box.y+60);
  await page.mouse.down({button:'right'});
  await page.mouse.move(box.x+box.width*.6,box.y+60);
  await page.mouse.up({button:'right'});
  await expect(divider).toHaveAttribute('aria-valuenow','10');
  // Nor does a second finger, or a press the browser no longer tracks, which could never end its own drag.
  for(const isPrimary of [false,true]){
    await page.locator('.compare-overlay-frame').dispatchEvent('pointerdown',{pointerId:77,isPrimary,pointerType:'touch',button:0,clientX:box.x+box.width*.5,clientY:box.y+60});
    await expect(divider).toHaveAttribute('aria-valuenow','10');
  }
  await page.mouse.move(box.x+box.width*.1,box.y+60);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*.75,box.y+60,{steps:4});
  await page.mouse.up();
  await expect(divider).toHaveAttribute('aria-valuenow','75');
  const grip=(await handle.boundingBox())!;
  expect(grip.width).toBeGreaterThanOrEqual(44);
  expect(Math.abs(grip.x+grip.width/2-(box.x+box.width*.75))).toBeLessThan(3);
});

test('weigh-in dots stand in one column, between the lightest and heaviest of the period',async({page})=>{
  await page.goto('/weight');
  // The loading rows hold the same column, so only the real list counts.
  const spots=page.locator('.weigh-in-list .weigh-in-spot');
  await expect(spots).toHaveCount(7);
  const tracks=await spots.evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return [Math.round(box.left),Math.round(box.width)].join();}));
  expect(new Set(tracks).size).toBe(1);
  // The seed loses a tenth a day, so the newest is the lightest and each older one stands further along.
  const dots=await spots.locator('i').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().left));
  expect([...dots].sort((a,b)=>a-b)).toEqual(dots);
  expect(dots.at(-1)!-dots[0]).toBeGreaterThan(40);
});
