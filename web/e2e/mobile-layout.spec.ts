import {expect,test,type Locator} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';

const width=360;
const fits=async(target:Locator)=>expect(await target.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);

test('the narrowest supported phone keeps menus, card bars and the plan editor inside the screen',async({page,context,request})=>{
  const session=await seedMobileUser(request,'mobile-layout-user',[{name:'Greek yogurt, berries and rolled oats',calories:420,protein:28,carbs:52,fat:12,fiber:7,time:'08:00'}]);
  await context.addCookies(session.cookies);
  await page.setViewportSize({width,height:800});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();

  // Log food: four labelled methods share one row without clipping.
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log food'}).click();
  const foodDialog=page.getByRole('dialog',{name:'Log food',exact:true});
  const methods=foodDialog.locator('.food-selection .segmented-control');
  await expect(methods.getByRole('button')).toHaveCount(4);
  await fits(methods);
  for(const button of await methods.getByRole('button').all()){
    const box=(await button.boundingBox())!;
    expect(box.width).toBeGreaterThan(50);
    expect(box.height).toBeGreaterThanOrEqual(43.99);
  }
  await foodDialog.getByRole('button',{name:'Close dialog'}).click();

  // Weight and Body: the weight card's view bar and the photo action.
  await page.goto('/weight');
  const weightBar=page.locator('.weight-progress-card .swipe-carousel-bar');
  await weightBar.scrollIntoViewIfNeeded();
  await fits(weightBar);
  await page.goto('/body');
  const physique=page.locator('.physique-photo-home');
  // An account with no photos: the action moves into the empty card once the answer is in.
  await expect(physique.getByText('No photos yet',{exact:true})).toBeVisible();
  const addPhoto=physique.getByRole('button',{name:'Add photo set',exact:true});
  await addPhoto.scrollIntoViewIfNeeded();
  const photoBox=(await addPhoto.boundingBox())!,photoHeading=(await physique.getByRole('heading',{name:'Photos',exact:true}).boundingBox())!;
  expect(photoBox.y).toBeGreaterThanOrEqual(photoHeading.y);
  expect(photoBox.height).toBeGreaterThanOrEqual(43.99);
  expect(photoBox.width).toBeGreaterThanOrEqual(43.99);

  // Coach: the plan editor's heading, live estimate and macro presets.
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Coach'}).click();
  await page.getByRole('button',{name:'Edit plan'}).click();
  const heading=(await page.locator('.coach-plan-heading h2').boundingBox())!;
  const targets=(await page.locator('.coach-plan-heading').getByRole('button',{name:'Back to Targets'}).boundingBox())!;
  expect(Math.abs((heading.y+heading.height/2)-(targets.y+targets.height/2))).toBeLessThan(8);
  expect(targets.width).toBeLessThan(width*.5);

  // The step row slides, and fades only on a side that holds more steps.
  const steps=page.locator('.coach-step-jumps');
  await expect(steps).not.toHaveAttribute('data-more-before');
  await expect(steps).toHaveAttribute('data-more-after');
  await steps.evaluate(row=>row.scrollTo({left:row.scrollWidth,behavior:'instant'}));
  await expect(steps).toHaveAttribute('data-more-before');
  await expect(steps).not.toHaveAttribute('data-more-after');

  // Progress is informational; the forward action moves through the plan.
  await expect(page.locator('.coach-step-progress').getByRole('button')).toHaveCount(0);
  await page.getByRole('button',{name:/^Next: Activity/}).click();
  await page.getByRole('button',{name:/^Next: Goal/}).click();
  await page.locator('label[for="coach-goal-lose"]').click();
  await page.getByRole('button',{name:/^Next: Details/}).click();
  await page.locator('#goal-phase-mode-btn').click();
  await page.getByRole('option',{name:'Duration',exact:true}).click();
  await page.getByRole('button',{name:/^Next: Pace/}).click();
  const tag=page.locator('.goal-pace-setup .live-calorie-tag'),value=page.locator('.goal-pace-setup .live-calorie-value');
  await expect(tag).toBeVisible();
  await expect(value).toBeVisible();
  const tagBox=(await tag.boundingBox())!,valueBox=(await value.boundingBox())!;
  expect(valueBox.y).toBeGreaterThanOrEqual(tagBox.y+tagBox.height-2);

  await page.getByRole('button',{name:/^Next: Macros/}).click();
  const presets=page.locator('.macro-presets');
  await expect(presets).toBeVisible();
  await fits(presets);
  await presets.getByRole('button',{name:'Keto',exact:true}).click();
  await fits(page.locator('.coach-step-stage'));
});
