import {test} from '@playwright/test';
import {signIn} from './signIn';

for(let n=0;n<60;n++)test(`reload ${n}`,async({page})=>{
  test.setTimeout(40000);
  const t0=Date.now(),at=()=>Date.now()-t0;
  const log:string[]=[];
  const open=new Map<object,string>();
  page.on('request',r=>{open.set(r,r.method()+' '+new URL(r.url()).pathname);if(r.isNavigationRequest())log.push(`${at()} navigation request ${r.url()}`);});
  page.on('requestfinished',r=>open.delete(r));page.on('requestfailed',r=>open.delete(r));
  page.on('framenavigated',f=>{if(f===page.mainFrame())log.push(`${at()} navigated`);});
  await signIn(page);
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller)await new Promise<void>(resolve=>{navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true});if(navigator.serviceWorker.controller)resolve();});
    const w=window as unknown as {swlog:string[]};w.swlog=[];
    const say=(text:string)=>w.swlog.push(Math.round(performance.now())+' '+text);
    navigator.serviceWorker.addEventListener('controllerchange',()=>say('controllerchange '+navigator.serviceWorker.controller?.state));
    for(const type of ['pointerdown','mousedown','mouseup','click'])window.addEventListener(type,event=>say(type+' on '+(event.target as HTMLElement).tagName+' '+(event.target as HTMLElement).textContent?.slice(0,20)),{capture:true});
    const post=ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage=function(this:ServiceWorker,...args:unknown[]){say('postMessage '+JSON.stringify(args[0])+' to '+this.state);return (post as (...all:unknown[])=>void).apply(this,args);};
    window.addEventListener('pagehide',()=>say('pagehide'));
    const registration=await navigator.serviceWorker.register(`/sw.js?update-test=${Date.now()}`,{scope:'/',type:'module'});
    registration.addEventListener('updatefound',()=>say('updatefound'));
    for(const worker of [registration.installing,registration.waiting])worker?.addEventListener('statechange',()=>say('new worker '+worker.state));
  });
  const reload=page.getByRole('button',{name:'Reload app',exact:true});
  await reload.waitFor({state:'visible',timeout:15000});
  log.push(`${at()} button visible; open requests: ${[...open.values()].join(', ')||'none'}`);
  await page.waitForTimeout(3000);
  const navigated=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:9000}).then(()=>true,()=>false);
  await reload.click({timeout:8000}).then(()=>log.push(`${at()} clicked`),e=>log.push(`${at()} click failed ${String(e).slice(0,300)}`));
  if(await navigated){console.log(`RELOAD ${n} ok after ${at()}`);return;}
  const state:unknown=await Promise.race([page.evaluate(async()=>{
    const r=await navigator.serviceWorker.getRegistration();const s=(w:ServiceWorker|null|undefined)=>w?`${w.state} ${w.scriptURL.split('/').pop()}`:'none';
    return {active:s(r?.active),waiting:s(r?.waiting),installing:s(r?.installing),controller:s(navigator.serviceWorker.controller),log:(window as unknown as {swlog:string[]}).swlog,notice:document.querySelector('.pwa-update-notice')?.textContent,now:Math.round(performance.now()),text:document.body.innerText.slice(0,80)};
  }),new Promise(resolve=>setTimeout(()=>resolve('page does not answer'),4000))]);
  const later=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:15000}).then(()=>at(),()=>0);
  console.log(`RELOAD ${n} STUCK ${JSON.stringify(state)}\n  open: ${[...open.values()].join(', ')||'none'}\n  ${log.join('\n  ')}\n  navigated later: ${await later}`);
  throw new Error('stuck');
});
