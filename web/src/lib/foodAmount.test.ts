import {describe,expect,it} from 'vitest';
import {amountNotice,basisOf,chooseUnit,chooseUnitOption,countInServing,describeOwnServing,servingChoices,startAmount,unitChoiceOf,unitOptionsOf,withBasis,withNutrient,type AmountDraft,type FoodAmount} from './foodAmount';

const per100:AmountDraft={name:'Rice',calories:130,protein:2.7,carbs:28,fat:.3,fiber:null,source:'Open Food Facts',quantity:100,unit:'g',portionLabel:null,portionGrams:null};
const slice={label:'slice',grams:30};
const manual:AmountDraft={...per100,source:'manual',calories:200,protein:10,quantity:1,unit:'serving'};
const kcal=({draft}:FoodAmount<AmountDraft>)=>Number(draft.calories.toFixed(6));

describe('amount of a food known by weight',()=>{
  it('scales every known nutrient and keeps an unknown one unknown',()=>{
    const {draft}=withBasis(startAmount(per100,[]),{quantity:250});
    expect(draft).toMatchObject({quantity:250,calories:325,carbs:70,fiber:null});
    expect(draft.protein).toBeCloseTo(6.75);
  });

  it('returns exactly to the first figures however the quantity was typed',()=>{
    let amount=startAmount(per100,[]);
    for(const quantity of [0,3,33,333,0,NaN,1,10,100])amount=withBasis(amount,{quantity});
    expect(amount.draft).toEqual(per100);
  });

  it('counts in a serving being typed, and keeps the count while its weight is corrected',()=>{
    const start=startAmount(per100,[]),before=basisOf(start.draft);
    let amount=countInServing(start,before,{label:'bowl',grams:1});
    amount=countInServing(amount,before,{label:'bowl',grams:18});
    amount=countInServing(amount,before,{label:'bowl',grams:180});
    expect(amount.draft).toMatchObject({quantity:1,unit:'serving',portionLabel:'bowl',portionGrams:180});
    expect(kcal(amount)).toBe(234);
    amount=countInServing(withBasis(amount,{quantity:2}),before,{label:'bowl',grams:200});
    expect(amount.draft).toMatchObject({quantity:2,portionGrams:200});
    expect(kcal(amount)).toBe(520);
  });

  it('works out a serving even while the quantity field is empty',()=>{
    const emptied=withBasis(startAmount(per100,[]),{quantity:NaN});
    const amount=countInServing(emptied,basisOf(emptied.draft),{label:'bowl',grams:180});
    expect(amount.draft.quantity).toBe(1);
    expect(kcal(amount)).toBe(234);
  });

  it('goes back to the amount before when the serving is taken back or not usable yet',()=>{
    const start=withBasis(startAmount(per100,[]),{quantity:300}),before=basisOf(start.draft);
    const amount=countInServing(countInServing(start,before,{label:'bowl',grams:180}),before,undefined);
    expect(amount.draft).toEqual(start.draft);
    // A quantity changed while nothing usable is typed stands.
    const changed=withBasis(start,{quantity:50});
    expect(countInServing(changed,before,undefined).draft.quantity).toBe(50);
  });

  it('keeps every serving to choose from after switching to grams and back',()=>{
    const start=startAmount({...per100,calories:39,quantity:1,unit:'serving',portionLabel:'bowl',portionGrams:30},[]);
    const grams=chooseUnit(start,'g');
    expect(grams.draft).toMatchObject({quantity:30,unit:'g',portionLabel:null,portionGrams:null});
    expect(kcal(grams)).toBe(39);
    expect(servingChoices(grams)).toEqual([{label:'bowl',grams:30}]);
    const back=chooseUnit(grams,{label:'bowl'});
    expect(back.draft).toMatchObject({quantity:1,unit:'serving',portionLabel:'bowl',portionGrams:30});
    expect(kcal(back)).toBe(39);
  });

  it('lists the serving in use once, with the weight in use',()=>{
    const amount=countInServing(startAmount(per100,[slice]),basisOf(per100),{label:'Slice',grams:45});
    expect(servingChoices(amount)).toEqual([{label:'Slice',grams:45}]);
    expect(unitChoiceOf(amount.draft)).toBe('portion:Slice');
    expect(unitOptionsOf(amount,false)).toEqual([{value:'g',label:'Grams'},{value:'portion:Slice',label:'Slice · 45 g'}]);
  });

  it('offers a serving of unknown weight only where nutrients can be entered for it',()=>{
    const amount=startAmount({...per100,measure:'ml'},[slice]);
    expect(unitOptionsOf(amount,false).map(option=>option.label)).toEqual(['Millilitres','slice · 30 ml']);
    expect(unitOptionsOf(amount,true).at(-1)).toEqual({value:'serving',label:'Serving (weight unknown)'});
  });
});

describe('amount of a food entered by hand',()=>{
  it('keeps nutrients entered for a serving while the serving is named and weighed',()=>{
    let amount=startAmount(manual,[]);
    amount=describeOwnServing(amount,{portionLabel:'bowl',portionGrams:null});
    for(const portionGrams of [2,25,250])amount=describeOwnServing(amount,{portionLabel:'bowl',portionGrams});
    expect(amount.draft).toMatchObject({calories:200,protein:10,portionGrams:250});
    expect(kcal(withBasis(amount,{quantity:2}))).toBe(400);
    expect(kcal(withBasis(chooseUnit(amount,'g'),{quantity:125}))).toBe(100);
  });

  it('asks what an unweighed serving weighed when it is switched to grams, and never multiplies by it',()=>{
    const grams=chooseUnitOption(withBasis(startAmount(manual,[]),{quantity:2}),'g');
    expect(grams.draft.quantity).toBeNaN();
    expect(amountNotice(grams)).toMatch(/no weight/);
    const weighed=[1,15,150].reduce((amount,quantity)=>withBasis(amount,{quantity}),grams);
    expect(kcal(weighed)).toBe(400);
  });

  it('works later amounts out from a corrected figure, even with the quantity cleared',()=>{
    let amount=withBasis(startAmount(manual,[]),{quantity:2});
    amount=withNutrient(withBasis(amount,{quantity:NaN}),'calories',500);
    expect(kcal(withBasis(amount,{quantity:4}))).toBe(1000);
    expect(withBasis(amount,{quantity:4}).draft.protein).toBe(40);
  });

  it('stands for the whole weighed amount until a new serving has a weight',()=>{
    const start=startAmount({...per100,source:'manual',calories:325,quantity:250},[slice]);
    const unweighed=chooseUnitOption(start,'serving');
    expect(kcal(unweighed)).toBe(325);
    expect(amountNotice(unweighed)).toBe('These nutrients are for 250 g. Enter what one serving weighs, or correct them.');
    expect(chooseUnit(unweighed,'g').draft).toMatchObject({quantity:250,calories:325});
    const weighed=describeOwnServing(unweighed,{portionLabel:'cup',portionGrams:50});
    expect(kcal(weighed)).toBe(65);
    expect(amountNotice(weighed)).toBeUndefined();
    // Correcting the figures instead settles it too.
    expect(amountNotice(withNutrient(unweighed,'calories',90))).toBeUndefined();
  });

  it('replaces the chosen serving when it is renamed, leaving no stale copy behind',()=>{
    const amount=describeOwnServing(startAmount({...manual,portionLabel:'slice',portionGrams:30},[slice,{label:'loaf',grams:400}]),{portionLabel:'thick slice',portionGrams:30});
    expect(servingChoices(amount)).toEqual([{label:'thick slice',grams:30},{label:'loaf',grams:400}]);
  });
});
