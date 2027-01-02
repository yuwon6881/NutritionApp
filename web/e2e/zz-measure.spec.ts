import {expect,test} from '@playwright/test';
import {signIn} from './signIn';

for(let n=0;n<12;n++)test(`repeat ${n}: Reload app navigates after a service-worker update`,async({page})=>{
  test.setTimeout(25000);
  await signIn(page);
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller){
      await new Promise(resolve=>{
        navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true});
        if(navigator.serviceWorker.controller)resolve();
      });
    }
    await navigator.serviceWorker.register(`/sw.js?update-test=${Date.now()}`,{scope:'/',type:'module'});
  });
  const reload=page.getByRole('button',{name:'Reload app',exact:true});
  await expect(reload).toBeVisible({timeout:30000});
  await expect(reload).toBeEnabled();
  await Promise.all([page.waitForEvent('framenavigated',frame=>frame===page.mainFrame()),reload.click()]);
  await expect(reload).toBeHidden();
  await page.waitForLoadState('networkidle');
  await page.evaluate(async()=>{
    const registrations=await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map(r=>r.unregister()));
  });
});

