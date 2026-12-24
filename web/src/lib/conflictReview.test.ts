import {describe,expect,it} from 'vitest';
import type {Entry,Food,Mutation,Weight} from '../types';
import {defaultUnits} from './units';
import {discardPrompt,hasComparison,reviewEntry,reviewFood,reviewWeighIn} from './conflictReview';

const edit=(kind:Mutation['kind'],recordId:string,expectedRevision:number,data:object):Mutation=>({id:'op',kind,recordId,expectedRevision,data,delete:false});
const weighIn=(id:string,date:string,kg:number,revision:number):Weight=>({id,date,kg,revision,deleted:false,context:null});
const food=(id:string,revision:number,changes:Partial<Food>={}):Food=>({id,revision,deleted:false,name:'Granola',calories:400,protein:10,fat:12,carbs:60,fiber:7,source:'manual',
  servingGrams:100,favourite:false,barcode:null,ingredientsJson:'[]',portionsJson:'[]',cookedYieldGrams:null,...changes});

describe('a diary edit',()=>{
  const saved:Entry={id:'e',revision:9,deleted:false,name:'Toast',date:'2026-11-03',calories:350,protein:null,fat:null,carbs:null,fiber:null,source:'manual',quantity:1,unit:'serving'};
  const op=edit('entry','e',4,{...saved,calories:420});

  it('applies over the version shown',()=>{
    const review=reviewEntry(op,saved,defaultUnits);
    expect(review.mine).toContain('420 kcal');
    expect(review.saved).toContain('350 kcal');
    expect(review.retry).toEqual({kind:'entry',recordId:'e',expectedRevision:9,data:op.data});
  });

  it('can only be discarded once the entry is deleted, and says why',()=>{
    const review=reviewEntry(op,null,defaultUnits);
    expect(review.retry).toBeUndefined();
    expect(review.blocked).toMatch(/deleted on another device/);
  });
});

describe('a saved-food edit',()=>{
  const op=edit('food','f',4,food('f',4,{calories:420}));

  it('applies over the version shown',()=>{
    const review=reviewFood(op,[food('other',2),food('f',9,{calories:450})],defaultUnits);
    expect(review.mine).toContain('420 kcal / 100 g');
    expect(review.saved).toContain('450 kcal / 100 g');
    expect(review.retry).toEqual({kind:'food',recordId:'f',expectedRevision:9,data:op.data});
  });

  it('names a difference that the nutrition figures do not show',()=>{
    const starred=edit('food','f',4,food('f',4,{favourite:true,portionsJson:'[{"label":"bowl","grams":45}]'}));
    const review=reviewFood(starred,[food('f',9)],defaultUnits);
    expect(review.mine).toContain('Favourite');
    expect(review.saved).toContain('Not a favourite');
    expect(review.mine).toContain('bowl 45 g');
    expect(review.saved).toContain('No servings');
    // The same on both sides, so it is left out.
    expect(`${review.mine}${review.saved}`).not.toMatch(/barcode/i);
  });

  it('can only be discarded once the food is deleted',()=>{
    const review=reviewFood(op,[food('other',2)],defaultUnits);
    expect(review.retry).toBeUndefined();
    expect(review.blocked).toMatch(/deleted on another device/);
  });

  it('cannot be applied while another food holds its barcode, because the server would refuse it again',()=>{
    const holder=food('holder',3,{name:'Muesli',barcode:'9551234567890'});
    const added=reviewFood(edit('food','new',0,food('new',0,{barcode:'9551234567890'})),[holder],defaultUnits);
    expect(added.retry).toBeUndefined();
    expect(added.saved).toContain('Muesli');
    expect(added.blocked).toBe('“Muesli” already uses this barcode.');
    const changed=reviewFood(edit('food','f',4,food('f',4,{barcode:' 9551234567890 '})),[holder,food('f',9)],defaultUnits);
    expect(changed.retry).toBeUndefined();
    expect(changed.saved).toContain('Granola');
  });

  it('that was never saved is sent again as new once nothing stands in its way',()=>{
    const added=edit('food','new',0,food('new',0));
    expect(reviewFood(added,[],defaultUnits).retry).toEqual({kind:'food',recordId:'new',expectedRevision:0,data:added.data});
    const full=reviewFood(added,Array.from({length:1000},(_,index)=>food(`f${index}`,1)),defaultUnits);
    expect(full.retry).toBeUndefined();
    expect(full.blocked).toMatch(/1,000 foods/);
  });
});

