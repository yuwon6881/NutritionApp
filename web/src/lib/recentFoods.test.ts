import {describe,expect,it} from 'vitest';
import type {Entry,FoodSearchResult} from '../types';
import {entryForEditing,lineForSearchResult,lineFromEntry,rankRecentFoods,usualLine} from './recentFoods';

let id=0;
function entry(name:string,date:string,time:string|null,extra:Partial<Entry>={}):Entry{
  id+=1;
  return {id:`e${id}`,revision:1,name,date,time,calories:100,protein:5,carbs:10,fat:2,fiber:null,source:'Manual',quantity:1,unit:'serving',...extra} as Entry;
}

const morning={date:'2026-09-26',minutes:8*60};

describe('recent foods',()=>{
  it('represents each food by its latest entry so re-logging repeats the last portion',()=>{
    const ranked=rankRecentFoods([
      entry('Oats','2026-09-20','08:00',{quantity:40,unit:'g'}),
      entry('oats ','2026-09-25','08:10',{quantity:60,unit:'g'}),
    ],morning);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toMatchObject({date:'2026-09-25',quantity:60});
  });

  it('ranks foods eaten often and at this time of day above one-off foods',()=>{
    const entries=[
      entry('Pizza','2026-09-25','20:00'),
      ...['2026-09-19','2026-09-21','2026-09-23','2026-09-24'].map(date=>entry('Oats',date,'08:00')),
      entry('Coffee','2026-09-24','08:05'),
    ];
    const names=rankRecentFoods(entries,morning).map(item=>item.name);
    expect(names[0]).toBe('Oats');
    expect(names.indexOf('Coffee')).toBeLessThan(names.indexOf('Pizza'));
  });

  it('ignores deleted entries and future-dated entries, and honours the limit',()=>{
    const entries=[
      entry('Deleted','2026-09-25','08:00',{deleted:true}),
      entry('Tomorrow','2026-09-27','08:00'),
      ...Array.from({length:12},(_,index)=>entry(`Food ${index}`,'2026-09-2'+(index%6),'12:00')),
    ];
    const ranked=rankRecentFoods(entries,morning,8);
    expect(ranked).toHaveLength(8);
    expect(ranked.map(item=>item.name)).not.toContain('Deleted');
    expect(ranked.map(item=>item.name)).not.toContain('Tomorrow');
  });

  it('treats times near midnight as close to each other',()=>{
    const late={date:'2026-09-26',minutes:23*60+50};
    const names=rankRecentFoods([entry('Tea','2026-09-20','00:10'),entry('Lunch','2026-09-20','12:00')],late).map(item=>item.name);
    expect(names[0]).toBe('Tea');
  });

  it('builds a batch line with the exact logged portion and unknown nutrients kept unknown',()=>{
    const line=lineFromEntry(entry('Rice','2026-09-25','13:00',{quantity:1.5,unit:'serving',portionLabel:'cup',portionGrams:158,fiber:null}));
    expect(line).toMatchObject({name:'Rice',quantity:1.5,unit:'serving',portionLabel:'cup',portionGrams:158,fiber:null,portions:[{label:'cup',grams:158}]});
    expect(line.key.startsWith('Manual|rice_')).toBe(true);
  });
});

