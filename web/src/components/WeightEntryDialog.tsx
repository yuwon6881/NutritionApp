import {Form} from './ui/Form';
import {FormError} from './ui/FormError';
import {useEffect,useState,type FormEvent} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import type {CoachResult,Weight} from '../types';
import {today} from '../lib/format';
import {Button} from './ui/Button';
import {Field} from './ui/Field';
import {UnusualWeighInNote} from './UnusualWeighInNote';
import {DatePicker} from './ui/DatePicker';
import {Modal} from './ui/Modal';
import {parseWeight,unitsFor,weightLabel} from '../lib/units';
import {previousWeighIn,savedWeighIn,weighInHint,weightEntryDirty,weightEntryValues} from '../lib/weightEntry';
import {trendOutcome,unusualWeighIn} from '../lib/weightSignal';
import {previousDayUnlogged,recentIntake} from '../lib/weighInEvidence';
import {targetsForDate} from '../lib/dailyTargets';
import {weightBounds} from '../lib/weightStepper';
import {useAsyncAction} from './ui/useAsyncAction';
import './weightEntry.css';

export interface WeightEntryDialogProps {
  open:boolean;
  store:NutritionStore;
  date?:string;
  initial?:Weight;
  initialWeightKg?:number;
  onClose:()=>void;
  restoreFocus?:HTMLElement|null;
}

export function WeightEntryDialog({open,store,date,onClose,initial,initialWeightKg,restoreFocus}:WeightEntryDialogProps){
  const state=store.state!;
  const current=today(state.profile?.timeZone);
  const units=unitsFor(state.settings);
  // Fields and baseline are one state pair seeded from the same values. A baseline kept in a ref
  // and filled by the effect was still empty during the first render, and an effect that changed
  // no field never re-rendered to correct it, so an untouched form asked to discard on its first
  // close and only settled once that discard forced a render.
  const [values,setValues]=useState(()=>weightEntryValues(date,current,state.weights,initial,units.weight,initialWeightKg));
  // The baseline never includes an Ask AI prefill: a suggested weight counts as an unsaved change
  // against the date's recorded weigh-in (or the empty form), so closing asks before dropping it.
  const [baseline,setBaseline]=useState(()=>weightEntryValues(date,current,state.weights,initial,units.weight));
  // The weigh-ins the form opened with, so saving never picks up one from another device the user was not shown.
  const [openedWeights,setOpenedWeights]=useState(state.weights);
  const {busy,run,pending:busyPending}=useAsyncAction();
  const [error,setError]=useState('');

  useEffect(()=>{
    if(!open)return;
    const opened=weightEntryValues(date,current,state.weights,initial,units.weight,initialWeightKg);
    setValues(opened);setBaseline(weightEntryValues(date,current,state.weights,initial,units.weight));
    setOpenedWeights(state.weights);setError('');
  },[open,initial?.id,date,initialWeightKg]);

  const existing=openedWeights.find(weight=>weight.date===values.date);
  const replacesAnotherWeighIn=initial&&existing&&!existing.deleted&&existing.id!==initial.id;
  const unusual=unusualWeighIn(values.kg,units.weight,values.date,state.weights,initial?.id);
  const intake=unusual?recentIntake(state.entries,state.days,values.date):null;
  const unloggedBefore=!!unusual&&previousDayUnlogged(state.entries,state.days,values.date);
  const accepted=state.plans.find(plan=>!plan.deleted);
  const target=accepted?targetsForDate(JSON.parse(accepted.resultJson) as CoachResult,values.date).calories:null;
  const dirty=weightEntryDirty(values,baseline);
  const bounds=weightBounds(units.weight);
  const previous=previousWeighIn(state.weights,values.date,initial?.id);
  const save=async(event:FormEvent)=>{
    event.preventDefault();if(busyPending)return;
    setError('');
    try{
      // Editing a weigh-in and changing its date moves that record. One date holds at most one
      // weigh-in, so a destination that already has one is updated and the record left behind is
      // removed rather than duplicated onto the new date.
      const moved=initial&&initial.date!==values.date?initial:undefined;
      const target=savedWeighIn(initial??existing,state.weights);
      const destination=moved&&savedWeighIn(existing,state.weights);
      await run(async()=>{
        await store.mutate({
          kind:moved?'weight_move':'weight',
          recordId:target?.id??crypto.randomUUID(),
          expectedRevision:target?.revision??0,
          basedOn:target,
          // The server records every user write as manual; projecting it keeps the label honest before sync.
          data:{date:values.date,kg:Math.round(parseWeight(values.kg,units.weight)*1000)/1000,context:values.context||null,source:'manual',...(moved?{sourceDate:moved.date,destinationId:destination?.id,destinationRevision:destination?.revision}:{})},
          delete:false,
        });

      });
      onClose();
    }catch(ex){setError((ex as Error).message);}
  };

  return <Modal
    open={open}
    onClose={onClose}
    restoreFocus={restoreFocus}
    title={initial?'Edit weigh-in':'Log weight'}
    dirty={dirty}
    width="sm"
  >
    <Form onSubmit={save} className="dialog-form">
      <div className="weight-entry-grid">
        <div className="weight-entry-group">
          <Field id="weight-entry-kg" name="kg" enterKeyHint="done" label={`Weight (${weightLabel(units.weight)})`} missing="Enter your weight." type="number" min={bounds.min} max={bounds.max} step="0.01" required
            hint={weighInHint(values.kg,previous,units.weight)}
            value={values.kg} onChange={event=>setValues(previous=>({...previous,kg:event.target.value,context:''}))}/>
        </div>
        <DatePicker id="weight-entry-date" name="date" min="2000-01-01" label="Weigh-in date" missing="Choose a date." value={values.date} max={current} required
          hint={replacesAnotherWeighIn?'Replaces the weigh-in on this date.':undefined} onChange={next=>setValues(previous=>({...previous,date:next,context:''}))}/>
      </div>
      {unusual&&<UnusualWeighInNote unusual={unusual} weightUnit={units.weight} energyUnit={units.energy} intake={intake} target={target} unloggedBefore={unloggedBefore}
        outcome={trendOutcome(parseWeight(values.kg,units.weight),values.date,values.context,state.weights,initial?.id)}
        value={values.context} onChange={context=>setValues(previous=>({...previous,context}))}/>}
      {initial?.source==='google_health'&&<p className="source">Edits stay in Nutrition. Google Health keeps its original.</p>}
      <FormError title="Weigh-in not saved" message={error}/>
      <div className="modal-actions"><Button type="submit" variant="primary" disabled={busyPending}>{busy?'Saving…':existing||initial?'Update weigh-in':'Save weigh-in'}</Button></div>
    </Form>
  </Modal>;
}
