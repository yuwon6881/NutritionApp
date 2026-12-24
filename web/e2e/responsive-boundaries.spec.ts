import {test,expect,type APIRequestContext} from '@playwright/test';
import {seedMobileUser,todayInTestZone} from './helpers/seed';
import {
  assertActionClickable,
  assertContained,
  assertDialogBodyScroll,
  assertDialogScrollContained,
  assertMacroLayout,
  assertMobileNavFit,
  assertPanelsFitViewport,
  assertDashboardCardsVisibility,
  captureBoundary,
  waitSettled,
} from './helpers/boundary-support';

let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

// Every layout-tier boundary (<640, 640-1023, >=1024), the 899/900 card breakpoint, and the narrowest/widest viewports,
// alternating light and dark themes so both themes are exercised across all tiers without 20x repetition.
const BOUNDARY_MATRIX:[width:number,theme:'light'|'dark'][]=[
  [320,'light'],
  [639,'dark'],
  [640,'light'],
  [899,'light'],
  [900,'dark'],
  [1023,'dark'],
  [1024,'light'],
  [1920,'dark'],
];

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
  session=await seedMobileUser(request,'boundary-user',[
    {name:'Greek yogurt, berries and rolled oats',calories:420,protein:28,carbs:52,fat:12,fiber:7,quantity:1,unit:'serving',time:'08:00'},
    {name:'Grilled chicken with brown rice and vegetables',calories:640,protein:46,carbs:68,fat:18,fiber:9,quantity:1,unit:'serving',time:'12:30'},
  ],{extraWeights,extraEntries});
});