describe('a weigh-in edit',()=>{
  const op=edit('weight','w',4,{date:'2026-11-03',kg:81.25,context:'travel',source:'manual'});

  it('applies over the version shown',()=>{
    const review=reviewWeighIn(op,[weighIn('w','2026-11-03',79.4,9)],defaultUnits);
    expect(review.mine).toBe('81.25 kg · Tuesday, Nov 3 · Travel');
    expect(review.saved).toBe('79.4 kg · Tuesday, Nov 3');
    expect(review.replaces).toBeUndefined();
    expect(review.retry).toEqual({kind:'weight',recordId:'w',expectedRevision:9,data:op.data});
  });

  it('uses the account units',()=>{
    expect(reviewWeighIn(op,[weighIn('w','2026-11-03',80,9)],{...defaultUnits,weight:'lb'}).saved).toBe('176.37 lb · Tuesday, Nov 3');
  });

  it('can only be discarded once nothing is saved on its date',()=>{
    const review=reviewWeighIn(op,[],defaultUnits);
    expect(review.retry).toBeUndefined();
    expect(review.blocked).toMatch(/moved or deleted on another device/);
  });

  it('for a new weigh-in takes over the one another device saved on that date',()=>{
    const added=edit('weight','new',0,op.data as object);
    expect(reviewWeighIn(added,[weighIn('w','2026-11-03',79.4,9)],defaultUnits).retry).toEqual({kind:'weight',recordId:'w',expectedRevision:9,data:op.data});
    expect(reviewWeighIn(added,[],defaultUnits)).toMatchObject({saved:'No weigh-in on Tuesday, Nov 3',retry:{kind:'weight',recordId:'new',expectedRevision:0,data:op.data}});
  });
});

it('explains why a deletion is not sent again, and asks plainly about changes with nothing to compare',()=>{
  const deletion={...edit('weight','w',4,{date:'2026-11-03',kg:81}),delete:true};
  expect(hasComparison(deletion)).toBe(false);
  expect(discardPrompt(deletion)).toMatch(/not sent because the weigh-in changed on another device/);
  const settings=edit('settings','a',1,{});
  expect(hasComparison(settings)).toBe(false);
  expect(discardPrompt(settings)).toBe('Discard this unsent edit?');
  expect(['entry','food','weight','weight_move'].every(kind=>hasComparison(edit(kind as Mutation['kind'],'r',1,{})))).toBe(true);
});

describe('a weigh-in date change',()=>{
  const values={date:'2026-11-04',kg:81.25,context:null,source:'manual'};
  const op=edit('weight_move','w',4,{...values,sourceDate:'2026-11-02',destinationId:'gone',destinationRevision:2});
  const source=weighIn('w','2026-11-02',79.4,9);

  it('checks the source and the weigh-in it would replace at the revisions shown',()=>{
    const review=reviewWeighIn(op,[weighIn('d','2026-11-04',78,7),source],defaultUnits);
    expect(review.mine).toBe('81.25 kg · Wednesday, Nov 4 · moved from Monday, Nov 2');
    expect(review.saved).toBe('79.4 kg · Monday, Nov 2');
    expect(review.replaces).toBe('78 kg · Wednesday, Nov 4');
    expect(review.retry).toEqual({kind:'weight_move',recordId:'w',expectedRevision:9,data:{...values,sourceDate:'2026-11-02',destinationId:'d',destinationRevision:7}});
  });

  it('expects an empty date when nothing is saved there now',()=>{
    const review=reviewWeighIn(op,[source],defaultUnits);
    expect(review.replaces).toBeUndefined();
    expect(review.retry?.data).toEqual({...values,sourceDate:'2026-11-02',destinationId:undefined,destinationRevision:undefined});
  });

  it('becomes an ordinary edit when only the new date holds a weigh-in',()=>{
    for(const saved of [weighIn('w','2026-11-04',79.4,9),weighIn('d','2026-11-04',79.4,9)])
      expect(reviewWeighIn(op,[saved],defaultUnits).retry).toEqual({kind:'weight',recordId:saved.id,expectedRevision:9,data:values});
  });

  it('can only be discarded when neither date holds one it could replace',()=>{
    expect(reviewWeighIn(op,[],defaultUnits).retry).toBeUndefined();
    expect(reviewWeighIn(op,[weighIn('unrelated','2026-11-02',70,3)],defaultUnits).retry).toBeUndefined();
  });
});
