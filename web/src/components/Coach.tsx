import {Form,FieldFrame,validateFields} from './ui/Form';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Check,Sliders} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import type {Profile,CoachResult,UnitPreferences} from '../types';
import {number,today} from '../lib/format';
import {normalizeProfileSex,profilesEqual} from '../lib/profile';
import {numericInputGuards} from '../lib/numericInput';
import {ageOn} from '../lib/age';
import {calculateLivePace,calculateDefaultPace,carbsBlockedMessage,storedSplit} from '../lib/coachCalc';
import {macroKeys,macroLabels,macroPresets,normalise,splitFromGrams,type MacroSplit} from '../lib/macros';
import {Button} from './ui/Button';
import {SegmentedControl} from './ui/SegmentedControl';
import {Field,SelectField} from './ui/Field';
import {DatePicker} from './ui/DatePicker';
import {GoalPaceSetup,GoalPhaseSetup,GoalSelection} from './GoalSetup';
import {MacroSetup} from './MacroSetup';
import {WeeklyProgramSetup} from './WeeklyProgramSetup';
import {WeeklyScheduleReview} from './coach/WeeklyScheduleReview';
import {TargetFigures} from './coach/TargetFigures';
import {CoachGoalCard} from './coach/CoachGoalCard';
import {PlanDetails} from './coach/PlanDetails';
import {CoachStepJumps} from './coach/CoachStepJumps';
import {defaultStartingWeightKg,formatWeeklyPaceEquivalent,calorieChangeLine} from '../lib/coachPlanHelpers';
import {allocateWeeklyCalories,normaliseDistribution} from '../lib/dailyTargets';
import {CoachLayout,CoachWait,useCoachSteps} from './ui/CoachMotion';
import {useCoachProposal} from '../useCoachProposal';
import {useProfileEdit} from '../useProfileEdit';
import {coachOpensAt,isMaintenanceConfirmed,stepIn,type StepKey} from '../lib/coachPlace';
import {MiniUnitToggle} from './ui/MiniUnitToggle';
import {cmFromHeightParts,displayEnergy,displayHeight,displayWeight,energyLabel,heightPartsFromCm,inputEnergy,inputWeight,parseEnergy,parseWeight,unitsFor,weightLabel} from '../lib/units';
import {useAsyncAction} from './ui/useAsyncAction';
import {resolveGoalStartWeight,resolveMaintenanceWeight} from '../lib/goalPhase';
import {goalLabel} from '../lib/goalHistory';
import {GoalHistoryPanel} from './GoalHistoryPanel';
import {CardFeedback} from './ui/CardFeedback';
import {MotionPanel} from './ui/Motion';
import {ActivitySelection} from './ActivitySelection';
import {activityFields,closestActivityLevel} from '../lib/activityLevels';
import {carryExpenditure,equationProfile,prepareCoachingProfile} from '../lib/profileExpenditure';
import {cleanTrend} from '../lib/weightSignal';
import {trendInsight} from '../lib/trendInsight';
import {latestWeighIns} from '../lib/weighInList';
import {recentMaintenanceTrend} from '../lib/maintenanceGoal';

type MainTab='targets'|'plan'|'history';
const stepOrder=['body','activity','goal','goal-details','pace','macros','macro-adjustments','distribution','review'] as const;
const tabOrder:MainTab[]=['targets','plan','history'];

const balancedSplit=()=>normalise({protein:30,carbs:40,fat:30});

export {goalLabel};
const presetLabel=(id:string|null|undefined)=>macroPresets.find(p=>p.id===id)?.label??'Custom';

