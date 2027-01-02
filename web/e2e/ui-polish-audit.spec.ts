import {expect,test,type APIRequestContext,type Locator} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';
import {openSettingsSection} from './helpers/settings';
import {assertDashboardTiles,openDetailPage} from './helpers/boundary-support';
import {showView} from './helpers/carousel';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
const current=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const daysAgo=(offset:number)=>{const day=new Date(`${current}T12:00:00Z`);day.setUTCDate(day.getUTCDate()-offset);return day.toISOString().slice(0,10);};

let session:Awaited<ReturnType<APIRequestContext['storageState']>>;

const activeSlide=(card:Locator)=>card.locator('.swipe-carousel-slide:not([inert])');

test.beforeAll(async({request})=>{
  const weights=[];
  const entries=[];
  for(let offset=14;offset>=0;offset--){
    const date=daysAgo(offset);
    weights.push({date,kg:66.0+(14-offset)*.02});
    entries.push({date,name:'Gold Standard 100% Whey - Double Rich Chocolate',calories:120,protein:24,carbs:3,fat:1.5,quantity:1,unit:'serving',time:'11:06'});
    entries.push({date,name:'White rice, cooked',calories:286,protein:5.2,carbs:62.9,fat:0.6,quantity:220,unit:'g',time:'14:04'});
  }
  const seedRes=await request.post('/api/auth/dev-seed',{headers,data:{
    username:'ui-polish-audit',
    profile:{
      dateOfBirth:'2002-05-10',
      age:24,
      heightCm:173,
      weightKg:66.3,
      sex:'male',
      activity:1.4,
      goal:'gain',
      goalRatePercent:0.25,
      targetWeightKg:70,
      phaseStartWeightKg:66.0,
      maintenance:2220,
      timeZone:'Asia/Kuala_Lumpur',
      phaseMode:'weight',
      energyAdjustmentPercent:10,
    },
    acceptPlan:true,
    weights,
    entries
  }});
  expect(seedRes.ok(),await seedRes.text()).toBeTruthy();
  session=await request.storageState();
});

