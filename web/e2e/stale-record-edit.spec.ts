import {expect,test,type BrowserContext,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {nextSave,savedRecord,savedRecords,saveElsewhere,signIn} from './helpers/otherDevice';
import {todayInTestZone} from './helpers/seed';

const date=todayInTestZone();

/** Runs the app's own reconnect wake-up, which fetches whatever another device saved. */
async function refreshBehindDialog(page:Page){
  const refreshed=page.waitForResponse('**/api/bootstrap');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await refreshed;
}

test('a diary entry edited from an open dialog cannot replace a newer version from another device',async({page,context,request})=>{
  await signIn(context,request,'stale-entry');
  const id=randomUUID(),item={date,name:'Stale edit toast',calories:300,quantity:1,unit:'serving',time:'11:00'};
  const opened=await saveElsewhere(context.request,'entry',id,0,item);
  await page.goto('/food-log');
  const card=page.locator('.food-time-card').filter({hasText:item.name});
  await card.click();
  const calories=page.getByLabel('Calories (kcal)',{exact:true});
  await expect(calories).toHaveValue('300');

  await saveElsewhere(context.request,'entry',id,opened,{...item,calories:350});
  await refreshBehindDialog(page);
  await expect(card).toContainText('350');
  await expect(calories).toHaveValue('300');

  await calories.fill('420');
  await page.getByRole('button',{name:'Save changes'}).click();
  const sent=nextSave(page,'entry');
  await page.getByRole('button',{name:'Dismiss notice'}).click();
  const response=await sent;
  expect(response.request().postDataJSON()).toMatchObject({recordId:id,expectedRevision:opened,data:{calories:420}});
  expect(response.status()).toBe(409);
  await expect(page.getByRole('button',{name:'Review 1 change'})).toBeVisible();
  expect(await savedRecord(context,'entry',id)).toMatchObject({calories:350});
});

test('a saved food edited from an open dialog cannot replace a newer version from another device',async({page,context,request})=>{
  await signIn(context,request,'stale-food');
  const id=randomUUID(),item={name:'Stale edit granola',calories:400,protein:10,fat:12,carbs:60,fiber:7,source:'manual',servingGrams:100,favourite:false,ingredientsJson:'[]',portionsJson:'[]',cookedYieldGrams:null};
  const opened=await saveElsewhere(context.request,'food',id,0,item);
  const editFood=page.getByRole('button',{name:`Edit ${item.name}`,exact:true});
  const openLibrary=async()=>{
    await page.goto('/');
    await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
    await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log food',exact:true}).click();
    await page.getByRole('button',{name:'Your foods',exact:true}).click();
    await expect(editFood).toBeVisible();
  };
  await openLibrary();

  // The library kept on this device opens at once and can be edited while its newer copy is still on the way.
  await saveElsewhere(context.request,'food',id,opened,{...item,calories:450});
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/foods',async route=>{await gate;await route.continue();});
  await openLibrary();
  await editFood.click();
  const calories=page.getByLabel(/^Calories/);
  await expect(calories).toHaveValue('400');
  const refreshed=page.waitForResponse('**/api/foods');
  release();
  expect((await refreshed).status()).toBe(200);

  await calories.fill('420');
  const sent=nextSave(page,'food');
  await page.getByRole('button',{name:'Save custom food',exact:true}).click();
  const response=await sent;
  expect(response.request().postDataJSON()).toMatchObject({recordId:id,expectedRevision:opened,data:{calories:420}});
  expect(response.status()).toBe(409);
  expect(await savedRecord(context,'food',id)).toMatchObject({calories:450});
});

async function latestWeighIn(page:Page,context:BrowserContext){
  const weight=(await savedRecords(context,'weight')).find(row=>row.date===date)!;
  await page.goto('/weight');
  const row=page.locator('.weigh-in-list .weigh-in-row').first();
  await row.scrollIntoViewIfNeeded();
  await row.getByRole('button',{name:/^More actions for weigh-in from /}).click();
  return weight;
}

test('a weigh-in edited from an open dialog cannot replace a newer version from another device',async({page,context,request})=>{
  await signIn(context,request,'stale-weight');
  const weight=await latestWeighIn(page,context);
  await page.getByRole('button',{name:'Edit weigh-in',exact:true}).click();
  const kg=page.getByLabel('Weight (kg)',{exact:true});
  await expect(kg).toHaveValue('80.5');

  await saveElsewhere(context.request,'weight',weight.id,weight.revision,{date,kg:79.4});
  await refreshBehindDialog(page);

  await kg.fill('81.2');
  const sent=nextSave(page,'weight');
  await page.getByRole('button',{name:'Update weigh-in',exact:true}).click();
  const response=await sent;
  expect(response.request().postDataJSON()).toMatchObject({recordId:weight.id,expectedRevision:weight.revision,data:{kg:81.2}});
  expect(response.status()).toBe(409);
  await expect(page.getByRole('button',{name:'Review 1 change'})).toBeVisible();
  expect(await savedRecord(context,'weight',weight.id)).toMatchObject({kg:79.4});
});

test('a weigh-in deletion confirmed for an older value does not remove a newer one',async({page,context,request})=>{
  await signIn(context,request,'stale-weight-delete');
  const weight=await latestWeighIn(page,context);
  await page.getByRole('button',{name:'Delete weigh-in',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Delete weigh-in?',exact:true});
  await expect(dialog).toContainText('80.5');

  await saveElsewhere(context.request,'weight',weight.id,weight.revision,{date,kg:79.4});
  await refreshBehindDialog(page);

  await dialog.getByRole('button',{name:'Delete weigh-in',exact:true}).click();
  const sent=nextSave(page,'weight');
  await page.getByRole('button',{name:'Dismiss notice'}).click();
  const response=await sent;
  expect(response.request().postDataJSON()).toMatchObject({recordId:weight.id,expectedRevision:weight.revision,delete:true});
  expect(response.status()).toBe(409);
  expect(await savedRecord(context,'weight',weight.id)).toMatchObject({kg:79.4,deleted:false});
});

test('a second edit opened before this device\'s own first edit was acknowledged still saves without a review',async({page,context,request})=>{
  await signIn(context,request,'own-second-edit');
  const id=randomUUID(),item={date,name:'Own edit toast',calories:300,quantity:1,unit:'serving',time:'11:00'};
  await saveElsewhere(context.request,'entry',id,0,item);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.goto('/food-log');
  await page.route('**/api/sync',async route=>{await gate;await route.continue();});
  const card=page.locator('.food-time-card').filter({hasText:item.name});
  const calories=page.getByLabel('Calories (kcal)',{exact:true});
  const edit=async(value:string)=>{
    await calories.fill(value);
    await page.getByRole('button',{name:'Save changes'}).click();
  };
  await card.click();
  await edit('320');
  await page.getByRole('button',{name:'Dismiss notice'}).click();
  await card.click();
  await expect(calories).toHaveValue('320');

  // The first edit is acknowledged, and the server's own copy of the row arrives, while the second dialog is open.
  const refreshed=page.waitForResponse('**/api/bootstrap');
  release();
  await refreshed;
  const first=await savedRecord(context,'entry',id);
  expect(first).toMatchObject({calories:320});
  await edit('340');
  const sent=nextSave(page,'entry');
  await page.getByRole('button',{name:'Dismiss notice'}).click();
  const response=await sent;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toMatchObject({expectedRevision:first.revision,data:{calories:340}});
  expect(await savedRecord(context,'entry',id)).toMatchObject({calories:340});
});
