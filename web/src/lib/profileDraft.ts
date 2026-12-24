import type {AppState,Mutation,Profile,ProfileDraft} from '../types';
import {normalizeProfileSex,profilesEqual} from './profile';

/** The form before a first plan is saved. */
const emptyProfile:ProfileDraft={
  age:0,
  dateOfBirth:null,
  heightCm:0,
  weightKg:0,
  sex:'',
  activity:0,
  goal:'',
  maintenance:null,
  proteinGrams:null,
  resistanceTraining:false,
  pregnancyOrBreastfeeding:false,
  medicalNutrition:false,
  timeZone:'Asia/Kuala_Lumpur',
  phaseMode:'weight',
  durationWeeks:8,
  phaseStart:null,
  targetWeightKg:null,
  phaseStartWeightKg:null,
  goalRatePercent:0,
  distributionShares:null,
  energyAdjustmentPercent:0,
  proteinPercent:null,
  carbsPercent:null,
  fatPercent:null,
  macroPreset:null
};

/** The saved profile as this device shows it: a queued save counts, at the revision it will be sent with. */
export type SavedProfile={
  profile:Profile|null;
  revision:number;
  queued:boolean;
  /** A completed cut or bulk opens the next plan instead of the finished one. */
  choosingNextGoal:boolean;
};

/** One editing session of the plan form, tied to the saved profile it was built from. */
export type ProfileEdit={
  draft:ProfileDraft;
  /** What the form showed before anything was typed. */
  start:ProfileDraft;
  base:SavedProfile;
  /** This form's own save, until the server confirms it. */
  submitted?:ProfileDraft;
};

export function savedProfileOf(state:AppState,queue:readonly Mutation[]):SavedProfile{
  const queued=[...queue].reverse().find(op=>op.kind==='profile');
  return {
    profile:state.profile,
    revision:queued?.expectedRevision??state.profileRevision,
    queued:queued!==undefined,
    choosingNextGoal:state.profile?.goal!=='maintain'&&(state.phaseDecisions??[]).some(decision=>
      decision.profileRevision===state.profileRevision&&!decision.deleted&&decision.decision==='completed')
  };
}

export function startProfileEdit(saved:SavedProfile):ProfileEdit{
  const start=normalizeProfileSex<ProfileDraft>(saved.choosingNextGoal&&saved.profile?{
    ...saved.profile,goal:'maintain',phaseMode:'open',goalRatePercent:0,energyAdjustmentPercent:0,targetWeightKg:null
  }:saved.profile??emptyProfile);
  return {draft:start,start,base:saved};
}

export const hasUnsavedEdits=(edit:ProfileEdit)=>!profilesEqual(edit.draft,edit.start);

/** Another device changed the profile after this form was built from it, so saving would not extend the newer one. */
export function isBehindSavedProfile({base,submitted}:ProfileEdit,saved:SavedProfile):boolean{
  return !profilesEqual(base.profile,saved.profile)&&!(submitted&&profilesEqual(submitted,saved.profile));
}

/**
 * Brings a form up to date with the saved profile. Untouched forms take the newer profile; typed edits stay, on the
 * revision they started from, so the server can tell that they are based on an older profile.
 */
export function followSavedProfile(edit:ProfileEdit,saved:SavedProfile,mayReplace:boolean):ProfileEdit{
  const {base,submitted}=edit;
  if(submitted&&profilesEqual(submitted,saved.profile)){
    // Queued is not accepted yet: a rejected save is still an unsaved edit of the older profile.
    return saved.queued?edit:{draft:edit.draft,start:submitted,base:saved};
  }
  const sameProfile=profilesEqual(base.profile,saved.profile);
  if(mayReplace&&!hasUnsavedEdits(edit)&&!(sameProfile&&base.choosingNextGoal===saved.choosingNextGoal))
    return startProfileEdit(saved);
  return sameProfile&&base.revision!==saved.revision?{...edit,base:{...base,revision:saved.revision}}:edit;
}