for(const [width,theme] of [[390,'light'],[1440,'dark']] as const){
  test(`${theme} ${width}: Coach Plan details, Connected apps, Food timeline, and every page behind the Dashboard`,async({page,context})=>{
    test.setTimeout(120000);
    await context.addCookies(session.cookies);
    await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
    await page.setViewportSize({width,height:900});

    await page.route('**/api/bootstrap',async route=>{
      const headers={...route.request().headers()};
      delete headers['if-none-match'];
      const response=await route.fetch({headers});
      await route.fulfill({response,json:{...await response.json(),workoutConnected:true}});
    });
    const stepDays=Array.from({length:30},(_,i)=>({date:daysAgo(29-i),count:5200+i*180}));
    await page.route('**/api/integrations/google-health/sync',route=>route.fulfill({json:{
      status:'connected',
      connectedAt:'2026-10-14T01:31:00Z',
      lastSyncedAt:'2026-12-01T10:49:00Z',
      freshness:'fresh',
      days:stepDays,
      weightSync:{enabled:true,permissionGranted:true,state:'idle',pendingCount:0,lastSuccessfulSyncAt:'2026-12-01T10:49:00Z',revision:1},
      weightImport:{enabled:true,permissionGranted:true,state:'idle',lastSuccessAt:'2026-12-01T10:49:00Z',lastImportedCount:0,revision:1},
    }}));
    await page.route('**/api/integrations/connected',route=>route.fulfill({json:[{
      peer:'workout',
      status:'active',
      connectionState:'connected',
      syncWarning:null,
      scopes:['workout.training_summary.read'],
      grantedAt:'2026-10-13T17:31:00Z',
      revokedAt:null,
    }]}));
    await page.route('**/api/training/summary*',route=>route.fulfill({json:{
      workoutConnected:true,
      lastSuccessAt:'2026-12-01T10:45:00Z',
      summaries:[
        {id:'w1',status:'completed',localDate:daysAgo(1),actualDate:daysAgo(1),startedAt:`${daysAgo(1)}T07:00:00Z`,finishedAt:`${daysAgo(1)}T08:05:00Z`,workoutName:'Upper Push',muscleGroups:['Chest','Shoulders'],workingSetCount:16,externalVolumeKg:4820,systemVolumeKg:null,averageRpe:8.0,programPosition:1},
        {id:'w2',status:'upcoming',localDate:current,workoutName:'Lower Pull',muscleGroups:['Back','Hamstrings'],workingSetCount:0,externalVolumeKg:null,systemVolumeKg:null,averageRpe:null,programPosition:2},
      ],
    }}));

    await page.goto('/');
    await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
    await assertDashboardTiles(page);
    // The goal's bar, ends and finish are drawn; its name says where it stands.
    await expect(page.getByRole('button',{name:/^3\.7 kg to goal, [67]% done\. Open Coach$/})).toBeVisible();

    // 1. Check all Energy carousel views including Coaching guidance
    await openDetailPage(page,'Energy');
    const energy=page.locator('.energy-progress-card');
    await energy.scrollIntoViewIfNeeded();
    for(const [index,name] of [[0,'Intake'],[1,'Balance'],[2,'Maintenance'],[3,'Coaching']] as const){
      await showView(energy,index);
      await expect(energy.locator('.swipe-carousel-title')).toHaveText(name);
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
    }
    const guidance=activeSlide(energy);
    await expect(guidance.locator('.coaching-gap-badge')).toContainText(/surplus|deficit|At maintenance/);
    // The readout draws each line beside its figure; the narrowest phones have no room for that, so a key stands under the plot.
    const key=guidance.getByRole('list',{name:'Coaching chart key',includeHidden:true});
    await expect(key).toBeHidden();
    const was=page.viewportSize()!;
    await page.setViewportSize({width:360,height:800});
    await expect(key).toBeVisible();
    await expect(key.getByRole('listitem').first()).toHaveText('Maintenance');
    await expect(key.getByRole('listitem').nth(1)).toHaveText('Target');
    await page.setViewportSize(was);
    await expect(energy.locator('.swipe-carousel-title')).toHaveText('Coaching');
    await showView(energy,0);
    const energyStats=activeSlide(energy).locator('.energy-stats');
    await expect(energyStats.locator('dt')).toHaveText(['Average intake','Total balance','Complete days']);
    // One figure leads, and the others stand beside it at reading size.
    const sizes=await energyStats.locator('dd').evaluateAll(values=>values.map(value=>parseFloat(getComputedStyle(value).fontSize)));
    expect(sizes[0]).toBeGreaterThan(sizes[1]*1.4);
    expect(sizes[2]).toBe(sizes[1]);
    // The value leads, its label sits under it and the coverage note under that, without overlap.
    const balanceTile=energyStats.locator('> div').nth(1);
    const balanceNote=balanceTile.locator('> small');
    if(await balanceNote.count()>0){
      const dtBox=(await balanceTile.locator('dt').boundingBox())!;
      const ddBox=(await balanceTile.locator('dd').boundingBox())!;
      const noteBox=(await balanceNote.boundingBox())!;
      const overlaps=ddBox.x<noteBox.x+noteBox.width&&ddBox.x+ddBox.width>noteBox.x&&ddBox.y<noteBox.y+noteBox.height&&ddBox.y+ddBox.height>noteBox.y;
      expect(overlaps,`Total balance value and note overlap at ${width}px`).toBe(false);
      if(width>=640){
        expect(dtBox.y,`Total balance label sits under its value at ${width}px`).toBeGreaterThan(ddBox.y);
        expect(noteBox.y,`Total balance note sits under its label at ${width}px`).toBeGreaterThanOrEqual(dtBox.y+dtBox.height-1);
      }
    }

    // 2. Check the Weight and Activity pages without horizontal overflow
    await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
    await openDetailPage(page,'Weight');
    const weight=page.locator('.weight-progress-card');
    await showView(weight,2);
    await expect(weight.locator('.swipe-carousel-title')).toHaveText('Trend and scale');
    await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();
    await openDetailPage(page,'Activity');
    // Steps and workouts are both in view, each on its own card, and only the next workout reads as next.
    await expect(page.locator('.steps-card').getByRole('button',{name:'Steps for an energy target'})).toBeVisible();
    const workouts=page.locator('.training-summary');
    await expect(workouts).toContainText('Upper Push');
    await expect(workouts.locator('.workout-progress')).toContainText('1 of 2 done');
    await expect(workouts.getByText('Up next',{exact:true})).toHaveCount(1);
    // Hairlines stand between the days only.
    expect(await workouts.locator('.workout-list').evaluate(list=>[list,...list.children].map(item=>parseFloat(getComputedStyle(item).borderTopWidth)>0))).toEqual([false,false,true]);

    // 3. Coach -> Plan details border gap check
    await page.getByRole('button',{name:'Coach',exact:true}).first().click();
    await expect(page.locator('.coach-goal-card .goal-ends dt')).toHaveText(['Start','Progress','Target']);
    const planDetails=page.locator('.panel').filter({has:page.getByRole('heading',{name:'Plan details',exact:true})});
    await expect(planDetails).toBeVisible();
    // Clear of the phone's floating dock, which covers the window's last rows.
    await planDetails.evaluate(panel=>panel.scrollIntoView({block:'center'}));
    const rowMetrics=await planDetails.evaluate(panel=>{
      const rows=Array.from(panel.querySelectorAll<HTMLElement>('.plan-row'));
      return rows.map(row=>{
        const box=row.getBoundingClientRect();
        // The whole row opens its step, not only the chevron at its end.
        const hits=[box.left+8,box.left+box.width/2,box.right-8].map(x=>document.elementFromPoint(x,box.top+box.height/2)?.closest('.plan-row-edit')?.getAttribute('aria-label')??null);
        return {height:box.height,bottom:box.bottom,top:box.top,action:row.querySelector('.plan-row-edit')?.getAttribute('aria-label'),hits};
      });
    });
    expect(rowMetrics.map(row=>row.action)).toEqual(expect.arrayContaining(['Edit goal','Edit macros','Edit body']));
    for(const [index,row] of rowMetrics.entries()){
      expect(row.height).toBeGreaterThanOrEqual(44);
      expect(row.hits).toEqual([row.action,row.action,row.action]);
      if(index)expect(Math.abs(row.top-rowMetrics[index-1].bottom)).toBeLessThanOrEqual(1);
    }

    // 4. Settings -> Connected apps uplift and note removal (including Sync options expanded)
    await openSettingsSection(page,'Connected apps');
    const connectionsSection=page.locator('#settings-connections');
    await expect(connectionsSection).toBeVisible();
    await connectionsSection.scrollIntoViewIfNeeded();
    await expect(connectionsSection.getByText('To share goals and weight with Workout, connect from the Workout app.')).toHaveCount(0);
    await expect(connectionsSection.locator('.google-health-panel .integration-meta dt')).toHaveText('Steps updated');
    await expect(connectionsSection.locator('.connected-apps-panel .integration-meta dt')).toHaveText('Connected since');
    for(const panel of ['google-health-panel','connected-apps-panel']){
      await expect(connectionsSection.locator(`.${panel} .integration-title-line`).getByRole('status')).toHaveText('Connected');
    }
    await connectionsSection.getByText('Sync options').click();
    await expect(connectionsSection.locator('.integration-submeta dt').first()).toBeVisible();
    const optionsMetrics=await connectionsSection.locator('.google-health-options').evaluate(group=>{
      const toggle=group.querySelector<HTMLElement>('.google-health-options-toggle')!;
      const body=group.querySelector<HTMLElement>('.google-health-options-body')!;
      const g=group.getBoundingClientRect();
      const t=toggle.getBoundingClientRect();
      const b=body.getBoundingClientRect();
      return {left:t.left-g.left,right:g.right-t.right,top:t.top-g.top,gap:b.top-t.bottom};
    });
    expect(optionsMetrics.left).toBeGreaterThanOrEqual(6);
    expect(optionsMetrics.right).toBeGreaterThanOrEqual(6);
    expect(optionsMetrics.top).toBeGreaterThanOrEqual(6);
    expect(optionsMetrics.gap).toBeGreaterThanOrEqual(6);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();

    // 5. Food Log -> Food timeline dot + single-line time alignment
    await page.getByRole('button',{name:'Food Log',exact:true}).first().click();
    const row1106=page.locator('[data-time-row="11:06"]');
    const row1404=page.locator('[data-time-row="14:04"]');
    await expect(row1106).toBeVisible();
    await expect(row1404).toBeVisible();
    for(const row of [row1106,row1404]){
      const metrics=await row.evaluate(el=>{
        const label=el.querySelector<HTMLElement>('.food-time-label')!;
        const main=el.querySelector<HTMLElement>('.food-time-label-main')!;
        const title=el.querySelector<HTMLElement>('.food-time-card-title-text')!;
        const dot=getComputedStyle(label,'::after');
        const labelRect=label.getBoundingClientRect();
        const mainRect=main.getBoundingClientRect();
        const titleRect=title.getBoundingClientRect();
        const titleLine=parseFloat(getComputedStyle(title).lineHeight);
        const lineHeight=parseFloat(getComputedStyle(label).lineHeight);
        const dotCenterY=labelRect.top+parseFloat(dot.top)+parseFloat(dot.height)/2;
        return {
          mainHeight:mainRect.height,
          lineHeight,
          mainCenterY:mainRect.top+mainRect.height/2,
          titleCenterY:titleRect.top+titleLine/2,
          dotCenterY,
        };
      });
      expect(metrics.mainHeight).toBeLessThanOrEqual(metrics.lineHeight*1.35);
      // Beside the rail the time, its dot and the first food's name share a line; on a phone the time heads it.
      if(width>=640){
        expect(Math.abs(metrics.mainCenterY-metrics.dotCenterY)).toBeLessThanOrEqual(4);
        expect(Math.abs(metrics.mainCenterY-metrics.titleCenterY)).toBeLessThanOrEqual(4);
      }else expect(metrics.titleCenterY).toBeGreaterThan(metrics.mainCenterY+8);
    }
    const macroMetrics=await row1106.locator('.food-time-card').first().evaluate(card=>{
      const macros=card.querySelector<HTMLElement>('.food-macro-summary')!;
      const title=card.querySelector<HTMLElement>('.food-time-card-title')!;
      const aside=card.querySelector<HTMLElement>('.food-time-card-aside')!;
      const m=macros.getBoundingClientRect(),t=title.getBoundingClientRect(),a=aside.getBoundingClientRect();
      const overlaps=(r1:DOMRect,r2:DOMRect)=>r1.left<r2.right-0.5&&r1.right>r2.left+0.5&&r1.top<r2.bottom-0.5&&r1.bottom>r2.top+0.5;
      return {
        fontSize:parseFloat(getComputedStyle(macros).fontSize),
        titleOverlap:overlaps(t,m),
        asideOverlap:overlaps(m,a),
      };
    });
    const minMacroPx=width>=1024?13.9:width>=768?13.3:12.9;
    expect(macroMetrics.fontSize,`Food macro font size at ${width}px`).toBeGreaterThanOrEqual(minMacroPx);
    expect(macroMetrics.titleOverlap,`Food macro overlaps title at ${width}px`).toBe(false);
    expect(macroMetrics.asideOverlap,`Food macro overlaps energy at ${width}px`).toBe(false);
  });
}
