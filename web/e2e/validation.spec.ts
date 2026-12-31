import {debugScreenshot} from './helpers/screenshots';
import {ensureAcceptedPlan} from './helpers/acceptedPlan';
import {test,expect,type APIRequestContext,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {signInApi} from './signIn';

const origin=process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088';
const headers={Origin:origin,'X-Nutrition-Request':'1'};
let session:Awaited<ReturnType<APIRequestContext['storageState']>>;
test.beforeAll(async({request})=>{
  const response=await signInApi(request,'test-validation');
  expect(response.ok(),await response.text()).toBeTruthy();
  const state=await (await request.get('/api/state')).json();
  const saved=await request.post('/api/sync',{headers,data:{id:randomUUID(),recordId:state.id,kind:'profile',expectedRevision:state.profileRevision,delete:false,data:{
    age:30,dateOfBirth:'1996-03-14',heightCm:170,weightKg:80,sex:'female',activity:1.4,goal:'maintain',maintenance:2500,
    proteinGrams:null,resistanceTraining:false,pregnancyOrBreastfeeding:false,medicalNutrition:false,timeZone:'Asia/Kuala_Lumpur',phaseMode:'open',energyAdjustmentPercent:0,
  }}});
  expect(saved.ok(),await saved.text()).toBeTruthy();await ensureAcceptedPlan(request);
  session=await request.storageState();
});
async function food(page:Page){
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log food',exact:true}).click();
}

test('application errors replace native bubbles on blur and submit in both themes',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.goto('/');
  await food(page);
  await page.getByRole('button',{name:'Manual entry',exact:true}).click();
  await expect(page.getByLabel('Calories (kcal)',{exact:true})).toHaveValue('');
  await expect(page.locator('.field-error')).toHaveCount(0);
  await page.getByLabel('Food name',{exact:true}).focus();
  await page.getByLabel('Calories (kcal)',{exact:true}).focus();
  await expect(page.getByText('Enter a food name.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  await expect(page.getByLabel('Food name',{exact:true})).toBeFocused();
  expect(await page.locator('form').evaluate((form:HTMLFormElement)=>form.noValidate)).toBe(true);
  for(const width of [390,768,1440])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:900});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await debugScreenshot(page,{path:`artifacts/validation-${width}-${theme}.png`,fullPage:true});
  }
  await page.getByLabel('Food name',{exact:true}).fill('Apple');
  await expect(page.getByLabel('Food name',{exact:true})).not.toHaveAttribute('aria-invalid','true');
});

test('food, recipe and image actions explain invalid drafts without queuing writes',async({page,context})=>{
  await context.addCookies(session.cookies);await page.setViewportSize({width:390,height:900});await page.goto('/');
  let writes=0;page.on('request',request=>{if(request.url().endsWith('/api/sync')&&request.method()==='POST')writes++;});
  await food(page);await page.getByRole('button',{name:'Manual entry',exact:true}).click();
  await page.getByLabel('Food name',{exact:true}).fill('   ');await page.getByLabel('Calories (kcal)',{exact:true}).fill('');
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  await expect(page.getByLabel('Food name',{exact:true})).toBeFocused();
  await expect(page.getByLabel('Calories (kcal)',{exact:true})).toHaveValue('');
  await expect(page.getByText('Enter the calories.')).toBeVisible();expect(writes).toBe(0);
  await page.getByLabel('Food name',{exact:true}).fill('Zero calorie reviewed item');
  await page.getByLabel('Calories (kcal)',{exact:true}).fill('20001');await page.getByLabel('Protein (g)',{exact:true}).focus();
  await expect(page.getByText('Enter 20,000 kcal or less.')).toBeVisible();
  await page.getByLabel('Calories (kcal)',{exact:true}).fill('0');await page.getByLabel('Protein (g)').fill('');
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  await page.getByRole('button',{name:'Log 1 food',exact:true}).click();
  await expect.poll(()=>writes).toBe(1);
  const readLoggedEntry=async()=>{
    const state=await (await context.request.get('/api/state')).json();
    return state.entries.find((item:{name:string})=>item.name==='Zero calorie reviewed item');
  };
  await expect.poll(readLoggedEntry,{timeout:15000}).toMatchObject({calories:0,protein:null});
  await food(page);await page.getByRole('button',{name:'Your foods',exact:true}).click();await page.getByRole('button',{name:'New recipe',exact:true}).click();await page.getByRole('button',{name:'Save recipe',exact:true}).click();
  await expect(page.getByText('Enter a recipe name.')).toBeVisible();await expect(page.getByText('Add at least one ingredient.')).toBeVisible();expect(writes).toBe(1);
  await page.reload();await food(page);await page.getByRole('button',{name:'Analyze',exact:true}).click();
  await page.getByRole('button',{name:'Analyze meal'}).click();await expect(page.getByText('Describe what you ate first.')).toBeVisible();
  await page.getByRole('group',{name:'How would you like to log?',exact:true}).getByRole('button',{name:'Nutrition label',exact:true}).click();
  // With no photo there is nothing to analyze yet: the dialog offers the two ways to add one instead.
  const dialog=page.getByRole('dialog',{name:'Log food',exact:true});
  await expect(dialog.getByRole('button',{name:'Take photo',exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Upload photo',exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Analyze label'})).toHaveCount(0);
  expect(writes).toBe(1);
});

