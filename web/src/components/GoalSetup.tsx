import type {ProfileDraft,UnitPreferences,Weight,WeightGoalMetric} from '../types';
import {nearDate,today} from '../lib/format';
import {calculateLivePace,getPaceStatus,profileAge} from '../lib/coachCalc';
import {Field,SelectField} from './ui/Field';
import {CardFeedback} from './ui/CardFeedback';
import {FieldFrame} from './ui/Form';
import {CircularSlider,Slider} from './ui/Slider';
import {CoachLayout,CoachNumber} from './ui/CoachMotion';
import {displayEnergy,displayWeight,energyLabel,inputWeight,parseWeight,weightLabel} from '../lib/units';
import {maintenanceBandKg} from '../lib/maintenanceGoal';
import {goalLabel} from './Coach';
import {goalWeightBounds,phaseEndDate,resolveGoalStartWeight} from '../lib/goalPhase';
import {signedPercent,weeklyPaceMass,weeklyPaceText} from '../lib/coachPlanHelpers';

export function GoalPhaseSetup({
  profile,
  set,
  units,
  weights=[],
  trendSeed=[],
  weightGoalMetric='scale',
  currentWeightKg,
  maintenanceWeightKg
}:{
  profile:ProfileDraft;
  set:(key:keyof ProfileDraft,value:unknown)=>void;
  units:UnitPreferences;
  weights?:readonly Weight[];
  trendSeed?:readonly Weight[];
  weightGoalMetric?:WeightGoalMetric;
  currentWeightKg?:number;
  /** Offered as the weight to maintain until one is chosen. */
  maintenanceWeightKg?:number;
}){
  const loss=profile.goal==='lose';
  const paced=profile.goal==='lose'||profile.goal==='gain';
  const current=today(profile.timeZone);
  const startWeight=resolveGoalStartWeight({fallbackKg:currentWeightKg??profile.weightKg,weights,trendSeed,metric:weightGoalMetric,current});
  const mode=profile.phaseMode??(profile.goal==='maintain'?'duration':'weight');
  const durationWeeks=profile.durationWeeks??8;
  const bounds=goalWeightBounds(profile.goal,startWeight,profile.heightCm);
  const requestedTarget=profile.targetWeightKg??(profile.goal==='maintain'?maintenanceWeightKg:undefined)??startWeight;
  const targetWeight=Math.min(Math.max(requestedTarget,bounds.min),bounds.max);
  const bmi=profile.heightCm>0?profile.weightKg/Math.pow(profile.heightCm/100,2):null;
  const blockedReason=profileAge(profile,current)<18||profile.pregnancyOrBreastfeeding||profile.medicalNutrition
    ?'Targets aren’t available for this profile. You can still log food and weight.'
    :loss&&bmi!=null&&bmi<18.5?'Weight-loss coaching is unavailable at an underweight BMI.':null;
  const targetError=()=>{
    if(!paced)return undefined;
    if(requestedTarget<bounds.min||requestedTarget>bounds.max)return `Choose a target between ${displayWeight(bounds.min,units.weight,1)} and ${displayWeight(bounds.max,units.weight,1)} ${weightLabel(units.weight)}.`;
    if(profile.goal==='lose'&&targetWeight>=startWeight)return 'Choose a target below your current weight.';
    if(profile.goal==='gain'&&targetWeight<=startWeight)return 'Choose a target above your current weight.';
    if(profile.goal==='lose'&&profile.heightCm>0&&targetWeight/Math.pow(profile.heightCm/100,2)<18.5)return 'Choose a target with a BMI of at least 18.5.';
    return undefined;
  };
  const weightValueDisplay=(value:number)=><div className="target-weight-value">
    <strong><CoachNumber>{displayWeight(value,units.weight,1)}</CoachNumber></strong>
    <span>{weightLabel(units.weight)}</span>
    <small className="target-delta-badge">{value<startWeight?`${displayWeight(startWeight-value,units.weight,1)} ${weightLabel(units.weight)} to lose`:value>startWeight?`${displayWeight(value-startWeight,units.weight,1)} ${weightLabel(units.weight)} to gain`:'Current weight'}</small>
  </div>;

  return <div className="goal-phase-setup">
    {blockedReason?<CardFeedback tone="info" message={blockedReason}/>:(
      <>
        {profile.goal==='maintain'&&<Field
          id="coach-maintenance-weight"
          name="maintenanceWeight"
          label={`What weight do you want to maintain? (${weightLabel(units.weight)})`}
          type="number"
          step="any"
          required
          value={inputWeight(requestedTarget||null,units.weight,2)}
          onChange={event=>set('targetWeightKg',event.target.value===''?0:parseWeight(event.target.value,units.weight))}
          missing="Enter the weight you want to maintain."
          validate={()=>requestedTarget>=20&&requestedTarget<=400?undefined:`Enter ${displayWeight(20,units.weight,1)} to ${displayWeight(400,units.weight,1)} ${weightLabel(units.weight)}.`}
          hint={`Coach keeps your trend within ${displayWeight(maintenanceBandKg,units.weight,1)} ${weightLabel(units.weight)}.`}
        />}
        <SelectField id="goal-phase-mode" name="phaseMode" label="Track my goal by" value={mode} onChange={v=>{
          set('phaseMode',v);
          if(v==='duration'&&!profile.durationWeeks)set('durationWeeks',8);
          set('phaseStart',current);
          set('phaseStartWeightKg',startWeight);
          if(v==='weight'&&profile.targetWeightKg==null)set('targetWeightKg',startWeight);
        }}>
          {paced&&<option value="weight">Target weight</option>}
          <option value="duration">Duration</option>
          {profile.goal==='maintain'&&<option value="open">No end date</option>}
        </SelectField>

        {mode==='duration'&&<CircularSlider
          id="goal-duration-weeks"
          name="durationWeeks"
          label="How long should this phase run?"
          min={1}
          max={104}
          step={1}
          value={Math.min(Math.max(durationWeeks,1),104)}
          formatValue={value=>`${value} ${value===1?'week':'weeks'}`}
          centerValue={<div className="target-weight-value">
            <strong><CoachNumber>{Math.min(Math.max(durationWeeks,1),104)}</CoachNumber></strong>
            <span>{Math.min(Math.max(durationWeeks,1),104)===1?'week':'weeks'}</span>
            <small className="target-delta-badge">Ends {nearDate(phaseEndDate(current,Math.min(Math.max(durationWeeks,1),104)))}</small>
          </div>}
          minLabel="Min"
          maxLabel="Max"
          onChange={value=>set('durationWeeks',value)}
        />}

        {mode==='weight'&&paced&&<CircularSlider
          id="goal-target-weight"
          name="targetWeightKg"
          label={`Target weight (${weightLabel(units.weight)})`}
          min={bounds.min}
          max={bounds.max}
          step={0.1}
          value={targetWeight}
          formatValue={value=>`${displayWeight(value,units.weight,1)} ${weightLabel(units.weight)}`}
          centerValue={weightValueDisplay(targetWeight)}
          minLabel={loss?(bounds.min>startWeight*0.801?'Floor':'Min'):'Start'}
          maxLabel={loss?'Start':'Max'}
          validate={targetError}
          onChange={value=>set('targetWeightKg',value)}
          hint={`Within 20% of ${displayWeight(startWeight,units.weight,1)} ${weightLabel(units.weight)}${loss?', and above BMI 18.5':''}.`}
        />}
      </>
    )}
  </div>;
}

