import {test,expect,type Page,type Route} from '@playwright/test';
import {seedMobileUser} from './helpers/seed';

// A search that finishes with nothing says so and offers a way on; one that is still being typed, is under way
// or has failed never claims that there is no such food.
let session:Awaited<ReturnType<typeof seedMobileUser>>;

test.beforeAll(async({request})=>{
  session=await seedMobileUser(request,'food-search-empty-user',[
    {name:'Overnight oats',time:'08:00',calories:410},
    {name:'Chicken rice bowl',time:'13:00',calories:620},
  ]);
});

test.beforeEach(async({context})=>{await context.addCookies(session.cookies);});

const egg={name:'Boiled egg',calories:155,protein:13,carbs:1.1,fat:11,fiber:0,source:'Open Food Facts',servingGrams:100,portions:[{label:'1 egg',grams:50}],code:null,basis:'per100g'};
const searched=(route:Route)=>new URL(route.request().url()).searchParams.get('q');
const noMatch=(page:Page)=>page.locator('.food-no-match');

async function openSearch(page:Page){
  await page.goto('/');
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await page.getByRole('button',{name:'Log food',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await expect(dialog.getByLabel('Search term',{exact:true})).toBeVisible();
  return dialog;
}

test('a finished search with no match names the words and keeps them through manual entry',async({page})=>{
  const calls:(string|null)[]=[];
  await page.route('**/api/foods/search?**',route=>{calls.push(searched(route));return route.fulfill({json:[]});});
  // About what is left of a small phone once its keyboard is open.
  await page.setViewportSize({width:360,height:430});
  const dialog=await openSearch(page);
  const search=dialog.getByLabel('Search term',{exact:true});
  await search.fill('kuey teow kerang');
  // Both are read in one frame, because the sheet may still be sliding in.
  const gap=()=>dialog.evaluate(sheet=>sheet.querySelector('.food-entry-shortcuts')!.getBoundingClientRect().top-sheet.querySelector('#food-search-input')!.getBoundingClientRect().top);
  const before=await gap();
  await expect(noMatch(page)).toHaveCount(0);
  await expect(noMatch(page)).toContainText('No foods match “kuey teow kerang”');
  // Spoken once, from the region that also counts results.
  await expect(dialog.getByRole('status').filter({hasText:'No foods match “kuey teow kerang”'})).toHaveCount(1);
  await expect(search).toBeFocused();
  // Nothing above the message moves for it, and its way on is in reach above the keyboard.
  expect(Math.abs(await gap()-before)).toBeLessThan(1);
  const add=dialog.getByRole('button',{name:'Add it yourself',exact:true});
  await expect(add).toBeInViewport({ratio:1});
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(43.99);

  await add.click();
  const review=page.getByRole('dialog',{name:'Review food',exact:true});
  await expect(review.getByLabel('Food name',{exact:true})).toHaveValue('kuey teow kerang');
  await page.goBack();
  await expect(dialog.getByLabel('Search term',{exact:true})).toHaveValue('kuey teow kerang');
  await expect(noMatch(page)).toContainText('No foods match “kuey teow kerang”');
  expect(calls).toEqual(['kuey teow kerang']);
});

test('the message waits for the answer and never blinks between letters',async({page})=>{
  let release=()=>{};
  await page.route('**/api/foods/search?**',async route=>{
    if(searched(route)==='laksa z')await new Promise<void>(resolve=>{release=resolve;});
    await route.fulfill({json:searched(route)==='egg'?[egg]:[]});
  });
  const dialog=await openSearch(page);
  const search=dialog.getByLabel('Search term',{exact:true});
  await search.fill('laksa');
  await expect(noMatch(page)).toContainText('No foods match “laksa”');

  // Typing on takes it away at once, and it stays away while the next search is under way.
  await search.fill('laksa z');
  await expect(noMatch(page)).toHaveCount(0);
  await expect(page.getByRole('status',{name:'Searching',exact:true})).toBeVisible();
  await expect(noMatch(page)).toHaveCount(0);
  release();
  await expect(noMatch(page)).toContainText('No foods match “laksa z”');

  // Deleting back through words that were searched before does not flash their answer.
  await page.evaluate(()=>{
    const shown:string[]=[];
    (window as unknown as {shownMessages:string[]}).shownMessages=shown;
    new MutationObserver(()=>{const text=document.querySelector('.food-no-match')?.textContent;if(text)shown.push(text);}).observe(document.body,{childList:true,subtree:true,characterData:true});
  });
  await search.focus();
  await page.keyboard.press('End');
  await Promise.all(['Backspace','Backspace','Backspace'].map(key=>page.keyboard.press(key)));
  await expect(search).toHaveValue('laks');
  expect((await page.evaluate(()=>(window as unknown as {shownMessages:string[]}).shownMessages)).filter(text=>text.includes('“laksa”'))).toEqual([]);

  // Fewer letters than a search needs, and a search that finds something, show no message.
  await search.fill('la');
  await page.waitForTimeout(1100);
  await expect(noMatch(page)).toHaveCount(0);
  await search.fill('egg');
  await expect(dialog.getByRole('button',{name:'Boiled egg',exact:true})).toBeVisible();
  await expect(noMatch(page)).toHaveCount(0);
});

test('a failed search says what went wrong, not that there is no such food',async({page})=>{
  let reachable=false;
  await page.route('**/api/foods/search?**',route=>reachable?route.fulfill({json:[]}):route.abort('internetdisconnected'));
  const dialog=await openSearch(page);
  const search=dialog.getByLabel('Search term',{exact:true});
  await search.fill('durian crepe');
  await expect(dialog.getByRole('alert')).toContainText('Food lookup failed');
  await expect(noMatch(page)).toHaveCount(0);
  reachable=true;
  await search.press('Enter');
  await expect(noMatch(page)).toContainText('No foods match “durian crepe”');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('the keyboard search key answers two letters, and long words stay inside a narrow phone',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[]}));
  await page.setViewportSize({width:320,height:640});
  const dialog=await openSearch(page);
  const search=dialog.getByLabel('Search term',{exact:true});
  await search.fill('zq');
  await search.press('Enter');
  await expect(noMatch(page)).toContainText('No foods match “zq”');
  await expect(search).toHaveAttribute('maxlength','100');
  await search.fill('w'.repeat(100));
  await expect(noMatch(page)).toContainText(`“${'w'.repeat(40)}…”`);
  expect(await page.locator('.food-modal .modal-body').evaluate(body=>body.scrollWidth<=body.clientWidth)).toBe(true);
  const title=(await noMatch(page).locator('.empty-state-title').boundingBox())!;
  expect(title.x).toBeGreaterThanOrEqual(0);
  expect(title.x+title.width).toBeLessThanOrEqual(320);
});

