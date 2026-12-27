import {test,expect,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';
import {UNDO_WINDOW_MS} from '../src/lib/heldMutations';

// Back must unwind the innermost surface first and never leave the app from a
// page, popover, or dialog step. page.goBack() is the same history traversal
// the Android shell performs for its hardware Back button.
let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'mobile-back-user',[
    {name:'Overnight oats',time:'08:00',calories:410},
    {name:'Chicken rice bowl',time:'13:00',calories:620},
  ]);
});

test.beforeEach(async({context,page})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
});

const heading=(page:Page,name:string)=>page.getByRole('heading',{name,exact:true,level:1});

test('Back returns through visited pages to the Dashboard',async({page})=>{
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(heading(page,'Food Log')).toBeVisible();
  await page.getByRole('button',{name:'Coach',exact:true}).click();
  await expect(heading(page,'Coach')).toBeVisible();

  await page.goBack();
  await expect(heading(page,'Food Log')).toBeVisible();
  await page.goBack();
  await expect(heading(page,'Dashboard')).toBeVisible();
});

test('each Dashboard tile opens its own page, and Back returns to the same place on the Dashboard',async({page})=>{
  for(const [tile,name,path] of [[/^This week: /,'Energy','/energy'],[/^(Trend weight|Weight): /,'Weight','/weight'],[/^(Steps today|Next workout|Activity)/,'Activity','/activity'],[/^Body measurements and photos/,'Body','/body']] as const){
    const button=page.getByRole('button',{name:tile});
    await button.scrollIntoViewIfNeeded();
    // The place it was tapped at: a tap first scrolls its tile out from under the dock.
    const tapped=page.evaluate(()=>new Promise<number>(resolve=>addEventListener('click',()=>resolve(scrollY),{capture:true,once:true})));
    await button.tap();
    const scrolled=await tapped;
    await expect(heading(page,name)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(path);
    // The page belongs to the Dashboard, so the dock keeps it marked.
    await expect(page.locator('.nav-mobile-items').getByRole('button',{name:'Dashboard',exact:true})).toHaveAttribute('aria-current','page');
    if(name==='Weight')await page.getByRole('button',{name:'Back to Dashboard',exact:true}).tap();
    else await page.goBack();
    await expect(heading(page,'Dashboard')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    await expect.poll(async()=>Math.abs(await page.evaluate(()=>scrollY)-scrolled)).toBeLessThanOrEqual(2);
  }
});

test('Back leaves selection mode before it leaves the Food Log',async({page})=>{
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await page.getByRole('button',{name:'Day options',exact:true}).click();
  await page.getByRole('menuitem',{name:'Bulk select',exact:true}).click();
  await expect(page.getByRole('button',{name:'Done selecting',exact:true})).toBeVisible();

  await page.goBack();
  await expect(page.getByRole('button',{name:'Day options',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Done selecting',exact:true})).toBeHidden();
  await expect(heading(page,'Food Log')).toBeVisible();

  await page.goBack();
  await expect(heading(page,'Dashboard')).toBeVisible();
});

test('Back steps out of a food dialog step before closing the dialog',async({page})=>{
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const logDialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await expect(logDialog).toBeVisible();
  await logDialog.getByRole('button',{name:'Quick add',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Quick add',exact:true})).toBeVisible();

  await page.goBack();
  await expect(logDialog).toBeVisible();

  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(heading(page,'Food Log')).toBeVisible();
});

test('Back closes an open date popover without leaving the page',async({page})=>{
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await page.getByRole('button',{name:'Choose food date',exact:true}).click();
  const calendar=page.getByRole('dialog',{name:'Food date',exact:true});
  await expect(calendar).toBeVisible();

  await page.goBack();
  await expect(calendar).toBeHidden();
  await expect(heading(page,'Food Log')).toBeVisible();
});

test('weigh-in deletion needs confirmation, can be undone, and persists after the undo window',async({page})=>{
  await page.getByRole('button',{name:/^(Trend weight|Weight): /}).click();
  const rows=page.locator('.weight-history-card .weigh-in-row');
  await expect(rows.first()).toBeVisible();
  const before=await rows.count();
  const trigger=rows.first().getByRole('button',{name:/^More actions for weigh-in from /});
  const openDelete=async()=>{
    await trigger.click();
    await page.getByRole('button',{name:'Delete weigh-in',exact:true}).click();
  };

  await openDelete();
  const confirmation=page.getByRole('dialog',{name:'Delete weigh-in?',exact:true});
  await expect(confirmation).toBeVisible();
  await expect(rows).toHaveCount(before);
  await page.goBack();
  await expect(confirmation).toBeHidden();
  await expect(trigger).toBeFocused();
  await openDelete();
  await confirmation.getByRole('button',{name:'Delete weigh-in',exact:true}).click();
  const undo=page.locator('.undo-toast');
  await expect(undo).toContainText('weigh-in');
  await expect(rows).toHaveCount(before-1);
  await undo.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(rows).toHaveCount(before);

  await openDelete();
  await confirmation.getByRole('button',{name:'Delete weigh-in',exact:true}).click();
  await expect(rows).toHaveCount(before-1);
  await expect(undo).toBeHidden({timeout:UNDO_WINDOW_MS+5000});
  await page.reload();
  await expect(rows).toHaveCount(before-1);
});
