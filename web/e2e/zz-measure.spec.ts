import {test} from '@playwright/test';
import {signIn} from './signIn';

for(let n=0;n<36;n++)test(`reload ${n}`,async({page,context})=>{
  test.setTimeout(40000);
  const t0=Date.now(),at=()=>Date.now()-t0;
  const log:string[]=[];
  const open=new Map<object,string>();
  page.on('request',r=>{open.set(r,r.method()+' '+new URL(r.url()).pathname);});
  const end=(r:object)=>open.delete(r);
  page.on('requestfinished',end);page.on('requestfailed',end);
  page.on('framenavigated',f=>{if(f===page.mainFrame())log.push(`${at()} navigated`);});
  page.on('request',r=>{if(r.isNavigationRequest())log.push(`${at()} navigation request ${r.url()}`);});
  await signIn(page);
  const cdp=await context.newCDPSession(page);
  cdp.on('ServiceWorker.workerVersionUpdated',e=>{for(const v of e.versions)log.push(`${at()} v${v.versionId} ${v.status}/${v.runningStatus} ${v.scriptURL.split('/').pop()} clients ${v.controlledClients?.length??0}`);});
  cdp.on('ServiceWorker.workerErrorReported',e=>log.push(`${at()} worker error ${JSON.stringify(e.errorMessage).slice(0,300)}`));
  await cdp.send('ServiceWorker.enable');
  await page.evaluate(async()=>{
    const w=window as unknown as {swlog:string[]};w.swlog=[];
    navigator.serviceWorker.addEventListener('controllerchange',()=>{const line='controllerchange '+Math.round(performance.now())+' '+navigator.serviceWorker.controller?.scriptURL+' '+navigator.serviceWorker.controller?.state;w.swlog.push(line);console.log(line);});
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller)await new Promise<void>(resolve=>{navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true});if(navigator.serviceWorker.controller)resolve();});
    await navigator.serviceWorker.register(`/sw.js?update-test=${Date.now()}`,{scope:'/',type:'module'});
  });
  page.on('console',m=>log.push(`${at()} console ${m.text().slice(0,200)}`));
  const reload=page.getByRole('button',{name:'Reload app',exact:true});
  await reload.waitFor({state:'visible',timeout:15000});
  log.push(`${at()} button visible; open requests: ${[...open.values()].join(', ')||'none'}`);
  const navigated=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:9000}).then(()=>true,()=>false);
  await reload.click({timeout:8000}).then(()=>log.push(`${at()} clicked`),e=>log.push(`${at()} click failed ${String(e).slice(0,300)}`));
  if(await navigated){console.log(`RELOAD ${n} ok after ${at()}`);return;}
  const state=await Promise.race([page.evaluate(async()=>{
    const r=await navigator.serviceWorker.getRegistration();const s=(w:ServiceWorker|null|undefined)=>w?`${w.state} ${w.scriptURL.split('/').pop()}`:'none';
    return {active:s(r?.active),waiting:s(r?.waiting),installing:s(r?.installing),controller:s(navigator.serviceWorker.controller),log:(window as unknown as {swlog:string[]}).swlog,notice:document.querySelector('.pwa-update-notice')?.textContent,disabled:(document.querySelector('.pwa-update-notice button') as HTMLButtonElement|null)?.disabled,now:Math.round(performance.now()),ready:document.readyState,text:document.body.innerText.slice(0,120)};
  }),new Promise(resolve=>setTimeout(()=>resolve('page does not answer'),4000))]);
  console.log(`RELOAD ${n} STUCK ${JSON.stringify(state)}\n  open: ${[...open.values()].join(', ')||'none'}\n  ${log.join('\n  ')}`);
  throw new Error('stuck');
});
