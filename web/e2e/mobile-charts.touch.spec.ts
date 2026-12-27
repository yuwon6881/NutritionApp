import {test,expect} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {centerOf} from './helpers/touch';

// Chart values must be readable on a touch screen, where hover tooltips never appear.
let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'mobile-chart-user',[{name:'Overnight oats',time:'08:00',calories:410,protein:14,carbs:60,fat:9}]);
});

test('tapping the calorie ring turns the Today card to what is logged and back, and remembers the choice',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  const card=page.locator('.today-nutrition-card');
  const ring=card.locator('.energy-ring .ring-value');
  await expect(card).toHaveAttribute('data-view','remaining');
  const tapRing=async()=>{const center=await centerOf(card.locator('.energy-ring'));await page.touchscreen.tap(center.x,center.y);};
  await tapRing();
  await expect(card).toHaveAttribute('data-view','current');
  await expect(ring).toHaveText('410');

  await expect.poll(async()=>{
    const state=await (await page.request.get('/api/state')).json();
    return state.settings?.todayNutritionView;
  }).toBe('current');

  await page.reload();
  await expect(card).toHaveAttribute('data-view','current');
  await tapRing();
  await expect(card).toHaveAttribute('data-view','remaining');
});

test('touching the weight chart reads the nearest date, and arrow keys step through dates',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/weight');
  // The weight card opens on the trend view; the other views stay in the page but inert.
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
