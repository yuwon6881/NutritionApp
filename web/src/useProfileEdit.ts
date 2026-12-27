import {useLayoutEffect,useState} from 'react';
import type {ProfileDraft} from './types';
import type {NutritionStore} from './useNutritionStore';
import {coachOpensAt} from './lib/coachPlace';
import {profilesEqual} from './lib/profile';
import {followSavedProfile,hasUnsavedEdits,isBehindSavedProfile,savedProfileOf,startProfileEdit,type ProfileEdit} from './lib/profileDraft';

/**
 * The plan form's draft, kept in step with the saved profile. Coach can open from the on-device cache before the
 * account refresh arrives, so the profile it started from may be replaced while it is on screen.
 */
export function useProfileEdit({store,paused,onReplaced}:{
  store:NutritionStore;
  /** True while a save or its review is in progress; the form is not replaced under it. */
  paused:boolean;
  onReplaced:(next:ProfileEdit,previous:ProfileEdit)=>void;
}){
  const saved=savedProfileOf(store.state!,store.local!.queue);
  const [edit,setEdit]=useState(()=>startProfileEdit(saved));
  // Counts how often the form was started over, so work done on opening the form can run again.
  const [startedOver,setStartedOver]=useState(0);

  const replace=(next:ProfileEdit)=>{
    setEdit(next);
    setStartedOver(count=>count+1);
    onReplaced(next,edit);
  };

  // Before paint, so a replaced plan is never shown beside the newer targets.
  useLayoutEffect(()=>{
    const next=followSavedProfile(edit,saved,!paused);
    if(next===edit)return;
    if(next.draft===edit.draft)setEdit(next);
    else replace(next);
  },[saved.profile,saved.revision,saved.queued,saved.choosingNextGoal,paused]);

  const setProfile=(change:ProfileDraft|((draft:ProfileDraft)=>ProfileDraft))=>
    setEdit(current=>({...current,draft:typeof change==='function'?change(current.draft):change}));

  /** Fills in the latest weigh-in without counting as an edit, and never over a form that holds other edits. */
  const prefillStartingWeight=(weightKg:number)=>setEdit(current=>{
    if(saved.profile&&!profilesEqual({...current.draft,weightKg:saved.profile.weightKg},saved.profile))return current;
    if(current.draft.weightKg===weightKg)return current;
    return {...current,draft:{...current.draft,weightKg},start:{...current.start,weightKg}};
  });

  return {
    profile:edit.draft,
    setProfile,
    prefillStartingWeight,
    startedOver,
    opensAt:coachOpensAt(edit.base),
    /** The revision and profile the draft was built from; a save must name these, not the newest ones. */
    baseRevision:edit.base.revision,
    basedOn:edit.submitted??edit.base.profile,
    /** Typed edits that a newer saved profile has overtaken. */
    overtaken:isBehindSavedProfile(edit,saved)&&hasUnsavedEdits(edit),
    submit:(submitted:ProfileDraft)=>setEdit(current=>({...current,draft:submitted,submitted})),
    discard:()=>replace(startProfileEdit(saved))
  };
}
