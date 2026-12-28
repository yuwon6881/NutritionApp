import {debugScreenshot} from './helpers/screenshots';
import {test,expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signIn} from './signIn';
import {ensureAcceptedPlan} from './helpers/acceptedPlan';
import {openSettingsSection,type SettingsSectionName} from './helpers/settings';

async function openSettings(page:Page,section:SettingsSectionName='General'){
  await page.route('**/api/notifications/status*',route=>route.fulfill({json:{
    configured:true,thisDeviceSubscribed:true,reminderEnabled:true,weekday:1,localTime:'08:00',timeZoneId:'Asia/Kuala_Lumpur'
  }}));
  await page.route('**/api/notifications/check-in-reminder',route=>route.fulfill({json:{
    enabled:true,weekday:1,localTime:'08:00',timeZoneId:'Asia/Kuala_Lumpur'
  }}));
  await signIn(page);
  const state=await (await page.request.get('/api/state')).json();
  if(!state.profile){
    const response=await page.request.post('/api/sync',{
      headers:{Origin:new URL(page.url()).origin,'X-Nutrition-Request':'1'},
      data:{id:randomUUID(),kind:'profile',recordId:state.id,expectedRevision:0,delete:false,data:{
        dateOfBirth:'1996-03-14',age:30,heightCm:170,weightKg:81,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',energyAdjustmentPercent:0
      }}
    });
    expect(response.ok(),await response.text()).toBeTruthy();
    await page.reload();
  }
  await ensureAcceptedPlan(page.request);
  await page.reload();
  await openSettingsSection(page,section);
}

test('rapid offline preferences survive reload and sync without overwriting each other',async({page,context})=>{
  await openSettings(page);
  const initial=await (await context.request.get('/api/state')).json();
  const reset=await context.request.post('/api/sync',{
    headers:{Origin:new URL(page.url()).origin,'X-Nutrition-Request':'1'},
    data:{id:randomUUID(),kind:'settings',recordId:initial.id,expectedRevision:initial.settings.revision,
      delete:false,data:{weightUnit:'kg',energyUnit:'kcal',heightUnit:'cm',checkInWeekday:1}}
  });
  expect(reset.ok(),await reset.text()).toBeTruthy();
  await page.reload();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await expect(page.locator('#settings-weight-unit-lb')).toBeVisible();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await context.setOffline(true);
  // All handlers see the same render, while IndexedDB commits serialize afterwards.
  await page.evaluate(()=>{
    for(const id of ['settings-weight-unit-lb','settings-energy-unit-kj','settings-height-unit-ft-in']){
      document.getElementById(id)!.click();
    }
  });
  // The check-in day lives in another section; it is changed while the unit writes may still be saving.
  await openSettingsSection(page,'Diary & coaching');
  await page.locator('#coaching-check-in-weekday').selectOption('5');
  const assertPreferences=async()=>{
    await openSettingsSection(page,'Diary & coaching');
    await expect(page.locator('#coaching-check-in-weekday')).toHaveValue('5');
    await openSettingsSection(page,'General');
    for(const id of ['settings-weight-unit-lb','settings-energy-unit-kj','settings-height-unit-ft-in']){
      await expect(page.locator(`#${id}`)).toHaveAttribute('aria-pressed','true');
    }
  };
  await assertPreferences();
  await page.reload();
  await assertPreferences();
  await context.setOffline(false);
  await expect.poll(async()=>{
    const state=await (await context.request.get('/api/state')).json();
    return {
      weightUnit:state.settings.weightUnit,energyUnit:state.settings.energyUnit,
      heightUnit:state.settings.heightUnit,checkInWeekday:state.settings.checkInWeekday
    };
  }).toEqual({weightUnit:'lb',energyUnit:'kj',heightUnit:'ft-in',checkInWeekday:5});
});

for(const theme of ['light','dark'])test(`${theme} 1440: reminder day and time share a row and open the app time picker`,async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.addInitScript(value=>localStorage.setItem('nutrition-theme',value),theme);
  await openSettings(page,'Notifications');
  const day=page.locator('.notification-schedule-fields .field').first();
  const time=page.locator('.notification-schedule-fields .time-picker-field');
  await time.scrollIntoViewIfNeeded();
  const [dayBox,timeBox]=[(await day.boundingBox())!,(await time.boundingBox())!];
  expect(Math.abs(dayBox.y-timeBox.y)).toBeLessThan(2);
  expect(Math.abs(dayBox.width-timeBox.width)).toBeLessThan(2);

  // The whole field opens the picker, not only its clock icon.
  await time.locator('.custom-time-display').click();
  const picker=page.getByRole('dialog',{name:'Choose Time',exact:true});
  await expect(picker).toBeVisible();
  await debugScreenshot(page,{animations:'disabled',path:`artifacts/settings-controls/${theme}-1440-reminder.png`});
  // Clicking an hour previews inside the popover without applying until Done is pressed.
  await picker.getByRole('listbox',{name:'Hour'}).getByRole('button',{name:'09',exact:true}).click();
  await expect(picker.locator('.custom-time-current')).toHaveText('09:00 AM');
  await expect(page.locator('#nutrition-checkin-reminder-time')).toHaveValue('08:00');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(page.locator('#nutrition-checkin-reminder-time')).toHaveValue('08:00');

  await time.locator('.custom-time-display').click();
  await expect(picker).toBeVisible();
  await picker.getByRole('listbox',{name:'Hour'}).getByRole('button',{name:'09',exact:true}).click();
  await picker.getByRole('button',{name:'Done',exact:true}).click();
  await expect(picker).toHaveCount(0);
  await expect(page.locator('#nutrition-checkin-reminder-time')).toHaveValue('09:00');
});