test('reviews a conflicting diary edit from Food Log and applies it against the saved revision',async({page,context})=>{
  await context.addCookies(session.cookies);
  const state=await (await context.request.get('/api/state')).json();
  const id=randomUUID();
  const item={date:state.end,name:'Diary conflict test',calories:300,quantity:1,unit:'serving',time:'11:00'};
  const write=(expectedRevision:number,calories:number)=>context.request.post('/api/sync',{headers,data:{
    id:randomUUID(),kind:'entry',recordId:id,expectedRevision,data:{...item,calories},
  }});
  const created=await write(0,300);
  expect(created.ok(),await created.text()).toBeTruthy();
  const {revision}=await created.json();
  await page.goto('/food-log');
  await page.locator('.food-time-card').filter({hasText:item.name}).click();
  const calories=page.getByLabel('Calories (kcal)',{exact:true});
  await expect(calories).toHaveValue('300');
  const serverEdit=await write(revision,350);
  expect(serverEdit.ok(),await serverEdit.text()).toBeTruthy();
  await calories.fill('420');
  await page.getByRole('button',{name:'Save changes'}).click();
  await page.getByRole('button',{name:'Dismiss notice'}).click();
  await page.getByRole('button',{name:'Review 1 change'}).click();
  await page.getByRole('button',{name:'Resolve this change'}).click();
  await expect(page.getByText(/My edit.*420 kcal/)).toBeVisible();
  await expect(page.getByText(/Saved version.*350 kcal/)).toBeVisible();
  await page.getByRole('button',{name:'Apply mine'}).click();
  await expect.poll(async()=>{
    const response=await context.request.get('/api/diary/entries/'+id);
    return (await response.json()).calories;
  }).toBe(420);
});

test('custom date controls receive first-invalid focus without opening their popover',async({page,context})=>{
  await context.addCookies(session.cookies);await page.goto('/');
  await page.getByRole('button',{name:'Add entry',exact:true}).first().click();await page.getByRole('dialog',{name:'Add',exact:true}).getByRole('button',{name:'Log weight',exact:true}).click();
  await page.locator('#weight-entry-kg').fill('80');await page.getByLabel('Weigh-in date',{exact:true}).fill('');await page.getByRole('button',{name:'Save weigh-in'}).click();
  await expect(page.getByRole('button',{name:'Choose weigh-in date',exact:true})).toBeFocused();
  await expect(page.locator('.custom-calendar-popover')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Choose weigh-in date',exact:true})).toHaveAttribute('aria-invalid','true');
  for(const width of [390,768,1440])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:900});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const weightBox=(await page.locator('#weight-entry-kg').boundingBox())!;
    const dateBox=(await page.getByRole('button',{name:'Choose weigh-in date',exact:true}).boundingBox())!;
    if(width>=640){
      expect(weightBox.width,`Weight input width at ${width}px`).toBeLessThanOrEqual(150);
      expect(Math.abs(weightBox.y-dateBox.y),`Weight aligns beside date at ${width}px`).toBeLessThanOrEqual(2);
    }else{
      expect(weightBox.width,`Compact weight input width at ${width}px`).toBeLessThanOrEqual(180);
    }
    expect(await page.locator('#weight-entry-kg').evaluate(el=>getComputedStyle(el).appearance)).toBe('textfield');
    await debugScreenshot(page,{path:`artifacts/validation-dialog-${width}-${theme}.png`,fullPage:true});
  }
});

