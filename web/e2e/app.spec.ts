import {test,expect,type APIRequestContext,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signIn as signInPage} from './signIn';
import {longDate} from '../src/lib/format';
import {ensureAcceptedPlan} from './helpers/acceptedPlan';
import {openSettingsSection} from './helpers/settings';
const headers={'Origin':(process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088'),'X-Nutrition-Request':'1'};
async function getMockAuthorization(request:APIRequestContext,url:string){
  for(let attempt=0;;attempt++){
    try{return await request.get(url,{maxRedirects:0});}
    catch(error){
      const isConnectionReset=error instanceof Error&&error.message.includes('ECONNRESET');
      if(!isConnectionReset||attempt>=2)throw error;
      await new Promise(resolve=>setTimeout(resolve,100*(attempt+1)));
    }
  }
}
async function signIn(request:APIRequestContext,username='test-alice'){
  const start=await request.get('/api/auth/central/start',{maxRedirects:0});
  const authUrl=start.headers()['location'];
  if(!authUrl)return start;
  const parsed=new URL(authUrl);
  parsed.searchParams.set('auto','true');
  parsed.searchParams.set('username',username);
  const idp=await getMockAuthorization(request,parsed.toString());
  const callbackUrl=idp.headers()['location'];
  if(!callbackUrl)return idp;
  return await request.get(callbackUrl,{maxRedirects:0});
}
async function resolveMissingDays(page:import('@playwright/test').Page){
  const card=page.getByRole('region',{name:/^No food logged for /});
  await card.waitFor({state:'visible',timeout:5000}).catch(()=>{});
  while(await card.isVisible()){
    // The page opens from the device's copy, so a decision saved elsewhere can still take the card away here.
    const gone=async(error:unknown)=>{if(await card.isVisible())throw error;return '';};
    const title=await card.getByRole('heading').innerText({timeout:5000}).catch(gone);
    if(!title)continue;
    await card.getByRole('button',{name:/^Not logged/}).click({timeout:5000}).catch(gone);
    await expect(card.getByRole('heading',{name:title,exact:true})).toHaveCount(0);
  }
}
test.describe.configure({mode:'serial'});
test.beforeAll(async({request})=>{
  await request.post('/api/auth/dev-reset',{headers});
});
test('private app: create profile, accept targets, log food and weight, retain offline work',async({page,context})=>{
  await page.setViewportSize({width:390,height:900});
  await signInPage(page, 'test-alice');
  await expect(page.getByRole('heading',{name:"Set up profile"})).toBeVisible();
  await expect(page.getByLabel('Date of birth',{exact:true})).toHaveValue('');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.screenshot({path:'artifacts/390-Onboarding.png',fullPage:true});
  await page.reload();await expect(page.getByRole('heading',{name:"Set up profile"})).toBeVisible();
  const user=await (await context.request.get('/api/state')).json();
  await page.getByLabel('Date of birth',{exact:true}).fill('1996-03-14');await page.getByLabel('Height (cm)').fill('170');
  await page.getByLabel('Starting weight (kg)').fill('81');
  await page.getByLabel('Sex',{exact:true}).selectOption('female');
  await page.getByRole('button',{name:/^Next: Activity/}).click();
  await page.getByRole('radio',{name:/^None or relaxed activity\b/}).check();
  await page.getByRole('button',{name:/^Next: Goal/}).click();
  await page.getByRole('radio',{name:'Fat loss',exact:true}).check();
  await page.getByRole('radio',{name:/^Maintenance\b/}).check();
  await page.getByRole('button',{name:/^Next: Details/}).click();
  const maintenanceDuration=page.getByRole('slider',{name:'How long should this phase run?'});
  await maintenanceDuration.press('Home');
  await maintenanceDuration.press('ArrowRight',{ presses:3 });
  await page.getByRole('button',{name:/^Next: Macros/}).click();
  await page.getByRole('button',{name:'Keto',exact:true}).click();
  await page.getByRole('button',{name:'Coach default',exact:true}).click();
  const previewGrams=await page.getByRole('button',{name:'Coach default',exact:true}).locator('.macro-stat small').allTextContents();
  const previewShares=await page.getByRole('button',{name:'Coach default',exact:true}).locator('.macro-stat strong').allTextContents();
  await page.getByRole('button',{name:/^Next: Distribution/}).click();
  await page.getByRole('button',{name:/^Next: Review/}).click();
  await page.getByRole('button',{name:'Create estimate',exact:true}).click();
  await expect(page.getByRole('button',{name:'Accept this plan'})).toBeEnabled({timeout:30000});
  await expect(page.locator('.target-macro-meta')).toHaveText(previewShares.map(share=>new RegExp(`^${share.trim()}`)));
  const proposalGrams=await page.locator('.target-macros-figures strong').allTextContents();
  expect(proposalGrams.map(value=>value.replace(/\s/g,''))).toEqual(previewGrams);
  for(const name of ['Dashboard','Food Log','Settings','Ask AI','Add entry']){
    for(const button of await page.getByRole('button',{name,exact:true}).all())await expect(button).toBeDisabled();
  }
  await page.getByRole('button',{name:'Back to edit',exact:true}).click();
  await expect(page.locator('[data-step-heading]')).toHaveText('Review');
  await expect(page.locator('.macro-chip-meta')).toHaveText(previewGrams.map(value=>new RegExp(`^${value.replace('g',' g')} `)));
  await page.reload();
  await expect(page.getByRole('heading',{name:'Set up profile',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Dashboard',exact:true})).toBeDisabled();
  await expect(page.getByText('Check-in ready',{exact:true})).toHaveCount(0);
  while(await page.locator('[data-step-heading]').textContent()!=='Review'){
    const previous=await page.locator('[data-step-heading]').textContent();
    await page.getByRole('button',{name:/^Next:/}).click();
    await expect(page.locator('[data-step-heading]')).not.toHaveText(previous!);
  }
  await page.getByRole('button',{name:'Create estimate',exact:true}).click();
  await expect(page.getByRole('button',{name:'Accept this plan'})).toBeEnabled();
  await page.getByRole('button',{name:'Accept this plan'}).click();
  await expect(page.getByText('Plan active.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Dashboard',exact:true})).toBeEnabled();
  await expect(page.getByText('Check-in ready',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();await page.getByRole('button',{name:'Manual entry'}).click();
  await page.getByLabel('Food name',{exact:true}).fill('Nasi lemak reviewed portion');await page.getByLabel('Calories (kcal)',{exact:true}).fill('520');
  await page.getByLabel('Protein (g)',{exact:true}).fill('18');await page.getByRole('button',{name:'Add to batch',exact:true}).click();await page.getByRole('button',{name:'Log 1 food',exact:true}).click();await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('heading',{name:'Nasi lemak reviewed portion',exact:true}).first()).toBeVisible();
  await expect.poll(async()=>{const s=await context.request.get('/api/state');return (await s.json()).entries.some((e:{name:string})=>e.name==='Nasi lemak reviewed portion');}).toBeTruthy();
  await expect(page.getByText('Still logging',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();await expect(page.locator('[data-page-heading]')).toHaveText('Dashboard');await page.getByRole('button',{name:'Add entry',exact:true}).last().click();await page.getByRole('button',{name:/Log weight/}).click();await page.getByLabel('Weight (kg)',{exact:true}).fill('80.8');await page.getByRole('button',{name:/Save weigh-in|Update weigh-in/}).click();
  await expect(page.getByText('80.8 kg',{exact:true}).first()).toBeVisible();
  await page.getByRole('button',{name:'Next view: Scale weight',exact:true}).dispatchEvent('click');await expect(page.getByRole('img',{name:/^Scale weight chart/})).toBeVisible();
  await page.getByRole('button',{name:'Previous view: Trend weight',exact:true}).dispatchEvent('click');await expect(page.getByRole('img',{name:/Trend weight chart/})).toBeVisible();
  const energyPeriod=page.getByLabel('Energy history period',{exact:true});
  await expect(energyPeriod.locator('option')).toHaveText(['Last week','Last month','Last 6 months','One year','All time']);
  await energyPeriod.selectOption('week');await expect(page.getByRole('img',{name:/grouped daily/})).toBeVisible();
  await energyPeriod.selectOption('six-months');await expect(page.getByRole('img',{name:/grouped weekly/})).toBeVisible();
  await energyPeriod.selectOption('year');await expect(page.getByRole('img',{name:/grouped monthly/})).toBeVisible();
  await expect(page.getByRole('button',{name:'Sync',exact:true})).toHaveCount(0);
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBeTruthy();
  await context.setOffline(true);await page.getByRole('button',{name:'Add entry',exact:true}).first().click();await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();await page.getByRole('button',{name:'Manual entry'}).click();
  await page.getByLabel('Food name',{exact:true}).fill('Offline banana');await page.getByLabel('Calories (kcal)',{exact:true}).fill('105');await page.getByRole('button',{name:'Add to batch',exact:true}).click();await page.getByRole('button',{name:'Log 1 food',exact:true}).click();await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Offline banana',exact:true})).toBeVisible();await expect(page.getByRole('status',{name:'Pending sync'}).first()).toBeVisible();
  await page.reload();await page.getByRole('button',{name:'Food Log',exact:true}).click();await expect(page.getByRole('heading',{name:'Offline banana',exact:true})).toBeVisible();
  await context.setOffline(false);
  await expect.poll(async()=>{const s=await context.request.get('/api/state');return (await s.json()).entries.some((e:{name:string})=>e.name==='Offline banana');}).toBeTruthy();
  const secondContext=await context.browser()!.newContext({baseURL:(process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088')});const second=secondContext.request;await signIn(second,'test-bob');
  const other=await (await second.get('/api/state')).json();expect(other.entries).toHaveLength(0);expect(other.id).not.toBe(user.id);
  const third=await signIn(second,'third-user');expect(third.status()).toBe(403);
  const csrf=await context.request.post('/api/sync',{data:{}});expect(csrf.status()).toBe(403);
  await secondContext.close();
});
test('Body records save, review, edit, and clear measurement values',async({page,context})=>{
  await signIn(context.request);await page.goto('/');
  await page.getByRole('button',{name:'Add body record',exact:true}).click();
  await page.getByLabel('Waist (cm)',{exact:true}).fill('82');await page.getByLabel('Body fat (%)',{exact:true}).fill('21');
  await page.getByRole('button',{name:'Save body record',exact:true}).click();
  await page.getByRole('button',{name:'Open history',exact:true}).click();await expect(page.getByRole('heading',{name:'Body history',exact:true})).toBeVisible();
  // The save is queued independently of closing the editor; reopen history after the retained write settles.
  await expect.poll(async()=>{const response=await context.request.get('/api/body-records');return (await response.json()).records.length;}).toBe(1);
  if(await page.getByRole('button',{name:/2 measurements/}).count()===0){await page.getByRole('button',{name:'Back to Dashboard',exact:true}).click();await page.getByRole('button',{name:'Open history',exact:true}).click();}
  const historyRow=page.getByRole('button',{name:/2 measurements/}).first();await expect(historyRow).toBeVisible();await historyRow.click();
  await expect(page.getByRole('heading',{name:'Body record',exact:true})).toBeVisible();await expect(page.getByText('82',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to Body history',exact:true}).click();await page.getByRole('button',{name:'Edit',exact:true}).click();
  await page.getByLabel('Waist (cm)',{exact:true}).fill('');await page.getByRole('button',{name:'Save body record',exact:true}).click();
  await expect(page.getByRole('button',{name:/1 measurement/})).toBeVisible();
});
test('responsive screens have no horizontal overflow and working touch targets',async({page,context})=>{
  await signIn(context.request);await page.goto('/');await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  test.setTimeout(120000);
  for(const theme of ['light','dark'])for(const width of [390,768,1440]){
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;localStorage.setItem('nutrition-theme',theme);},theme);
    await page.setViewportSize({width,height:900});
    const items=['Dashboard','Food Log','Coach','Settings'];
    for(const name of items){
      await page.getByRole('button',{name,exact:true}).first().click();
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
      await page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
      // Shared selection rows must not wrap or give short labels shorter buttons; ignore inert off-screen carousel slides.
      for(const control of await page.locator('.segmented-control:visible:not([inert] *)').all()){
        const buttons=control.getByRole('button');
        await expect(buttons.first()).toBeVisible();
        const boxes=await buttons.evaluateAll(elements=>elements.map(element=>{
          const rect=element.getBoundingClientRect();return {top:rect.top,height:rect.height,width:rect.width};
        }));
        expect(Math.max(...boxes.map(box=>box.top))-Math.min(...boxes.map(box=>box.top))).toBeLessThanOrEqual(1);
        expect(Math.max(...boxes.map(box=>box.height))-Math.min(...boxes.map(box=>box.height))).toBeLessThanOrEqual(1);
        // getBoundingClientRect can leave a fractional-pixel residue on a 44px control.
        expect(Math.min(...boxes.map(box=>box.height))).toBeGreaterThanOrEqual(43.99);
        if(await control.getAttribute('data-layout')==='equal')expect(Math.max(...boxes.map(box=>box.width))-Math.min(...boxes.map(box=>box.width))).toBeLessThanOrEqual(1);
      }
      if(width<1024){const small=await page.locator(width<640?'button:visible:not(.swipe-carousel-arrow):not([inert] *)':'button:visible:not([inert] *)').evaluateAll((buttons:HTMLElement[])=>buttons.filter(b=>b.getBoundingClientRect().height<43).map(b=>b.textContent));expect(small).toEqual([]);}
      if(name==='Settings'){
        await expect(page.getByRole('heading',{name:'Storage',exact:true})).toHaveCount(0);
        await expect(page.getByRole('heading',{name:'Local data on this device',exact:true})).toHaveCount(0);
      }
      if(name==='Dashboard'){
        const historyField=page.locator('.select-field').filter({hasText:'Weight history period'}).first();
        await historyField.locator('.custom-select-trigger').click();
        // The menu renders in the page's top layer (body or dialog), not inside its field.
        const menu=page.getByRole('listbox',{name:'Weight history period'});
        await expect(menu).toBeVisible();
        await expect.poll(()=>menu.evaluate(element=>getComputedStyle(element).scrollbarColor)).not.toBe('auto');
        await page.keyboard.press('Escape');
      }
      await page.screenshot({path:`artifacts/${theme}-${width}-${name.replace(' ','-')}.png`,fullPage:true});
    }
    if(width<1024){
      await page.getByRole('button',{name:/Add/}).first().click();
      await expect(page.getByRole('dialog',{name:'Add'})).toBeVisible();
      await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
      await expect(page.getByRole('dialog',{name:'Log food'})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog',{name:'Log food'})).not.toBeVisible();
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
      await page.screenshot({path:`artifacts/${theme}-${width}-Log-food.png`,fullPage:true});
    }
  }
});
test('add dialog is adaptive, reduced-motion safe, and restores launcher focus',async({page,context})=>{
  await signIn(context.request);await page.goto('/');await expect(page.getByRole('heading',{name:'Dashboard'})).toBeVisible();
  const launcher=page.getByRole('button',{name:'Add entry'});
  for(const width of [390,768]){
    await page.setViewportSize({width,height:900});await launcher.click();
    const dialog=page.getByRole('dialog',{name:'Add'});await expect(dialog).toBeVisible();
    const box=await dialog.boundingBox();expect(box).not.toBeNull();
    if(width<640)expect(Math.abs((box!.y+box!.height)-900)).toBeLessThanOrEqual(2);
    else expect(Math.abs((box!.y+box!.height/2)-450)).toBeLessThanOrEqual(2);
    await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(launcher).toBeFocused();
  }
  await page.emulateMedia({reducedMotion:'reduce'});await launcher.click();
  await expect(page.getByRole('dialog',{name:'Add'})).toHaveCSS('transition-duration','0s');
  await page.keyboard.press('Escape');await expect(launcher).toBeFocused();
});
test('explicit light and dark themes persist without following the browser',async({page,context})=>{
  await signIn(context.request);await page.goto('/');await openSettingsSection(page,'General');
  const appearance=page.getByRole('group',{name:'Appearance',exact:true});await expect(appearance.getByRole('button')).toHaveText(['Light','Dark']);
  await appearance.getByRole('button',{name:'Dark',exact:true}).click();await expect(appearance.getByRole('button',{name:'Dark',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.emulateMedia({colorScheme:'light'});await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content','#08080A');
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await openSettingsSection(page,'General');await page.getByRole('group',{name:'Appearance',exact:true}).getByRole('button',{name:'Light',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content','#F4F2FA');
});
test('changed food dialog asks before closing while AI input stays transient',async({page,context})=>{
  await signIn(context.request);await page.goto('/');const launcher=page.getByRole('button',{name:'Add entry'}).first();await launcher.click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();await page.getByRole('button',{name:'Manual entry'}).click();
  await page.getByLabel('Food name',{exact:true}).fill('Keep this draft');await page.getByRole('button',{name:'Close dialog'}).click();
  await expect(page.getByText('Discard changes?',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Keep editing'}).click();await expect(page.getByLabel('Food name',{exact:true})).toHaveValue('Keep this draft');
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Discard changes'}).click();await expect(page.getByRole('dialog',{name:'Log food'})).toBeVisible();await expect(page.getByLabel('Food name',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Analyze',exact:true}).click();await page.getByLabel('Meal description and portions').fill('Backdrop draft');
  const foodDialog=page.getByRole('dialog',{name:'Log food'});const box=await foodDialog.boundingBox();expect(box).not.toBeNull();await page.mouse.click(Math.max(1,box!.x-8),box!.y+8);
  await expect(page.getByText('Discard changes?',{exact:true})).toHaveCount(0);await expect(foodDialog).not.toBeVisible();await expect(launcher).toBeFocused();
  await launcher.click();await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();await page.getByRole('button',{name:'Analyze',exact:true}).click();
  await expect(page.getByRole('button',{name:'Resume estimate',exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Meal description and portions')).toHaveValue('');
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();await expect(launcher).toBeFocused();
});
test('API idempotency, revisions, expiry-safe drafts and asset MIME protection',async({request})=>{
  await signIn(request);const state=await (await request.get('/api/state')).json();
  const mutation={id:randomUUID(),recordId:randomUUID(),kind:'entry',expectedRevision:0,delete:false,data:{date:state.end,name:'Replay check',calories:25,quantity:1,unit:'serving'}};
  const one=await request.post('/api/sync',{headers,data:mutation});expect(one.ok()).toBeTruthy();
  const replay=await request.post('/api/sync',{headers,data:mutation});expect(await replay.json()).toEqual(await one.json());
  const changed=await request.post('/api/sync',{headers,data:{...mutation,data:{...mutation.data,calories:50}}});expect(changed.status()).toBe(409);
  const stale=await request.post('/api/sync',{headers,data:{...mutation,id:randomUUID()}});expect(stale.status()).toBe(409);
  const current=await (await request.get('/api/state')).json();expect(current.id).toBe(state.id);
  const missing=await request.get('/assets/does-not-exist.js');expect(missing.status()).toBe(404);expect(missing.headers()['content-type']??'').not.toContain('text/html');
  const scan=await request.post('/api/scans',{headers,data:{id:randomUUID(),mode:'description',description:'One banana',imageBase64:null}});expect(scan.ok()).toBeTruthy();
  const job=await scan.json();const processed=await request.post(`/api/scans/${job.id}/process`,{headers,data:{}});expect((await processed.json()).status).toBe('failed');
});

test('physique photo draft survives offline reopening without cloud credentials',async({page,context})=>{
  await signIn(context.request);await page.goto('/');
  await page.getByRole('button',{name:'Add photo set',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Front',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Side',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Back',exact:true})).toBeVisible();
  await page.getByLabel('Front photo',{exact:true}).setInputFiles('public/icon-512.png');
  await expect(page.getByAltText('Selected front physique photo')).toBeVisible();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await context.setOffline(true);
  await page.getByRole('button',{name:'Save photo set',exact:true}).click();
  await expect(page.getByRole('button',{name:'Discard local photo set',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'Discard local photo set',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Discard local photo set',exact:true}).click();
  await expect(page.getByRole('button',{name:'Discard local photo set',exact:true})).toHaveCount(0);
});

test('photo gallery paginates sets and saves revisioned photo edits and removal',async({page,context})=>{
  await signIn(context.request);
  const newestSet=randomUUID(),oldestSet=randomUUID();
  const newestFront=randomUUID(),newestBack=randomUUID(),oldestFront=randomUUID(),oldestSide=randomUUID();
  const photo=(id:string,setId:string,date:string,angle:'front'|'side'|'back')=>({id,setId,date,angle,bytes:128,status:'complete'});
  const first={records:[{id:newestSet,date:'2026-09-12',revision:3,measurements:{waistCm:80},photos:[photo(newestFront,newestSet,'2026-09-12','front'),photo(newestBack,newestSet,'2026-09-12','back')]}],nextCursor:'older-cursor',hasMore:true};
  const second={records:[{id:oldestSet,date:'2026-09-01',revision:2,measurements:{},photos:[photo(oldestFront,oldestSet,'2026-09-01','front'),photo(oldestSide,oldestSet,'2026-09-01','side')]}],nextCursor:null,hasMore:false};
  await page.route('**/api/body-records**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/api/body-records'&&url.searchParams.get('photosOnly')==='true'){
      if(!first.records[0].photos.length)return route.fulfill({json:second});
      return route.fulfill({json:url.searchParams.has('cursor')?second:first});
    }
    if(url.pathname===`/api/body-records/${newestSet}`){
      const record=first.records[0];
      const {data,expectedRevision,action}=route.request().postDataJSON();
      expect(expectedRevision).toBe(record.revision);
      expect(action).toBe('save');
      expect(data.measurements).toEqual({});
      record.date=data.date;
      record.photos=record.photos.filter(view=>!data.removePhotoIds?.includes(view.id)).map(view=>({...view,date:record.date}));
      return route.fulfill({json:{revision:++record.revision}});
    }
    if(url.pathname===`/api/body-records/${newestSet}/photos`){
      const record=first.records[0];
      const {photos,expectedRevision}=route.request().postDataJSON();
      expect(expectedRevision).toBe(record.revision);
      expect(photos.map((view:{id:string})=>view.id)).toEqual([newestBack]);
      return route.fulfill({json:{revision:++record.revision}});
    }
    return route.continue();
  });
  await page.route(/\/api\/photos\/[^/]+\/content/,route=>route.fulfill({path:'public/icon-512.png',contentType:'image/png'}));
  await page.goto('/');
  await page.getByRole('button',{name:'Open gallery',exact:true}).click();await expect(page.getByRole('heading',{name:'Gallery',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Sep 12, 2026',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Load more',exact:true})).toBeVisible();
  await expect(page.locator('.photo-gallery-row').first().getByText('Not uploaded',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Load more',exact:true}).click();await expect(page.getByRole('heading',{name:'Sep 1, 2026',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Step through sets',exact:true}).click();await expect(page.getByRole('heading',{name:'Photo sets',exact:true})).toBeVisible();
  const setNavigation=page.getByRole('navigation',{name:'Set navigation'});await expect(setNavigation).toContainText('Sep 12, 2026');await expect(setNavigation).toContainText('Set 1 of 2');
  await page.getByRole('button',{name:'Side',exact:true}).click();await expect(page.getByText('Not uploaded',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Older set',exact:true}).click();
  await expect(setNavigation).toContainText('Sep 1, 2026');await expect(page.getByRole('img',{name:'Side physique photo from Sep 1, 2026'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Older set',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Newer set',exact:true}).click();await expect(setNavigation).toContainText('Sep 12, 2026');
  await page.getByRole('button',{name:'Back to Gallery',exact:true}).click();
  await page.getByRole('button',{name:'View photo set from Sep 1, 2026'}).click();
  await expect(setNavigation).toContainText('Sep 1, 2026');
  await page.getByRole('button',{name:'Back to Gallery',exact:true}).click();
  await page.getByRole('button',{name:'Edit',exact:true}).first().click();
  const editor=page.getByRole('dialog',{name:'Edit photo set'});
  await editor.getByRole('button',{name:'Remove view',exact:true}).first().click();
  await expect(editor.getByText('Will be removed on save.')).toBeVisible();
  await editor.getByRole('button',{name:'Undo removal'}).click();
  await expect(editor.getByRole('button',{name:'Save photo set'})).toBeDisabled();
  await editor.getByRole('button',{name:'Remove view',exact:true}).first().click();
  await editor.getByLabel('Photo date',{exact:true}).fill('2026-09-11');
  await editor.getByLabel('Back photo',{exact:true}).setInputFiles('public/icon-512.png');
  await expect(editor.getByAltText('Selected back physique photo')).toBeVisible();
  await editor.getByLabel('Back photo',{exact:true}).setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('invalid')});
  await expect(editor.getByRole('alert')).toBeVisible();
  await expect(editor.getByText('broken.png',{exact:true})).toHaveCount(0);
  await expect(editor.getByText('icon-512.png',{exact:true})).toBeVisible();
  await expect(editor.getByAltText('Selected back physique photo')).toBeVisible();
  await editor.getByRole('button',{name:'Save photo set'}).click();
  await expect(page.locator('.photo-gallery-row').first().getByText('Not uploaded',{exact:true})).toHaveCount(2);
  await expect(page.getByRole('heading',{name:'Sep 11, 2026',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Sep 1, 2026',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Edit',exact:true}).first().click();
  await editor.getByRole('button',{name:'Delete photo set'}).click();
  const deleteDialog=page.getByRole('dialog',{name:'Delete photo set?'});
  await expect(deleteDialog.getByText(/keep the measurements/)).toBeVisible();
  await deleteDialog.getByRole('button',{name:'Delete photo set'}).click();
  await expect(page.getByRole('heading',{name:'Sep 11, 2026',exact:true})).toBeHidden();
  await expect(page.getByRole('heading',{name:'Sep 1, 2026',exact:true})).toBeVisible();
});

test('weekly check-in is a reduced-motion-safe bottom sheet with focus restoration',async({page,context})=>{
  await signIn(context.request);const state=await (await context.request.get('/api/state')).json();
  expect(state.profile).not.toBeNull();
  const profileResponse=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,data:state.profile}});
  expect(profileResponse.ok(),await profileResponse.text()).toBeTruthy();
  await page.setViewportSize({width:390,height:900});await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/');
  const launcher=page.getByRole('button',{name:'Review this week',exact:true});await expect(launcher).toBeVisible();
  await launcher.click();
  const dialog=page.getByRole('dialog',{name:'Weekly check-in'});await expect(dialog).toBeVisible();
  const box=await dialog.boundingBox();expect(box).not.toBeNull();expect(Math.abs((box!.y+box!.height)-900)).toBeLessThanOrEqual(2);
  await expect(dialog).toHaveCSS('transition-duration','0s');await expect(dialog.getByRole('button',{name:/^Keep /})).toBeVisible();await expect(dialog.getByRole('button',{name:'Decline',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(launcher).toBeFocused();
});

test('phase pace and target-weight goals preserve learned maintenance',async({page,context})=>{
  await signIn(context.request);await page.goto('/');await page.getByRole('button',{name:'Coach',exact:true}).click();
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  await page.getByRole('button',{name:/^Next: Activity/}).click();
  await page.getByRole('button',{name:/^Next: Goal/}).click();
  await page.getByRole('radio',{name:'Fat loss',exact:true}).check();
  await page.getByRole('button',{name:/^Next: Details/}).click();
  await page.getByRole('slider',{name:'Target weight (kg)'}).press('ArrowLeft');
  await page.getByRole('button',{name:/^Next: Pace/}).click();
  await page.getByRole('slider',{name:'Rate (% bodyweight per week)'}).press('End');
  // Page Down jumps 0.05%; arrows move the fine 0.001% step (about 1 kcal a day).
  for(let i=0;i<5;i++)await page.getByRole('slider',{name:'Rate (% bodyweight per week)'}).press('PageDown');
  await expect(page.getByRole('slider',{name:'Rate (% bodyweight per week)'})).toHaveAttribute('aria-valuenow','-0.35');
  await page.getByRole('slider',{name:'Rate (% bodyweight per week)'}).press('ArrowLeft');
  await expect(page.getByRole('slider',{name:'Rate (% bodyweight per week)'})).toHaveAttribute('aria-valuenow','-0.351');
  await page.getByRole('slider',{name:'Rate (% bodyweight per week)'}).press('ArrowRight');
  await page.getByRole('button',{name:/^Next: Macros/}).click();
  await page.getByRole('button',{name:'High protein',exact:true}).click();
  await page.getByRole('button',{name:/^Next: Distribution/}).click();
  await page.getByRole('button',{name:/^Next: Review/}).click();
  await page.getByRole('button',{name:'Save profile',exact:true}).click();
  await expect(page.getByRole('button',{name:'Accept this plan'})).toBeEnabled({timeout:25000});
  expect(await page.getByRole('button',{name:'Accept this plan'}).count()).toBe(1);
  await page.getByRole('button',{name:'Accept this plan'}).click();
  await expect(page.getByText('Plan active.',{exact:true})).toBeVisible();
  expect((await (await context.request.get('/api/state')).json()).plans).toHaveLength(2);
  const state=await (await context.request.get('/api/state')).json();const result=JSON.parse(state.plans[0].resultJson);
  // Onboarding chose "None or relaxed activity", the ×1.2 multiplier. Editing the plan starts from
  // the latest weigh-in (80.8 kg, logged earlier in this file) rather than the saved 81 kg, which
  // lowers the estimate by 0.2 kg × 10 × 1.2 = 2.4 kcal. A selected pace rounds to the kcal:
  // 1871.4 − 80.8 × 0.35% × 7,700 / 7 = 1560.3.
  expect(result.expenditure).toBeCloseTo(1871.4,2);expect(result.calories).toBe(1560);expect(state.profile.goalRatePercent).toBe(-0.35);
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
  const energyCard=page.locator('.energy-progress-card');await energyCard.scrollIntoViewIfNeeded();await expect(energyCard.getByRole('heading',{name:'Energy',exact:true})).toBeVisible();
  // Balance is its own carousel view; with nothing to compare it stays an empty chart.
  await energyCard.getByRole('button',{name:'Next view: Surplus or deficit',exact:true}).dispatchEvent('click');
  await expect(page.getByText('No complete days to compare.',{exact:true})).toHaveCount(0);

  const shift=(date:string,days:number)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
  let latest=await (await context.request.get('/api/state')).json();
  const saveWeight=async(date:string,kg:number)=>{
    const existing=latest.weights.find((weight:{date:string;deleted:boolean})=>weight.date===date&&!weight.deleted);
    const response=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:existing?.id??randomUUID(),kind:'weight',expectedRevision:existing?.revision??0,data:{date,kg}}});
    expect(response.ok(),await response.text()).toBeTruthy();
    latest=await (await context.request.get('/api/state')).json();
  };
  const markNotLogging=async(date:string)=>{
    const existing=latest.days.find((day:{date:string;deleted:boolean})=>day.date===date&&!day.deleted);
    const response=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:existing?.id??randomUUID(),kind:'day',expectedRevision:existing?.revision??0,data:{date,status:'not_logged'}}});
    expect(response.ok(),await response.text()).toBeTruthy();
    latest=await (await context.request.get('/api/state')).json();
  };
  await saveWeight(shift(latest.end,-3),80.8);await saveWeight(shift(latest.end,-2),80.8);await saveWeight(latest.end,74.8);
  await markNotLogging(shift(latest.end,-3));await markNotLogging(shift(latest.end,-2));
  await page.reload();await resolveMissingDays(page);await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await expect(page.getByRole('button',{name:'Goal complete',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await page.getByRole('button',{name:'History',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Goal history',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Targets',exact:true}).click();
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await page.getByRole('button',{name:'Goal complete',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Goal achieved'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Complete goal',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Wait for trend weight',exact:true}).click();
  await page.getByRole('dialog',{name:'Wait for trend weight'}).getByRole('button',{name:'Wait for trend weight',exact:true}).click();
  await expect(page.getByText('Waiting for trend weight',{exact:false})).toBeVisible();
  latest=await (await context.request.get('/api/state')).json();
  await saveWeight(shift(latest.end,-3),74.8);await saveWeight(shift(latest.end,-2),74.8);await saveWeight(latest.end,74.8);
  await page.reload();await resolveMissingDays(page);await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await page.getByRole('button',{name:'Goal complete',exact:true}).click();
  await expect(page.getByRole('button',{name:'Complete goal',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Wait for trend weight',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Complete goal',exact:true}).click();
  // Completing opens the next plan with a maintenance weight ready for confirmation.
  const maintenanceWeight=page.getByRole('spinbutton',{name:/What weight do you want to maintain/});
  await expect(maintenanceWeight).toBeVisible({timeout:25000});
  await expect(maintenanceWeight).toHaveValue(/^\d+(\.\d+)?$/);
});

test('accepted daily targets and offline cadence edits stay explicit',async({page,context})=>{
  await signIn(context.request);
  let state=await (await context.request.get('/api/state')).json();
  if(!state.profile||!state.plans.length){
    const profile={dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',goalRatePercent:0,distributionShares:[10,10,10,10,10,25,25],energyAdjustmentPercent:0};
    const saved=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,data:profile}});expect(saved.ok(),await saved.text()).toBeTruthy();
    const preview=await (await context.request.get('/api/coach/preview')).json();const accepted=await context.request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision:preview.revision}});expect(accepted.ok(),await accepted.text()).toBeTruthy();
    state=await (await context.request.get('/api/state')).json();
  }
  const active=state.plans[0];const activeResult=JSON.parse(active.resultJson) as {calories:number;weeklyCalories?:number;dailyCalories?:number[]};
  const mondayIndex=(date:string)=>{const day=new Date(`${date}T00:00:00Z`).getUTCDay();return (day+6)%7;};
  const activeDaily=activeResult.dailyCalories?.[mondayIndex(state.end)]??activeResult.calories;
  const edited={...state.profile,goal:'lose',goalRatePercent:-0.5,energyAdjustmentPercent:15,distributionShares:[10,10,10,10,10,25,25],phaseMode:'open',phaseStart:null,durationWeeks:null,targetWeightKg:null,phaseStartWeightKg:null};
  const profileResponse=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,data:edited}});expect(profileResponse.ok(),await profileResponse.text()).toBeTruthy();
  const changed=await (await context.request.get('/api/state')).json();expect(changed.plans[0].id).toBe(active.id);
  const proposal=await (await context.request.get('/api/coach/preview')).json();expect(proposal.canAccept).toBeTruthy();expect(proposal.result.dailyCalories).toHaveLength(7);expect(proposal.result.dailyCalories.reduce((sum:number,value:number)=>sum+value,0)).toBe(proposal.result.weeklyCalories);
  await page.goto('/');
  // The waiting proposal makes a check-in due: it replaces the ring, and no target is shown until it is reviewed.
  const energyPanel=page.locator('.today-nutrition-card .swipe-carousel-slide:not([inert]) .energy-panel');
  await expect(energyPanel.getByRole('button',{name:'Review this week',exact:true})).toBeVisible();
  await expect(energyPanel.locator('.energy-ring')).toHaveCount(0);
  await expect(energyPanel.getByText('kcal target')).toHaveCount(0);
  expect(activeDaily).toBeGreaterThan(0);
  await resolveMissingDays(page);
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();const coachingCard=page.locator('.energy-progress-card');await coachingCard.scrollIntoViewIfNeeded();const cardTitle=coachingCard.locator('.swipe-carousel-title');
  // The card reopens on the view the person last chose, so walk forward from wherever it is.
  for(let step=0;step<6&&(await cardTitle.textContent())!=='Coaching guidance';step++){await coachingCard.getByRole('button',{name:/^Next view:/}).dispatchEvent('click');await page.waitForTimeout(200);}
  await expect(cardTitle).toHaveText('Coaching guidance');
  const acceptedResponse=await context.request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision:proposal.revision}});expect(acceptedResponse.ok(),await acceptedResponse.text()).toBeTruthy();
  state=await (await context.request.get('/api/state')).json();const nextResult=JSON.parse(state.plans[0].resultJson) as {calories:number;weeklyCalories:number;dailyCalories:number[]};expect(state.plans[0].id).not.toBe(active.id);expect(nextResult.dailyCalories).toEqual(proposal.result.dailyCalories);expect(nextResult.dailyCalories.reduce((sum,value)=>sum+value,0)).toBe(nextResult.weeklyCalories);
  await page.reload();await resolveMissingDays(page);await openSettingsSection(page,'General');await context.setOffline(true);
  await page.locator('#settings-weight-unit-lb').click();
  await page.locator('#settings-energy-unit-kj').click();await page.locator('#settings-height-unit-ft-in').click();
  await openSettingsSection(page,'Diary & coaching');await page.locator('#coaching-check-in-weekday').selectOption('5');
  await expect(page.locator('.settings-save-status')).toHaveCount(0);
  await page.reload();await resolveMissingDays(page);await openSettingsSection(page,'Diary & coaching');await expect(page.locator('#coaching-check-in-weekday')).toHaveValue('5');await openSettingsSection(page,'General');await expect(page.locator('#settings-weight-unit-lb')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#settings-energy-unit-kj')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#settings-height-unit-ft-in')).toHaveAttribute('aria-pressed','true');await expect(page.locator('.settings-save-status')).toHaveCount(0);
  await context.setOffline(false);await expect.poll(async()=>{const latest=await (await context.request.get('/api/state')).json();return latest.settings?.checkInWeekday===5&&latest.settings?.weightUnit==='lb'&&latest.settings?.energyUnit==='kj'&&latest.settings?.heightUnit==='ft-in';}).toBeTruthy();
  const afterSettings=await (await context.request.get('/api/state')).json();expect(afterSettings.profileRevision).toBe(state.profileRevision);expect(afterSettings.plans[0].id).toBe(state.plans[0].id);
  await page.reload();await resolveMissingDays(page);await openSettingsSection(page,'Diary & coaching');
  await page.locator('#coaching-check-in-weekday').selectOption('1');await expect.poll(async()=>{const latest=await (await context.request.get('/api/state')).json();return latest.settings?.checkInWeekday;}).toBe(1);
  await page.getByRole('button',{name:'Coach',exact:true}).click();await expect(page.getByText('kJ',{exact:true}).first()).toBeVisible();await expect(page.getByText(/lb/).first()).toBeVisible();await page.getByRole('button',{name:'Edit plan',exact:true}).click();await expect(page.getByLabel('Height (feet)',{exact:true})).toBeVisible();// The plan form opens at the latest weigh-in, shown in pounds.
  const latestWeigh=(await (await context.request.get('/api/state')).json()).weights.filter((w:{deleted?:boolean})=>!w.deleted).sort((a:{date:string},b:{date:string})=>a.date.localeCompare(b.date)).at(-1);
  await expect(page.getByLabel('Starting weight (lb)',{exact:true})).toHaveValue((latestWeigh.kg*2.2046226).toFixed(1));
  await page.reload();await resolveMissingDays(page);
  await openSettingsSection(page,'General');await page.locator('#settings-weight-unit-kg').click();await page.locator('#settings-energy-unit-kcal').click();await page.locator('#settings-height-unit-cm').click();await expect.poll(async()=>{const latest=await (await context.request.get('/api/state')).json();return latest.settings?.weightUnit==='kg'&&latest.settings?.energyUnit==='kcal'&&latest.settings?.heightUnit==='cm';}).toBeTruthy();
});

test('a stale retained day decision keeps the saved record without asking for review',async({page,context})=>{
  await signIn(context.request);
  let state=await (await context.request.get('/api/state')).json();
  const date=new Date(`${state.end}T00:00:00Z`);date.setUTCDate(date.getUTCDate()-1);const previousDate=date.toISOString().slice(0,10);
  const existing=state.days.find((day:{date:string;deleted:boolean})=>day.date===previousDate&&!day.deleted);
  const seeded=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:existing?.id??randomUUID(),kind:'day',expectedRevision:existing?.revision??0,data:{date:previousDate,status:'not_logged'}}});expect(seeded.ok(),await seeded.text()).toBeTruthy();
  state=await (await context.request.get('/api/state')).json();const day=state.days.find((item:{date:string;deleted:boolean})=>item.date===previousDate&&!item.deleted);expect(day).toBeTruthy();
  await page.goto('/');await resolveMissingDays(page);await page.getByRole('button',{name:'Food Log',exact:true}).click();await page.locator('.food-week-strip [aria-current="date"]').evaluate(element=>(element.previousElementSibling as HTMLElement).click());await page.getByRole('dialog').getByRole('button',{name:'Close dialog',exact:true}).click({timeout:5000}).catch(()=>{});const dayDecision=page.getByRole('group',{name:'Mark this day as'});await expect(dayDecision.getByRole('button',{name:'Not logged'})).toHaveAttribute('aria-pressed','true');
  await context.setOffline(true);await dayDecision.getByRole('button',{name:'Fasting'}).click();await expect(page.getByRole('button',{name:'Discard local edit',exact:true})).toHaveCount(0);
  const changed=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:day.id,kind:'day',expectedRevision:day.revision,data:{date:previousDate,status:'complete'}}});expect(changed.ok(),await changed.text()).toBeTruthy();
  await context.setOffline(false);await expect.poll(async()=>{const latest=await (await context.request.get('/api/state')).json();return latest.days.find((item:{date:string;deleted:boolean})=>item.date===previousDate&&!item.deleted).revision;}).toBeGreaterThan((await changed.json()).revision);
  await expect(page.locator('.sync-status')).toHaveCount(0);await expect(page.getByText(/needs review/)).toHaveCount(0);await expect(page.getByRole('button',{name:'Discard local edit',exact:true})).toHaveCount(0);
  const saved=await (await context.request.get('/api/state')).json();expect(saved.days.find((item:{date:string;deleted:boolean})=>item.date===previousDate&&!item.deleted).status).toBe('complete');
});



test('cached diary opens while the server sleeps and uploads retained food and weight on wake',async({page,context})=>{
  test.setTimeout(120000);
  await signIn(context.request);
  const initial=await (await context.request.get('/api/state')).json();
  if(!initial.profile)await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:initial.id,kind:'profile',expectedRevision:initial.profileRevision,data:{age:30,heightCm:175,weightKg:80,sex:'male',activity:1.4,goal:'maintain'}}});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  let release!:()=>void;const asleep=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/**',async route=>{
    if(route.request().url().endsWith('/auth/me'))await asleep;
    // The released handler can resume after unroute; a settled route is not a test failure.
    await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Server waking up'})}).catch(()=>{});
  });
  await page.reload();
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible({timeout:3000});
  await resolveMissingDays(page);
  await page.getByRole('button',{name:'Add entry',exact:true}).click();await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log food',exact:true}).click();
  await page.getByRole('button',{name:'Manual entry',exact:true}).click();
  await page.getByLabel('Food name',{exact:true}).fill('Server wake meal');
  await page.getByLabel('Calories (kcal)',{exact:true}).fill('400');
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();await page.getByRole('button',{name:'Log 1 food',exact:true}).click();await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Server wake meal',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Add entry',exact:true}).click();await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log weight',exact:true}).click();
  await page.getByLabel('Weight (kg)',{exact:true}).fill('80.6');
  await page.getByRole('button',{name:/Save weigh-in|Update weigh-in/}).click();
  release();await page.unroute('**/api/**');
  await expect.poll(async()=>{const state=await (await context.request.get('/api/state')).json();return state.entries.some((e:{name:string})=>e.name==='Server wake meal')&&state.weights.some((w:{kg:number})=>w.kg===80.6);},{timeout:45000}).toBeTruthy();
});

test('missed weight-only day asks once and keeps the weight after not logging',async({page,context})=>{
  await signIn(context.request);
  const latest=await (await context.request.get('/api/state')).json();
  if(!latest.profile){
    const profile=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:latest.id,kind:'profile',expectedRevision:latest.profileRevision,data:{age:30,heightCm:175,weightKg:80,sex:'male',activity:1.4,goal:'maintain'}}});
    expect(profile.ok(),await profile.text()).toBeTruthy();
  }
  await ensureAcceptedPlan(context.request);
  const date=new Date(Date.parse(latest.end)-86400000).toISOString().slice(0,10);
  const existingDay=latest.days.find((day:{date:string;deleted:boolean})=>day.date===date&&!day.deleted);
  const seededDay=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:existingDay?.id??randomUUID(),kind:'day',expectedRevision:existingDay?.revision??0,data:{date,status:'incomplete'}}});
  expect(seededDay.ok(),await seededDay.text()).toBeTruthy();
  const seededWeight=await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:randomUUID(),kind:'weight',expectedRevision:0,data:{date,kg:80.4}}});
  expect(seededWeight.ok(),await seededWeight.text()).toBeTruthy();
  await page.goto('/');
  // The question sits in the page: the Dashboard behind it stays usable and nothing opens over it.
  const review=page.getByRole('region',{name:`No food logged for ${longDate(date)}`});
  await expect(review).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Today',exact:true})).toBeVisible();
  await review.getByRole('button',{name:'Decide later'}).click();
  await expect(review).toBeHidden();
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Food Log',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Food Log',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  await expect(review).toBeHidden();
  await page.reload();
  await expect(review).toBeVisible();
  await review.getByRole('button',{name:/^Not logged/,exact:true}).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect.poll(async()=>{const state=await (await context.request.get('/api/state')).json();return state.days.some((d:{date:string;status:string})=>d.date===date&&d.status==='not_logged')&&state.weights.some((w:{date:string})=>w.date===date);}).toBeTruthy();
  await page.reload();await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  await expect(page.getByRole('dialog')).not.toBeVisible();
});


test('mobile scan shortcut supports food photos and label autofill before review',async({page,context})=>{
  test.setTimeout(120000);
  await signIn(context.request);
  const state=await (await context.request.get('/api/state')).json();
  if(!state.profile)await context.request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,data:{age:30,heightCm:175,weightKg:80,sex:'male',activity:1.4,goal:'maintain'}}});
  await ensureAcceptedPlan(context.request);
  await page.setViewportSize({width:390,height:900});await page.goto('/');
  await resolveMissingDays(page);
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('button',{name:'Scan food or label',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Log food',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Analyze',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Analyze meal',exact:true})).toBeVisible();
  const modes:string[]=[];
  await page.route('**/api/scans',async route=>{
    const input=route.request().postDataJSON();modes.push(input.mode);
    expect(input.imageBase64).toBeTruthy();
    await route.fulfill({contentType:'application/json',body:JSON.stringify({id:input.id,status:'complete',resultJson:JSON.stringify({foods:[{name:input.mode==='label'?'Label yoghurt':'Photo meal',quantity:100,unit:'g',calories:120,protein:6,carbs:15,fat:4,fiber:null,notes:'Per 100 g'}],questions:[],explanation:'Review the quantity and nutrients.'})})});
  });
  for(const mode of ['photo','label']){
  await page.getByRole('group',{name:'How would you like to log?',exact:true}).getByRole('button',{name:mode==='label'?'Nutrition label':'Meal photo',exact:true}).click();
    await expect(page.locator('.ai-capture')).toBeVisible();
    await expect(page.locator('input[type="file"]')).toHaveAttribute('capture','environment');
    await page.locator('input[type="file"]').setInputFiles('public/icon-512.png');
    // The preview must decode, not just exist: the prepared photo is bare base64.
    await expect.poll(()=>page.locator('.ai-photo-preview img').evaluate((img:HTMLImageElement)=>img.complete?img.naturalWidth:0)).toBeGreaterThan(0);
    await page.getByRole('button',{name:mode==='label'?'Analyze label':'Analyze meal',exact:true}).click();
    const foodName=mode==='label'?'Label yoghurt':'Photo meal';
    if(mode==='photo'){
      await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();
      const row=page.locator('.batch-food').filter({hasText:foodName});
      const surface=row.locator('.batch-food-summary');
      const box=(await surface.boundingBox())!;
      await page.mouse.move(box.x+box.width*.8,box.y+box.height/2);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width*.2,box.y+box.height/2,{steps:6});
      await page.mouse.up();
      await row.locator('.batch-food-actions').getByRole('button',{name:'Edit',exact:true}).click();
      await expect(page.getByLabel('Calories (kcal)',{exact:true})).toHaveValue('120');
      await expect(page.getByLabel('Fiber (g)',{exact:true})).toHaveValue('');
      await page.getByRole('button',{name:'Save changes',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();
      await expect(row).not.toHaveClass(/actions-open/);
      // The swipe-only actions also open from the keyboard below the expanded tier.
      await surface.focus();
      await page.keyboard.press('Enter');
      await expect(row).toHaveClass(/actions-open/);
      await expect(surface).toHaveAttribute('aria-expanded','true');
      await page.keyboard.press('Escape');
      await expect(row).not.toHaveClass(/actions-open/);
      await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();
      const boxAfter=(await surface.boundingBox())!;
      await page.mouse.move(boxAfter.x+boxAfter.width*.8,boxAfter.y+boxAfter.height/2);
      await page.mouse.down();
      await page.mouse.move(boxAfter.x+boxAfter.width*.2,boxAfter.y+boxAfter.height/2,{steps:6});
      await page.mouse.up();
      await row.locator('.batch-food-actions').getByRole('button',{name:'Remove '+foodName,exact:true}).click();
      await expect(row).toHaveCount(0);
      await page.getByRole('button',{name:'Add more food'}).click();
      await page.getByRole('button',{name:'Analyze',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Analyze meal',exact:true})).toBeVisible();
    }else{
      await expect(page.getByLabel('Calories (kcal)',{exact:true})).toHaveValue('120');
      await expect(page.getByLabel('Fiber (g)',{exact:true})).toHaveValue('');
      await page.getByLabel('Calories (kcal)',{exact:true}).fill('135');
      await page.getByRole('button',{name:'Add to batch',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Batch (1 food)'})).toBeVisible();
    }
  }
  expect(modes).toEqual(['photo','label']);
  await page.getByRole('button',{name:'Log 1 food',exact:true}).click();
  await expect.poll(async()=>{const state=await (await context.request.get('/api/state')).json();return state.entries.some((e:{name:string;calories:number;source:string})=>e.name==='Label yoghurt'&&e.calories===135&&e.source==='AI label estimate');}).toBeTruthy();
});


test('an open offline diary completes its logged day after local midnight',async({page,context})=>{
  test.setTimeout(120000);
  await signIn(context.request);await page.clock.install();await page.goto('/');await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(page.getByText('Still logging',{exact:true})).toBeVisible();
  await context.setOffline(true);
  await page.clock.fastForward(24*60*60*1000);
  // A past day with food completes automatically.
  await expect(page.locator('.food-day-summary').getByText('Complete',{exact:true})).toBeVisible();
  await expect(page.getByRole('group',{name:'Mark this day as'})).toHaveCount(0);
});

test('AI description errors appear inside CardFeedback above modal actions on phones and clear on edit',async({page,context})=>{
  await signIn(context.request);
  await page.setViewportSize({width:390,height:900});
  await page.route('**/api/scans*',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    await route.fulfill({
      status:200,
      contentType:'application/json',
      body:JSON.stringify({
        id:'00000000-0000-0000-0000-000000000999',
        status:'complete',
        resultJson:JSON.stringify({
          foods:[],
          questions:[],
          explanation:'Could not identify the exact drink from that description; please specify milk tea or fruit tea.'
        })
      })
    });
  });
  await page.goto('/');
  await page.getByRole('button',{name:/Add/}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await page.getByRole('button',{name:'Analyze',exact:true}).click();
  const field=page.getByLabel('Meal description and portions');
  await field.fill('chagee large cup, normal sweet');
  await page.getByRole('button',{name:'Analyze meal',exact:true}).click();

  const modal=page.getByRole('dialog',{name:'Log food'});
  const feedback=modal.locator('.ai-logging-form .card-feedback');
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText('Could not estimate meal');
  await expect(feedback).toContainText('Could not identify the exact drink from that description');
  await expect(modal.getByText('Scan failed. Try again.')).toHaveCount(0);

  const feedbackBox=(await feedback.boundingBox())!;
  const actionsBox=(await modal.locator('.ai-logging-form .modal-actions').boundingBox())!;
  expect(feedbackBox.y+feedbackBox.height).toBeLessThanOrEqual(actionsBox.y+1);
  const quickAddButton=feedback.getByRole('button',{name:'Quick add',exact:true});
  expect((await quickAddButton.boundingBox())!.height).toBeGreaterThanOrEqual(43.99);
  expect((await modal.getByRole('button',{name:'Try again',exact:true}).boundingBox())!.height).toBeGreaterThanOrEqual(43.99);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();

  await field.fill('chagee jasmine green milk tea large');
  await expect(feedback).toHaveCount(0);
  await expect(modal.getByRole('button',{name:'Analyze meal',exact:true})).toBeVisible();
});

test('in-flight AI meal analysis shows a quiet inline leave-later hint without redundant status text',async({page,context})=>{
  await signIn(context.request);
  let releaseScan:(()=>void)|undefined;
  const scanHeld=new Promise<void>(resolve=>{releaseScan=resolve;});
  await page.route('**/api/scans*',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    await scanHeld;
    await route.fulfill({
      status:200,
      contentType:'application/json',
      body:JSON.stringify({
        id:'00000000-0000-0000-0000-000000000998',
        status:'complete',
        resultJson:JSON.stringify({
          foods:[{name:'Zongzi',quantity:2,unit:'serving',portionLabel:'piece',portionGrams:150,calories:520,protein:16,carbs:78,fat:15}],
          questions:[],
          explanation:''
        })
      })
    });
  });

  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  await page.getByRole('button',{name:/Add/}).first().click();
  await page.getByRole('dialog',{name:'Add'}).getByRole('button',{name:'Log food'}).click();
  await page.getByRole('button',{name:'Analyze',exact:true}).click();
  await page.getByLabel('Meal description and portions').fill('粽子 x 2');
  await page.getByRole('button',{name:'Analyze meal',exact:true}).click();

  const modal=page.getByRole('dialog',{name:'Log food'});
  const hint=modal.locator('.ai-logging-form .modal-actions .ai-form-hint');
  const submit=modal.getByRole('button',{name:'Analyzing meal…',exact:true});
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('You can leave and return later.');
  await expect(submit).toBeVisible();
  await expect(modal.locator('.ai-logging-form .notice')).toHaveCount(0);
  await expect(modal.getByText(/Estimating nutrients/)).toHaveCount(0);

  // Desktop: hint sits beside the action button on the same row.
  const desktopHintBox=(await hint.boundingBox())!;
  const desktopButtonBox=(await submit.boundingBox())!;
  expect(desktopHintBox.x+desktopHintBox.width).toBeLessThan(desktopButtonBox.x);
  expect(Math.abs((desktopHintBox.y+desktopHintBox.height/2)-(desktopButtonBox.y+desktopButtonBox.height/2))).toBeLessThan(12);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();

  // Phone: hint stacks cleanly above the sticky full-width action button.
  await page.setViewportSize({width:390,height:844});
  const phoneHintBox=(await hint.boundingBox())!;
  const phoneButtonBox=(await submit.boundingBox())!;
  expect(phoneHintBox.y+phoneHintBox.height).toBeLessThanOrEqual(phoneButtonBox.y+1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();

  releaseScan?.();
  await expect(page.getByRole('dialog',{name:/Batch/})).toBeVisible();
});
