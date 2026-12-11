import {expect,it} from 'vitest';
import {aiFoodLineKey,basketEntries,basketTotals,foodAmountError,lineFromAi,lineFromPer100,lineFromQuickAdd,lineKey} from './foodBasket';

it('rejects entries whose scaled totals exceed the server limits',()=>{
  const base={quantity:1,portionGrams:30,calories:200,protein:10,carbs:20,fat:5,fiber:null};
  expect(foodAmountError(base)).toBeUndefined();
  expect(foodAmountError({...base,quantity:99999})).toMatch(/100,000 g/);
  expect(foodAmountError({...base,calories:20001})).toMatch(/20,000 kcal/);
  expect(foodAmountError({...base,carbs:3001})).toMatch(/3,000 g/);
});

it('keys by source and trimmed lowercased name', () => {
  expect(lineKey(' Banana ', 'Open Food Facts')).toBe('Open Food Facts|banana');
  expect(lineKey('egg', 'Open Food Facts')).toBe('Open Food Facts|egg');
});

it('keeps recovered AI batch rows idempotent for the same scan identity',()=>{
  expect(aiFoodLineKey('scan-id',0)).toBe('ai:scan-id:0');
  expect(aiFoodLineKey('scan-id',0)).toBe(aiFoodLineKey('scan-id',0));
  expect(aiFoodLineKey('scan-id',1)).not.toBe(aiFoodLineKey('scan-id',0));
});

it('lineFromPer100 defaults quantity to 100 grams', () => {
  const line = lineFromPer100({
    name: 'Oats',
    calories: 389,
    protein: 16.9,
    fat: 6.9,
    carbs: 66.3,
    fiber: 10.6,
    source: 'Open Food Facts',
  });
  expect(line.quantity).toBe(100);
  expect(line.unit).toBe('g');
  expect(line.calories).toBe(389);
  expect(line.key).toBe('Open Food Facts|oats');
});

it('lineFromAi preserves existing quantity and unit without rescaling', () => {
  const line = lineFromAi({
    name: 'Boiled egg',
    quantity: 2,
    unit: 'serving',
    calories: 140,
    protein: 12,
    fat: 10,
    carbs: 1,
    fiber: 0,
    notes: '',
  });
  expect(line.quantity).toBe(2);
  expect(line.unit).toBe('serving');
  expect(line.calories).toBe(140);
});

it('basketTotals computes totals with null preservation', () => {
  const line1 = lineFromPer100({name: 'Food A', calories: 200, protein: 10, fat: 5, carbs: 20, fiber: 3, source: 'S'});
  const line2 = lineFromPer100({name: 'Food B', calories: 150, protein: null, fat: 4, carbs: 15, fiber: null, source: 'S'});
  const line3 = lineFromPer100({name: 'Food C', calories: 100, protein: null, fat: 2, carbs: 10, fiber: null, source: 'S'});

  const totals = basketTotals([line1, line2, line3]);
  expect(totals.count).toBe(3);
  expect(totals.calories).toBe(450);

  expect(totals.protein).toBe(10);
  expect(totals.fat).toBe(11);
  expect(totals.fiber).toBe(3);

  // When no food reports a nutrient: value is null
  const noProtein = basketTotals([line2, line3]);
  expect(noProtein.protein).toBeNull();
});

it('basketEntries stamps date and time onto each line while omitting key', () => {
  const line = lineFromPer100({name: 'Apple', calories: 52, protein: 0.3, fat: 0.2, carbs: 14, fiber: 2.4, source: 'Open Food Facts'});
  const entries = basketEntries([line], {date: '2026-09-09', time: '12:00'});
  expect(entries).toHaveLength(1);
  expect(entries[0].date).toBe('2026-09-09');
  expect(entries[0].time).toBe('12:00');
  expect(entries[0].name).toBe('Apple');
  expect((entries[0] as any).key).toBeUndefined();
});

it('a repeated Quick Add contributes calories without losing reported macros',()=>{
  const oats=lineFromPer100({name:'Oats',calories:389,protein:17,carbs:66,fat:7,fiber:11,source:'manual'});
  const quick={...oats,source:'Quick add',calories:200,protein:null,carbs:null,fat:null,fiber:null};
  expect(basketTotals([oats,quick])).toMatchObject({calories:589,count:2,protein:17});
});


it('starts a declared serving with scaled nutrients and preserves unknowns',()=>{
  const line=lineFromPer100({name:'Powder',source:'OFF',calories:400,protein:80,carbs:null,fat:4,fiber:null,portions:[{label:'scoop',grams:30}]});
  expect(line).toMatchObject({quantity:1,unit:'serving',portionLabel:'scoop',portionGrams:30,calories:120,protein:24,carbs:null,fiber:null});
  expect(basketEntries([line],{date:'2026-09-12',time:null})[0]).toMatchObject({portionGrams:30,calories:120,fiber:null});
});
it('restores saved portions and rejects invalid serving weights',()=>{
  const food={name:'Powder',source:'OFF',calories:400,protein:80,carbs:null,fat:4,fiber:null};
  expect(lineFromPer100({...food,portionsJson:'[{"label":"scoop","grams":30}]'}).calories).toBe(120);
  expect(lineFromPer100({...food,portions:[{label:'scoop',grams:0}]})).toMatchObject({quantity:100,unit:'g',calories:400});
});

it('carries a liquid food measure from the search result into the batch line and its entry',()=>{
  const line=lineFromPer100({name:'Milk',calories:50,protein:3.4,fat:1.6,carbs:5,fiber:null,source:'Open Food Facts',measure:'ml',portions:[{label:'serving',grams:200}]});
  expect(line.measure).toBe('ml');
  expect(line.quantity).toBe(1);
  const [entry]=basketEntries([line],{date:'2026-10-14',time:null});
  expect(entry.measure).toBe('ml');
  expect(lineFromPer100({name:'Oats',calories:389,protein:null,fat:null,carbs:null,fiber:null,source:'x'}).measure).toBeUndefined();
});

it('builds unique quick-add batch lines preserving optional label and macros',()=>{
  const plain=lineFromQuickAdd({calories:250},'a1');
  const labelled=lineFromQuickAdd({calories:180,name:'Afternoon shake',protein:25,carbs:10,fat:4},'b2');
  expect(plain.key).not.toBe(labelled.key);
  expect(plain).toMatchObject({name:'Quick add',source:'Quick add',calories:250,quantity:1,unit:'serving',protein:null,carbs:null,fat:null,fiber:null,portionLabel:null,portionGrams:null,portions:[]});
  expect(labelled).toMatchObject({name:'Afternoon shake',source:'Quick add',calories:180,protein:25,carbs:10,fat:4,fiber:null});
  expect(basketTotals([plain,labelled])).toMatchObject({calories:430,count:2,protein:25,carbs:10,fat:4,fiber:null});
  const [entry]=basketEntries([labelled],{date:'2026-10-14',time:'14:00'});
  expect(entry).toMatchObject({name:'Afternoon shake',source:'Quick add',calories:180,protein:25,carbs:10,fat:4,date:'2026-10-14',time:'14:00'});
});
