import {useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {ScanBarcode,Trash2} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import {macroGrams} from '../lib/format';
import {mealTime} from '../lib/foodDiary';
import {basketTotals,basketEntries,foodAmountError,MAX_BATCH_FOODS} from '../lib/foodBasket';
import type {FoodBasketHook} from '../useFoodBasket';
import {BatchFoodRow} from './BatchFoodRow';
import {AiResultBanner,type AiArrival} from './AiResultBanner';
import {Button} from './ui/Button';
import {Modal} from './ui/Modal';
import {TimePicker} from './ui/Field';
import {Form,FieldFrame} from './ui/Form';
import {FormError} from './ui/FormError';
import {displayEnergy,energyLabel,unitsFor} from '../lib/units';
import {FoodEditor} from './FoodEditor';
import {DayEnergyPreview} from './DayEnergyPreview';
import {parsePortions} from '../lib/portions';
import {hapticTick} from '../lib/haptics';
import {useAsyncAction} from './ui/useAsyncAction';
import {showUndo} from './ui/UndoToast';
import {UNDO_WINDOW_MS} from '../lib/heldMutations';

export interface FoodBasketProps {
  basket:FoodBasketHook;
  store:NutritionStore;
  date:string;
  onBack:()=>void;
  onSaved:()=>void;
  initialTime?:string;
  onTimeChange?:(time:string)=>void;
  /** Offered after a barcode item so a pantry of packages can be scanned one after another. */
  onScanAnother?:()=>void;
  /** The AI request whose foods just arrived; heads the review until the dialog closes. */
  arrival?:AiArrival|null;
  /** The food whose amount is being changed. The dialog holds it, because leaving the change is a step of its Back. */
  editingKey:string|undefined;
  onEditingChange:(key:string|undefined)=>void;
  onDirtyChange:(dirty:boolean)=>void;
}

export function FoodBasket({
  basket,
  store,
  date,
  onBack,
  onSaved,
  initialTime,
  onTimeChange,
  onScanAnother,
  arrival,
  editingKey,
  onEditingChange,
  onDirtyChange,
}:FoodBasketProps){
  const [time,setTime]=useState(initialTime??(()=>mealTime(store.state!.profile?.timeZone)));
  const {busy,run,pending:busyPending}=useAsyncAction();
  const [error,setError]=useState('');
  const [announcement,setAnnouncement]=useState('');
  const [confirmClear,setConfirmClear]=useState(false);
  const [actionsKey,setActionsKey]=useState<string>();
  const root=useRef<HTMLDivElement>(null);
  const previousEditing=useRef<string|undefined>(undefined);
  useLayoutEffect(()=>{
    const target=editingKey?root.current?.querySelector<HTMLElement>('[data-modal-autofocus]'):previousEditing.current?Array.from(root.current?.querySelectorAll<HTMLElement>('[data-batch-actions]')??[]).find(element=>element.dataset.batchActions===previousEditing.current&&element.getClientRects().length>0):undefined;
    previousEditing.current=editingKey;
    if(!target)return;
    // Focus during the commit so a later animation frame cannot interrupt quantity entry.
    target.focus({preventScroll:true});
  },[editingKey]);
  const units=unitsFor(store.state!.settings);

  const totals=basketTotals(basket.lines);
  const arrived=arrival&&basket.lines.some(line=>arrival.keys.includes(line.key))?arrival:null;
  const invalid=basket.lines.find(line=>foodAmountError(line));

  const submitBatch=async(event:FormEvent)=>{
    event.preventDefault();
    if(!basket.lines.length||basket.lines.length>MAX_BATCH_FOODS||invalid)return;
    setError('');
    try{
      await run(async()=>{
        const entries=basketEntries(basket.lines,{date,time});
        await basket.flush();
        const ids=await store.logEntries(entries,{retireFoodBatch:{date,keys:basket.lines.map(line=>line.key)},holdMs:UNDO_WINDOW_MS});
        showUndo(`Logged ${entries.length} ${entries.length===1?'food':'foods'}`,()=>store.undo(ids),undefined,()=>void store.releaseHeld(ids));
        hapticTick('success');
        basket.clearAfterOutboxCommit();
      });
      onSaved();
    }catch(ex){setError((ex as Error).message);}
  };

  const editing=basket.lines.find(line=>line.key===editingKey);
  const leaveEditing=()=>{onDirtyChange(false);onEditingChange(undefined);};
  if(editing)return <div ref={root}><FoodEditor initial={editing} title="Edit batch food" energyUnit={units.energy} onClose={leaveEditing} asksBeforeBack onDirtyChange={onDirtyChange} onSave={async data=>{await basket.replaceLine(editing.key,{...editing,...data,portions:parsePortions(data.portionsJson)});leaveEditing();}}/></div>;
  return <div ref={root} className="dialog-step food-basket">
    {announcement&&<p role="status" className="sr-only">{announcement}</p>}
    {arrived&&<AiResultBanner arrival={arrived}/>}
    <div className="batch-summary">
    <div className="live-calorie-card">
      <div className="live-calorie-header">
        <span className="live-calorie-tag">This batch</span>
        <div className="live-calorie-value" key={totals.count}>
          <strong>{displayEnergy(totals.calories,units.energy)}</strong> <span className="unit">{energyLabel(units.energy)}</span>
        </div>
      </div>
      <div className="live-calorie-meta">
        <span className="live-macros">
          <span className="protein">Protein {macroGrams(totals.protein)} g</span>
          <span className="carbs">Carbs {macroGrams(totals.carbs)} g</span>
          <span className="fat">Fat {macroGrams(totals.fat)} g</span>
        </span>
      </div>
    </div>
    <DayEnergyPreview store={store} date={date} batchCalories={totals.calories}/>
    </div>

    <Form onSubmit={submitBatch}>
      <TimePicker id="batch-time" name="time" label="Meal time" missing="Choose a meal time." required value={time} onChange={value=>{setTime(value);onTimeChange?.(value);}}/>

      <FieldFrame
        label="Batch foods"
        validate={()=>!basket.lines.length
          ?'Add at least one food.'
          :basket.lines.length>MAX_BATCH_FOODS
          ?`You can log up to ${MAX_BATCH_FOODS} foods in one batch. Remove a food before continuing.`
          :undefined}
      >
        <p data-validation-focus tabIndex={-1} className="food-basket-title">Foods</p>
        {!arrived&&basket.lines.some(line=>line.source==='AI estimate')&&<p className="muted food-basket-hint">Portions are estimates. Check them before logging.</p>}

        <div className="batch-food-list">
          {basket.lines.map(line=><BatchFoodRow key={line.key} line={line} energyUnit={units.energy} open={actionsKey===line.key} onOpen={open=>setActionsKey(open?line.key:undefined)} onEdit={()=>{setActionsKey(undefined);onEditingChange(line.key);}} onRemove={()=>{void basket.removeLine(line.key).then(()=>{setActionsKey(undefined);setAnnouncement('Removed '+line.name+' from batch.');}).catch(()=>setActionsKey(undefined));}}/>)}
        </div>
        {/* After the foods it empties, on the far side from each food's own bin. */}
        {basket.lines.length>0&&<div className="batch-clear"><Button size="sm" variant="tertiary" onClick={()=>setConfirmClear(true)} disabled={busyPending}>Clear batch</Button></div>}
      </FieldFrame>

      {invalid&&<FormError title={invalid.name} message={foodAmountError(invalid)}/>}
      <FormError title="Batch not logged" message={error}/>
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={onBack} disabled={busyPending}>Add more food</Button>
        {onScanAnother&&<Button type="button" variant="secondary" onClick={onScanAnother} disabled={busyPending}><ScanBarcode size={16} aria-hidden="true"/>Scan another</Button>}
        <Button type="submit" variant="primary" data-step-focus disabled={busyPending||!basket.lines.length||Boolean(invalid)}>
          {busy?'Logging…':basket.lines.length===1?'Log 1 food':`Log ${basket.lines.length} foods`}
        </Button>
      </div>
    </Form>
    <Modal open={confirmClear} onClose={()=>setConfirmClear(false)} title="Clear this batch?" description={`${basket.lines.length===1?'1 food that has':`${basket.lines.length} foods that have`} not been logged will be removed.`} mark={<Trash2 size={21}/>} width="sm">
      <div className="modal-actions">
        <Button variant="secondary" onClick={()=>setConfirmClear(false)}>Keep foods</Button>
        <Button variant="destructive" onClick={()=>{setConfirmClear(false);void basket.clear().then(onBack).catch(()=>{ /* The batch reports that it could not be saved. */ });}}>Clear batch</Button>
      </div>
    </Modal>
  </div>;
}
