import {test,expect,type Locator} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {seedMobileUser,testOrigin,todayInTestZone} from './helpers/seed';
import {showView} from './helpers/carousel';

test.use({serviceWorkers:'block'});

const headers={Origin:testOrigin,'X-Nutrition-Request':'1'};

const activeSlide=(card:Locator)=>card.locator('.swipe-carousel-slide:not([inert])');
const daysAgo=(offset:number)=>{
  const date=new Date(`${todayInTestZone()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate()-offset);
  return date.toISOString().slice(0,10);
};

const buildChartSeed=()=>{
  const extraWeights=[];
  const extraEntries=[];
  // Older weigh-ins push the month past the ten rows the server lists.
  for(let offset=7;offset<=17;offset++){
    const date=daysAgo(offset);
    const filtered=offset===10||offset===14;
    extraWeights.push({date,kg:filtered?77:80+offset*.05,context:filtered?'dehydration':null});
    // Food on every past day keeps the missed-day prompt from covering the page.
    extraEntries.push({date,name:'Porridge',calories:350,protein:12,carbs:55,fat:8,fiber:6,quantity:1,unit:'serving',time:'07:00'});
  }
  return {extraWeights,extraEntries};
};

// The chosen card view is saved to the account, so each test gets a fresh one.
test.beforeEach(async({page,context,request})=>{
  const session=await seedMobileUser(request,'dashboard-chart-views',[{name:'Overnight oats',time:'08:00',calories:410}],buildChartSeed());
  await context.addCookies(session.cookies);
  await page.goto('/weight');
  // The chart cards load lazily after the page's first paint.
  await expect(page.locator('.weight-progress-card')).toBeVisible();
});

test('saved weigh-ins beyond the listed rows do not leave the sync notice or a pending trend',async({page})=>{
  const card=page.locator('.weight-progress-card');
  await expect(activeSlide(card).locator('.energy-stats').getByText('Trend weight',{exact:true})).toBeVisible();
  await expect(page.getByText('Recent edits will update after sync.')).toHaveCount(0);
  await expect(page.getByText('Trend pending')).toHaveCount(0);
});

test('the weight card swipes between trend, scale, and both views with their own figures and chart',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const card=page.locator('.weight-progress-card');
  const stats=(view:number)=>card.locator('.swipe-carousel-slide').nth(view).locator('.energy-stats dt');
  await expect(card.locator('.swipe-carousel-title')).toHaveText('Trend weight');
  await expect(stats(0)).toHaveText(['Trend weight','Change']);
  await expect(card.getByRole('img',{name:/^Trend weight chart across \d+ weigh-ins\.$/})).toBeVisible();

  await showView(card,1);
  await expect(card.locator('.swipe-carousel-title')).toHaveText('Scale weight');
  await expect(stats(1)).toHaveText(['Average weight','Lowest','Highest']);
  await expect(card.getByRole('img',{name:/^Scale weight chart across \d+ weigh-ins\.$/})).toBeVisible();

  await showView(card,2);
  await expect(card.locator('.swipe-carousel-title')).toHaveText('Trend and scale');
  await expect(stats(2)).toHaveText(['Trend weight','Change','Scale average']);
  await expect(card.getByRole('img',{name:/^Scale and trend weight chart across \d+ weigh-ins\.$/})).toBeVisible();
});

test('the named tabs open any weight view directly',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  const card=page.locator('.weight-progress-card');
  const title=card.locator('.swipe-carousel-title');
  await card.getByRole('button',{name:'Scale weight'}).click();
  await expect(title).toHaveText('Scale weight');
  await expect(card.getByRole('group',{name:'Scale weight, 2 of 3'})).not.toHaveAttribute('inert');
  await card.getByRole('button',{name:'Trend and scale'}).click();
  await expect(title).toHaveText('Trend and scale');
  await card.getByRole('button',{name:'Trend weight'}).click();
  await expect(title).toHaveText('Trend weight');
  await expect(card.getByRole('group',{name:'Trend weight, 1 of 3'})).not.toHaveAttribute('inert');
  await card.getByRole('button',{name:'Trend and scale'}).click();
  await expect(title).toHaveText('Trend and scale');
});

test('on a phone the tabs are visible and tappable, with no swipe hint text',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const card=page.locator('.weight-progress-card');
  await expect(card.getByText(/swipe for more/i)).toHaveCount(0);
  const next=card.getByRole('button',{name:'Scale weight'});
  await expect(next).toBeVisible();
  const box=await next.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(43);
  expect(box!.height).toBeGreaterThanOrEqual(43);
  await next.click();
  await expect(card.locator('.swipe-carousel-title')).toHaveText('Scale weight');
});

test('energy charts switch between intake and balance, with a readout for the selected day',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/energy');
  const card=page.locator('.energy-progress-card');
  await expect(card).toBeVisible();
  // Inactive slides stay in the document but are inert, so look only inside the view that is showing.
  const slide=activeSlide(card);
  const intake=slide.getByRole('img',{name:/Energy intake bars/});
  const balance=slide.getByRole('img',{name:/^Surplus or deficit by/});
  await expect(intake).toBeVisible();
  await expect(balance).toHaveCount(0);
  const readout=slide.locator('.energy-readout');
  for(const label of ['Intake','Maintenance','Balance'])await expect(readout.getByText(label,{exact:true})).toBeVisible();
  await card.getByRole('button',{name:'Balance'}).click();
  await expect(card.locator('.swipe-carousel-title')).toHaveText('Balance');
  await expect(balance).toBeVisible();
  await expect(intake).toHaveCount(0);
});

test('the weight chart fits a month or a week without scrolling on a desktop window',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  const card=page.locator('.weight-progress-card');
  const scroller=activeSlide(card).locator('.bar-chart-scroller');
  const widths=()=>scroller.evaluate(element=>({content:element.scrollWidth,view:element.clientWidth}));
  // The whole period shows at once whenever every day keeps a readable width.
  await expect.poll(async()=>{const {content,view}=await widths();return Math.abs(content-view)<=1;}).toBe(true);
  await expect(card.getByRole('button',{name:'Show earlier days'})).toHaveCount(0);
  await page.getByLabel('Weight history period',{exact:true}).selectOption('week');
  await expect.poll(async()=>{const {content,view}=await widths();return Math.abs(content-view)<=1;}).toBe(true);
  await expect(card.getByRole('button',{name:'Show earlier days'})).toHaveCount(0);
});

test('the weight chart scrolls sideways on a phone when a year does not fit',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Weight history period',{exact:true}).selectOption('year');
  const scroller=activeSlide(page.locator('.weight-progress-card')).locator('.bar-chart-scroller');
  await expect.poll(()=>scroller.evaluate(element=>element.scrollWidth-element.clientWidth)).toBeGreaterThan(1);
});

test('a date between weigh-ins is readable on hover and on the keyboard',async({page,context,request})=>{
  // Isolated user so deleting a weigh-in never affects sibling read-only tests.
  const isolated=await seedMobileUser(request,'dashboard-chart-gap',[{name:'Overnight oats',time:'08:00',calories:410}],buildChartSeed());
  await context.clearCookies();
  await context.addCookies(isolated.cookies);
  await page.goto('/weight');
  await expect(page.locator('.weight-progress-card')).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});
  const date=daysAgo(1);
  const state=await (await page.request.get('/api/state')).json();
  const weight=state.weights.find((row:{date:string;deleted:boolean})=>row.date===date&&!row.deleted);
  expect(weight).toBeTruthy();
  const result=await page.request.post('/api/sync',{headers,data:{kind:'weight',id:randomUUID(),recordId:weight.id,expectedRevision:weight.revision,data:{date},delete:true}});
  expect(result.ok(),await result.text()).toBeTruthy();
  await page.reload();

  const card=page.locator('.weight-progress-card');
  await card.getByLabel('Weight history period',{exact:true}).selectOption('all');
  const slide=activeSlide(card);
  const chart=slide.getByRole('group',{name:/Weight chart\. Touch the chart/});
  const plot=chart.locator('.bar-chart-plot');
  const readoutDate=slide.locator('.chart-readout time');
  const noWeighIn=slide.getByText('No weigh-in',{exact:true});
  const plotTop=()=>plot.evaluate(element=>element.getBoundingClientRect().top-element.closest('.weight-chart-panel')!.getBoundingClientRect().top);
  for(const width of [320,768,1440]){
    await page.setViewportSize({width,height:900});
    for(const view of [0,1,2]){
      await showView(card,view);
      await chart.press('End');
      await expect(readoutDate).toHaveAttribute('datetime',todayInTestZone());
      const startTop=await plotTop();
      await chart.press('ArrowLeft');
      await expect(noWeighIn).toBeVisible();
      await expect(readoutDate).toHaveAttribute('datetime',date);
      expect(await plotTop()).toBeCloseTo(startTop,1);
    }
  }
  const gapX=Number(await plot.locator('.chart-crosshair').getAttribute('x1'));
  await chart.press('ArrowRight');
  await expect(noWeighIn).toHaveCount(0);
  const startTop=await plotTop();
  await plot.hover({position:{x:gapX,y:60}});
  await expect(readoutDate).toHaveAttribute('datetime',date);
  expect(await plotTop()).toBeCloseTo(startTop,1);
});

test('the Weight chart bridges filtered scale readings and reads the trend on both dates',async({page})=>{
  const card=page.locator('.weight-progress-card');
  await card.getByLabel('Weight history period',{exact:true}).selectOption('all');
  await showView(card,2);
  const slide=activeSlide(card);
  const chart=slide.getByRole('group',{name:/^Weight chart\./});
  await expect(chart.locator('.trend-line')).toHaveCount(1);
  await expect(chart.locator('.trend-area')).toHaveCount(1);
  for(const offset of [10,14]){
    await chart.press('End');
    for(let day=0;day<offset;day++)await chart.press('ArrowLeft');
    const readout=slide.locator('.chart-readout');
    await expect(readout.locator('time')).toHaveAttribute('datetime',daysAgo(offset));
    await expect(readout.locator('dd')).toHaveText(['77 kg',/^≈ 80(?:\.\d)? kg$/, /^−3(?:\.\d)? kg$/]);
    await expect(readout.locator('.energy-readout-status')).toContainText('Dehydration · not in trend');
    await expect(chart.locator('.trend-dot.is-selected')).toBeVisible();
  }
});

test('a newest weigh-in outside the trend holds the trend, says why, and moves nothing',async({page,context})=>{
  const state=await (await context.request.get('/api/state')).json();
  const newest=state.weights.find((weight:{date:string})=>weight.date===todayInTestZone());
  const saved=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'weight',recordId:newest.id,expectedRevision:newest.revision,
    delete:false,data:{date:newest.date,kg:82.5,context:'poor_sleep'}}});
  expect(saved.ok(),await saved.text()).toBeTruthy();
  await page.reload();
  const card=page.locator('.weight-progress-card');
  await expect(card).toBeVisible();
  const slide=activeSlide(card);
  const chart=slide.getByRole('group',{name:/^Weight chart\./});
  const readout=slide.locator('.chart-readout');
  for(const [width,theme] of [[320,'light'],[390,'dark'],[1440,'dark']] as const){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    for(const view of [0,1,2]){
      await showView(card,view);
      await chart.press('End');
      await expect(readout.locator('time')).toHaveAttribute('datetime',todayInTestZone());
      // The figures keep the trend the other weigh-ins give; the reading itself stays in Scale.
      if(view!==1)await expect(slide.locator('.energy-stats > div').filter({hasText:'Trend weight'}).locator('dd')).toHaveText(/^80\.\d kg$/);
      if(view===2)await expect(readout.locator('dd')).toHaveText(['82.5 kg',/^80\.\d kg$/,/^\+1\.\d kg$/]);
      else await expect(readout.locator('.chart-readout-detail')).toHaveText('Poor sleep · not in trend');
      await expect(chart.locator('.trend-held-line')).toHaveCount(view===1?0:1);
      await expect(chart.locator('.scale-dot.is-outside.is-selected')).toHaveCount(view===0?0:1);
      const height=(await readout.boundingBox())!.height;
      await chart.press('ArrowLeft');
      await expect(readout.locator('time')).toHaveAttribute('datetime',daysAgo(1));
      expect((await readout.boundingBox())!.height).toBeCloseTo(height,1);
    }
    // In the list the reason shares the change's line: the row is no taller, and all in it stands where the row below has it.
    const rows=page.locator('.weight-history-card .weigh-in-list .weigh-in-row');
    await expect(rows.first().locator('.weigh-in-meta')).toContainText('Poor sleep');
    const place=(index:number)=>rows.nth(index).evaluate(row=>{
      const {top,height}=row.getBoundingClientRect();
      return [Math.round(height),...['.weigh-in-kg','.weigh-in-change','.weigh-in-actions'].flatMap(name=>{const box=row.querySelector(name)!.getBoundingClientRect();return [Math.round(box.left),Math.round(box.top-top)];})];
    });
    expect(await place(0)).toEqual(await place(1));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('long chart periods remain legible at every layout tier in dark',async({page})=>{
  const theme='dark';
  await page.evaluate(value=>localStorage.setItem('nutrition-theme',value),theme);
  for(const series of ['weight','energy'] as const){
    await page.goto(`/${series}`);
    const card=page.locator(`.${series}-progress-card`);
    for(const width of [390,768,1440]){
      await page.setViewportSize({width,height:900});
      for(const [period,label,grouping] of [['six-months','Last 6 months','weekly'],['year','One year','monthly'],['all','All time','daily']]){
        const picker=card.getByRole('button',{name:`Choose ${series} history period`});
        await picker.click();
        const option=page.getByRole('option',{name:label,exact:true});
        await expect(option).toBeVisible();
        await option.click();
        await expect(picker).toHaveAccessibleDescription(label);
        await expect(card.getByLabel(`${series==='weight'?'Weight':'Energy'} history period`,{exact:true})).toHaveValue(period);
        const plot=activeSlide(card).locator('.bar-chart-plot');
        await expect(plot).toBeVisible();
        if(series==='energy'){
          await expect(plot).toHaveAccessibleName(new RegExp(`grouped ${grouping}\\.`,'i'));
        }else if(period==='year'){
          await expect.poll(()=>plot.evaluate(svg=>svg.clientWidth-svg.parentElement!.clientWidth)).toBeGreaterThan(1);
        }
        // Chromium can report a settled 44 px control one subpixel below its CSS height.
        if(width<1024)await expect.poll(async()=> (await picker.boundingBox())?.height??0).toBeGreaterThanOrEqual(44-1/32);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
      }
    }
  }
});

test('the maintenance chart shades the days the estimate held',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/energy');
  const card=page.locator('.energy-progress-card');
  await expect(card).toBeVisible();
  await showView(card,2);
  // The 90-day note stays tucked behind a quiet info popover rather than taking card space.
  await expect(page.getByText(/Estimates older than 90 days/)).toHaveCount(0);
  const infoTrigger=card.getByRole('button',{name:'About maintenance estimates',exact:true});
  await expect(infoTrigger).toBeVisible();
  await infoTrigger.click();
  await expect(page.getByRole('region',{name:'About maintenance estimates'})).toContainText('Estimates older than 90 days stay as recorded.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region',{name:'About maintenance estimates'})).toHaveCount(0);
  await expect(infoTrigger).toBeFocused();
  const panel=card.locator('.maintenance-chart-panel');
  await expect(panel.getByRole('img',{name:/^Estimated maintenance across \d+ days; held on [1-9]\d* of them\.$/})).toBeVisible();
  // Eleven days of weigh-ins cannot span the 21 days adaptation needs, so the estimate is held.
  await expect(panel.locator('.maintenance-status.is-holding').first()).toHaveText('More weigh-ins');
  await expect(panel.locator('.maintenance-hold-band').first()).toBeVisible();
  // A held estimate can be perfectly flat, which Playwright treats as zero-size, so count rather than test visibility.
  await expect(panel.locator('.maintenance-trend-line.is-held')).not.toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('maintenance and coaching read older estimates from the selected history period',async({page})=>{
  await page.setViewportSize({width:320,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  const historicDate=new Date(`${todayInTestZone()}T00:00:00Z`);
  historicDate.setUTCDate(historicDate.getUTCDate()-150);
  const date=historicDate.toISOString().slice(0,10);
  const yearSummary=(url:URL)=>url.pathname==='/api/progress/summary'&&url.searchParams.get('period')==='year';
  await page.route(yearSummary,async route=>{
    const response=await route.fetch();
    const summary=await response.json();
    summary.energy.estimates.unshift({
      date,revision:1,expenditure:2350,suggestedCalories:2280,
      // Reads "Intake change settling", the longest cause the readout has to fit on a 320 px phone.
      holdReason:'Holding: logged intake rose. Water and glycogen shift for about a week after that.'
    });
    summary.energy.estimates.push({date:todayInTestZone(),revision:1_000_000,expenditure:2500,suggestedCalories:2500});
    await route.fulfill({response,json:summary});
  });
  await page.goto('/energy');
  const card=page.locator('.energy-progress-card');
  const yearResponse=page.waitForResponse(response=>yearSummary(new URL(response.url()))&&response.ok());
  await page.getByLabel('Energy history period',{exact:true}).selectOption('year');
  const summary=await (await yearResponse).json();
  expect(summary.energy.estimates[0].date).toBe(date);
  await expect(activeSlide(card).getByRole('img',{name:/grouped monthly/})).toBeVisible();
  for(const [view,name] of [[2,/^Maintenance chart\./],[3,/^Coaching guidance chart\./]] as const){
    await showView(card,view);
    const chart=activeSlide(card).getByRole('group',{name});
    await chart.press('Home');
    const readout=activeSlide(card).locator('.chart-readout');
    await expect(readout.locator('time')).toHaveAttribute('datetime',date);
    await expect(readout).toContainText('2,350');
    const scroller=chart.locator('.bar-chart-scroller');
    expect(await scroller.evaluate(element=>element.scrollWidth-element.clientWidth)).toBeGreaterThan(500);
    const readoutHeight=(await readout.boundingBox())!.height;
    await chart.press('End');
    await expect(readout.locator('time')).toHaveAttribute('datetime',todayInTestZone());
    if(view===3)await expect(readout.locator('.coaching-gap-badge')).toBeVisible();
    expect((await readout.boundingBox())!.height).toBeCloseTo(readoutHeight,1);
  }
});

test('hovering the edge of a chart dot keeps the cursor and dot size stable',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  const card=page.locator('.weight-progress-card');
  await card.getByLabel('Weight history period',{exact:true}).selectOption('all');
  await showView(card,2);
  const slide=activeSlide(card);
  const chart=slide.getByRole('group',{name:/^Weight chart\./});
  await chart.press('End');
  for(let day=0;day<10;day++)await chart.press('ArrowLeft');
  const scaleDot=chart.locator('.scale-dot.is-selected');
  const trendDot=chart.locator('.trend-dot.is-selected');
  await expect(scaleDot).toBeVisible();
  await expect(trendDot).toBeVisible();
  // Unselected dots also share the plot's default cursor instead of acting like buttons.
  expect(await chart.locator('.scale-dot:not(.is-selected)').first().evaluate(el=>getComputedStyle(el).cursor)).toBe('default');

  const verifyDotStability=async(dot:Locator,expectedR:number,dotSelector:string)=>{
    await dot.scrollIntoViewIfNeeded();
    // Wait for the selection radius transition to settle before testing hover stability.
    await expect.poll(()=>dot.evaluate(el=>parseFloat(getComputedStyle(el).r))).toBeCloseTo(expectedR,2);
    const box=(await dot.boundingBox())!;
    const cx=box.x+box.width/2;
    const cy=box.y+box.height/2;
    for(const angle of [0,Math.PI/4])for(const offset of [0,box.width/2-0.5,box.width/2+0.5]){
      const x=cx+offset*Math.sin(angle),y=cy-offset*Math.cos(angle);
      await page.mouse.move(x,y);
      const samples=await page.evaluate(({x,y,selector})=>new Promise<{cursors:string[];radii:number[]}>(resolve=>{
        const cursors:string[]=[];
        const radii:number[]=[];
        const start=performance.now();
        const tick=()=>{
          const hit=document.elementFromPoint(x,y);
          cursors.push(hit?.matches('svg.bar-chart-plot')?getComputedStyle(hit).cursor:hit?.tagName??'none');
          const target=document.querySelector(selector);
          if(target)radii.push(parseFloat(getComputedStyle(target).r));
          if(performance.now()-start>=100)resolve({cursors,radii});
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),{x,y,selector:dotSelector});
      expect(new Set(samples.cursors),`offset=${offset}`).toEqual(new Set(['default']));
      expect(samples.radii.length).toBe(samples.cursors.length);
      for(const r of samples.radii)expect(r,`offset=${offset}`).toBeCloseTo(expectedR,2);
    }
  };

  await verifyDotStability(scaleDot,5,'.weight-progress-card .swipe-carousel-slide:not([inert]) .scale-dot.is-selected');
  await verifyDotStability(trendDot,5.5,'.weight-progress-card .swipe-carousel-slide:not([inert]) .trend-dot.is-selected');

  await page.goto('/energy');
  const energyCard=page.locator('.energy-progress-card');
  await expect(energyCard).toBeVisible();
  await showView(energyCard,2);
  await verifyDotStability(activeSlide(energyCard).locator('.maintenance-dot'),5.5,'.energy-progress-card .swipe-carousel-slide:not([inert]) .maintenance-dot');
  await showView(energyCard,3);
  await verifyDotStability(activeSlide(energyCard).locator('.coaching-dot.is-maintenance'),5,'.energy-progress-card .swipe-carousel-slide:not([inert]) .coaching-dot.is-maintenance');
});

test('daily averages work on a narrow screen',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/energy');
  const card=page.locator('.energy-progress-card');
  await showView(card,0);
  const yearResponse=page.waitForResponse(r=>r.url().includes('period=year')&&r.ok());
  await card.getByLabel('Energy history period',{exact:true}).selectOption('year');
  await yearResponse;
  await activeSlide(card).getByText('Totals',{exact:true}).click();
  await activeSlide(card).getByText('Daily averages',{exact:true}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