test('an ingredient search with no match says so without offering a manual entry',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:[]}));
  const dialog=await openSearch(page);
  await dialog.getByRole('button',{name:'Your foods',exact:true}).click();
  await dialog.getByRole('button',{name:'New recipe',exact:true}).click();
  await page.getByRole('button',{name:'Add ingredient',exact:true}).click();
  await page.getByLabel('Search ingredients').fill('saffron dust');
  await expect(noMatch(page)).toContainText('No foods match “saffron dust”');
  await expect(page.getByRole('button',{name:'Add it yourself',exact:true})).toHaveCount(0);
});

test('Your foods searches under every filter and hands its words to the food search',async({page})=>{
  await page.route('**/api/foods/search?**',route=>route.fulfill({json:searched(route)==='egg'?[egg]:[]}));
  const dialog=await openSearch(page);
  await dialog.getByRole('button',{name:'Your foods',exact:true}).click();
  const own=dialog.getByLabel('Find your food',{exact:true});
  await dialog.getByRole('button',{name:'Choose foods to show',exact:true}).click();
  await page.getByRole('option',{name:'Recent',exact:true}).click();
  await expect(dialog.getByRole('button',{name:/^Chicken rice bowl,/})).toBeVisible();
  await own.fill('oats');
  await expect(dialog.getByRole('button',{name:/^Overnight oats,/})).toBeVisible();
  await expect(dialog.getByRole('button',{name:/^Chicken rice bowl,/})).toHaveCount(0);

  // Two letters are too few for the food search, so only the message shows.
  await own.fill('zq');
  await expect(dialog.getByText('No matching recent foods',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Search all foods',exact:true})).toHaveCount(0);

  await own.fill('egg');
  await dialog.getByRole('button',{name:'Search all foods',exact:true}).click();
  await expect(dialog.getByLabel('Search term',{exact:true})).toHaveValue('egg');
  await expect(dialog.getByRole('button',{name:'Boiled egg',exact:true})).toBeVisible();
  await expect(dialog.getByRole('group',{name:'Food logging method'}).getByRole('button',{name:'Search',exact:true})).toBeFocused();
});
