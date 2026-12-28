import {expect,test} from '@playwright/test';
import {nextSave,savedRecords,saveElsewhere} from './helpers/otherDevice';
import {seedMobileUser,todayInTestZone} from './helpers/seed';

test('today’s food is saved without reading the diary again, and a relaunch only asks whether it changed',async({page,context,request})=>{
  const name='Reread porridge';
  await context.addCookies((await seedMobileUser(request,'diary-rereads',[{name,time:'08:00',calories:300}])).cookies);
  const reads:number[]=[];
  page.on('response',response=>{if(new URL(response.url()).pathname==='/api/bootstrap')reads.push(response.status());});
  await page.goto('/food-log');
  const card=page.locator('.food-time-card').filter({hasText:name});
  await expect(card).toContainText('300');
  await expect.poll(()=>reads).toEqual([200]);

  await card.click();
  await page.getByLabel('Calories (kcal)',{exact:true}).fill('420');
  await page.getByRole('button',{name:'Save changes'}).click();
  const saved=nextSave(page,'entry');
  await page.getByRole('button',{name:'Dismiss notice'}).click();
  expect((await saved).status()).toBe(200);
  await expect(card).toContainText('420');
  await page.waitForTimeout(1500);
  expect(reads).toEqual([200]);

  await page.reload();
  await expect(card).toContainText('420');
  await expect.poll(()=>reads).toEqual([200,304]);

  // A change from another device is the answer that brings the diary back in full.
  const row=(await savedRecords(context,'entry')).find(entry=>entry.name===name&&entry.date===todayInTestZone())!;
  await saveElsewhere(context.request,'entry',row.id,row.revision,{...row,calories:510});
  await page.reload();
  await expect(card).toContainText('510');
  expect(reads).toEqual([200,304,200]);
});