test('numeric inputs block letters, scientific notation, and hide spinner arrows',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  await food(page);
  await page.getByRole('button',{name:'Manual entry',exact:true}).click();
  const quantity=page.getByLabel('Quantity',{exact:true});
  await quantity.click();
  await quantity.press('Control+a');
  await quantity.pressSequentially('abc1e+2-3.4g');
  await expect(quantity).toHaveValue('123.4');
  expect(await quantity.evaluate(el=>getComputedStyle(el).appearance)).toBe('textfield');
  const hidesWebkitSpin=await page.evaluate(()=>{
    for(const sheet of Array.from(document.styleSheets)){
      try{
        for(const rule of Array.from(sheet.cssRules)){
          if(rule instanceof CSSStyleRule&&rule.selectorText.includes('::-webkit-inner-spin-button')&&rule.style.display==='none'&&rule.style.appearance==='none')return true;
        }
      }catch{}
    }
    return false;
  });
  expect(hidesWebkitSpin).toBe(true);
  const blockedPaste=await quantity.evaluate(el=>{
    const dt=new DataTransfer();
    dt.setData('text/plain','12g');
    const event=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(blockedPaste).toBe(true);
});

test('reopening a diary entry keeps its saved fractional calories editable',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await food(page);
  await page.getByRole('button',{name:'Manual entry',exact:true}).click();
  await page.getByLabel('Food name',{exact:true}).fill('Fractional calorie entry');
  const calories=page.getByLabel('Calories (kcal)',{exact:true});
  await calories.fill('12.5');
  await page.getByRole('button',{name:'Add to batch',exact:true}).click();
  await page.getByRole('button',{name:'Log 1 food',exact:true}).click();
  await expect.poll(async()=>{
    const state=await (await context.request.get('/api/state')).json();
    return state.entries.find((entry:{name:string})=>entry.name==='Fractional calorie entry')?.calories;
  }).toBe(12.5);
  await page.getByRole('button',{name:'Food Log',exact:true}).click();
  await expect(page).toHaveURL(/\/food-log$/);
  await page.reload();
  await expect(page).toHaveTitle('Food Log | Nutrition');
  await page.locator('.food-time-card').filter({hasText:'Fractional calorie entry'}).click();
  await expect(calories).toHaveValue('12.5');
});

test('coaching validates the active step and retains an empty macro draft',async({page,context})=>{
  await context.addCookies(session.cookies);await page.goto('/');await page.getByRole('button',{name:'Coach',exact:true}).click();
  await page.getByRole('button',{name:'Edit plan',exact:true}).click();
  let writes=0;page.on('request',request=>{if(request.url().endsWith('/api/sync')&&request.method()==='POST')writes++;});
  await page.getByLabel('Height (cm)',{exact:true}).fill('79');await page.getByRole('button',{name:/Next: Activity/}).click();
  await expect(page.getByText('Enter 80 cm or more.')).toBeVisible();await expect(page.getByLabel('Height (cm)',{exact:true})).toBeFocused();
  await page.getByLabel('Height (cm)',{exact:true}).fill('170');await page.getByRole('button',{name:/Next: Activity/}).click();
  await page.getByRole('button',{name:/Next: Goal/}).click();await page.getByRole('button',{name:/Next: Details/}).click();await page.getByRole('button',{name:/Next: Macros/}).click();
  await page.getByRole('button',{name:'Custom',exact:true}).click();
  await page.getByRole('button',{name:/Next: Adjust/}).click();
  await page.getByLabel('Protein grams',{exact:true}).fill('');
  await page.getByRole('button',{name:/Next: Distribution/}).click();
  await expect(page.getByLabel('Protein grams',{exact:true})).toHaveValue('');await expect(page.getByText('Enter the protein in grams.')).toBeVisible();expect(writes).toBe(0);
  await page.getByLabel('Protein grams',{exact:true}).fill('140');await expect(page.getByText('Enter the protein in grams.')).toHaveCount(0);
});