export function Coach({store,onboarding=false}:{store:NutritionStore;onboarding?:boolean}){
  const state=store.state!;
  const [review,setReview]=useState(false);
  const {busy:saving,run:runSave,pending:savingPending}=useAsyncAction();
  const {profile,setProfile,prefillStartingWeight,startedOver,baseRevision,basedOn,overtaken,opensAt,submit,discard}=useProfileEdit({
    store,paused:review||savingPending,onReplaced:(next,previous)=>{
      setWeeklyDraft(undefined);
      setMaintenanceConfirmed(isMaintenanceConfirmed(next.base.profile));
      setCustomSplit(storedSplit(next.draft)??balancedSplit());
      // Follow the plan to where Coach would open for it, unless the user has already gone somewhere else.
      const opened=coachOpensAt(previous.base);
      const opens=coachOpensAt(next.base);
      const stillThere=mainTab===opened.tab&&(opened.tab!=='plan'||step===opened.step);
      if(stillThere)setMainTab(opens.tab);
      setStep(stillThere&&opens.tab!==opened.tab?opens.step:stepIn(next.draft,step));
    }
  });
  const [message,setMessage]=useState('');
  // The confirmation is a passing acknowledgement, not a standing banner.
  useEffect(()=>{
    if(!message)return;
    const timer=window.setTimeout(()=>setMessage(''),4000);
    return()=>window.clearTimeout(timer);
  },[message]);
  const [mainTab,setMainTab]=useState<MainTab>(opensAt.tab);
  const previousTab=useRef<MainTab>(mainTab);
  const tabDirection=useRef<1|-1>(1);
  if(previousTab.current!==mainTab){
    const prevIdx=tabOrder.indexOf(previousTab.current);
    const nextIdx=tabOrder.indexOf(mainTab);
    tabDirection.current=nextIdx>=prevIdx?1:-1;
    previousTab.current=mainTab;
  }
  const [maintenanceConfirmed,setMaintenanceConfirmed]=useState(isMaintenanceConfirmed(state.profile));
  const [weeklyDraft,setWeeklyDraft]=useState<number[]>();
  const [customSplit,setCustomSplit]=useState<MacroSplit>(()=>storedSplit(profile)??balancedSplit());
  const {step,go:setStep,stage}=useCoachSteps<StepKey>(opensAt.step,stepOrder,`${mainTab}-${review}`);
  const reviewPanel=useRef<HTMLElement>(null);
  useEffect(()=>{if(review)reviewPanel.current?.focus({preventScroll:true});},[review]);

  const plans=store.state!.plans.filter(p=>!p.deleted);
  const isInitialSetup=onboarding||plans.length===0;

  // Profile edits create a proposal; the newest accepted plan remains active
  // until the user explicitly accepts that proposal.
  const accepted=plans[0];
  const acceptedPlan:CoachResult|undefined=accepted?JSON.parse(accepted.resultJson):undefined;
  const current=today(store.state!.profile?.timeZone);
  const settings=store.state!.settings??{checkInWeekday:1,revision:0};
  const units=unitsFor(settings);
  const currentGoalWeight=resolveGoalStartWeight({
    fallbackKg:profile.weightKg,
    weights:store.state!.weights,
    trendSeed:store.state!.weightTrendSeed??[],
    metric:settings.weightGoalMetric??'scale',
    current
  });
  const latestKg=useMemo(()=>{
    const metric=settings.weightGoalMetric??'scale';
    if(metric==='trend'){
      const points=cleanTrend([...(store.state!.weightTrendSeed??[]),...store.state!.weights.filter(w=>!w.deleted)],current);
      return trendInsight(points)?.latest.kg??null;
    }
    return latestWeighIns(store.state!.weights,current,1)[0]?.kg??null;
  },[settings.weightGoalMetric,store.state!.weightTrendSeed,store.state!.weights,current]);
  const derivedAge=ageOn(profile.dateOfBirth,current);
  const pending=store.local!.queue.length>0;
  const changed=!profilesEqual(profile,store.state!.profile);
  // Creating or editing a plan starts from the latest weigh-in rather than the weight saved with the
  // previous plan. It runs on entry (and when a newer saved plan starts the form over), and never over a
  // form that already holds other edits, so a weight typed or a unit switched afterwards is left alone.
  useEffect(()=>{
    const latest=defaultStartingWeightKg(latestKg,units.weight);
    if(latest==null||!isInitialSetup&&mainTab!=='plan')return;
    prefillStartingWeight(latest);
  },[mainTab,isInitialSetup,startedOver]);
  const proposalFlow=useCoachProposal({store,draft:profile,changed,
    onAccepted:refreshed=>{setMessage('Plan active.');if(refreshed){setReview(false);setMainTab('targets');}}});
  const {proposal,operation:proposalOperation,setOperation,error,setError,setProposal,setWantsProposal,acceptProposal,retryRefresh:refreshTargets,
    loadProposal:requestProposal,invalidate,acceptance,locked,online}=proposalFlow;
  const operation=saving?'saving':proposalOperation;
  const busy=savingPending||proposalFlow.busy;

  const updateUnits=(patch:Partial<UnitPreferences>)=>{
    const data={
      ...(patch.weight!==undefined?{weightUnit:patch.weight}:{}),
      ...(patch.energy!==undefined?{energyUnit:patch.energy}:{}),
      ...(patch.height!==undefined?{heightUnit:patch.height}:{})
    };
    void store.mutate({kind:'settings',recordId:store.state!.id,expectedRevision:settings.revision,data,delete:false});
  };

  const set=(key:keyof Profile,value:unknown)=>{
    invalidate();
    if(key==='goal')setMaintenanceConfirmed(false);
    if(key!=='distributionShares')setWeeklyDraft(undefined);
    setProfile(p=>normalizeProfileSex({
      ...p,
      [key]:value,
      // The stored age mirrors the date of birth so an older record stays consistent offline.
      ...(key==='dateOfBirth'?{age:ageOn(value as string,current)??p.age}:{}),
      ...(key==='activityLevel'?activityFields(value as NonNullable<Profile['activityLevel']>):{}),
      ...(key==='goal'?{
        goalRatePercent:value==='lose'?-0.5:value==='gain'?0.25:0,
        energyAdjustmentPercent:value==='lose'?15:value==='gain'?5:0,
        phaseMode:value==='maintain'?'duration' as const:'weight' as const,
        phaseStart:current,
        phaseStartWeightKg:currentGoalWeight,
        targetWeightKg:value==='maintain'?null:currentGoalWeight,
        durationWeeks:p.durationWeeks??8
      }:{})
    }));
    setProposal(undefined);
  };

  const setSplit=(next:MacroSplit|null,preset:string|null)=>{
    invalidate();
    if(next&&preset==='custom')setCustomSplit(next);
    setProfile(p=>({...p,
      proteinPercent:next?.protein??null,
      carbsPercent:next?.carbs??null,
      fatPercent:next?.fat??null,
      macroPreset:preset,
      // A chosen split owns every macro, so a stale gram override cannot silently win.
      proteinGrams:preset===null||next?null:p.proteinGrams}));
    setProposal(undefined);
  };

  const loadProposal=()=>{setReview(true);void requestProposal();};

  const retryRefresh=async()=>{await refreshTargets();if(proposalFlow.operation!=='refresh-error')setReview(false);};

  const latestExpenditure=store.state!.energyEstimates?.filter(point=>point.expenditure!=null).sort((left,right)=>left.date.localeCompare(right.date)).at(-1)?.expenditure;
  const acceptedExpenditure=accepted?.profileRevision===store.state!.profileRevision?acceptedPlan?.expenditure:null;
  const draftExpenditure=carryExpenditure(store.state!.profile,profile,latestExpenditure??acceptedExpenditure);
  const coachingWeights=[...state.weightTrendSeed??[],...state.weights.filter(weight=>!weight.deleted)];
  const maintenanceWeight=profile.targetWeightKg??resolveMaintenanceWeight(coachingWeights,current,currentGoalWeight);
  const previewProfile=equationProfile(profile.goal==='maintain'?{...profile,targetWeightKg:maintenanceWeight}:profile,coachingWeights,current);
  const maintenanceTrend=profile.goal==='maintain'?recentMaintenanceTrend(cleanTrend(coachingWeights,current),current):null;
  const live=calculateLivePace(previewProfile,undefined,draftExpenditure,current,maintenanceTrend);
  const weeklyValues=weeklyDraft??(profile.distributionShares?.length===7
    ?allocateWeeklyCalories(live.weeklyCalories,profile.distributionShares)
    :live.dailyCalories);
  const unevenWeek=weeklyValues.some(value=>Math.abs(value-weeklyValues[0])>1);
  const weeklyValid=weeklyValues.length===7&&weeklyValues.every(value=>Number.isInteger(value)&&value>=0)&&Math.abs(weeklyValues.reduce((sum,value)=>sum+value,0)-Math.round(live.weeklyCalories))<=2;
  const coachDefault=calculateDefaultPace(previewProfile,draftExpenditure,current,maintenanceTrend);
  const coachDefaultSplit=coachDefault.split??normalise({protein:30,carbs:40,fat:30});
  const selectedPresetId=profile.macroPreset??(storedSplit(profile)?'custom':'auto');
  const selectedPreset=macroPresets.find(preset=>preset.id===selectedPresetId);
  const savedProfile=!isInitialSetup?store.state?.profile:null;
  const savedActivityLevel=savedProfile?(savedProfile.activityLevel??closestActivityLevel(savedProfile)):undefined;
  const savedGoal=savedProfile?savedProfile.goal:undefined;
  const calorieChange=acceptedPlan?calorieChangeLine(acceptedPlan.calories,live.target,units.energy):'';
  const split=selectedPresetId==='auto'
    ?coachDefaultSplit
    :selectedPresetId==='custom'
      ?customSplit
      :(selectedPreset?.split??coachDefaultSplit);
  const canAdvanceBody=Boolean(derivedAge!=null&&derivedAge>=18&&derivedAge<=120&&profile.heightCm>=80&&profile.heightCm<=250&&profile.weightKg>=20&&profile.weightKg<=400&&profile.sex);
  const canAdvanceActivity=Boolean(profile.activity>=1.2&&profile.activity<=2.5);
  const phaseInitial=currentGoalWeight;
  const target=profile.targetWeightKg??phaseInitial;
  const canAdvanceGoal=Boolean(profile.goal);
  const canAdvanceGoalDetails=Boolean(profile.goal&&(profile.goal!=='maintain'||maintenanceWeight>=20&&maintenanceWeight<=400)&&(
    profile.phaseMode==='open'&&profile.goal==='maintain'
    ||profile.phaseMode==='duration'&&profile.durationWeeks!=null&&profile.durationWeeks>=1&&profile.durationWeeks<=104&&Number.isInteger(profile.durationWeeks)
    ||profile.phaseMode==='weight'&&profile.goal!=='maintain'&&target>=20&&target<=400&&phaseInitial>=20&&phaseInitial<=400&&(profile.goal==='lose'?target<phaseInitial&&target/Math.pow(profile.heightCm/100,2)>=18.5:target>phaseInitial)
  ));
  const canAdvancePace=Boolean(profile.goal==='maintain'||profile.goalRatePercent!=null);
  const needsMaintenanceConfirmation=profile.goal==='maintain'&&!maintenanceConfirmed;
  const confirmMaintenanceWeight=()=>{
    setMaintenanceConfirmed(true);
    setProfile(draft=>({...draft,targetWeightKg:maintenanceWeight}));
  };

  const openPlan=(target:StepKey='body')=>{
    if(locked.current||acceptance.current)return;
    invalidate();setReview(false);setError('');setMessage('');setMainTab('plan');
    setStep(needsMaintenanceConfirmation&&stepOrder.indexOf(target)>stepOrder.indexOf('goal-details')?'goal-details':target);
  };

  const discardEdits=()=>{
    if(locked.current||acceptance.current)return;
    invalidate();setReview(false);setError('');discard();
  };

  const CARBS_BLOCKED_MESSAGE=carbsBlockedMessage(profile);
  const submitProfile=async()=>{
    if(locked.current||step!=='review')return;
    if(!canAdvanceBody){setStep('body');setError('Review your body measurements and date of birth.');return;}
    if(!canAdvanceActivity){setStep('activity');setError('Choose your usual activity.');return;}
    if(!canAdvanceGoal){setStep('goal');setError('Choose a goal.');return;}
    if(!canAdvanceGoalDetails||needsMaintenanceConfirmation){setStep('goal-details');setError('Review your phase details.');return;}
    if(!canAdvancePace){setStep('pace');setError('Review your pace.');return;}
    if(!weeklyValid){setError(`Your seven daily energy values must total exactly ${displayEnergy(Math.round(live.weeklyCalories),units.energy)} ${energyLabel(units.energy)}.`);return;}
    if(live.carbsBlocked){setError(CARBS_BLOCKED_MESSAGE);return;}
    locked.current=true;setError('');
    try{
    const submittedProfile=prepareCoachingProfile(profile,current,currentGoalWeight);
    submit(submittedProfile);
    await runSave(()=>store.mutate({
        kind:'profile',
        recordId:store.state!.id,
        expectedRevision:baseRevision,
        data:submittedProfile,
        delete:false,
        basedOn
      }));
    setProposal(undefined);
    setReview(true);
    setWantsProposal(true);
    setOperation('waiting');
    setMainTab('plan');
    setMessage('');
    }catch(ex){setError((ex as Error).message);setOperation('error');}
    finally{locked.current=false;}
  };

  const steps=[
    {id:'body',label:'Body'},
    {id:'activity',label:'Activity'},
    {id:'goal',label:'Goal'},
    {id:'goal-details',label:'Goal details'},
    ...(profile.goal==='maintain'?[]:[{id:'pace',label:'Pace'}]),
    {id:'macros',label:'Macros'},
    ...(selectedPresetId==='custom'?[{id:'macro-adjustments',label:'Adjust'}]:[]),
    {id:'distribution',label:'Distribution'},
    {id:'review',label:'Review'}
  ] as const;
  const currentStepDef=steps.find(s=>s.id===step)??steps[0];
  const stepIndex=steps.findIndex(s=>s.id===step);
  const activeStepIndex=stepIndex>=0?stepIndex:0;

  const reviewGrams={protein:Math.round(live.protein),carbs:Math.round(live.carbs),fat:Math.round(live.fat)};
  const weeklyError=`Your seven daily energy values must total exactly ${displayEnergy(Math.round(live.weeklyCalories),units.energy)} ${energyLabel(units.energy)}.`;
  const canNavigateTo=(targetStep:StepKey)=>{
    const targetIndex=steps.findIndex(item=>item.id===targetStep);
    if(targetIndex<0)return false;
    if(targetIndex<=activeStepIndex){setError('');return true;}
    if(!validateFields(stage.current))return false;
    // Gate by step id, not position: Pace and Adjust come and go with the goal and macro preset.
    const gates:[StepKey,boolean,string][]=[
      ['body',canAdvanceBody,'Review your body measurements and date of birth.'],
      ['activity',canAdvanceActivity,'Choose your usual activity.'],
      ['goal',canAdvanceGoal,'Choose a goal.'],
      ['goal-details',canAdvanceGoalDetails&&(!needsMaintenanceConfirmation||step==='goal-details'),'Review your phase details.'],
      ['pace',canAdvancePace,'Review your pace.'],
    ];
    for(const [gateStep,passes,message] of gates){
      const gateIndex=steps.findIndex(item=>item.id===gateStep);
      if(gateIndex>=0&&gateIndex<targetIndex&&!passes){setStep(gateStep);setError(message);return false;}
    }
    if(live.carbsBlocked&&(targetStep==='distribution'||targetStep==='review')){setError(CARBS_BLOCKED_MESSAGE);return false;}
    if(targetStep==='review'&&!weeklyValid){setError(weeklyError);return false;}
    if(needsMaintenanceConfirmation&&step==='goal-details')confirmMaintenanceWeight();
    setError('');
    return true;
  };

  const waitingLabel=!online?'Profile retained on this device. Waiting for a connection.'
    :changed&&!pending?'Your profile changed. Return to edit before calculating targets.'
    :store.error?'Profile retained. Waiting for the connection to recover.'
    :'Profile retained. Waiting for synchronization…';
  const operationLabel=operation==='saving'?'Saving on this device…':operation==='waiting'?waitingLabel
    :operation==='updating'?'Updating proposal…':operation==='accepting'?'Activating plan…'
    :operation==='refreshing'?'Loading active targets…':'Calculating targets…';
  const proposalPanel=review?<section ref={reviewPanel} tabIndex={-1} aria-label="Plan review" className="panel proposal-card"><CoachLayout>
    {proposal?<>
    <div className="section-heading">
      <div><h2>Proposed targets</h2></div>
      <Button size="md" variant="primary" disabled={busy||pending||!online||!proposal.canAccept} onClick={()=>void acceptProposal()}>
        {operation==='accepting'?'Activating plan…':operation==='updating'?'Updating proposal…':'Accept this plan'}
      </Button>
    </div>
    <TargetFigures result={proposal.result} units={units} weightKg={previewProfile.weightKg??profile.weightKg}/>
    {proposal.holdReason&&<CardFeedback tone="info" message={proposal.holdReason}/>}
    {!proposal.canAccept&&!proposal.holdReason&&<CardFeedback tone="warning" message={proposal.result.explanation}/>}
    </>:<h2>{message?'Active plan':'Review plan'}</h2>}
    {(busy||operation==='waiting')&&<CoachWait label={operationLabel} active={operation!=='waiting'||(online&&!store.error)}/>}
    {operation==='error'&&(proposal?<CardFeedback message={error}/>:<CardFeedback title="Target calculation failed" message={error??'Targets could not be calculated.'} action={{label:'Retry calculation',onClick:()=>void loadProposal(),disabled:!online||pending||changed}}/>)}
    {operation==='refresh-error'&&<CardFeedback title="Active targets unavailable" message={error??'The active targets could not be loaded.'} action={{label:'Retry loading targets',onClick:()=>void retryRefresh()}}/>}
    <div className="coach-review-actions"><Button variant="tertiary" disabled={savingPending||!!acceptance.current||operation==='saving'||operation==='accepting'||operation==='updating'||operation==='refreshing'} onClick={()=>openPlan('review')}><ArrowLeft size={16}/>Back to edit</Button></div>
  </CoachLayout></section>:null;

  const targetsTab=<div className="coach-targets">
    <div className="coach-targets-main">
    <CoachGoalCard state={store.state!} units={units} acceptedPlan={acceptedPlan} current={current} disabled={busy||!!acceptance.current} onEdit={()=>openPlan()}/>
    {state.profile?.goal==='maintain'&&state.profile.targetWeightKg==null&&<section className="panel actions">
      <Button variant="primary" disabled={busy||!!acceptance.current} onClick={()=>openPlan('goal-details')}>Set maintenance weight</Button>
    </section>}
    {acceptedPlan&&<section className="panel">
      <div className="section-heading">
        <div>
          <h2>Active targets</h2>
        </div>
      </div>
      <TargetFigures result={acceptedPlan} units={units} weightKg={previewProfile.weightKg??profile.weightKg}/>
    </section>}
    </div>
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Plan details</h2>
        </div>
      </div>
      <PlanDetails profile={profile} weightKg={previewProfile.weightKg??profile.weightKg} macroLabel={presetLabel(storedSplit(profile)?profile.macroPreset??'custom':'auto')} age={derivedAge??profile.age} units={units} dailyCalories={acceptedPlan?.dailyCalories} disabled={busy||!!acceptance.current} onEditStep={target=>openPlan(target)}/>
    </section>
  </div>;

  const planTab=<section className="panel">
    <div className="section-heading coach-plan-heading">
      <div><h2>{isInitialSetup?'Set up profile':'Edit plan'}</h2></div>
      {!isInitialSetup&&<Button variant="secondary" size="sm" onClick={()=>{setMessage('');setMainTab('targets');}}>
        <ArrowLeft size={16} aria-hidden="true"/>Targets
      </Button>}
    </div>

    <Form onSubmit={e=>{e.preventDefault();if(step==='review')void submitProfile();else {
      let nextStep=steps[activeStepIndex+1]?.id as StepKey|undefined;
      if(nextStep&&canNavigateTo(nextStep))setStep(nextStep);
    }}}>
      <CoachLayout><div ref={stage} className="coach-step-stage" data-step={step}>
      <div className="coach-step-progress" role="group" aria-label={`Plan progress: step ${activeStepIndex+1} of ${steps.length}, ${currentStepDef.label}`}>
        <div className="coach-step-progress-label"><span>Step {activeStepIndex+1} of {steps.length}</span><h3 tabIndex={-1} data-step-heading className="coach-step-heading">{currentStepDef.label}</h3></div>
        <div className="coach-step-progress-track" role="progressbar" aria-label="Plan completion" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={activeStepIndex+1}>
          <span style={{transform:`scaleX(${(activeStepIndex+1)/steps.length})`}}/>
        </div>
      </div>
      {!isInitialSetup&&<CoachStepJumps steps={steps} current={currentStepDef.id} onJump={id=>{const target=id as StepKey;if(canNavigateTo(target))setStep(target);}}/>}
      {step==='body'&&<div className="step-content">
        <div className="form-grid">
          <DatePicker id="coach-date-of-birth" name="dateOfBirth" validate={()=>derivedAge!=null&&(derivedAge<18||derivedAge>120)?'Coaching is available to adults aged 18 to 120.':undefined} label="Date of birth" required min="1900-01-01" max={current} value={profile.dateOfBirth??''} onChange={v=>set('dateOfBirth',v)} hint={derivedAge!=null?`${derivedAge} years old`:undefined} hintPlacement="label"/>
          {units.height==='cm'?(
            <Field id="coach-height" name="heightCm" label="Height (cm)" type="number" required min="80" max="250" step="0.1" value={profile.heightCm||''} onChange={e=>set('heightCm',Number(e.target.value)||0)} labelAction={<MiniUnitToggle<'cm'|'ft-in'> label="Height unit" value={units.height} onChange={v=>updateUnits({height:v})} options={[{value:'cm',label:'cm'},{value:'ft-in',label:'ft'}]}/>}/>
          ):(
            <FieldFrame label="Height (ft / in)" className="field">
              <div className="field-label-row">
                <label htmlFor="coach-height-feet">Height (ft / in)</label>
                <MiniUnitToggle<'cm'|'ft-in'> label="Height unit" value={units.height} onChange={v=>updateUnits({height:v})} options={[{value:'cm',label:'cm'},{value:'ft-in',label:'ft'}]}/>
              </div>
              <div className="height-ft-in-group">
                <div className="height-ft-in-field">
                  <input
                    id="coach-height-feet"
                    name="heightFeet"
                    aria-label="Height (feet)"
                    type="number"
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    min="2"
                    max="8"
                    step="1"
                    placeholder="ft"
                    {...numericInputGuards({allowDecimal:false,allowNegative:false})}
                    value={profile.heightCm?heightPartsFromCm(profile.heightCm).feet:''}
                    onChange={e=>{
                      const parts=heightPartsFromCm(profile.heightCm||0);
                      const next=cmFromHeightParts(e.target.value,String(parts.inches));
                      set('heightCm',Number.isFinite(next)?next:0);
                    }}
                  />
                  <span className="unit-affix">ft</span>
                </div>
                <div className="height-ft-in-field">
                  <input
                    id="coach-height-inches"
                    name="heightInches"
                    aria-label="Height (inches)"
                    type="number"
                    inputMode="decimal"
                    autoComplete="off"
                    required
                    min="0"
                    max="11.9"
                    step="0.1"
                    placeholder="in"
                    {...numericInputGuards({allowDecimal:true,allowNegative:false})}
                    value={profile.heightCm?heightPartsFromCm(profile.heightCm).inches:''}
                    onChange={e=>{
                      const parts=heightPartsFromCm(profile.heightCm||0);
                      const next=cmFromHeightParts(String(parts.feet),e.target.value);
                      set('heightCm',Number.isFinite(next)?next:0);
                    }}
                  />
                  <span className="unit-affix">in</span>
                </div>
              </div>
            </FieldFrame>
          )}
          <Field id="coach-weight" name="weightKg" label={`Starting weight (${weightLabel(units.weight)})`} type="number" required min={units.weight==='lb'?44.1:20} max={units.weight==='lb'?881.8:400} step="0.1" value={profile.weightKg?inputWeight(profile.weightKg,units.weight,1):''} onChange={e=>{const next=parseWeight(e.target.value,units.weight);set('weightKg',Number.isFinite(next)?next:0);}} labelAction={<MiniUnitToggle<'kg'|'lb'> label="Weight unit" value={units.weight} onChange={v=>updateUnits({weight:v})} options={[{value:'kg',label:'kg'},{value:'lb',label:'lb'}]}/>}/>
          <SelectField id="coach-sex" name="sex" required label="Sex" value={profile.sex} onChange={v=>set('sex',v)}>
            <option value="" disabled>Choose sex</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </SelectField>
        </div>
        <div className="step-actions">
          <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current))setStep('activity');}}>
            Next: Activity <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='activity'&&<div className="step-content">
        <ActivitySelection profile={profile} currentLevel={savedActivityLevel??undefined} onChange={level=>set('activityLevel',level)}/>
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep('body')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current))setStep('goal');}}>
            Next: Goal <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='goal'&&<div className="step-content">
        <GoalSelection profile={profile} set={set} currentGoal={savedGoal}/>
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep('activity')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current)&&canAdvanceGoal)setStep('goal-details');}}>
            Next: Details <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='goal-details'&&<div className="step-content">
        <GoalPhaseSetup
          profile={profile}
          set={set}
          units={units}
          weights={store.state!.weights}
          trendSeed={store.state!.weightTrendSeed??[]}
          weightGoalMetric={settings.weightGoalMetric??'scale'}
          currentWeightKg={currentGoalWeight} maintenanceWeightKg={maintenanceWeight}
        />
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep('goal')}><ArrowLeft size={16}/> Back</Button>
          {profile.goal==='maintain'?(
            <Button type="button" size="md" variant="primary" onClick={()=>{
              if(validateFields(stage.current)&&canAdvanceGoalDetails){confirmMaintenanceWeight();setStep('macros');}
            }}>
              Next: Macros <ArrowRight size={16}/>
            </Button>
          ):(
            <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current)&&canAdvanceGoalDetails)setStep('pace');}}>
              Next: Pace <ArrowRight size={16}/>
            </Button>
          )}
        </div>
      </div>}

      {step==='pace'&&<div className="step-content">
        <GoalPaceSetup profile={previewProfile} set={set} acceptedExpenditure={draftExpenditure} units={units}/>
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep('goal-details')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current))setStep('macros');}}>
            Next: Macros <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='macros'&&<div className="step-content">
        <p className="step-description">Choose a macro pattern. Select Custom to set your own percentages.</p>
        <MacroSetup
          calories={live.target}
          split={split}
          mode="presets"
          presetId={selectedPresetId}
          coachDefault={coachDefaultSplit}
          coachDefaultGrams={coachDefault}
          customSplit={customSplit}
          onChange={next=>setSplit(next,'custom')}
          onPreset={(id,next)=>setSplit(next,id==='auto'?null:id)}
        />
        {live.carbsBlocked&&<div className="macro-error-notice" style={{marginTop:'12px'}}><CardFeedback message={CARBS_BLOCKED_MESSAGE}/></div>}
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep(profile.goal==='maintain'?'goal-details':'pace')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" disabled={live.carbsBlocked} onClick={()=>{
            if(live.carbsBlocked){setError(CARBS_BLOCKED_MESSAGE);return;}
            setStep(selectedPresetId==='custom'?'macro-adjustments':'distribution');
          }}>
            Next: {selectedPresetId==='custom'?'Adjust':'Distribution'} <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='macro-adjustments'&&<div className="step-content">
        <p className="step-description">Adjust each macro when you want a different split. The total always stays at 100%.</p>
        <MacroSetup
          calories={live.target}
          split={split}
          mode="adjustments"
          presetId={selectedPresetId}
          coachDefault={coachDefaultSplit}
          customSplit={customSplit}
          onChange={next=>setSplit(next,'custom')}
          onPreset={(id,next)=>setSplit(next,id==='auto'?null:id)}
        />
        <p className="source macro-selection-note">Starting pattern: <strong>{presetLabel(selectedPresetId)}</strong></p>
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep('macros')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current))setStep('distribution');}}>
            Next: Distribution <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='distribution'&&<div className="step-content">
        <p className="step-description">Keep the same weekly calorie budget while choosing how it lands across the week.</p>
        <WeeklyProgramSetup
          key={startedOver}
          budget={live.weeklyCalories}
          values={weeklyValues}
          energyUnit={units.energy}
          custom={Boolean(profile.distributionShares && !profile.distributionShares.every((v, _, a) => Math.abs(v - a[0]) < 0.01))}
          onChange={(values, isCustom)=>{
            setWeeklyDraft(values);
            set('distributionShares', isCustom ? normaliseDistribution(values) : null);
          }}
        />
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep(selectedPresetId==='custom'?'macro-adjustments':'macros')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" onClick={()=>{if(weeklyValid)setStep('review');else setError(weeklyError);}}>
            Next: Review <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='review'&&<div className="step-content">
        <p className="step-description">Review your choices before saving this profile and calculating targets.</p>
        <section className="macro-review-summary" aria-labelledby="macro-review-title">
          <div className="macro-review-header">
            <div>
              <h3 id="macro-review-title">Plan summary</h3>
            </div>
            <span className="macro-review-pattern-pill">{presetLabel(selectedPresetId)} macro pattern</span>
          </div>
          {calorieChange&&<p className="coach-review-calorie-diff">{calorieChange}</p>}
          <div className="summary-metrics-grid">
            <div className="summary-metric-tile">
              <span className="summary-metric-label">Goal</span>
              <strong className="summary-metric-val">{goalLabel(profile.goal||'maintain')}</strong>
              {profile.goal==='maintain'&&<span className="summary-metric-sub">{displayWeight(maintenanceWeight,units.weight,1)} {weightLabel(units.weight)} target</span>}
              {profile.goalRatePercent && profile.goal !== 'maintain' ? (
                <span className="summary-metric-sub">{profile.goalRatePercent > 0 ? '+' : ''}{profile.goalRatePercent}% / week</span>
              ) : null}
            </div>
            <div className="summary-metric-tile">
              <span className="summary-metric-label">{profile.phaseMode === 'duration'||profile.goal==='maintain' ? 'Phase duration' : 'Target weight'}</span>
              <strong className="summary-metric-val">
                {profile.phaseMode === 'duration'
                  ? `${profile.durationWeeks ?? 8} weeks`
                  : profile.goal!=='maintain'&&profile.targetWeightKg != null
                    ? `${displayWeight(profile.targetWeightKg, units.weight, 1)} ${weightLabel(units.weight)}`
                    : 'Ongoing'}
              </strong>
              {profile.phaseMode === 'weight' && profile.targetWeightKg != null && (profile.phaseStartWeightKg ?? profile.weightKg) ? (
                <span className="summary-metric-sub">
                  From {displayWeight(profile.phaseStartWeightKg ?? profile.weightKg, units.weight, 1)} {weightLabel(units.weight)}
                </span>
              ) : null}
            </div>
            <div className="summary-metric-tile">
              <span className="summary-metric-label">{unevenWeek?'Weekly daily average':'Daily target'}</span>
              <strong className="summary-metric-val highlight">{displayEnergy(live.target, units.energy)}</strong>
              <span className="summary-metric-sub">{energyLabel(units.energy)} / day</span>
            </div>
            <div className="summary-metric-tile">
              <span className="summary-metric-label">Weekly budget</span>
              <strong className="summary-metric-val">{displayEnergy(live.weeklyCalories, units.energy)}</strong>
              <span className="summary-metric-sub">{energyLabel(units.energy)} / week</span>
            </div>
          </div>

          <div className="macro-summary-section">
            <div className="macro-summary-section-head">
              <span className="macro-summary-title">{unevenWeek?'Average daily macros':'Macro distribution'}</span>
            </div>
            <div className="macro-summary-bar" aria-hidden="true">
              <div className="macro-bar-segment protein" style={{width: `${split.protein}%`}} />
              <div className="macro-bar-segment carbs" style={{width: `${split.carbs}%`}} />
              <div className="macro-bar-segment fat" style={{width: `${split.fat}%`}} />
            </div>
            <div className="macro-review-grid">
              {macroKeys.map(key => {
                const kcal = Math.round(reviewGrams[key] * (key === 'fat' ? 9 : 4));
                return (
                  <div key={key} className={`macro-review-chip ${key}`}>
                    <div className="macro-chip-head">
                      <span className={`macro-swatch ${key}`} aria-hidden="true" />
                      <span className="macro-chip-name">{macroLabels[key]}</span>
                    </div>
                    <strong className="macro-chip-pct">{split[key]}%</strong>
                    <span className="macro-chip-meta">{reviewGrams[key]} g <small>({displayEnergy(kcal, units.energy)} {energyLabel(units.energy)})</small></span>
                  </div>
                );
              })}
            </div>
          </div>

          <WeeklyScheduleReview
            weeklyValues={weeklyValues}
            shares={profile.distributionShares}
            energyUnit={units.energy}
          />
        </section>
        {live.carbsBlocked&&<div className="macro-error-notice" style={{marginTop:'16px'}}><CardFeedback message={CARBS_BLOCKED_MESSAGE}/></div>}
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep('distribution')}><ArrowLeft size={16}/> Back</Button>
          <Button variant="primary" size="md" type="submit" disabled={busy||!weeklyValid||live.carbsBlocked}>
            {operation==='saving'?'Saving…':isInitialSetup?'Create estimate':'Save profile'}
          </Button>
        </div>
      </div>}
      </div></CoachLayout>
    </Form>
  </section>;

  const historyTab=<GoalHistoryPanel plans={plans} history={store.state!.goalHistory} settings={settings} latestKg={latestKg}/>;

  return <>
    <header className="page-heading">
      <div><h1 data-page-heading tabIndex={-1}>Coach</h1></div>
    </header>

    {!isInitialSetup&&mainTab!=='plan'&&<SegmentedControl<MainTab> className="section-segments" label="Coach sections" value={mainTab}
      options={[{value:'targets',label:'Targets'},{value:'history',label:'History'}]}
      onChange={value=>{setMessage('');setMainTab(value);}}/>}

    {message&&<p className="status-banner coach-success" role="status"><Check size={18} aria-hidden="true"/>{message}</p>}
    {overtaken&&!busy&&<CardFeedback tone="warning" title="Plan changed on another device" message="Your unsaved edits started from the earlier plan. Saving them keeps the newer plan and holds your edits for review." action={{label:'Discard edits',onClick:discardEdits,disabled:!!acceptance.current}}/>}
    {error&&operation!=='error'&&operation!=='refresh-error'&&<CardFeedback title="Coach update needs attention" message={error}/>}

    <MotionPanel
      motionKey={isInitialSetup?(review?'review':'setup'):mainTab}
      direction={tabDirection.current}
      axis="horizontal"
      className="coach-tab-scene"
    >
      {isInitialSetup?<>{review?proposalPanel:planTab}</>
        :mainTab==='targets'?targetsTab
        :mainTab==='plan'?(review?proposalPanel:planTab)
        :historyTab}
    </MotionPanel>
  </>;
}
