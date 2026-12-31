import {expect,test,type Page} from '@playwright/test';
import {testOrigin,todayInTestZone} from './helpers/seed';
import {swipe} from './helpers/touch';

const headers={Origin:testOrigin,'X-Nutrition-Request':'1'};
const today=todayInTestZone();

async function openPace(page:Page,user:string,goal:'lose'|'gain',goalRatePercent:number){
  const seeded=await page.context().request.post('/api/auth/dev-seed',{headers,data:{username:user,acceptPlan:true,
    profile:{dateOfBirth:'1996-03-14',age:30,heightCm:180,weightKg:75,sex:'male',activity:1.4,goal,maintenance:2500,goalRatePercent,timeZone:'Asia/Kuala_Lumpur',
      phaseMode:'weight',phaseStart:today,phaseStartWeightKg:75,targetWeightKg:goal==='lose'?70:80,distributionShares:null},
    weights:[{date:today,kg:75}]}});
  expect(seeded.ok(),await seeded.text()).toBeTruthy();
  await page.goto('/');
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  for(const step of ['Activity','Goal','Details','Pace'])await page.getByRole('button',{name:`Next: ${step}`,exact:true}).click();
  const slider=page.getByRole('slider',{name:'Weekly weight change'});
  await expect(slider).toBeVisible();
  // The step slides in; a finger aimed before it settles lands beside the thumb.
  await slider.evaluate(async element=>{await Promise.all(document.getAnimations().filter(item=>item.effect instanceof KeyframeEffect&&item.effect.target?.contains(element)).map(item=>item.finished.catch(()=>undefined)));});
  return slider;
}

test('a drag that ends near a recommended end rests on it, and rests on round values elsewhere',async({page})=>{
  const slider=await openPace(page,'pace-touch','lose',-0.477);
  await expect(slider).toHaveAttribute('aria-valuenow','-0.477');
  const box=(await slider.boundingBox())!;
  const at=(rate:number)=>({x:box.x+(rate+1.5)/1.4*box.width,y:box.y+box.height/2});
  // Let go a little short of each end, as a finger does.
  await swipe(page,at(-0.2),at(-0.47));
  await expect(slider).toHaveAttribute('aria-valuenow','-0.5');
  await swipe(page,at(-0.5),at(-0.965));
  await expect(slider).toHaveAttribute('aria-valuenow','-1');
  await swipe(page,at(-1),at(-0.743));
  await expect(slider).toHaveAttribute('aria-valuenow','-0.75');
});

test('the recommended ends can be pressed, and − and + move an uneven pace to round ones',async({page})=>{
  const slider=await openPace(page,'pace-press','lose',-0.477);
  const range=page.getByRole('group',{name:'Recommended range'});
  await page.getByRole('button',{name:'Decrease by 0.01',exact:true}).tap();
  await expect(slider).toHaveAttribute('aria-valuenow','-0.48');
  const fast=range.getByRole('button',{name:'Set to −1%',exact:true}),gentle=range.getByRole('button',{name:'Set to −0.5%',exact:true});
  await fast.tap();
  await expect(slider).toHaveAttribute('aria-valuenow','-1');
  await expect(fast).toHaveAttribute('aria-pressed','true');
  await gentle.tap();
  await expect(slider).toHaveAttribute('aria-valuenow','-0.5');
  await expect(fast).toHaveAttribute('aria-pressed','false');
  for(const end of [fast,gentle]){const target=(await end.boundingBox())!;expect(target.width).toBeGreaterThanOrEqual(44);expect(target.height).toBeGreaterThanOrEqual(44);}
  // Each end stands under its own place on the track.
  const box=(await slider.boundingBox())!,end=(await gentle.boundingBox())!;
  expect(Math.abs(end.x+end.width/2-(box.x+box.width/1.4))).toBeLessThan(2);
});

test('a gain catches on its own recommended ends, and the note stays on one line at any pace',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  const slider=await openPace(page,'pace-gain','gain',0.15);
  const box=(await slider.boundingBox())!;
  const at=(rate:number)=>({x:box.x+(rate-0.05)/0.7*box.width,y:box.y+box.height/2});
  await swipe(page,at(0.15),at(0.235));
  await expect(slider).toHaveAttribute('aria-valuenow','0.25');
  await swipe(page,at(0.25),at(0.53));
  await expect(slider).toHaveAttribute('aria-valuenow','0.5');
  const note=page.locator('#goal-rate-hint');
  const heights=new Set<number>();
  for(const rate of [0.05,0.15,0.35,0.7]){
    await swipe(page,at(0.4),at(rate));
    await expect(slider).toHaveAttribute('aria-valuenow',String(rate));
    heights.add(Math.round((await note.boundingBox())!.height));
  }
  expect([...heights]).toHaveLength(1);
  expect([...heights][0]).toBeLessThan(28);

  // The narrowest phone keeps − and + inside the track's width.
  await page.setViewportSize({width:320,height:700});
  const track=(await slider.boundingBox())!,plus=(await page.getByRole('button',{name:'Increase by 0.01',exact:true}).boundingBox())!;
  expect(plus.x+plus.width).toBeLessThanOrEqual(track.x+track.width+1);
});