test('390: reminder fields stack and stay inside the page',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await openSettings(page,'Notifications');
  const day=page.locator('.notification-schedule-fields .field').first();
  const time=page.locator('.notification-schedule-fields .time-picker-field');
  await time.scrollIntoViewIfNeeded();
  expect((await time.boundingBox())!.y).toBeGreaterThan((await day.boundingBox())!.y+20);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await debugScreenshot(page,{animations:'disabled',path:'artifacts/settings-controls/390-reminder.png'});
});

for(const width of [320,373]){
  test(`${width}: setting switches keep room beside every word and line up down the card`,async({page})=>{
    await page.setViewportSize({width,height:900});
    await openSettings(page);
    const switches=()=>page.locator('.setting-row .segmented-control').evaluateAll(controls=>controls.map(control=>{
      const box=control.getBoundingClientRect(),row=control.closest('.setting-row')!.querySelector('.setting-row-label')!.getBoundingClientRect();
      const words=[...control.querySelectorAll('button')].map(button=>{
        const range=document.createRange();range.selectNodeContents(button);
        return Math.round((button.getBoundingClientRect().width-range.getBoundingClientRect().width)/2*10)/10;
      });
      return {id:control.id,left:box.left,right:box.right,besideName:box.top<row.bottom,slides:control.hasAttribute('data-tight'),room:Math.min(...words)};
    }));
    const general=await switches();
    expect(general.map(item=>item.id)).toEqual(['settings-theme','settings-weight-unit','settings-energy-unit','settings-height-unit']);
    // This browser's scrollbar takes 10 of the 320 px, too few for name and switch: there they all drop under their names together.
    for(const item of general)expect(item,JSON.stringify(item)).toMatchObject({besideName:width>320||general[0].besideName,slides:false});
    for(const edge of ['left','right'] as const)expect(Math.max(...general.map(item=>item[edge]))-Math.min(...general.map(item=>item[edge]))).toBeLessThanOrEqual(1);
    await debugScreenshot(page,{animations:'disabled',path:`artifacts/settings-controls/${width}-general.png`});
    await openSettingsSection(page,'Diary & coaching');
    await expect(page.locator('#settings-weight-goal-metric')).toBeVisible();
    const diary=await switches();
    // Both rows explain themselves, so their choices take the whole line under the words.
    for(const item of diary)expect(item,JSON.stringify(item)).toMatchObject({besideName:false,slides:false});
    expect(Math.abs((diary[0].right-diary[0].left)-(diary[1].right-diary[1].left))).toBeLessThanOrEqual(1);
    for(const item of [...general,...diary])expect(item.room,JSON.stringify(item)).toBeGreaterThanOrEqual(11.5);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await debugScreenshot(page,{animations:'disabled',path:`artifacts/settings-controls/${width}-coaching.png`});
  });
}

test('1440: coaching setting controls share one width',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await openSettings(page,'Diary & coaching');
  const basis=page.locator('#settings-weight-goal-metric');
  const checkIn=page.locator('.setting-row-control .field').filter({has:page.locator('#coaching-check-in-weekday')});
  await checkIn.scrollIntoViewIfNeeded();
  const [basisBox,checkInBox]=[(await basis.boundingBox())!,(await checkIn.boundingBox())!];
  expect(Math.abs(basisBox.width-checkInBox.width)).toBeLessThan(2);
  await debugScreenshot(page,{animations:'disabled',path:'artifacts/settings-controls/1440-coaching.png'});
});

test('personal API tokens can be created and revoked in Settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page,'Connected apps');
  await page.getByRole('button', { name: 'Manage tokens' }).click();
  const name = 'Muse browser test';
  const details = page.getByRole('textbox', { name: 'Token name' });
  await details.fill(name);
  const create = page.getByRole('button', { name: 'Create token' });
  await create.scrollIntoViewIfNeeded();
  expect(await create.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return rect.width > 0 && rect.height >= (innerWidth < 1024 ? 44 : 34) && !!hit && element.contains(hit);
  })).toBe(true);
  await create.click();
  const secret = page.getByRole('textbox', { name: 'Token', exact: true });
  await expect(secret).toHaveValue(/nut_pat_[a-f0-9]{64}/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await secret.scrollIntoViewIfNeeded();
  await debugScreenshot(page,{ path: test.info().outputPath('token-created.png') });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(secret).toHaveCount(0);
  await expect(page.getByText('Read only', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Revoke ' + name }).click();
  await page.getByRole('button', { name: 'Confirm revoke ' + name }).click();
  await expect(page.getByRole('textbox', { name: 'Token name' })).toBeVisible();
});