// Kept outside the component so a drag compares against the same arrays.
const lossRange:[number,number]=[-1,-0.5];
const gainRange:[number,number]=[0.25,0.5];

export function GoalPaceSetup({
  profile,
  set,
  acceptedExpenditure,
  units
}:{
  profile:ProfileDraft;
  set:(key:keyof ProfileDraft,value:unknown)=>void;
  acceptedExpenditure?:number|null;
  units:UnitPreferences;
}){
  const loss=profile.goal==='lose';
  const paced=profile.goal==='lose'||profile.goal==='gain'?profile.goal:null;
  const rate=profile.goalRatePercent??(loss?-0.5:profile.goal==='gain'?0.15:0);
  const current=today(profile.timeZone);
  const live=calculateLivePace(profile,undefined,acceptedExpenditure,current);
  const pace=weeklyPaceText(weeklyPaceMass(rate,profile.weightKg),units.weight);
  const bmi=profile.heightCm>0?profile.weightKg/Math.pow(profile.heightCm/100,2):null;
  const blockedReason=profileAge(profile,current)<18||profile.pregnancyOrBreastfeeding||profile.medicalNutrition
    ?'Targets aren’t available for this profile. You can still log food and weight.'
    :loss&&bmi!=null&&bmi<18.5?'Weight-loss coaching is unavailable at an underweight BMI.':null;

  const paceStatus=paced?getPaceStatus(paced,rate):undefined;
  const maintenance=`~${displayEnergy(live.expenditure,units.energy)} ${energyLabel(units.energy)}`;

  return <div className="goal-pace-setup">
    {blockedReason?<div className="live-calorie-card">
      <p className="source">{blockedReason}</p>
    </div>:<div className="live-calorie-card">
      <div className="live-calorie-header">
        <span className="live-calorie-tag">Estimated target</span>
        <div className="live-calorie-value">
        <strong><CoachNumber>{displayEnergy(live.target,units.energy)}</CoachNumber></strong> <span className="unit">{energyLabel(units.energy)} a day</span>
        </div>
      </div>
      <div className="live-calorie-meta">
        <span>{live.change===0?'At':`${displayEnergy(Math.abs(live.change),units.energy)} ${live.change<0?'under':'over'}`} maintenance ({maintenance})</span>
      </div>
    </div>}

    {paced&&<Slider
      id="goal-rate"
      name="goalRatePercent"
      label="Weekly weight change"
      min={loss?-1.5:0.05}
      max={loss?-0.1:0.75}
      // 0.001% of bodyweight is about 1 kcal a day at common body weights; a finger moves in rounder steps.
      step={0.001}
      pageStep={0.05}
      dragStep={0.05}
      nudgeStep={0.01}
      value={rate}
      formatValue={v=>`${signedPercent(v)} of body weight a week`}
      onChange={v=>set('goalRatePercent',v)}
      recommendedRange={loss?lossRange:gainRange}
      formatRecommended={signedPercent}
      valueDisplay={<span className="pace-value"><strong>{signedPercent(rate)}</strong>{pace}</span>}
      hint={paceStatus&&<><strong>{paceStatus.label}</strong> {paceStatus.hint}</>}
    />}
  </div>;
}

export function GoalSetup(props:{
  profile:ProfileDraft;
  set:(key:keyof ProfileDraft,value:unknown)=>void;
  acceptedExpenditure?:number|null;
  units:UnitPreferences;
}){
  return <CoachLayout className="goal-setup">
    <GoalPaceSetup {...props}/>
    <GoalPhaseSetup profile={props.profile} set={props.set} units={props.units}/>
  </CoachLayout>;
}
