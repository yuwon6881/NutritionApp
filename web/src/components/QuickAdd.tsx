import {Form} from './ui/Form';
import {FormError} from './ui/FormError';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import {mealTime} from '../lib/foodDiary';
import {lineFromQuickAdd,type BasketLine} from '../lib/foodBasket';
import {ChevronDown} from 'lucide-react';
import {Button} from './ui/Button';
import {ModalBack} from './ui/modalParts';
import {Field,TimePicker} from './ui/Field';
import {DayEnergyLine} from './DayEnergyPreview';
import {energyLabel,inputAmount,inputEnergy,parseEnergy,unitsFor} from '../lib/units';
import {hapticTick} from '../lib/haptics';
import {UNDO_WINDOW_MS} from '../lib/heldMutations';
import {showUndo} from './ui/UndoToast';
import {useAsyncAction} from './ui/useAsyncAction';
import {QUICK_ADD_SOURCE} from '../lib/nutrients';

export interface QuickAddPrefill {
  calories?:number|null;
  label?:string|null;
  protein?:number|null;
  carbs?:number|null;
  fat?:number|null;
  time?:string|null;
}

function parseOptionalMacro(raw:string,name:string):number|null{
  const trimmed=raw.trim();
  if(!trimmed)return null;
  const parsed=Number(trimmed);
  if(!Number.isFinite(parsed)||parsed<0||parsed>3000){
    throw new Error(`${name} must be between 0 and 3000 g.`);
  }
  return parsed;
}

function macroFieldText(value:number|null|undefined):string{
  return value==null?'':String(inputAmount(value));
}

