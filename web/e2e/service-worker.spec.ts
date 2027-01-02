import {expect,test} from '@playwright/test';
import {forgetWorkers,offerAppUpdate} from './helpers/appUpdate';
import {waitSettled} from './helpers/boundary-support';
import {seedMobileUser} from './helpers/seed';
import {signIn} from './signIn';

test('Update reloads into the new version, and the page does not move when it is offered',async({page})=>{
  // The browser may keep the old version alive for half a minute after the press.
  test.setTimeout(120000);
  await signIn(page);
  await waitSettled(page);
  const headingTop=()=>page.evaluate(()=>Math.round(document.querySelector('[data-page-heading]')!.getBoundingClientRect().top+window.scrollY));
  const before=await headingTop();
  const update=await offerAppUpdate(page);
  await waitSettled(page);
  expect(await headingTop()).toBe(before);
  await Promise.all([page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame(),timeout:60000}),update.click()]);
  // The page is back under the new version. The app then registers its usual address, which this test offers as an update again.
  await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL)).toContain('update-test=');
  await page.waitForLoadState('networkidle');
  await forgetWorkers(page);
});

test('Update never reloads over a plan that is being edited',async({page,request,context})=>{
  const session=await seedMobileUser(request,'app-update-user',[]);
  await context.addCookies(session.cookies);
  await page.goto('/coach');
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  const height=page.getByLabel('Height (cm)',{exact:true});
  await height.fill('165');
  const update=await offerAppUpdate(page);
  await page.evaluate(()=>{document.documentElement.dataset.samePage='yes';});
  await update.click();
  await expect(page.locator('.undo-toast')).toHaveText('Finish or close what you’re editing, then update.');
  await expect(height).toHaveValue('165');
  await expect(update).toBeEnabled();
  expect(await page.evaluate(()=>document.documentElement.dataset.samePage)).toBe('yes');
  await forgetWorkers(page);
});

test('navigation reload after a worker update settles preload without console warnings',async({page,context})=>{
  const preloadWarnings:string[]=[];
  page.on('console',message=>{
    if(message.text().includes("The service worker navigation preload request was cancelled"))
      preloadWarnings.push(message.text());
  });
  const workerWarnings:string[]=[];
  context.on('console',message=>{
    if(/Event handler of .* event must be added on the initial evaluation|beforeinstallpromptevent\.preventDefault/.test(message.text()))workerWarnings.push(message.text());
  });

  await page.goto('/');
  await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    await registration.update();
  });
  await page.reload();
  await page.waitForLoadState('networkidle');

  const preloadEnabled=await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    return registration.navigationPreload ? (await registration.navigationPreload.getState()).enabled : false;
  });
  expect(preloadEnabled).toBe(false);
  expect(preloadWarnings).toEqual([]);
  expect(workerWarnings).toEqual([]);
  await forgetWorkers(page);
});
