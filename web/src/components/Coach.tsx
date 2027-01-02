import {Form,FieldFrame,validateFields} from './ui/Form';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Check,Sliders} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import type {Profile,ProfileDraft,CoachResult,UnitPreferences} from '../types';
import {number,today} from '../lib/format';
import {normalizeProfileSex,profilesEqual} from '../lib/profile';
import {numericInputGuards} from '../lib/numericInput';
import {ageOn} from '../lib/age';
import {calculateDefaultPace,carbsBlockedMessage,storedSplit} from '../lib/coachCalc';
import {macroKeys,macroLabels,macroPresets,normalise,splitFromGrams,type MacroSplit} from '../lib/macros';
import {Button} from './ui/Button';
import {SegmentedControl} from './ui/SegmentedControl';
import {Field,SelectField} from './ui/Field';
import {DatePicker} from './ui/DatePicker';
import {GoalPaceSetup,GoalPhaseSetup} from './GoalSetup';
import {MacroSetup} from './MacroSetup';
import {WeeklyProgramSetup} from './WeeklyProgramSetup';
import {getWeeklyScheduleSubtitle,WeeklyScheduleReview} from './coach/WeeklyScheduleReview';
import {PlanRows} from './coach/PlanRows';
import {TargetFigures} from './coach/TargetFigures';
import {CoachGoalCard} from './coach/CoachGoalCard';
import {PlanDetails} from './coach/PlanDetails';
import {PageTitle} from './ui/PageBack';
import {defaultStartingWeightKg,calorieChangeLine,signedPercent} from '../lib/coachPlanHelpers';
import {allocateWeeklyCalories,normaliseDistribution} from '../lib/dailyTargets';
import {CoachLayout,CoachWait,useCoachSteps} from './ui/CoachMotion';
import {useCoachProposal} from '../useCoachProposal';
import {useProfileEdit} from '../useProfileEdit';
import {coachOpensAt,isBesideSetup,isMaintenanceConfirmed,planSteps,stepIn,type StepKey} from '../lib/coachPlace';
import {MiniUnitToggle} from './ui/MiniUnitToggle';
import {cmFromHeightParts,displayEnergy,displayHeight,displayWeight,energyLabel,heightPartsFromCm,inputEnergy,inputWeight,parseEnergy,parseWeight,unitsFor,weightLabel} from '../lib/units';
import {useAsyncAction} from './ui/useAsyncAction';
import {resolveGoalStartWeight} from '../lib/goalPhase';
import {draftEstimate,withGoal} from '../lib/nextGoal';
import {goalLabel} from '../lib/goalHistory';
import {GoalHistoryPanel} from './GoalHistoryPanel';
import {CardFeedback} from './ui/CardFeedback';
import {FormError} from './ui/FormError';
import {MotionPanel} from './ui/Motion';
import {ActivitySelection} from './ActivitySelection';
import {activityFields,closestActivityLevel} from '../lib/activityLevels';
import {carryExpenditure,draftBaseline,prepareCoachingProfile} from '../lib/profileExpenditure';
import {cleanTrend} from '../lib/weightSignal';
import {trendInsight} from '../lib/trendInsight';
import {latestWeighIns} from '../lib/weighInList';
import {GoalChoice} from './coach/GoalChoice';
import {NextGoal} from './coach/NextGoal';
import {PlanProgress,PlanStepMenu} from './coach/PlanSteps';
import {useStepNotice} from './coach/useStepNotice';
import {planAnswers} from '../lib/planAnswers';
import {useWindowTier} from './ui/useWindowTier';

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
  const {profile,edited,setProfile,prefillStartingWeight,filledInWeightKg,startedOver,baseRevision,basedOn,overtaken,opensAt,choosingNextGoal,submit,discard}=useProfileEdit({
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
  const [besideFrom,setBesideFrom]=useState<StepKey>('review');
  const {step,go,stage}=useCoachSteps<StepKey>(opensAt.step,stepOrder,`${mainTab}-${review}`);
  const reviewPanel=useRef<HTMLElement>(null);
  const nextGoalSeen=useRef(false);
  const expanded=useWindowTier()==='expanded';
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
  // A notice belongs to the step it was raised in.
  const setStep=(next:StepKey)=>{if(next!==step)setError('');go(next);};
  const {holdAt,showProblem}=useStepNotice({step,stage,go:setStep,setError});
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
    invalidate();setError('');
    if(key==='goal')setMaintenanceConfirmed(false);
    if(key!=='distributionShares')setWeeklyDraft(undefined);
    setProfile(p=>normalizeProfileSex({
      ...(key==='goal'?withGoal(p,value as ProfileDraft['goal'],{current,weightKg:currentGoalWeight}):p),
      [key]:value,
      // The stored age mirrors the date of birth so an older record stays consistent offline.
      ...(key==='dateOfBirth'?{age:ageOn(value as string,current)??p.age}:{}),
      ...(key==='activityLevel'?activityFields(value as NonNullable<Profile['activityLevel']>):{})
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
  const draftExpenditure=carryExpenditure(draftBaseline(store.state!.profile,profile,filledInWeightKg),profile,latestExpenditure??acceptedExpenditure);
  const coachingWeights=[...state.weightTrendSeed??[],...state.weights.filter(weight=>!weight.deleted)];
  const estimateBasis={weights:coachingWeights,current,weightKg:currentGoalWeight,expenditure:draftExpenditure};
  const {profile:previewProfile,maintenanceWeight,maintenanceTrend,live}=draftEstimate(profile,estimateBasis);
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

  const openPlan=(target:StepKey=opensAt.step)=>{
    if(locked.current||acceptance.current)return;
    invalidate();setReview(false);setError('');setMessage('');setMainTab('plan');
    setStep(stepIn(profile,needsMaintenanceConfirmation&&stepOrder.indexOf(target)>stepOrder.indexOf('goal-details')?'goal-details':target));
  };

  const discardEdits=()=>{
    if(locked.current||acceptance.current)return;
    invalidate();setReview(false);setError('');discard();
  };

  const CARBS_BLOCKED_MESSAGE=carbsBlockedMessage(profile);
  const carbsNoticeShown=live.carbsBlocked&&(step==='macros'||step==='review');
  const GOAL_DETAILS_MESSAGE='The plan can’t go on with these details. Change the goal or its target.';
  const submitProfile=async()=>{
    if(locked.current||step!=='review')return;
    const gate=openGateBefore('review');
    if(gate){holdAt(gate[0],gate[2]);return;}
    if(!weeklyValid){setStep('distribution');return;}
    if(live.carbsBlocked){showProblem();return;}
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

  const customMacros=selectedPresetId==='custom';
  const steps=planSteps(profile.goal,customMacros,isInitialSetup);
  const currentStepDef=planSteps(profile.goal,customMacros).find(s=>s.id===step)??steps[0];
  // A first plan opens Macros and Distribution from a line on Review, and from the step before it only when the
  // recommended macros do not fit the calories. Meanwhile it stands where they were opened.
  const beside=isInitialSetup&&isBesideSetup(step);
  const stepIndex=steps.findIndex(s=>s.id===(beside?besideFrom:step));
  const activeStepIndex=stepIndex>=0?stepIndex:0;

  const reviewGrams={protein:Math.round(live.protein),carbs:Math.round(live.carbs),fat:Math.round(live.fat)};
  // Gate by step id, not position: Pace and Adjust come and go with the goal and macro preset.
  const gates:[StepKey,boolean,string][]=[
    ['body',canAdvanceBody,'Check your measurements and date of birth.'],
    ['activity',canAdvanceActivity,'Choose your activity to continue.'],
    ['goal',canAdvanceGoal,'Choose a goal to continue.'],
    ['goal-details',canAdvanceGoalDetails&&(!needsMaintenanceConfirmation||step==='goal-details'),
      canAdvanceGoalDetails?'Check the weight you want to maintain.':GOAL_DETAILS_MESSAGE],
    ['pace',canAdvancePace,'Choose a weekly pace to continue.'],
  ];
  const openGateBefore=(target:StepKey)=>{
    const place=(id:StepKey)=>steps.findIndex(item=>item.id===id);
    return gates.find(([id,passes])=>!passes&&place(id)>=0&&place(id)<place(target));
  };
  const beforeMacros:StepKey=profile.goal==='maintain'?'goal-details':'pace';
  const afterGoal:StepKey=isInitialSetup&&!live.carbsBlocked?'review':'macros';
  const openBeside=(target:StepKey)=>{setBesideFrom(step);setStep(target);};
  const goPastGoal=()=>{
    if(afterGoal==='macros'&&isInitialSetup)openBeside('macros');
    else setStep(afterGoal);
  };
  /** On from Macros, Adjust or Distribution: to the next of them, or back to the review they were opened for. */
  const leaveMacros=()=>{
    if(step==='macros'&&live.carbsBlocked)showProblem();
    else setStep(step==='macros'&&customMacros?'macro-adjustments':isInitialSetup?'review':'distribution');
  };
  const leaveDistribution=()=>{if(weeklyValid)setStep('review');else showProblem();};
  const submitStep=()=>{
    if(step==='review'){void submitProfile();return;}
    if(beside){if(step==='distribution')leaveDistribution();else leaveMacros();return;}
    const nextStep=steps[activeStepIndex+1]?.id;
    if(isInitialSetup&&nextStep==='review'&&live.carbsBlocked){
      const gate=openGateBefore('review');
      if(gate)holdAt(gate[0],gate[2]);
      else{if(needsMaintenanceConfirmation)confirmMaintenanceWeight();goPastGoal();}
      return;
    }
    if(nextStep&&canNavigateTo(nextStep))setStep(nextStep);
  };
  const canNavigateTo=(targetStep:StepKey)=>{
    const targetIndex=steps.findIndex(item=>item.id===targetStep);
    if(targetIndex<0)return false;
    if(targetIndex<=activeStepIndex){setError('');return true;}
    if(!validateFields(stage.current))return false;
    const gate=openGateBefore(targetStep);
    if(gate){holdAt(gate[0],gate[2]);return false;}
    if(live.carbsBlocked&&(targetStep==='distribution'||targetStep==='review')){
      if(carbsNoticeShown)showProblem();else setError(CARBS_BLOCKED_MESSAGE);
      return false;
    }
    if(targetStep==='review'&&!weeklyValid){
      if(step==='distribution')showProblem();else setStep('distribution');
      return false;
    }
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

  // Until the next goal is picked, the plan to show is still the finished one.
  const shownPlan=profile.goal?profile:state.profile??profile;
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
      <PlanDetails profile={shownPlan} weightKg={previewProfile.weightKg??profile.weightKg} macroLabel={presetLabel(storedSplit(profile)?profile.macroPreset??'custom':'auto')} age={derivedAge??profile.age} units={units} dailyCalories={acceptedPlan?.dailyCalories} disabled={busy||!!acceptance.current} onEditStep={target=>openPlan(target)}/>
    </section>
  </div>;

  // The goal that just ended tells what came of it where the next one is chosen, so the step needs no heading of its own.
  const asksNextGoal=choosingNextGoal&&step==='goal';
  const answers:Partial<Record<StepKey,string>>=planAnswers({profile,weightKg:previewProfile.weightKg??profile.weightKg,macroLabel:presetLabel(selectedPresetId),age:derivedAge,units,dailyCalories:weeklyValues});
  const stepRows=steps.map(({id,label})=>({step:id,label,value:answers[id]}));
  const jumpTo=(target:StepKey)=>{if(canNavigateTo(target))setStep(target);};
  // Every name fits beside the others only here; the marked one is then the step's heading.
  const namesShown=expanded&&!isInitialSetup;
  const goalChoice={draft:profile,basis:estimateBasis,units,onChoose:(goal:Profile['goal'])=>set('goal',goal)};
  const planTab=<section className="panel">
    <div className="section-heading coach-plan-heading">
      {isInitialSetup?<div><h2>Set up profile</h2></div>
        :<PageTitle back="Back to Targets" onBack={()=>{setMessage('');setMainTab('targets');}}><h2>{choosingNextGoal?'Next goal':'Edit plan'}</h2></PageTitle>}
      {isInitialSetup?<span className="plan-step-count">{activeStepIndex+1} of {steps.length}</span>
        :!namesShown&&<PlanStepMenu steps={stepRows} index={activeStepIndex} onJump={jumpTo}/>}
    </div>

    <Form onSubmit={e=>{e.preventDefault();submitStep();}}>
      <CoachLayout><div ref={stage} className="coach-step-stage" data-step={step}>
      <PlanProgress steps={stepRows} index={activeStepIndex} onJump={namesShown?jumpTo:undefined}/>
      <h3 tabIndex={-1} data-step-heading className={`coach-step-heading${namesShown||asksNextGoal?' sr-only':''}`}>{currentStepDef.label}</h3>
      <FormError title={operation==='error'?'Plan not saved':undefined} message={error}/>
      {step==='body'&&<div className="step-content">
        <div className="form-grid">
          <DatePicker id="coach-date-of-birth" name="dateOfBirth" validate={()=>derivedAge!=null&&(derivedAge<18||derivedAge>120)?'Coaching is available to adults aged 18 to 120.':undefined} label="Date of birth" missing="Choose your date of birth." required min="1900-01-01" max={current} value={profile.dateOfBirth??''} onChange={v=>set('dateOfBirth',v)} hint={derivedAge!=null?`${derivedAge} years old`:undefined} hintPlacement="label"/>
          {units.height==='cm'?(
            <Field id="coach-height" name="heightCm" label="Height (cm)" missing="Enter your height." type="number" required min="80" max="250" step="0.1" value={profile.heightCm||''} onChange={e=>set('heightCm',Number(e.target.value)||0)} labelAction={<MiniUnitToggle<'cm'|'ft-in'> label="Height unit" value={units.height} onChange={v=>updateUnits({height:v})} options={[{value:'cm',label:'cm'},{value:'ft-in',label:'ft'}]}/>}/>
          ):(
            <FieldFrame label="Height (ft / in)" missing="Enter your height in feet and inches." className="field">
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
          <Field id="coach-weight" name="weightKg" label={`Starting weight (${weightLabel(units.weight)})`} missing="Enter your starting weight." type="number" required min={units.weight==='lb'?44.1:20} max={units.weight==='lb'?881.8:400} step="0.1" value={profile.weightKg?inputWeight(profile.weightKg,units.weight,1):''} onChange={e=>{const next=parseWeight(e.target.value,units.weight);set('weightKg',Number.isFinite(next)?next:0);}} labelAction={<MiniUnitToggle<'kg'|'lb'> label="Weight unit" value={units.weight} onChange={v=>updateUnits({weight:v})} options={[{value:'kg',label:'kg'},{value:'lb',label:'lb'}]}/>}/>
          <SelectField id="coach-sex" name="sex" required missing="Choose your sex." label="Sex" value={profile.sex} onChange={v=>set('sex',v)}>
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
        {asksNextGoal
          ?<NextGoal {...goalChoice} state={state} first={!nextGoalSeen.current} onSeen={()=>{nextGoalSeen.current=true;}}/>
          :<GoalChoice {...goalChoice} label="Your goal" saved={savedGoal}/>}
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
              if(!canAdvanceGoalDetails)holdAt('goal-details',GOAL_DETAILS_MESSAGE);
              else if(validateFields(stage.current)){confirmMaintenanceWeight();goPastGoal();}
            }}>
              Next: {afterGoal==='review'?'Review':'Macros'} <ArrowRight size={16}/>
            </Button>
          ):(
            <Button type="button" size="md" variant="primary" onClick={()=>{
              if(!canAdvanceGoalDetails)holdAt('goal-details',GOAL_DETAILS_MESSAGE);
              else if(validateFields(stage.current))setStep('pace');
            }}>
              Next: Pace <ArrowRight size={16}/>
            </Button>
          )}
        </div>
      </div>}

      {step==='pace'&&<div className="step-content">
        <GoalPaceSetup profile={previewProfile} set={set} acceptedExpenditure={draftExpenditure} units={units}/>
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep('goal-details')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current))goPastGoal();}}>
            Next: {afterGoal==='review'?'Review':'Macros'} <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='macros'&&<div className="step-content">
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
        {live.carbsBlocked&&<CardFeedback compact message={CARBS_BLOCKED_MESSAGE}/>}
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep(beside?besideFrom:beforeMacros)}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" disabled={live.carbsBlocked} onClick={leaveMacros}>
            Next: {customMacros?'Adjust':beside?'Review':'Distribution'} <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='macro-adjustments'&&<div className="step-content">
        <p className="step-description">The total stays at 100%.</p>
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
          <Button type="button" size="md" variant="primary" onClick={()=>{if(validateFields(stage.current))leaveMacros();}}>
            Next: {beside?'Review':'Distribution'} <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='distribution'&&<div className="step-content">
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
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep(beside?'review':customMacros?'macro-adjustments':'macros')}><ArrowLeft size={16}/> Back</Button>
          <Button type="button" size="md" variant="primary" onClick={leaveDistribution}>
            Next: Review <ArrowRight size={16}/>
          </Button>
        </div>
      </div>}

      {step==='review'&&<div className="step-content">
        <p className="step-description">{isInitialSetup?'Check your choices, then create your estimate.':'Nothing changes until you accept.'}</p>
        <section className="macro-review-summary" aria-label="Plan summary">
          {calorieChange&&<p className="coach-review-calorie-diff">{calorieChange}</p>}
          <div className="summary-metrics-grid">
            <div className="summary-metric-tile">
              <span className="summary-metric-label">Goal</span>
              <strong className="summary-metric-val">{goalLabel(profile.goal||'maintain')}</strong>
              {profile.goal==='maintain'&&<span className="summary-metric-sub">{displayWeight(maintenanceWeight,units.weight,1)} {weightLabel(units.weight)} target</span>}
              {profile.goalRatePercent && profile.goal !== 'maintain' ? (
                <span className="summary-metric-sub">{signedPercent(profile.goalRatePercent)} a week</span>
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
              <span className="summary-metric-label">{unevenWeek?'Daily average':'Daily target'}</span>
              <strong className="summary-metric-val">{displayEnergy(live.target, units.energy)}</strong>
              <span className="summary-metric-sub">{energyLabel(units.energy)} a day</span>
            </div>
            <div className="summary-metric-tile">
              <span className="summary-metric-label">Weekly budget</span>
              <strong className="summary-metric-val">{displayEnergy(live.weeklyCalories, units.energy)}</strong>
              <span className="summary-metric-sub">{energyLabel(units.energy)} a week</span>
            </div>
          </div>

          {isInitialSetup?<PlanRows<StepKey> rows={[
            {step:'macros',label:'Macros',value:`${presetLabel(selectedPresetId)} · ${macroKeys.map(key=>`${reviewGrams[key]} g ${macroLabels[key].toLowerCase()}`).join(' · ')}`},
            {step:'distribution',label:'Weekly split',value:answers.distribution||getWeeklyScheduleSubtitle(weeklyValues,profile.distributionShares)},
          ]} name={row=>`Change ${row.label.toLowerCase()}`} onPick={openBeside}/>:<>
          <div className="macro-summary-section">
            <div className="macro-summary-section-head">
              <h4>{unevenWeek?'Average daily macros':'Daily macros'}</h4>
              <span className="weekly-summary-sub">{presetLabel(selectedPresetId)}</span>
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
                    <span className="macro-chip-meta">{reviewGrams[key]} g · {displayEnergy(kcal, units.energy)} {energyLabel(units.energy)}</span>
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
          </>}
        </section>
        {live.carbsBlocked&&<CardFeedback compact message={CARBS_BLOCKED_MESSAGE}/>}
        <div className="step-actions">
          <Button type="button" size="md" variant="secondary" onClick={()=>setStep(isInitialSetup?beforeMacros:'distribution')}><ArrowLeft size={16}/> Back</Button>
          <Button variant="primary" size="md" type="submit" disabled={busy||!weeklyValid||live.carbsBlocked}>
            {operation==='saving'?'Saving…':isInitialSetup?'Create estimate':'Save profile'}
          </Button>
        </div>
      </div>}
      </div></CoachLayout>
    </Form>
  </section>;

  // While the plan is open, its steps say what is wrong with it.
  const editingPlan=!review&&(isInitialSetup||mainTab==='plan');
  const historyTab=<GoalHistoryPanel plans={plans} history={store.state!.goalHistory} settings={settings} latestKg={latestKg}/>;

  return <>
    {/* A plan being written lives in the page, so an app update must not reload over it. */}
    <header className="page-heading" data-pwa-dirty={review||editingPlan&&edited?'true':undefined}>
      <div><h1 data-page-heading tabIndex={-1}>Coach</h1></div>
    </header>

    {!isInitialSetup&&mainTab!=='plan'&&<SegmentedControl<MainTab> className="section-segments" label="Coach sections" value={mainTab}
      options={[{value:'targets',label:'Targets'},{value:'history',label:'History'}]}
      onChange={value=>{setMessage('');setMainTab(value);}}/>}

    {message&&<p className="status-banner coach-success" role="status"><Check size={18} aria-hidden="true"/>{message}</p>}
    {overtaken&&!busy&&<CardFeedback tone="warning" title="Plan changed on another device" message="Your edits started from the earlier plan. Saving keeps the newer plan and holds your edits for review." action={{label:'Discard edits',onClick:discardEdits,disabled:!!acceptance.current}}/>}
    {error&&!editingPlan&&operation!=='error'&&operation!=='refresh-error'&&<CardFeedback title="Coach update needs attention" message={error}/>}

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
