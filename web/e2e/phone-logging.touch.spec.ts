import {test,expect,type Locator,type Page} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';
import {centerOf,swipe} from './helpers/touch';

// Logging food with a thumb: what Back gives back, what stays in sight, and what answers at once.
let session:Awaited<ReturnType<typeof seedMobileUser>>;
test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'phone-logging-user',[
    {name:'Overnight oats',time:'08:00',calories:410},
    {name:'Chicken rice bowl',time:'13:00',calories:620},
    {name:'Papaya',time:'16:30',calories:90},
  ]);
});
test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const provider=(food:Record<string,unknown>)=>({name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g',...food});
const card=(page:Page,name:string)=>page.locator('.food-time-card').filter({has:page.getByRole('heading',{name,exact:true})});
const bar=(page:Page)=>page.getByRole('toolbar',{name:'Bulk selection actions'});

async function openFoodLog(page:Page){
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(card(page,'Papaya')).toBeVisible();
}
async function openLogFood(page:Page){
  await openFoodLog(page);
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await expect(dialog.getByLabel('Search term',{exact:true})).toBeVisible();
  return dialog;
}
async function tap(page:Page,target:Locator){
  const point=await centerOf(target);
  await page.touchscreen.tap(point.x,point.y);
}
async function selectTwoAndCopy(page:Page){
  await page.getByRole('button',{name:'Day options',exact:true}).click();
  await page.getByRole('menuitem',{name:'Bulk select',exact:true}).click();
  await card(page,'Chicken rice bowl').click();
  await card(page,'Papaya').click();
  await bar(page).getByRole('button',{name:/^Copy 2/}).click();
  await expect(bar(page)).toContainText('2 foods copied');
}

test('a review shows the whole name, and its calories and macros stay in sight under it',async({page})=>{
  const name='Greek style yoghurt with honey, toasted almonds and a layer of wild blueberries';
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[provider({name,calories:1250,protein:102.5,carbs:110.4,fat:38.2,portions:[{label:'1 pot',grams:100}]})]}));
  await page.setViewportSize({width:320,height:568});
  const dialog=await openLogFood(page);
  await dialog.getByLabel('Search term',{exact:true}).fill('yoghurt');
  await dialog.getByRole('button',{name:new RegExp(`^${name}`)}).click();
  const review=page.getByRole('dialog',{name:'Review food',exact:true});
  const heading=review.getByRole('heading',{name,exact:true});
  await expect(heading).toBeVisible();
  expect(await heading.evaluate(node=>node.scrollWidth<=node.clientWidth+1&&getComputedStyle(node).textOverflow!=='ellipsis'&&node.getBoundingClientRect().height>30)).toBe(true);
  const figures=review.locator('.review-food-pinned');
  for(const text of ['1,250','Protein','102.5 g','Carbs','110.4 g','Fat','38.2 g'])await expect(figures.getByText(text,{exact:true})).toBeVisible();
  // Scrolled to the button, the figures are still on screen and nothing runs past the edge.
  await review.getByRole('button',{name:'Add to batch',exact:true}).scrollIntoViewIfNeeded();
  await review.locator('.modal-body').evaluate(body=>{body.scrollTop=body.scrollHeight;});
  await expect(figures.getByText('102.5 g',{exact:true})).toBeInViewport({ratio:1});
  expect(await review.locator('.modal-body').evaluate(body=>body.scrollWidth<=body.clientWidth+1)).toBe(true);
  // Large text moves the macros to a line of their own instead of cutting them.
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  expect(await figures.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
});

test('leaving a changed batch food asks first, and keeps the batch',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[provider({})]}));
  const dialog=await openLogFood(page);
  await dialog.getByLabel('Search term',{exact:true}).fill('egg');
  await dialog.getByRole('button',{name:'Add Boiled egg to batch',exact:true}).click();
  await dialog.getByRole('button',{name:'View batch, 1 food',exact:true}).click();
  const batch=page.getByRole('dialog',{name:'Batch (1 food)',exact:true});
  const row=batch.locator('.batch-food').filter({hasText:'Boiled egg'});
  const edit=async()=>{
    const box=(await row.locator('.batch-food-summary').boundingBox())!;
    await swipe(page,{x:box.x+box.width-60,y:box.y+25},{x:box.x+box.width-180,y:box.y+25});
    await row.locator('.batch-food-actions').getByRole('button',{name:'Edit',exact:true}).click();
  };
  await edit();
  await batch.getByLabel('Quantity',{exact:true}).fill('3');
  await page.goBack();
  const question=page.getByRole('alertdialog',{name:'Discard changes?'});
  await expect(question).toBeVisible();
  await question.getByRole('button',{name:'Keep editing',exact:true}).click();
  await expect(batch.getByLabel('Quantity',{exact:true})).toHaveValue('3');
  // The arrow in the header asks the same, and leaves the food as it was.
  await batch.getByRole('button',{name:'Back',exact:true}).click();
  await question.getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(row).toContainText('78');
  await expect(batch.getByRole('button',{name:'Log 1 food',exact:true})).toBeVisible();
  // Nothing changed, nothing asked.
  await edit();
  await page.goBack();
  await expect(question).toHaveCount(0);
  await expect(batch.getByRole('button',{name:'Log 1 food',exact:true})).toBeVisible();
  await batch.getByRole('button',{name:'Clear batch',exact:true}).click();
  await page.getByRole('dialog',{name:'Clear this batch?'}).getByRole('button',{name:'Clear batch',exact:true}).click();
});

