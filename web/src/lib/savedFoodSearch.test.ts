import {describe,expect,it} from 'vitest';
import type {Entry,Food,FoodSearchResult} from '../types';
import {loggedFoodsMatching,savedFoodKind,savedFoodsMatching,withSavedFoods} from './savedFoodSearch';

const base:Food={id:'f',name:'Oats',calories:100,protein:null,carbs:null,fat:null,fiber:null,servingGrams:100,favourite:false,source:'manual',ingredientsJson:'[]',portionsJson:'[]',cookedYieldGrams:null,revision:1,deleted:false};
const custom:Food={...base,id:'custom',name:'Homemade Protein Bar'};
const label:Food={...base,id:'label',name:'Protein Milk',source:'AI label estimate',barcode:'12345678'};
const recipe:Food={...base,id:'recipe',name:'Protein Pancakes',source:'Personal recipe',ingredientsJson:'[{"name":"Egg"}]'};
const starred:Food={...base,id:'starred',name:'Protein powder',source:'Open Food Facts',favourite:true};
const foods=[custom,label,recipe,starred];
const row=(name:string,source:string,code?:string):FoodSearchResult=>({name,calories:50,protein:1,fat:1,carbs:1,fiber:null,source,servingGrams:100,basis:'per100g',code});

describe('saved food kind',()=>{
  it('tells a custom food, a recipe and a starred catalogue food apart, whatever their favourite flag',()=>{
    expect(savedFoodKind(custom)).toBe('custom');
    expect(savedFoodKind({...custom,favourite:true})).toBe('custom');
    expect(savedFoodKind(label)).toBe('custom');
    expect(savedFoodKind(recipe)).toBe('recipe');
    expect(savedFoodKind(starred)).toBe('provider');
    expect(savedFoodKind({...base,source:'USDA FoodData Central / Brand'})).toBe('provider');
  });
});

describe('saved foods in food search',()=>{
  it('answers with custom foods and recipes whose name carries every query word',()=>{
    expect(savedFoodsMatching(foods,'protein',true).map(food=>food.id)).toEqual(['custom','label','recipe']);
    expect(savedFoodsMatching(foods,'bar prot',true).map(food=>food.id)).toEqual(['custom']);
    expect(savedFoodsMatching(foods,'protein cake',true)).toEqual([]);
  });

  it('leaves recipes out where a recipe cannot be chosen, and never repeats a starred catalogue food',()=>{
    expect(savedFoodsMatching(foods,'protein',false).map(food=>food.id)).toEqual(['custom','label']);
  });

  it('waits for three characters and skips deleted foods',()=>{
    expect(savedFoodsMatching(foods,'pr',true)).toEqual([]);
    expect(savedFoodsMatching([{...custom,deleted:true}],'protein',true)).toEqual([]);
  });

  it('lists favourites first among the matches',()=>{
    expect(savedFoodsMatching([custom,{...label,favourite:true}],'protein',true).map(food=>food.id)).toEqual(['label','custom']);
  });

  it('puts the matches ahead of catalogue rows and drops a catalogue row for the same food',()=>{
    const results=[row('Protein shake','Open Food Facts'),row('Homemade Protein Bar','manual'),row('Other milk','Open Food Facts','12345678')];
    const merged=withSavedFoods(results,foods,'protein',true);
    expect(merged.map(result=>result.name)).toEqual(['Homemade Protein Bar','Protein Milk','Protein Pancakes','Protein shake']);
    expect(merged.map(result=>result.saved)).toEqual(['custom','custom','recipe',undefined]);
  });

  it('drops a diary-logged copy of a saved food whose source reads Saved food and keeps its last portion',()=>{
    const lastPortion={quantity:250,unit:'g' as const,portionLabel:null,portionGrams:null,measure:'g' as const};
    const merged=withSavedFoods([{...row('Homemade Protein Bar','Saved food / AI label estimate'),logged:true,lastPortion}],[custom],'protein',true);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({name:'Homemade Protein Bar',saved:'custom',logged:true,lastPortion});
  });

  it('returns the catalogue rows untouched when nothing saved matches',()=>{
    const results=[row('Rice','USDA FoodData Central')];
    expect(withSavedFoods(results,foods,'rice',true)).toEqual(results);
  });
});

describe('a search the catalogue cannot answer',()=>{
  const entry=(id:string,name:string,extra:Partial<Entry>={}):Entry=>({id,revision:1,deleted:false,date:'2027-01-01',time:'12:00',name,calories:300,protein:10,carbs:30,fat:8,fiber:2,source:'Open Food Facts',quantity:1,unit:'serving',portionLabel:null,portionGrams:null,...extra});
  const now={date:'2027-01-02',minutes:720};
  const named=(entries:Entry[],query:string,shown:{name:string}[]=[])=>loggedFoodsMatching(entries,query,now,shown).map(item=>item.id);

  it('brings in starred catalogue foods, which the catalogue would have returned',()=>{
    expect(withSavedFoods([],foods,'protein',true,true).map(result=>[result.name,result.saved])).toEqual([
      ['Protein powder',undefined],['Homemade Protein Bar','custom'],['Protein Milk','custom'],['Protein Pancakes','recipe'],
    ]);
    expect(withSavedFoods([],foods,'protein',true).map(result=>result.name)).not.toContain('Protein powder');
  });

  it('finds foods logged before by the start of every word, once each and newest first',()=>{
    const entries=[entry('old','Chicken rice',{date:'2026-12-20'}),entry('new','Chicken rice'),entry('soup','Chicken soup')];
    expect(named(entries,'chick ri')).toEqual(['new']);
    expect(new Set(named(entries,'chicken'))).toEqual(new Set(['new','soup']));
    expect(named(entries,'rice noodles')).toEqual([]);
    expect(named(entries,'ch')).toEqual([]);
  });

  it('leaves out foods already shown, deleted ones and estimates',()=>{
    const entries=[entry('shown','Chicken rice'),entry('gone','Chicken pie',{deleted:true}),entry('guess','Chicken plate',{source:'AI estimate'}),entry('left','Chicken wings')];
    expect(named(entries,'chicken',[{name:'chicken rice '}])).toEqual(['left']);
  });
});

describe('rows of an unchanged food',()=>{
  it('stay the same object from one letter to the next, so the list does not draw them again',()=>{
    const first=withSavedFoods([],foods,'prot',true);
    const second=withSavedFoods([],foods,'prote',true);
    expect(second.every((result,index)=>result===first[index])).toBe(true);
  });
});
