import {expect,type Page} from '@playwright/test';

export type SettingsSectionName='General'|'Diary & coaching'|'Notifications'|'Connected apps'|'This device';

/** Settings is a menu of sections: beside the open one from 1024 px, on its own page below that. */
export async function openSettingsSection(page:Page,name:SettingsSectionName){
  await page.getByRole('button',{name:'Settings',exact:true}).first().click();
  await page.getByRole('navigation',{name:'Settings sections'}).getByRole('button',{name,exact:true}).click();
  await expect(page.locator('.settings-section').getByRole('heading',{name,exact:true}).first()).toBeVisible();
}