test('Back from copied foods returns to the selection, then leaves it',async({page})=>{
  await openFoodLog(page);
  await selectTwoAndCopy(page);
  await page.goBack();
  await expect(bar(page)).toContainText('2 selected');
  await expect(card(page,'Papaya')).toHaveAttribute('data-selected','true');
  await page.goBack();
  await expect(bar(page)).toBeHidden();
  await expect(page.getByRole('heading',{name:'Food Log',exact:true,level:1})).toBeVisible();
});

test('copying several foods names them all and keeps each one’s time',async({page})=>{
  await openFoodLog(page);
  await selectTwoAndCopy(page);
  await bar(page).getByRole('button',{name:'Paste to date and time',exact:true}).click();
  const copy=page.getByRole('dialog',{name:'Copy 2 foods',exact:true});
  const keep=copy.getByRole('checkbox',{name:'Keep original time for each food'});
  await expect(keep).toBeChecked();
  await expect(copy.locator('.time-input-field')).toHaveCount(0);
  // One time for all of them is the other choice, and a tap anywhere on it opens the picker.
  await keep.uncheck();
  await tap(page,copy.getByRole('spinbutton',{name:'Minutes'}));
  await expect(page.getByRole('dialog',{name:/time/i}).filter({hasText:'Done'}).last()).toBeVisible();
  await page.getByRole('button',{name:'Done',exact:true}).last().click();
  await keep.check();
  await copy.getByRole('button',{name:'Copy',exact:true}).click();
  await expect(copy).toHaveCount(0);
  await expect(page.locator('.undo-toast')).toContainText('Pasted 2 foods');
  await expect(card(page,'Chicken rice bowl')).toHaveCount(2);
  await expect(page.locator('[data-time-row="13:00"]').locator('.food-time-card').filter({hasText:'Chicken rice bowl'})).toHaveCount(2);
  await expect(page.locator('.food-time-card').filter({hasText:'Papaya'})).toHaveCount(2);
  await page.locator('.undo-toast').getByRole('button',{name:'Undo',exact:true}).click();
  await expect(card(page,'Papaya')).toHaveCount(1);
});

test('Back from Move’s date and time returns to the choices',async({page})=>{
  await openFoodLog(page);
  await page.getByRole('button',{name:'Day options',exact:true}).click();
  await page.getByRole('menuitem',{name:'Bulk select',exact:true}).click();
  await card(page,'Papaya').click();
  await bar(page).getByRole('button',{name:'Move selected food',exact:true}).click();
  const choices=page.getByRole('dialog',{name:'Move Papaya',exact:true});
  const custom=page.getByRole('dialog',{name:'Choose date and time',exact:true});
  await choices.getByRole('button',{name:/Date and time/}).click();
  await expect(custom).toBeVisible();
  await page.goBack();
  await expect(choices).toBeVisible();
  await choices.getByRole('button',{name:/Date and time/}).click();
  await custom.getByLabel('Move to time (optional)',{exact:true}).fill('21:30');
  await page.goBack();
  await page.getByRole('alertdialog',{name:'Discard changes?'}).getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(choices).toBeVisible();
  await page.goBack();
  await expect(choices).toHaveCount(0);
  await expect(bar(page)).toContainText('1 selected');
  // Leaving by a button leaves no empty Back behind, from the choices or from the step after them.
  await bar(page).getByRole('button',{name:'Move selected food',exact:true}).click();
  await choices.getByRole('button',{name:/Date and time/}).click();
  await custom.getByRole('button',{name:'Close dialog',exact:true}).click();
  await expect(custom).toHaveCount(0);
  await page.goBack();
  await expect(bar(page)).toBeHidden();
  await expect(page.getByRole('heading',{name:'Food Log',exact:true,level:1})).toBeVisible();
});

test('Quick add can be taken back',async({page})=>{
  await openFoodLog(page);
  await page.getByRole('button',{name:'Add entry',exact:true}).click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Quick add',exact:true}).click();
  const quick=page.getByRole('dialog',{name:'Quick add',exact:true});
  await quick.getByLabel('Calories (kcal)',{exact:true}).fill('333');
  await quick.getByLabel('Name',{exact:true}).fill('Snack by guess');
  await quick.getByRole('button',{name:'Add entry',exact:true}).click();
  await expect(card(page,'Snack by guess')).toBeVisible();
  const undo=page.locator('.undo-toast');
  await expect(undo).toContainText('Logged Snack by guess');
  await undo.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(card(page,'Snack by guess')).toHaveCount(0);
});
