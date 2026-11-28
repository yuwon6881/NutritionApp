import {test,expect} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {centerOf,swipe} from './helpers/touch';

// Chart values must be readable on a touch screen, where hover tooltips never appear.
let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'mobile-chart-user',[{name:'Overnight oats',time:'08:00',calories:410,protein:14,carbs:60,fat:9}]);
});

test('swiping the Today nutrition card switches between Remaining and Current and remembers the choice',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  const card=page.locator('.today-nutrition-card');
  const carousel=card.getByRole('group',{name:'Today nutrition view',exact:true});
  const title=carousel.locator('.swipe-carousel-title');
  await expect(title).toHaveText('Remaining');

  const box=(await carousel.locator('.swipe-carousel-track').boundingBox())!;
  const center=await centerOf(carousel.locator('.swipe-carousel-track'));
  await swipe(page,{x:box.x+box.width*0.8,y:center.y},{x:box.x+box.width*0.2,y:center.y});
  await expect(title).toHaveText('Current');
  await expect(carousel.locator('.swipe-carousel-slide:not([inert]) .energy-ring .ring-value')).toHaveText('410');

  await expect.poll(async()=>{
    const state=await (await page.request.get('/api/state')).json();
    return state.settings?.todayNutritionView;
  }).toBe('current');

  await page.reload();
  await expect(page.locator('.today-nutrition-card .swipe-carousel-title')).toHaveText('Current');
  const reloadBox=(await page.locator('.today-nutrition-card .swipe-carousel-track').boundingBox())!;
  const reloadCenter=await centerOf(page.locator('.today-nutrition-card .swipe-carousel-track'));
  await swipe(page,{x:reloadBox.x+reloadBox.width*0.2,y:reloadCenter.y},{x:reloadBox.x+reloadBox.width*0.8,y:reloadCenter.y});
  await expect(page.locator('.today-nutrition-card .swipe-carousel-title')).toHaveText('Remaining');
});

test('touching the weight chart reads the nearest date, and arrow keys step through dates',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  // The Dashboard's weight card opens on the trend view; the other views stay in the page but inert.
  const card=page.locator('.weight-progress-card');
  await card.scrollIntoViewIfNeeded();
  const slide=card.locator('.swipe-carousel-slide:not([inert])');
  const readout=slide.locator('.chart-readout');
  // The readout starts on the latest weigh-in instead of waiting for a hover.
  const readoutDate=readout.locator('time');
  await expect(readoutDate).toHaveAttribute('datetime',todayInTestZone());
  await expect(readout).toContainText('Trend');

  const chart=slide.getByRole('img',{name:/weight chart across/});
  await chart.scrollIntoViewIfNeeded();
  // The plot scrolls inside the chart, so tap near the left edge of what is on screen.
  const box=(await slide.locator('.bar-chart-scroller').boundingBox())!;
  await page.touchscreen.tap(box.x+30,box.y+box.height/2);
  await expect(readoutDate).not.toHaveAttribute('datetime',todayInTestZone());
  const firstDate=(await readoutDate.getAttribute('datetime'))!;

  const group=slide.getByRole('group',{name:/Weight chart\. Touch the chart/});
  await group.focus();
  await page.keyboard.press('ArrowRight');
  await expect(readoutDate).not.toHaveAttribute('datetime',firstDate);
  await page.keyboard.press('End');
  await expect(readoutDate).toHaveAttribute('datetime',todayInTestZone());
});
