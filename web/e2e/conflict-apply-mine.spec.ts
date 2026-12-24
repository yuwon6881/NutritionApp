import {expect,test,type BrowserContext,type Locator,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {nextSave,openWithQueuedEdits,savedRecord,savedRecords,saveElsewhere,signIn} from './helpers/otherDevice';
import {debugScreenshot} from './helpers/screenshots';
import {todayInTestZone} from './helpers/seed';

const today=todayInTestZone();
const daysAgo=(days:number)=>new Date(Date.parse(today)-days*86400000).toISOString().slice(0,10);
const granola={name:'Reviewed granola',calories:400,protein:10,fat:12,carbs:60,fiber:7,source:'manual',servingGrams:100,favourite:false,barcode:null,ingredientsJson:'[]',portionsJson:'[]',cookedYieldGrams:null};

async function openReview(page:Page){
  await page.getByRole('button',{name:'Review 1 change',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Review sync conflicts'});
  await dialog.getByRole('button',{name:'Resolve this change'}).click();
  return dialog;
}

/** Every line and action of an open review stays readable and tappable at each layout tier, in both themes. */
async function expectReviewFits(page:Page,dialog:Locator,review:Locator,name:string){
  for(const theme of ['light','dark'] as const)for(const width of [390,768,1440]){
    await page.emulateMedia({colorScheme:theme});
    await page.setViewportSize({width,height:844});
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    expect(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
    for(const action of await review.getByRole('button').all()){
      const box=await action.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(width<1024?43.99:35.99);
      expect(box!.x+box!.width).toBeLessThanOrEqual(width);
      // A label squeezed onto several lines makes its button taller than one line of text needs.
      expect(box!.height).toBeLessThanOrEqual(56);
    }
    await debugScreenshot(page,{path:`test-results/conflict-${name}-${theme}-${width}.png`});
  }
}

async function weighInOn(context:BrowserContext,date:string){
  return (await savedRecords(context,'weight')).find(row=>row.date===date&&!row.deleted)!;
}

test('a saved-food edit in conflict is compared and applied over the newer version',async({page,context,request})=>{
  await signIn(context,request,'apply-food');
  const id=randomUUID(),opened=await saveElsewhere(context.request,'food',id,0,granola);
  const newer=await saveElsewhere(context.request,'food',id,opened,{...granola,calories:450});
  await openWithQueuedEdits(page,context,[{kind:'food',recordId:id,expectedRevision:opened,delete:false,data:{...granola,calories:420,favourite:true}}]);

  const dialog=await openReview(page);
  await expect(dialog.getByText(/^My edit · Reviewed granola · 420 kcal \/ 100 g .*Favourite$/)).toBeVisible();
  await expect(dialog.getByText(/^Saved version · Reviewed granola · 450 kcal \/ 100 g .*Not a favourite$/)).toBeVisible();
  const sent=nextSave(page,'food');
  await dialog.getByRole('button',{name:'Apply mine'}).click();
  const response=await sent;
  expect(response.request().postDataJSON()).toMatchObject({recordId:id,expectedRevision:newer,data:{calories:420}});
  expect(response.status()).toBe(200);
  await expect(dialog.getByText('All edits reviewed.')).toBeVisible();
  expect(await savedRecord(context,'food',id)).toMatchObject({calories:420,favourite:true});
});

test('a weigh-in edit applies only over the version that was shown',async({page,context,request})=>{
  await signIn(context,request,'apply-weight');
  const opened=await weighInOn(context,today);
  const newer=await saveElsewhere(context.request,'weight',opened.id,opened.revision,{date:today,kg:79.4});
  await openWithQueuedEdits(page,context,[{kind:'weight',recordId:opened.id,expectedRevision:opened.revision,delete:false,data:{date:today,kg:81.2,context:null,source:'manual'}}]);

  const dialog=await openReview(page);
  await expect(dialog.getByText(/^My edit · 81\.2 kg/)).toBeVisible();
  await expect(dialog.getByText(/^Saved version · 79\.4 kg/)).toBeVisible();

  // A third change lands while the comparison is on screen: the user has not seen it, so it must not be replaced.
  await saveElsewhere(context.request,'weight',opened.id,newer,{date:today,kg:78.8});
  const refused=nextSave(page,'weight');
  await dialog.getByRole('button',{name:'Apply mine'}).click();
  expect((await refused).request().postDataJSON()).toMatchObject({expectedRevision:newer});
  expect((await refused).status()).toBe(409);
  expect(await savedRecord(context,'weight',opened.id)).toMatchObject({kg:78.8});

  await dialog.getByRole('button',{name:'Resolve this change'}).click();
  await expect(dialog.getByText(/^Saved version · 78\.8 kg/)).toBeVisible();
  const accepted=nextSave(page,'weight');
  await dialog.getByRole('button',{name:'Apply mine'}).click();
  expect((await accepted).status()).toBe(200);
  expect(await savedRecord(context,'weight',opened.id)).toMatchObject({kg:81.2});
});

test('a weigh-in date change names the weigh-in it would replace before it is applied',async({page,context,request})=>{
  await signIn(context,request,'apply-weight-move');
  const from=daysAgo(3),to=daysAgo(1);
  const source=await weighInOn(context,from),target=await weighInOn(context,to);
  await saveElsewhere(context.request,'weight',source.id,source.revision,{date:from,kg:79.4});
  await saveElsewhere(context.request,'weight',target.id,target.revision,{date:to,kg:77.7});
  await openWithQueuedEdits(page,context,[{kind:'weight_move',recordId:source.id,expectedRevision:source.revision,delete:false,
    data:{date:to,kg:81.2,context:null,source:'manual',sourceDate:from,destinationId:target.id,destinationRevision:target.revision}}]);

  const dialog=await openReview(page);
  await expect(dialog.getByText(/^My edit · 81\.2 kg .* moved from /)).toBeVisible();
  await expect(dialog.getByText(/^Saved version · 79\.4 kg/)).toBeVisible();
  await expect(dialog.getByText(/^Also replaced by mine · 77\.7 kg/)).toBeVisible();
  await expectReviewFits(page,dialog,dialog.getByRole('listitem'),'date-change');
  const sent=nextSave(page,'weight_move');
  await dialog.getByRole('button',{name:'Apply mine'}).click();
  expect((await sent).status()).toBe(200);
  expect(await weighInOn(context,from)).toBeUndefined();
  expect(await weighInOn(context,to)).toMatchObject({kg:81.2});
});

test('a new weigh-in for a date another device already filled becomes an edit of that weigh-in',async({page,context,request})=>{
  await signIn(context,request,'apply-weight-new');
  const existing=await weighInOn(context,today);
  await openWithQueuedEdits(page,context,[{kind:'weight',recordId:randomUUID(),expectedRevision:0,delete:false,data:{date:today,kg:81.2,context:null,source:'manual'}}]);

  const dialog=await openReview(page);
  await expect(dialog.getByText(/^Saved version · 80\.5 kg/)).toBeVisible();
  const sent=nextSave(page,'weight');
  await dialog.getByRole('button',{name:'Apply mine'}).click();
  expect((await sent).status()).toBe(200);
  expect(await savedRecord(context,'weight',existing.id)).toMatchObject({kg:81.2,deleted:false});
});

test('a deleted record and a deletion can only be discarded, with the reason, at every width and theme',async({page,context,request})=>{
  await signIn(context,request,'apply-blocked');
  const id=randomUUID(),opened=await saveElsewhere(context.request,'food',id,0,granola);
  await saveElsewhere(context.request,'food',id,opened,granola,true);
  const weight=await weighInOn(context,today);
  await saveElsewhere(context.request,'weight',weight.id,weight.revision,{date:today,kg:79.4});
  await openWithQueuedEdits(page,context,[
    {kind:'food',recordId:id,expectedRevision:opened,delete:false,data:{...granola,calories:420}},
    {kind:'weight',recordId:weight.id,expectedRevision:weight.revision,delete:true,data:{date:today,kg:80.5}},
  ]);

  await page.getByRole('button',{name:'Review 2 changes',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Review sync conflicts'});
  const deletion=dialog.getByRole('listitem').filter({hasText:'Weigh-in change'});
  await deletion.getByRole('button',{name:'Resolve this change'}).click();
  await expect(deletion.getByText(/This deletion was not sent because the weigh-in changed on another device/)).toBeVisible();
  await expect(deletion.getByRole('button',{name:'Apply mine'})).toHaveCount(0);
  await deletion.getByRole('button',{name:'Cancel'}).click();

  const edit=dialog.getByRole('listitem').filter({hasText:granola.name});
  await edit.getByRole('button',{name:'Resolve this change'}).click();
  const reason=edit.getByText('This food was deleted on another device, so there is no saved version to apply your edit to.');
  await expect(edit.getByText(/^My edit · Reviewed granola · 420 kcal/)).toBeVisible();
  await expect(edit.getByRole('button',{name:'Apply mine'})).toHaveCount(0);
  await expect(reason).toBeVisible();
  await expectReviewFits(page,dialog,edit,'deleted-food');
  await edit.getByRole('button',{name:'Keep saved version'}).click();
  await expect(edit).toHaveCount(0);
});