describe('remembered portion for search results',()=>{
  const milk:FoodSearchResult={
    name:'Fresh Milk',
    calories:60,
    protein:3.4,
    carbs:5,
    fat:2.8,
    fiber:null,
    source:'Open Food Facts / ODbL / 9550000000001',
    servingGrams:100,
    portions:[{label:'serving',grams:200}],
    basis:'per100g',
    measure:'ml',
    logged:true,
    lastPortion:{quantity:250,unit:'g',portionLabel:null,portionGrams:null,measure:'ml'},
  };

  it('prefills the API lastPortion in one rescale step from per-100 nutrients and keeps declared portions',()=>{
    const line=lineForSearchResult(milk,[]);
    expect(line).toMatchObject({quantity:250,unit:'g',portionLabel:null,portionGrams:null,measure:'ml',calories:150,protein:8.5,carbs:12.5,fat:7,fiber:null});
    expect(line.portions).toEqual([{label:'serving',grams:200}]);
  });

  it('prefers a newer local entry (including offline ones) over the API lastPortion',()=>{
    const local=entry('fresh milk','2026-12-19','09:00',{source:milk.source,quantity:300,unit:'g',measure:'ml',calories:999});
    const line=lineForSearchResult(milk,[local]);
    expect(line).toMatchObject({quantity:300,unit:'g',measure:'ml',calories:180});
  });

  it('preserves a matching declared serving and a custom portion label',()=>{
    const declared=lineForSearchResult({...milk,lastPortion:{quantity:2,unit:'serving',portionLabel:'Serving',portionGrams:200,measure:'ml'}},[]);
    expect(declared).toMatchObject({quantity:2,unit:'serving',portionLabel:'serving',portionGrams:200,calories:240});
    const custom=lineForSearchResult({...milk,lastPortion:{quantity:1.5,unit:'serving',portionLabel:'glass',portionGrams:250,measure:'ml'}},[]);
    expect(custom).toMatchObject({quantity:1.5,unit:'serving',portionLabel:'glass',portionGrams:250,calories:225});
  });

  it('keeps the serving eaten last when the food declares another weight under its name',()=>{
    const line=lineForSearchResult({...milk,lastPortion:{quantity:1,unit:'serving',portionLabel:'serving',portionGrams:250,measure:'ml'}},[]);
    expect(line).toMatchObject({quantity:1,unit:'serving',portionLabel:'serving',portionGrams:250,measure:'ml',calories:150,portions:[{label:'serving',grams:250}]});
  });

  it('repeats a serving nobody named by its total amount',()=>{
    const line=lineForSearchResult({...milk,lastPortion:{quantity:2,unit:'serving',portionLabel:null,portionGrams:125,measure:'ml'}},[]);
    expect(line).toMatchObject({quantity:250,unit:'g',portionLabel:null,portionGrams:null,calories:150});
  });

  it('still offers a serving size added once after the food was logged by weight',()=>{
    const glass=entry('Fresh milk','2026-12-10','09:00',{source:milk.source,portionLabel:'glass',portionGrams:300,measure:'ml'});
    const larger=entry('Fresh milk','2026-12-12','09:00',{source:milk.source,portionLabel:'Glass',portionGrams:350,measure:'ml'});
    const byWeight=entry('Fresh milk','2026-12-20','09:00',{source:milk.source,quantity:120,unit:'g',measure:'ml'});
    const line=lineForSearchResult(milk,[glass,byWeight,larger]);
    expect(line).toMatchObject({quantity:120,unit:'g',calories:72});
    // The food's own serving first, then the person's, each name once with its latest weight.
    expect(line.portions).toEqual([{label:'serving',grams:200},{label:'Glass',grams:350}]);
    expect(lineFromEntry(byWeight,[glass,byWeight,larger]).portions).toEqual([{label:'Glass',grams:350}]);
    expect(entryForEditing(byWeight,[glass,byWeight,larger]).portions).toEqual([{label:'Glass',grams:350}]);
  });

  it('never offers a serving of another food, source or measure, or of a deleted entry',()=>{
    const serving={portionLabel:'glass',portionGrams:300,measure:'ml' as const,source:milk.source};
    const others=[
      entry('Oat milk','2026-12-10','09:00',serving),
      entry('Fresh milk','2026-12-10','09:00',{...serving,source:'USDA'}),
      entry('Fresh milk','2026-12-10','09:00',{...serving,measure:'g'}),
      entry('Fresh milk','2026-12-10','09:00',{...serving,deleted:true}),
    ];
    expect(usualLine(milk,others).line.portions).toEqual(milk.portions);
  });

  it('ignores measure mismatches, weightless servings, and unlogged foods',()=>{
    expect(lineForSearchResult({...milk,lastPortion:{quantity:250,unit:'g',portionLabel:null,portionGrams:null,measure:'g'}},[])).toMatchObject({quantity:1,unit:'serving',portionGrams:200,calories:120});
    expect(lineForSearchResult({...milk,lastPortion:{quantity:2,unit:'serving',portionLabel:'cup',portionGrams:null,measure:'ml'}},[])).toMatchObject({quantity:1,unit:'serving',portionGrams:200,calories:120});
    expect(lineForSearchResult({...milk,logged:false,lastPortion:null},[])).toMatchObject({quantity:1,unit:'serving',portionGrams:200,calories:120});
  });

  it('says whether the portion "+" adds is the one logged last or the food\'s own',()=>{
    expect(usualLine(milk,[])).toMatchObject({logged:true});
    const unlogged={...milk,logged:false,lastPortion:null};
    expect(usualLine(unlogged,[])).toEqual({line:lineForSearchResult(unlogged,[]),logged:false});
    // An amount that cannot be repeated is never presented as the last portion.
    expect(usualLine({...milk,lastPortion:{quantity:2,unit:'serving',portionLabel:'cup',portionGrams:null,measure:'ml'}},[]).logged).toBe(false);
  });
});
