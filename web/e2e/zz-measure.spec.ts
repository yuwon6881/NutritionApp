import {test} from '@playwright/test';
test('measure styles',async({browser})=>{
  test.setTimeout(240000);
  const page0=await browser.newPage({viewport:{width:412,height:915}});
  await page0.goto('/');await page0.waitForLoadState('networkidle');await page0.close();
  const only=/\.(body-|physique|photo-|coach-|plan-|settings-|goal-|barcode|scan-|check-in)/;
  const run=async(trim:boolean)=>{
    const context=await browser.newContext({viewport:{width:412,height:915},isMobile:true,hasTouch:true,deviceScaleFactor:2.6,serviceWorkers:'block'});
    const page=await context.newPage();
    let bytes=0,kept=0;
    await page.route(/\/assets\/index-[^/]+\.css$/,async route=>{
      const answer=await route.fetch();const css=await answer.text();bytes=css.length;
      const body=trim?css.replace(/([^{}]+)\{([^{}]*)\}/g,(rule,selector:string)=>selector.startsWith('@')||!selector.split(',').every(item=>only.test(item))?rule:''):css;
      kept=body.length;
      await route.fulfill({response:answer,body});
    });
    const cdp=await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    await browser.startTracing(page,{categories:['blink','blink.user_timing','devtools.timeline','disabled-by-default-devtools.timeline','loading']});
    await page.goto('/');
    await page.locator('.glance > .panel').first().waitFor();
    await page.waitForTimeout(1500);
    const trace=JSON.parse((await browser.stopTracing()).toString()) as {traceEvents:{name:string;dur?:number;args?:{data?:{styleSheetUrl?:string}}}[]};
    const sum=(name:string)=>trace.traceEvents.filter(event=>event.name===name).reduce((total,event)=>total+(event.dur??0),0)/1000;
    const fcp=await page.evaluate(()=>performance.getEntriesByName('first-contentful-paint')[0]?.startTime??0);
    await context.close();
    return {bytes,kept,parse:sum('ParseAuthorStyleSheet'),recalc:sum('UpdateLayoutTree'),layout:sum('Layout'),script:sum('EvaluateScript')+sum('v8.compile'),fcp};
  };
  const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(1);
  const all={full:[] as Awaited<ReturnType<typeof run>>[],trim:[] as Awaited<ReturnType<typeof run>>[]};
  for(let index=0;index<7;index++){all.full.push(await run(false));all.trim.push(await run(true));}
  for(const kind of ['full','trim'] as const)
    console.log('MEASURE',kind,JSON.stringify(Object.fromEntries((['bytes','kept','parse','recalc','layout','script','fcp'] as const).map(key=>[key,median(all[kind].map(item=>item[key]))]))));
});
