import {describe,expect,it} from 'vitest';
import type {Weight} from '../types';
import {previousWeighIn,savedWeighIn,weighInHint,weightEntryDirty,weightEntryValues} from './weightEntry';

const weight=(date:string,kg:number,deleted=false):Weight=>
  ({id:date,revision:1,deleted,date,kg}) as Weight;

describe('what stands under the weight being typed',()=>{
  const last=weight('2026-09-08',78.4);

  it('names the last weigh-in until a whole weight is typed, then the change from it',()=>{
    expect(weighInHint('',last,'kg')).toBe('Last: 78.4 kg, Sep 8');
    expect(weighInHint('7',last,'kg')).toBe('Last: 78.4 kg, Sep 8');
    expect(weighInHint('78',last,'kg')).toBe('−0.4 kg since Sep 8');
    expect(weighInHint('79.1',last,'kg')).toBe('+0.7 kg since Sep 8');
    expect(weighInHint('78.4',last,'kg')).toBe('Same as Sep 8');
    expect(weighInHint('784',last,'kg')).toBe('Last: 78.4 kg, Sep 8');
  });

  it('counts in the unit being typed, and says nothing before the first weigh-in',()=>{
    expect(weighInHint('172',last,'lb')).toBe('−0.8 lb since Sep 8');
    expect(weighInHint('78',undefined,'kg')).toBeUndefined();
  });
});

describe('weigh-in dialog values',()=>{
  it('opens an untouched form that is not dirty against its own baseline',()=>{
    const opened=weightEntryValues(undefined,'2026-09-11',[],undefined,'kg');

    expect(opened).toEqual({date:'2026-09-11',kg:'',context:''});
    expect(weightEntryDirty(opened,opened)).toBe(false);
  });

  it('treats a prefilled date as part of the baseline rather than a user value',()=>{
    const opened=weightEntryValues('2026-09-04','2026-09-11',[],undefined,'kg');

    expect(opened.date).toBe('2026-09-04');
    expect(weightEntryDirty(opened,opened)).toBe(false);
    expect(weightEntryDirty({...opened,date:'2026-09-11'},opened)).toBe(true);
  });

  it('prefills an existing weigh-in in the display unit and stays clean',()=>{
    const weights=[weight('2026-09-11',80)];

    const opened=weightEntryValues(undefined,'2026-09-11',weights,undefined,'lb');

    expect(opened.kg).toBe('176.37');
    expect(weightEntryDirty(opened,opened)).toBe(false);
  });

  it('ignores a deleted weigh-in on the same date',()=>{
    const opened=weightEntryValues(undefined,'2026-09-11',[weight('2026-09-11',80,true)],undefined,'kg');

    expect(opened.kg).toBe('');
  });

  it('prefers the record being edited over the date lookup',()=>{
    const weights=[weight('2026-09-11',80)];

    const opened=weightEntryValues(undefined,'2026-09-11',weights,weight('2026-09-04',75),'kg');

    expect(opened).toEqual({date:'2026-09-04',kg:'75',context:''});
  });

  it('reports a dirty form only once a field leaves its baseline',()=>{
    const opened=weightEntryValues(undefined,'2026-09-11',[],undefined,'kg');

    expect(weightEntryDirty({...opened,kg:'80'},opened)).toBe(true);
    expect(weightEntryDirty({...opened,kg:''},opened)).toBe(false);
  });

  it('prefills an optional AI-suggested weight in the active display unit',()=>{
    expect(weightEntryValues(undefined,'2026-09-11',[],undefined,'kg',74.25).kg).toBe('74.25');
    expect(weightEntryValues(undefined,'2026-09-11',[],undefined,'lb',80).kg).toBe('176.37');
  });
});

describe('the weigh-in a new one is compared with',()=>{
  const weights=[weight('2026-09-08',81),weight('2026-09-10',80.4),weight('2026-09-09',80.7),weight('2026-09-11',80)];

  it('is the latest one before the chosen date',()=>{
    expect(previousWeighIn(weights,'2026-09-11')?.kg).toBe(80.4);
    expect(previousWeighIn(weights,'2026-09-12')?.kg).toBe(80);
  });

  it('passes over deleted weigh-ins and the one being edited',()=>{
    expect(previousWeighIn([weight('2026-09-08',81),weight('2026-09-10',80.4,true)],'2026-09-11')?.kg).toBe(81);
    expect(previousWeighIn(weights,'2026-09-12','2026-09-11')?.kg).toBe(80.4);
  });

  it('is unknown when nothing came before',()=>{
    expect(previousWeighIn(weights,'2026-09-08')).toBeUndefined();
  });
});

describe('the saved weigh-in a form writes over',()=>{
  const opened={...weight('2026-09-11',80),revision:4,context:null} as Weight;

  it('takes up a newer revision only while it holds the values the form opened with',()=>{
    expect(savedWeighIn(opened,[{...opened,revision:5}])).toMatchObject({revision:5,kg:80});
    expect(savedWeighIn(opened,[{...opened,revision:5,kg:79}])).toBe(opened);
    expect(savedWeighIn(opened,[{...opened,revision:5,deleted:true}])).toBe(opened);
    expect(savedWeighIn(opened,[{...opened,revision:3}])).toBe(opened);
    expect(savedWeighIn(opened,[])).toBe(opened);
    expect(savedWeighIn(undefined,[opened])).toBeUndefined();
  });

  it('finds its own new weigh-in under the identity of one deleted earlier on that date',()=>{
    const pending={...opened,id:'local',revision:0};
    expect(savedWeighIn(pending,[{...opened,id:'restored',revision:5}])).toMatchObject({id:'restored',revision:5});
    expect(savedWeighIn(pending,[{...opened,id:'other-device',revision:5,kg:79}])).toBe(pending);
  });
});