test('real decoding ignores barcodes outside the frame and stops every camera session',async({page,context})=>{
  await context.addCookies(session.cookies);
  await page.addInitScript(()=>{
    const state={streams:[] as MediaStream[],inside:false,deny:false,delay:false,release:undefined as undefined|(()=>void),draw:()=>{}};
    Object.assign(window,{barcodeTest:state});
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
      if(state.deny)throw new DOMException('Denied','NotAllowedError');
      const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
      const ctx=canvas.getContext('2d')!;
      // EAN-13 5901234123457, including its check digit and quiet zones.
      const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
      const right=left.map(value=>value.replace(/[01]/g,bit=>bit==='0'?'1':'0'));
      const even=right.map(value=>value.split('').reverse().join(''));
      const code='5901234123457';const parity='LGGLLG';
      const bits='101'+code.slice(1,7).split('').map((digit,i)=>(parity[i]==='L'?left:even)[Number(digit)]).join('')+'01010'+code.slice(7).split('').map(digit=>right[Number(digit)]).join('')+'101';
      state.draw=()=>{ctx.fillStyle='#fff';ctx.fillRect(0,0,1280,720);ctx.fillStyle='#000';bits.split('').forEach((bit,i)=>{if(bit==='1')ctx.fillRect(497+i*3,state.inside?310:20,3,90);});};
      state.draw();const stream=canvas.captureStream(10);state.streams.push(stream);
      if(state.delay)await new Promise<void>(resolve=>{state.release=resolve;});
      return stream;
    }});
  });
  await page.goto('/');await food(page);await page.getByRole('button',{name:'Barcode',exact:true}).click();
  await page.getByRole('button',{name:'Scan barcode with camera'}).click();await expect(page.getByText('Line up the barcode or QR code inside the frame.')).toBeVisible();
  await page.waitForTimeout(800);await expect(page.getByLabel('Barcode digits',{exact:true})).toHaveValue('');
  for(const width of [390,768,1440])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:900});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    await expect(page.locator('.barcode-frame')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await debugScreenshot(page,{path:`artifacts/barcode-frame-${width}-${theme}.png`,fullPage:true});
  }
  await page.evaluate(()=>{const state=(window as any).barcodeTest;state.inside=true;state.draw();});
  await expect(page.getByLabel('Barcode digits',{exact:true})).toHaveValue('5901234123457');
  await expect(page.locator('video')).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).barcodeTest.streams.every((stream:MediaStream)=>stream.getTracks().every(track=>track.readyState==='ended')))).toBe(true);
  await page.evaluate(()=>{(window as any).barcodeTest.inside=false;});
  await page.getByRole('button',{name:'Scan barcode with camera'}).click();await expect(page.getByText('Line up the barcode or QR code inside the frame.')).toBeVisible();
  await page.getByRole('dialog',{name:'Scan barcode'}).getByRole('button',{name:'Stop barcode camera'}).click();
  await expect(page.locator('video')).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).barcodeTest.streams.every((stream:MediaStream)=>stream.getTracks().every(track=>track.readyState==='ended')))).toBe(true);
  await page.getByRole('button',{name:'Barcode',exact:true}).click();
  await page.evaluate(()=>{(window as any).barcodeTest.delay=true;});await page.getByRole('button',{name:'Scan barcode with camera'}).click();
  await expect.poll(()=>page.evaluate(()=>!!(window as any).barcodeTest.release)).toBe(true);
  await page.getByRole('dialog',{name:'Scan barcode'}).getByRole('button',{name:'Stop barcode camera'}).click();await page.evaluate(()=>{(window as any).barcodeTest.release();});
  await expect.poll(()=>page.evaluate(()=>(window as any).barcodeTest.streams.every((stream:MediaStream)=>stream.getTracks().every(track=>track.readyState==='ended')))).toBe(true);
  await page.evaluate(()=>{(window as any).barcodeTest.deny=true;});await page.getByRole('button',{name:'Scan barcode with camera'}).click();
  await expect(page.getByText('Allow camera access to scan, or enter the barcode digits.')).toBeVisible();
});
