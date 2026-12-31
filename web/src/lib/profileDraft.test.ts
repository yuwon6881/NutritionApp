import {describe,expect,it} from 'vitest';
import type {AppState,Mutation,Profile} from '../types';
import {followSavedProfile,hasUnsavedEdits,isBehindSavedProfile,savedProfileOf,startProfileEdit,withStartingWeight,type ProfileEdit,type SavedProfile} from './profileDraft';

const cached={goal:'maintain',sex:'female',heightCm:170,weightKg:81,targetWeightKg:81} as Profile;
const newer={...cached,goal:'lose',heightCm:171,targetWeightKg:null} as Profile;
const saved=(profile:Profile|null,revision:number,extra:Partial<SavedProfile>={}):SavedProfile=>({profile,revision,queued:false,choosingNextGoal:false,...extra});
const typed=(edit:ProfileEdit,change:Partial<Profile>):ProfileEdit=>({...edit,draft:{...edit.draft,...change}});
const submitted=(edit:ProfileEdit):ProfileEdit=>({...edit,submitted:edit.draft});

describe('a newer saved profile',()=>{
  it('replaces a form nobody has edited',()=>{
    const next=followSavedProfile(startProfileEdit(saved(cached,1)),saved(newer,3),true);
    expect(next.draft).toEqual(newer);
    expect(next.base.revision).toBe(3);
  });

  it('replaces a form whose only difference is the prefilled weigh-in',()=>{
    const opened=startProfileEdit(saved(cached,1));
    const prefilled={...opened,draft:{...opened.draft,weightKg:80.4},start:{...opened.start,weightKg:80.4}};
    expect(followSavedProfile(prefilled,saved(newer,3),true).draft).toEqual(newer);
  });

  it('leaves typed edits alone and on the revision they started from',()=>{
    const edited=typed(startProfileEdit(saved(cached,1)),{heightCm:165});
    const next=followSavedProfile(edited,saved(newer,3),true);
    expect(next.draft.heightCm).toBe(165);
    expect(next.base.revision).toBe(1);
    expect(isBehindSavedProfile(next,saved(newer,3))).toBe(true);
  });

  it('waits until a save or its review is over before replacing the form',()=>{
    const opened=startProfileEdit(saved(cached,1));
    expect(followSavedProfile(opened,saved(newer,3),false)).toBe(opened);
    expect(followSavedProfile(opened,saved(newer,3),true).draft).toEqual(newer);
  });

  it('moves only the revision when its values are the ones already being edited',()=>{
    const edited=typed(startProfileEdit(saved(cached,1)),{heightCm:165});
    const next=followSavedProfile(edited,saved({...cached},4),true);
    expect(next.draft).toBe(edited.draft);
    expect(next.base.revision).toBe(4);
    expect(isBehindSavedProfile(next,saved({...cached},4))).toBe(false);
  });
});

describe('this form’s own save',()=>{
  const save=submitted(typed(startProfileEdit(saved(cached,1)),{heightCm:165}));
  const mine=save.draft as Profile;

  it('counts as unsaved while it is queued and as saved once confirmed',()=>{
    const waiting=followSavedProfile(save,saved(mine,1,{queued:true}),false);
    expect(hasUnsavedEdits(waiting)).toBe(true);
    expect(isBehindSavedProfile(waiting,saved(mine,1,{queued:true}))).toBe(false);
    const confirmed=followSavedProfile(waiting,saved({...mine},5),false);
    expect(hasUnsavedEdits(confirmed)).toBe(false);
    expect(confirmed.base.revision).toBe(5);
    expect(confirmed.submitted).toBeUndefined();
  });

  it('keeps edits typed after it, on the confirmed revision',()=>{
    const confirmed=followSavedProfile(typed(save,{heightCm:166}),saved({...mine},5),true);
    expect(confirmed.draft.heightCm).toBe(166);
    expect(confirmed.base.revision).toBe(5);
    expect(hasUnsavedEdits(confirmed)).toBe(true);
  });

  it('stays in the form on its old revision when the server refuses it for a newer profile',()=>{
    const waiting=followSavedProfile(save,saved(mine,1,{queued:true}),false);
    const refused=followSavedProfile(waiting,saved(newer,3),true);
    expect(refused.draft).toBe(save.draft);
    expect(refused.base.revision).toBe(1);
    expect(isBehindSavedProfile(refused,saved(newer,3))).toBe(true);
  });
});

describe('choosing the next goal',()=>{
  const cut={...cached,goal:'lose',targetWeightKg:75} as Profile;

  it('starts an untouched form over when a goal is completed or answered elsewhere',()=>{
    const opened=startProfileEdit(saved(cut,2));
    const asking=followSavedProfile(opened,saved(cut,2,{choosingNextGoal:true}),true);
    expect(asking.draft).toMatchObject({goal:'',targetWeightKg:null});
    expect(hasUnsavedEdits(asking)).toBe(false);
    expect(followSavedProfile(asking,saved(newer,6),true).draft).toEqual(newer);
  });

  it('picks no goal for the person, whichever one is finished, and carries the rest over',()=>{
    for(const goal of ['lose','gain','maintain'] as const){
      const finished={...cached,goal,targetWeightKg:75,macroPreset:'high-protein'} as Profile;
      const {draft}=startProfileEdit(saved(finished,2,{choosingNextGoal:true}));
      expect(draft).toMatchObject({goal:'',targetWeightKg:null,macroPreset:'high-protein',heightCm:cached.heightCm});
    }
  });

  it('starts the next goal from the latest weigh-in, and leaves a form with other edits alone',()=>{
    const done=saved(cut,2,{choosingNextGoal:true});
    const asking=withStartingWeight(startProfileEdit(done),done,74.6);
    expect(asking.draft.weightKg).toBe(74.6);
    expect(hasUnsavedEdits(asking)).toBe(false);
    const edited=typed(startProfileEdit(done),{heightCm:166});
    expect(withStartingWeight(edited,done,74.6)).toBe(edited);
  });

  it('reads completion only from a decision about the saved profile',()=>{
    const decision={id:'d',revision:3,deleted:false,date:'2026-12-01',profileRevision:2,reachedBy:null,decision:'completed'};
    const state={profile:cut,profileRevision:2,phaseDecisions:[decision]} as unknown as AppState;
    expect(savedProfileOf(state,[]).choosingNextGoal).toBe(true);
    expect(savedProfileOf({...state,profileRevision:4},[]).choosingNextGoal).toBe(false);
    expect(savedProfileOf({...state,profile:{...cut,goal:'maintain'}},[]).choosingNextGoal).toBe(true);
  });
});

it('reads a queued save at the revision it will be sent with',()=>{
  const op:Mutation={id:'m',kind:'profile',recordId:'a',expectedRevision:1,delete:false,data:cached};
  const state={profile:cached,profileRevision:3} as unknown as AppState;
  expect(savedProfileOf(state,[op])).toMatchObject({revision:1,queued:true});
  expect(savedProfileOf(state,[{...op,kind:'settings'}])).toMatchObject({revision:3,queued:false});
});
