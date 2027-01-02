import {test,expect} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';

// The in-page barcode camera is a dialog nested in Log food. Closing it must not leave a
// history entry that a later Back guard (the photo chooser) mistakes for leaving Log food.
let session:Awaited<ReturnType<typeof seedMobileUser>>;
test.use({launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']},permissions:['camera']});
test.beforeAll(async({request})=>{session=await seedMobileUser(request,'barcode-label-user',[{name:'Overnight oats',time:'08:00',calories:410}]);});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

test('a label photo after an unknown barcode keeps Log food open',async({page})=>{
  await page.route('**/api/foods/barcode/**',route=>route.fulfill({status:404,json:{title:'Not found'}}));
  await page.route('**/api/scans',route=>{const input=route.request().postDataJSON();return route.fulfill({json:{id:input.id,status:'complete',resultJson:JSON.stringify({foods:[{name:'Label yoghurt',quantity:100,unit:'g',calories:120,protein:6,carbs:15,fat:4,fiber:null,notes:'Per 100 g'}],questions:[],explanation:'Review.'})}});});
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('button',{name:'Scan barcode',exact:true}).click();
  const logFood=page.getByRole('dialog',{name:'Log food',exact:true});
  await logFood.getByRole('button',{name:'Scan barcode with camera'}).click();
  const camera=page.getByRole('dialog',{name:'Scan barcode',exact:true});
  await expect(camera).toBeVisible();
  // Wait for the sheet to stop moving before measuring what is in it.
  await camera.locator('.modal-surface').evaluate(surface=>Promise.all(surface.getAnimations().map(animation=>animation.finished)).then(()=>undefined));
  // One clear window, wide like a barcode and whole inside the camera picture, with nothing drawn in it.
  const frame=(await camera.locator('.barcode-frame').boundingBox())!;
  const picture=(await camera.locator('.barcode-viewport').boundingBox())!;
  expect(frame.width/frame.height).toBeGreaterThan(2);
  expect(frame.x).toBeGreaterThan(picture.x);
  expect(frame.x+frame.width).toBeLessThan(picture.x+picture.width);
  expect(frame.y).toBeGreaterThan(picture.y);
  expect(frame.y+frame.height).toBeLessThan(picture.y+picture.height);
  await expect(camera.locator('.barcode-frame>*')).toHaveCount(0);
  await camera.getByRole('button',{name:'Stop barcode camera'}).click();
  await expect(camera).toHaveCount(0);

  const digits=logFood.getByLabel('Barcode digits',{exact:true});
  await digits.fill('5012345678900');
  // The unknown barcode goes straight to the label step and tries to open the camera itself.
  const automatic=page.waitForEvent('filechooser',{timeout:4000}).catch(()=>null);
  await digits.press('Enter');
  await expect(logFood.getByRole('button',{name:'Back to barcode'})).toBeVisible();
  await expect(logFood.getByRole('button',{name:'Scan nutrition label',exact:true})).toHaveCount(0);

  // A browser may withhold the automatic camera without a fresh tap; Take photo is the fallback.
  let chooser=await automatic;
  if(!chooser){
    const manual=page.waitForEvent('filechooser');
    await logFood.getByRole('button',{name:'Take photo',exact:true}).click();
    chooser=await manual;
  }
  await chooser.setFiles('public/icon-512.png');
  // Returning from the camera app focuses the window, which releases the Back guard.
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(logFood.locator('.ai-photo-preview img')).toBeVisible();
  await page.waitForTimeout(600);
  await expect(logFood).toBeVisible();

  // Remove stands in the photo's trailing corner; every photo control keeps a full touch target.
  const photo=(await logFood.locator('.ai-photo-preview').boundingBox())!;
  const remove=(await logFood.getByRole('button',{name:'Remove photo'}).boundingBox())!;
  expect(photo.x+photo.width-(remove.x+remove.width)).toBeLessThan(8);
  expect(remove.y-photo.y).toBeLessThan(8);
  for(const name of ['Remove photo','Retake','Replace','Add details'])expect((await logFood.getByRole('button',{name,exact:true}).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Back steps out of the label to its barcode, then leaves Log food: the camera dialog left no entry behind.
  await page.goBack();
  await expect(digits).toHaveValue('5012345678900');
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Back from a label reading keeps the barcode it was read for',async({page})=>{
  await page.route('**/api/foods/barcode/**',route=>route.fulfill({status:404,json:{title:'Not found'}}));
  await page.route('**/api/scans',route=>{const input=route.request().postDataJSON();return route.fulfill({json:{id:input.id,status:'complete',resultJson:JSON.stringify({foods:[{name:'Label yoghurt',quantity:100,unit:'g',calories:120,protein:6,carbs:15,fat:4,fiber:null,notes:'Per 100 g'}],questions:[],explanation:'Review.'})}});});
  await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('button',{name:'Scan barcode',exact:true}).click();
  const logFood=page.getByRole('dialog',{name:'Log food',exact:true});
  await logFood.getByLabel('Barcode digits',{exact:true}).fill('5012345678917');
  await logFood.getByLabel('Barcode digits',{exact:true}).press('Enter');
  await expect(logFood.getByText('Barcode 5012345678917',{exact:true})).toBeVisible();
  await logFood.locator('input[type="file"]').setInputFiles('public/icon-512.png');
  await logFood.getByRole('button',{name:'Analyze label',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Save custom food',exact:true});
  await expect(review.getByLabel('Food name',{exact:true})).toHaveValue('Label yoghurt');
  await page.goBack();
  await expect(logFood.getByText('Barcode 5012345678917',{exact:true})).toBeVisible();
  await logFood.getByRole('button',{name:'Review saved analysis',exact:true}).click();
  await expect(review.getByLabel('Food name',{exact:true})).toHaveValue('Label yoghurt');
  await expect(review.getByLabel('Barcode (optional)',{exact:true})).toHaveValue('5012345678917');
});