export function QuickAdd({
  store,
  date,
  onDone,
  onAddToBatch,
  onBack,
  onDirtyChange,
  initialTime,
  prefill,
}:{
  store:NutritionStore;
  date:string;
  onDone:()=>void;
  /** Present when the batch already has foods: Quick add joins it instead of logging alone. */
  onAddToBatch?:(line:BasketLine)=>Promise<void>;
  onBack?:()=>void;
  onDirtyChange?:(dirty:boolean)=>void;
  initialTime?:string;
  prefill?:QuickAddPrefill;
}){
  const inBatch=Boolean(onAddToBatch);
  const energyUnit=unitsFor(store.state!.settings).energy;
  const hasPrefilledMacros=prefill?.protein!=null||prefill?.carbs!=null||prefill?.fat!=null;
  const [calories,setCalories]=useState(()=>prefill?.calories!=null?String(inputEnergy(prefill.calories,energyUnit,0)):'');
  const [label,setLabel]=useState(()=>prefill?.label?.trim()??'');
  const [time,setTime]=useState(()=>prefill?.time??initialTime??mealTime(store.state!.profile?.timeZone));
  const [showMacros,setShowMacros]=useState(hasPrefilledMacros);
  const [protein,setProtein]=useState(()=>macroFieldText(prefill?.protein));
  const [carbs,setCarbs]=useState(()=>macroFieldText(prefill?.carbs));
  const [fat,setFat]=useState(()=>macroFieldText(prefill?.fat));
  const {busy,run,pending:busyPending}=useAsyncAction();
  const [error,setError]=useState('');
  // An Ask AI draft is unsaved work, so the clean baseline is the empty form: closing a
  // prefilled Quick Add asks before discarding the draft.
  const initial=useRef(prefill?'':JSON.stringify({calories,label,time,protein,carbs,fat}));
  const snapshot=JSON.stringify({calories,label,time,protein,carbs,fat});
  useEffect(()=>onDirtyChange?.(snapshot!==initial.current),[snapshot,onDirtyChange]);

  const save=async(event:FormEvent)=>{
    event.preventDefault();if(busyPending)return;setError('');
    try{
      const parsed=parseEnergy(calories,energyUnit);
      if(!Number.isFinite(parsed))throw new Error(`Enter the calories in ${energyLabel(energyUnit)}.`);
      const parsedProtein=parseOptionalMacro(protein,'Protein');
      const parsedCarbs=parseOptionalMacro(carbs,'Carbs');
      const parsedFat=parseOptionalMacro(fat,'Fat');
      const entryName=label.trim()||'Quick add';
      if(onAddToBatch){
        await run(()=>onAddToBatch(lineFromQuickAdd({
          calories:parsed,
          name:entryName,
          protein:parsedProtein,
          carbs:parsedCarbs,
          fat:parsedFat,
        })));
        hapticTick('selection');
      }else{
        const id=await run(()=>store.mutate({
          kind:'entry',
          recordId:crypto.randomUUID(),
          expectedRevision:0,
          delete:false,
          data:{
            date,
            time,
            name:entryName,
            calories:parsed,
            quantity:1,
            unit:'serving',
            portionLabel:null,
            portionGrams:null,
            protein:parsedProtein,
            fat:parsedFat,
            carbs:parsedCarbs,
            fiber:null,
            source:QUICK_ADD_SOURCE,
          },
        },{holdMs:UNDO_WINDOW_MS}));
        showUndo(`Logged ${entryName}`,()=>store.undo([id]),undefined,()=>void store.releaseHeld([id]));
        hapticTick('success');
        onDone();
      }
    }catch(ex){hapticTick('warning');setError((ex as Error).message);}
  };

  const typed=calories.trim()?parseEnergy(calories,energyUnit):0;
  const hasMacros=Boolean(protein.trim()||carbs.trim()||fat.trim());
  const submitLabel=inBatch?(busy?'Adding…':'Add to batch'):busy?'Saving…':(hasMacros||label.trim())?'Add entry':'Add calories';

  return <div className="dialog-step editor quick-add"><Form onSubmit={save}>
    {onBack&&<ModalBack onClick={onBack}/>}
    <Field id="quick-add-calories" name="calories" className="quick-add-calories" placeholder="0" enterKeyHint="done" label={`Calories (${energyLabel(energyUnit)})`} missing="Enter the calories." type="number" min="0" max={energyUnit==='kj'?83680:20000} step="any" required value={calories} onChange={event=>setCalories(event.target.value)}/>
    {/* In a batch the review shows the day with everything in it. */}
    {!inBatch&&<DayEnergyLine store={store} date={date} calories={Number.isFinite(typed)?Math.max(typed,0):0}/>}
    <Field id="quick-add-label" name="label" label="Name" maxLength={160} placeholder="Quick add" value={label} onChange={event=>setLabel(event.target.value)}/>
    {!inBatch&&<TimePicker id="quick-add-time" name="time" label="Meal time" missing="Choose a meal time." required value={time} onChange={setTime}/>}
    <div className="quick-add-macros-section">
      <Button type="button" variant="tertiary" size="sm" className="quick-add-macros-toggle" aria-expanded={showMacros} aria-controls={showMacros?'quick-add-macros-panel':undefined} onClick={()=>setShowMacros(open=>!open)}>
        <span>Macros</span>
        <ChevronDown size={16} className="disclosure-chevron" aria-hidden="true"/>
      </Button>
      {showMacros&&<div id="quick-add-macros-panel" className="quick-add-macros-grid">
        <Field id="quick-add-protein" name="protein" label="Protein (g)" type="number" min="0" max="3000" step="any" placeholder="—" value={protein} onChange={event=>setProtein(event.target.value)}/>
        <Field id="quick-add-carbs" name="carbs" label="Carbs (g)" type="number" min="0" max="3000" step="any" placeholder="—" value={carbs} onChange={event=>setCarbs(event.target.value)}/>
        <Field id="quick-add-fat" name="fat" label="Fat (g)" type="number" min="0" max="3000" step="any" placeholder="—" value={fat} onChange={event=>setFat(event.target.value)}/>
      </div>}
    </div>
    <FormError title={onAddToBatch?'Not added to the batch':'Not logged'} message={error}/>
    <div className="modal-actions">
      <Button type="submit" variant="primary" disabled={busyPending}>{submitLabel}</Button>
    </div>
  </Form></div>;
}
