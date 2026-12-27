import {expect,test,type APIRequestContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {bodyRecords,mockBodyRecords} from './helpers/bodyRecords';
import {seedMobileUser,testOrigin} from './helpers/seed';

const headers={Origin:testOrigin,'X-Nutrition-Request':'1'};
const previews=process.env.NUTRITION_PREVIEW_DIR;
let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{session=await seedMobileUser(request,'maintenance-gallery',[]);});
test.beforeEach(async({context,page})=>{
  await context.addCookies(session.cookies);
  await page.emulateMedia({reducedMotion:'reduce'});
});

async function propose(request:APIRequestContext,changes:Record<string,unknown>){
  const state=await (await request.get('/api/state')).json();
  const saved=await request.post('/api/sync',{headers,data:{id:randomUUID(),kind:'profile',recordId:state.id,
    expectedRevision:state.profileRevision,data:{...state.profile,...changes}}});
  expect(saved.ok(),await saved.text()).toBeTruthy();
  return (await request.get('/api/coach/preview')).json();
}

async function accept(request:APIRequestContext,revision:number){
  const accepted=await request.post('/api/coach/accept',{headers,data:{id:randomUUID(),revision}});
  expect(accepted.ok(),await accepted.text()).toBeTruthy();
}

test('the weight band follows the accepted maintenance target',async({page,context})=>{
  const request=context.request;
  await page.goto('/weight');
  const card=page.locator('.weight-progress-card');
  await expect(card.getByRole('img',{name:/Trend weight chart/})).toBeVisible();
  await expect(card.getByText('Current maintenance range')).toHaveCount(0);

  const maintenance=await propose(request,{targetWeightKg:81});
  await accept(request,maintenance.revision);
  await page.reload();
  const key=card.getByRole('list',{name:'Weight chart key'});
  const band=card.getByRole('img',{name:/Trend weight chart/}).locator('.weight-maintenance-band');
  await expect(key).toContainText('Current maintenance range 80.3–81.7 kg');
  await expect(band).toBeVisible();
  for(const width of [1440,768,390]){
    await page.setViewportSize({width,height:1000});
    for(const theme of ['light','dark']){
      await page.evaluate(value=>{document.documentElement.dataset.theme=value;},theme);
      await expect(band).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
      if(previews&&width===1440&&theme==='light')await card.screenshot({path:join(previews,'nutrition-maintenance-chart.png')});
    }
  }

  const cut=await propose(request,{goal:'lose',phaseMode:'weight',phaseStartWeightKg:81,targetWeightKg:77,goalRatePercent:-0.5,energyAdjustmentPercent:15});
  await page.reload();
  await expect(card.getByRole('img',{name:/Current maintenance range/})).toBeVisible();
  await accept(request,cut.revision);
  await page.reload();
  await expect(card.getByRole('img',{name:/Trend weight chart/})).toBeVisible();
  await expect(card.locator('.weight-maintenance-band')).toHaveCount(0);
});

test('a past gallery photo displays the same record’s measurements',async({page})=>{
  await mockBodyRecords(page,null);
  const records=bodyRecords.filter(record=>record.photos.length).map((record,index)=>index===2?{...record,measurements:{}}:record);
  await page.route(/\/api\/body-records\?.*photosOnly=true/,route=>route.fulfill({json:{records,nextCursor:null,hasMore:false}}));
  const sampleImage=process.env.NUTRITION_PREVIEW_PHOTO;
  if(sampleImage)await page.route(/\/api\/photos\/[^/]+\/content/,route=>route.fulfill({path:sampleImage,contentType:'image/png'}));
  await page.setViewportSize({width:1440,height:1000});
  await page.goto('/body');
  await page.getByRole('button',{name:'Open gallery',exact:true}).click();
  await page.getByRole('button',{name:'View photo set from Sep 5, 2026',exact:true}).click();
  const viewer=page.locator('.body-viewer-panel');
  const angles=viewer.getByRole('group',{name:'Photo angle'});
  const photo=viewer.getByRole('img',{name:'Front physique photo from Sep 5, 2026'});
  const measurements=viewer.locator('.body-measurement-summary');
  await expect(photo).toBeVisible();
  await expect(measurements).toContainText('83.5');
  await expect(measurements).toContainText('20%');
  // Same-day weight readings carry no date of their own, and dates never show as raw ISO strings.
  const readings=measurements.getByRole('definition');
  await expect(readings.first()).toBeVisible();
  await expect(measurements).not.toContainText(/\d{4}-\d{2}-\d{2}/);
  await expect(measurements).not.toContainText('From ');
  for(const width of [1440,768,390]){
    await page.setViewportSize({width,height:1000});
    for(const theme of ['light','dark']){
      await page.evaluate(value=>{document.documentElement.dataset.theme=value;},theme);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
      const [photoBox,measurementsBox,angleBox]=await Promise.all([photo.boundingBox(),measurements.boundingBox(),angles.boundingBox()]);
      expect(photoBox).not.toBeNull();
      expect(measurementsBox).not.toBeNull();
      expect(angleBox).not.toBeNull();
      expect(photoBox!.y-(angleBox!.y+angleBox!.height)).toBeGreaterThanOrEqual(24);
      const selected=angles.getByRole('button',{name:'Front',exact:true});
      const selectionColors=await selected.evaluate(button=>{
        const swatch=button.parentElement!.querySelector('.selection-indicator-marker')!;
        const style=getComputedStyle(swatch);
        // The quiet pill of every switch that sits over what it changes.
        const thumb=document.documentElement.dataset.theme==='dark'?'--raised':'--well';
        return [style.backgroundColor,style.getPropertyValue(thumb).trim()].map(color=>{
          const canvas=document.createElement('canvas').getContext('2d')!;
          canvas.fillStyle=color;
          return canvas.fillStyle;
        });
      });
      expect(selectionColors[0]).toBe(selectionColors[1]);
      // The frame stays 3:4 whatever the photo's own shape (the default mock photo is square).
      expect(Math.abs(photoBox!.width/photoBox!.height-3/4)).toBeLessThanOrEqual(.01);
      if(width>=1024){
        // The quiet switch is as wide as its words and sits centred over the photo.
        expect(angleBox!.width).toBeLessThanOrEqual(photoBox!.width);
        expect(Math.abs((angleBox!.x+angleBox!.width/2)-(photoBox!.x+photoBox!.width/2))).toBeLessThanOrEqual(1);
        // The measurements card spans exactly the photo's height beside it.
        expect(Math.abs(measurementsBox!.y-photoBox!.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(measurementsBox!.height-photoBox!.height)).toBeLessThanOrEqual(1);
      }
      if(width>=640)expect(measurementsBox!.x).toBeGreaterThan(photoBox!.x);
      else expect(measurementsBox!.y).toBeGreaterThan(photoBox!.y+photoBox!.height);
      if(previews&&width!==768)await viewer.screenshot({
        path:join(previews,`nutrition-gallery-${theme==='light'?'day':'night'}${width===390?'-phone':''}.png`),
        style:'.app-shell > .sidebar { visibility: hidden; }'
      });
    }
  }
  await page.getByRole('button',{name:'Older set',exact:true}).click();
  await expect(viewer.getByRole('img',{name:'Front physique photo from Jul 20, 2026'})).toBeVisible();
  await expect(measurements).toContainText('No measurements recorded for this photo set.');
  await expect(measurements).not.toContainText('83.5');
  await page.getByRole('button',{name:'Edit record',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Edit body record'}).getByLabel('Waist', {exact:false})).toBeVisible();
});
