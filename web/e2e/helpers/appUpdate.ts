import {expect,type Page} from '@playwright/test';

/** Puts a second version of the service worker beside the running one, as a release does, and leaves it waiting. */
export async function offerAppUpdate(page:Page){
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller){
      await new Promise<void>(resolve=>{
        navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true});
        if(navigator.serviceWorker.controller)resolve();
      });
    }
    await navigator.serviceWorker.register(`/sw.js?update-test=${Date.now()}`,{scope:'/',type:'module'});
  });
  const update=page.locator('.topbar').getByRole('button',{name:'Update app',exact:true});
  await expect(update).toBeVisible({timeout:30000});
  return update;
}

/** Leaves no test worker behind to serve the next page. */
export async function forgetWorkers(page:Page){
  await page.evaluate(async()=>{
    const registrations=await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map(registration=>registration.unregister()));
  });
}