for(const [width,theme] of BOUNDARY_MATRIX){
  test(`${theme} ${width}px boundary: main pages and sections presentation`,async({page,context})=>{
    test.setTimeout(120000);
    await context.addCookies(session.cookies);
    await page.setViewportSize({width,height:900});
    await page.addInitScript(t=>localStorage.setItem('nutrition-theme',t),theme);
    await page.goto('/');

    await expect(page.locator('.account-name')).toHaveText('boundary-user');
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
    const activeRing=page.locator('.today-nutrition-card .swipe-carousel-slide:not([inert]) .energy-ring');
    await expect(activeRing).not.toHaveClass(/energy-ring-intro/);
    await expect(activeRing.locator('.ring-value')).toHaveText('1,440');
    if(width===640||width===899){
      await assertMacroLayout(page);
    }
    await waitSettled(page);
    await assertContained(page);
    await assertPanelsFitViewport(page);
    await assertMobileNavFit(page);
    await captureBoundary(page,`${theme}-${width}-Dashboard`);

    for(const name of ['Food Log','Coach','Settings'] as const){
      await page.getByRole('button',{name,exact:true}).click();
      await expect(page.locator('[data-page-heading]')).toHaveText(name);

      if(name==='Food Log'){
        await expect(page.locator('[data-time-row="08:00"]')).toBeVisible();
        await expect(page.locator('.food-day-skeleton, [aria-busy="true"].food-day-summary')).toHaveCount(0);
      }
      if(name==='Coach'){
        await expect(page.locator('.target-figures')).toBeVisible();
        await expect(page.locator('.plan-rows')).toBeVisible();
      }
      if(name==='Settings'){
        await expect(page.locator('.settings-account-name')).toBeVisible();
      }

      await waitSettled(page);
      await assertContained(page);
      await assertPanelsFitViewport(page);
      await assertMobileNavFit(page);
      await captureBoundary(page,`${theme}-${width}-${name.replaceAll(' ','-')}`);
    }

    await page.getByRole('button',{name:'Dashboard',exact:true}).click();
    await expect(page.locator('[data-page-heading]')).toHaveText('Dashboard');
    await assertDashboardCardsVisibility(page);
    await assertMobileNavFit(page);
    for(const section of ['Weight','Energy','Body','Activity'] as const){
      await page.locator({Weight:'.weight-progress-card',Energy:'.energy-progress-card',Body:'.dashboard-section-body',Activity:'.activity-card'}[section]).scrollIntoViewIfNeeded();
      if(section==='Weight'){
        await expect(page.locator('.weight-progress-card .swipe-carousel-slide:not([inert]) .energy-stats')).toBeVisible();
      }
      if(section==='Energy'){
        await expect(page.locator('.energy-progress-card .swipe-carousel-slide:not([inert]) .energy-stats')).toBeVisible();
        await expect(page.locator('.energy-progress-card .swipe-carousel-slide:not([inert]) .energy-readout')).toBeVisible();
        await expect(page.locator('.energy-progress-card .skeleton[aria-busy="true"], .energy-progress-card [role="status"][aria-busy="true"]')).toHaveCount(0);
      }
      if(section==='Body'){
        await expect(page.getByRole('button',{name:'Add photo set',exact:true})).toBeVisible();
        await expect(page.locator('.body-hub-skeleton, .physique-photo-home[aria-busy="true"]')).toHaveCount(0);
      }
      await waitSettled(page);
      await assertContained(page);
      await assertPanelsFitViewport(page);
      await assertMobileNavFit(page);
      await captureBoundary(page,`${theme}-${width}-Dashboard-${section}`);
    }

    await page.getByRole('button',{name:'Coach',exact:true}).click();
    await expect(page.locator('[data-page-heading]')).toHaveText('Coach');
    await assertMobileNavFit(page);
    await page.getByRole('button',{name:'Edit plan',exact:true}).click();
    await expect(page.locator('.coach-plan-heading h2')).toBeVisible();
    await waitSettled(page);
    await assertContained(page);
    await assertPanelsFitViewport(page);
    await assertMobileNavFit(page);
    await captureBoundary(page,`${theme}-${width}-Coach-Plan`);

    await page.getByRole('button',{name:'Targets',exact:true}).click();
    await page.getByRole('button',{name:'History',exact:true}).click();
    const historyHeading=page.getByRole('heading',{name:'Goal history',exact:true});
    await expect(historyHeading).toBeVisible();
    const historyPanel=historyHeading.locator('xpath=ancestor::section[contains(@class,"panel")]');
    await expect(historyPanel.locator('.goal-history-list, .empty')).toBeVisible();
    await waitSettled(page);
    await assertContained(page);
    await assertPanelsFitViewport(page);
    await assertMobileNavFit(page);
    const historyBounds=(await historyPanel.boundingBox())!;
    for(const card of await historyPanel.locator('.goal-history-card').all()){
      const bounds=(await card.boundingBox())!;
      expect(bounds.x+bounds.width).toBeLessThanOrEqual(historyBounds.x+historyBounds.width+0.5);
      expect(await card.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
    }
    await captureBoundary(page,`${theme}-${width}-Coach-History`);
  });
}

test('narrow food selection, recent food review, manual editor and batch review',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:320,height:800});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();

  const launcher=page.getByRole('button',{name:'Add entry',exact:true});
  await launcher.click();
  const addSheet=page.getByRole('dialog',{name:'Add',exact:true});
  await expect(addSheet).toBeVisible();
  await assertContained(page);

  await addSheet.getByRole('button',{name:'Log food'}).click();
  const foodDialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await expect(foodDialog).toBeVisible();
  await assertContained(page);
  await assertDialogScrollContained(page);
  await captureBoundary(page,'320-food-selection-dialog');

  const recentFood=foodDialog.locator('button.recent-food-card').first();
  await expect(recentFood).toBeVisible();
  await recentFood.click();

  const recentReview=page.getByRole('dialog',{name:'Review food',exact:true});
  await expect(recentReview).toBeVisible();
  await assertContained(page);
  await assertDialogScrollContained(page);
  await captureBoundary(page,'320-recent-food-review-dialog');
  await recentReview.getByRole('button',{name:'Add to batch',exact:true}).click();

  const batchDialog=page.getByRole('dialog',{name:/^Batch \(/});
  await expect(batchDialog).toBeVisible();
  await assertContained(page);
  await assertDialogScrollContained(page);
  await captureBoundary(page,'320-batch-review-dialog');

  await batchDialog.getByRole('button',{name:'Add more food'}).click();
  await expect(foodDialog).toBeVisible();
  await foodDialog.getByRole('button',{name:'Manual entry',exact:true}).click();
  const reviewDialog=page.getByRole('dialog',{name:'Review food',exact:true});
  await expect(reviewDialog).toBeVisible();
  await expect(reviewDialog.getByLabel('Food name')).toBeVisible();
  await assertContained(page);
  await assertDialogScrollContained(page);
  await captureBoundary(page,'320-manual-entry-dialog');

  await page.keyboard.press('Escape');
  const alertConfirm=page.getByRole('alertdialog');
  if(await alertConfirm.isVisible()){
    await alertConfirm.getByRole('button',{name:'Discard changes'}).click();
  }
  await expect(foodDialog.getByRole('button',{name:'Manual entry',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  if(await page.getByRole('alertdialog').isVisible()){
    await page.getByRole('alertdialog').getByRole('button',{name:'Discard changes'}).click();
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

test('landscape short height 844x390 and 200% text size: dialog reachable and focus restoration',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:844,height:390});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();

  const launcher=page.getByRole('button',{name:'Add entry',exact:true});
  await launcher.click();
  const addSheet=page.getByRole('dialog',{name:'Add',exact:true});
  await expect(addSheet).toBeVisible();

  await addSheet.getByRole('button',{name:'Log weight'}).click();
  const weightDialog=page.getByRole('dialog',{name:'Log weight',exact:true});
  await expect(weightDialog).toBeVisible();
  await assertContained(page);
  await assertDialogBodyScroll(page,weightDialog);
  await assertActionClickable(weightDialog.getByRole('button',{name:'Update weigh-in',exact:true}));

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(launcher).toBeFocused();

  await launcher.click();
  await expect(addSheet).toBeVisible();
  await addSheet.getByRole('button',{name:'Log food'}).click();
  const foodModal=page.getByRole('dialog',{name:'Log food',exact:true});
  await expect(foodModal).toBeVisible();
  await foodModal.getByRole('button',{name:'Manual entry',exact:true}).click();

  const reviewModal=page.getByRole('dialog',{name:'Review food',exact:true});
  await expect(reviewModal).toBeVisible();
  await expect(reviewModal.getByLabel('Food name')).toBeVisible();
  await assertContained(page);
  await assertDialogBodyScroll(page,reviewModal);
  await assertActionClickable(reviewModal.getByRole('button',{name:'Add to batch',exact:true}));

  await page.keyboard.press('Escape');
  if(await page.getByRole('alertdialog').isVisible()){
    await page.getByRole('alertdialog').getByRole('button',{name:'Discard changes'}).click();
  }
  await expect(foodModal.getByRole('button',{name:'Manual entry',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  if(await page.getByRole('alertdialog').isVisible()){
    await page.getByRole('alertdialog').getByRole('button',{name:'Discard changes'}).click();
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(launcher).toBeFocused();

  await page.setViewportSize({width:640,height:800});
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  await assertContained(page);
  await assertMacroLayout(page);
  await assertDashboardCardsVisibility(page);

  await page.setViewportSize({width:360,height:800});
  await assertContained(page);
  await assertMobileNavFit(page);
  await assertContained(page);
  await assertDashboardCardsVisibility(page);
  await captureBoundary(page,'360-text200-Dashboard-cards');

  await launcher.click();
  await expect(addSheet).toBeVisible();
  await addSheet.getByRole('button',{name:'Log food'}).click();
  await expect(foodModal).toBeVisible();
  await foodModal.getByRole('button',{name:'Manual entry',exact:true}).click();
  await expect(reviewModal).toBeVisible();
  await expect(reviewModal.getByLabel('Food name')).toBeVisible();
  await assertContained(page);
  await assertDialogBodyScroll(page,reviewModal);
  await assertActionClickable(reviewModal.getByRole('button',{name:'Add to batch',exact:true}));

  await page.keyboard.press('Escape');
  if(await page.getByRole('alertdialog').isVisible()){
    await page.getByRole('alertdialog').getByRole('button',{name:'Discard changes'}).click();
  }
  await expect(foodModal.getByRole('button',{name:'Manual entry',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  if(await page.getByRole('alertdialog').isVisible()){
    await page.getByRole('alertdialog').getByRole('button',{name:'Discard changes'}).click();
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(launcher).toBeFocused();
});
