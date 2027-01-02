import {Form} from './ui/Form';
import {FormError} from './ui/FormError';
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import type {EnergyUnit,Entry,Food,Measure,Nutrients} from '../types';
import {blankNutrients} from '../types';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {ModalBack} from './ui/modalParts';
import {Field,SelectField,TimePicker} from './ui/Field';
import {PortionDefinitions,type PortionDefinitionDraft} from './PortionDefinitions';
import {FoodAmountFields} from './FoodAmountFields';
import {amountNotice,chooseUnitOption,describeOwnServing,enteredForServing,servingChoices,startAmount,unitChoiceOf,unitOptionsOf,withBasis,withNutrient} from '../lib/foodAmount';
import {measureOf,parsePortions,serializePortions,MAX_PORTION_LABEL} from '../lib/portions';
import {displayEnergy,energyLabel,energyValue,inputAmount,inputEnergy,parseEnergy} from '../lib/units';
import {number} from '../lib/format';
import {amountText,type TypedAmount} from '../lib/typedAmounts';
import {useAsyncAction} from './ui/useAsyncAction';
import {foodAmountError} from '../lib/foodBasket';
import {isFatSecretSource,sourceNote} from '../lib/foodSources';

export type FoodDraft=Nutrients&{
  quantity:number;
  unit:'g'|'serving';
  time?:string|null;
  portionLabel:string|null;
  portionGrams:number|null;
  portionsJson:string;
  barcode?:string|null;
  /** What the per-100 nutrients and portion amounts are measured in. */
  measure?:Measure;
};

type FoodEditorInitial=Partial<Entry&Food>&{portionsJson?:string;portions?:{label:string;grams:number}[]};

function initialPortions(initial?:FoodEditorInitial){
  return Array.isArray(initial?.portions)
    ? parsePortions(JSON.stringify(initial.portions))
    : parsePortions(initial?.portionsJson);
}

const portionDraftsOf=(initial?:FoodEditorInitial):PortionDefinitionDraft[]=>initialPortions(initial).map(portion=>({label:portion.label,grams:String(portion.grams)}));

function makeDraft(initial:FoodEditorInitial={}):FoodDraft{
  // The servings travel with the draft in their saved form only.
  const {portions:_,...food}=initial;
  return {
    ...blankNutrients,
    quantity:1,
    unit:'serving',
    ...food,
    calories:food.calories??NaN,
    portionLabel:food.portionLabel??null,
    portionGrams:food.portionGrams??null,
    portionsJson:serializePortions(initialPortions(initial)),
    barcode:food.barcode??null,
    measure:measureOf(food),
  };
}

export function FoodEditor({
  initial,
  onSave,
  onClose,
  asksBeforeBack=false,
  banner,
  title='Review your food',
  onDirtyChange,
  labelNote,
  energyUnit='kcal',
}:{
  initial?:FoodEditorInitial;
  onSave:(draft:FoodDraft)=>Promise<void>;
  /** Leaves for the step this came from; an entry opened on its own closes with its dialog instead. */
  onClose?:()=>void;
  /** The header's arrow asks before changed values are dropped, as the device's Back does. */
  asksBeforeBack?:boolean;
  /** Heads the form when the values were read for the person, e.g. from a label photo. */
  banner?:ReactNode;
  title?:string;
  onDirtyChange?:(dirty:boolean)=>void;
  labelNote?:string;
  energyUnit?:EnergyUnit;
}){
  const [amount,setAmount]=useState(()=>startAmount(makeDraft(initial),initialPortions(initial)));
  const draft=amount.draft;
  const [typed,setTyped]=useState<Partial<Record<keyof FoodDraft,TypedAmount>>>({});
  const typedValue=(key:'quantity'|'calories'|'portionGrams'|'protein'|'carbs'|'fat'|'fiber',formatted:number|'')=>amountText(typed[key],draft[key],formatted);
  const [portionDrafts,setPortionDrafts]=useState(()=>portionDraftsOf(initial));
  const [error,setError]=useState('');
  const [portionError,setPortionError]=useState('');
  const [servingUnfinished,setServingUnfinished]=useState(false);
  const {busy,run,pending:busyPending}=useAsyncAction();
  const initialDraft=useRef(JSON.stringify({draft:makeDraft(initial),portionDrafts:portionDraftsOf(initial)}));

  useEffect(()=>onDirtyChange?.(JSON.stringify({draft,portionDrafts})!==initialDraft.current||servingUnfinished),[draft,portionDrafts,servingUnfinished,onDirtyChange]);

  const set=(key:'name'|'time'|'measure'|'barcode',value:unknown)=>setAmount(current=>({...current,draft:{...current.draft,[key]:value}}));

  /** Stores an amount and keeps the text it was typed as. */
  const setTypedAmount=(key:'quantity'|'calories'|'protein'|'carbs'|'fat'|'fiber',text:string,value:number|null)=>{
    setTyped(current=>({...current,[key]:{text,value}}));
    setAmount(current=>key==='quantity'?withBasis(current,{quantity:value??NaN}):withNutrient(current,key,value));
  };

  const measure=measureOf(draft);
  const amountNoun=measure==='ml'?'volume':'weight';
  const isSaveFood=title.startsWith('Save food');
  const isBatchEdit=title.startsWith('Edit batch');
  // Saved foods are stored per 100 g/ml, so a fixed "100 g" quantity/unit pair is not worth two locked fields.
  const showBasisFields=!(isSaveFood&&draft.unit==='g');
  const isProviderFood = !isSaveFood && draft.source !== 'manual' && draft.source !== 'Quick add' && !(isBatchEdit && draft.source.startsWith('AI')) && (draft.source !== 'AI label estimate' || Boolean((draft as {key?: string}).key));
  const notice=amountNotice(amount);

  const save=async(event:FormEvent)=>{
    event.preventDefault();if(busyPending)return;setError('');
    const amountError=foodAmountError(draft);
    if(amountError){
      setError(amountError);
      return;
    }
    let portionsJson:string;
    try{
      portionsJson=serializePortions(isSaveFood?portionDrafts.map(item=>({label:item.label,grams:Number(item.grams)})):servingChoices(amount));
      setPortionError('');
    }catch(ex){setPortionError((ex as Error).message);return;}
    try{await run(()=>onSave({...draft,portionsJson}));}
    catch(ex){setError((ex as Error).message);}
  };

  const submitLabel = busy ? 'Saving…' : isSaveFood ? 'Save custom food' : title.startsWith('Edit') ? 'Save changes' : 'Add to batch';

  return <div className="dialog-step editor">
    <Form onSubmit={save}>
      {onClose&&<ModalBack guarded={asksBeforeBack} onClick={onClose}/>}
      {banner}
      {isProviderFood ? (
        <>
          <div className="review-food-heading">
            <h3>{draft.name}</h3>
            {!isFatSecretSource(draft.source)&&<small className="source">{draft.source}</small>}
          </div>
          {/* What the amount below comes to stays in sight while it is typed. */}
          <div className="review-food-pinned">
            <div className="live-calorie-card">
              <div className="live-calorie-value">
                <strong>{displayEnergy(draft.calories,energyUnit)}</strong> <span className="unit">{energyLabel(energyUnit)}</span>
              </div>
              <dl className="live-calorie-meta">
                {([['Protein',draft.protein],['Carbs',draft.carbs],['Fat',draft.fat]] as const).map(([label,grams])=>
                  <div key={label}><dt>{label}</dt><dd>{grams==null?'—':`${number(grams,1)} g`}</dd></div>)}
              </dl>
            </div>
          </div>

          <div className="form-grid">
            <FoodAmountFields amount={amount} onChange={setAmount} onUnfinished={setServingUnfinished} autoFocus={isBatchEdit}/>
            {!isBatchEdit&&<TimePicker id="food-time" name="time" className="form-grid-span-all" label="Meal time" value={draft.time??''} onChange={val=>set('time',val||null)}/>}
          </div>
        </>
      ) : (
        <>
          <Field id="food-name" name="name" autoComplete="off" data-modal-autofocus={isBatchEdit ? '' : undefined} label="Food name" missing="Enter a food name." required maxLength={160} value={draft.name} onChange={event=>set('name',event.target.value)}/>
          <div className="form-grid editor-amount">
            {showBasisFields&&<>
              <Field id="food-quantity" name="quantity" readOnly={isSaveFood} label="Quantity" missing="Enter a quantity." type="number" min="0.001" max="100000" step="any" required value={typedValue('quantity',inputAmount(draft.quantity,3))} onChange={event=>setTypedAmount('quantity',event.target.value,Number(event.target.value))}/>
              <SelectField id="food-unit" name="unit" disabled={isSaveFood} label="Unit" value={unitChoiceOf(draft)} onChange={value=>setAmount(current=>chooseUnitOption(current,value))} options={unitOptionsOf(amount,true)}/>
            </>}
            {isSaveFood&&<SelectField id="food-measure" name="measure" className="form-grid-span-all" label="Measured in" value={measure} onChange={value=>set('measure',value==='ml'?'ml':'g')} options={[{value:'g',label:'Grams (g)'},{value:'ml',label:'Millilitres (ml)'}]} hint={showBasisFields?"Match the food's label: drinks are usually per 100 ml.":`Nutrients below are per 100 ${measure}. Drinks are usually per 100 ml.`}/>}
            {!isSaveFood&&!isBatchEdit&&<TimePicker id="food-time" name="time" className="editor-time" label="Meal time" value={draft.time??''} onChange={val=>set('time',val||null)}/>}
          </div>
          <section className="editor-nutrition" aria-labelledby="editor-nutrition-title">
            <h4 id="editor-nutrition-title">Nutrition <small>{isSaveFood&&!showBasisFields?`per 100 ${measure}`:'for this amount'}</small></h4>
            <div className="form-grid nutrient-grid">
            <Field id="food-calories" name="calories" className="energy-field" label={`Calories (${energyLabel(energyUnit)})`} missing="Enter the calories." type="number" min="0" max={energyUnit==='kj'?83680:20000} step="any" required value={typedValue('calories',inputAmount(energyValue(draft.calories,energyUnit),1))} onChange={event=>setTypedAmount('calories',event.target.value,event.target.value===''?NaN:parseEnergy(event.target.value,energyUnit))}/>
            {(['protein','carbs','fat','fiber'] as const).map(key=><Field id={`food-${key}`} name={key} key={key} className={`macro-field ${key}`} label={`${key[0].toUpperCase()+key.slice(1)} (g)`} type="number" min="0" max="3000" step="any" value={typedValue(key,inputAmount(draft[key]))} placeholder="Unknown" onChange={event=>setTypedAmount(key,event.target.value,event.target.value===''?null:Number(event.target.value))}/>)}
            </div>
          </section>
        </>
      )}
      {labelNote&&<CardFeedback tone="info" title="Label note" message={labelNote}/>}
      {!isProviderFood&&draft.unit==='serving'&&<div className="form-grid">
        <Field id="food-portion-label" name="portionLabel" label="Portion label (optional)" maxLength={MAX_PORTION_LABEL} validate={()=>draft.portionGrams!=null&&!draft.portionLabel?.trim()?'Add a portion label or clear its weight.':undefined} value={draft.portionLabel??''} onChange={event=>{const portionLabel=event.target.value||null;setAmount(current=>describeOwnServing(current,{portionLabel,portionGrams:current.draft.portionGrams}));}}/>
        <Field id="food-portion-grams" name="portionGrams" label={`Portion ${amountNoun} (${measure})`} type="number" min="0.1" max="10000" step="any" validate={()=>draft.portionLabel&&draft.portionGrams==null?'Add a portion weight or clear its label.':undefined} value={typedValue('portionGrams',inputAmount(draft.portionGrams,3))} onChange={event=>{const text=event.target.value;const portionGrams=text===''?null:Number(text);setTyped(current=>({...current,portionGrams:{text,value:portionGrams}}));setAmount(current=>describeOwnServing(current,{portionLabel:current.draft.portionLabel,portionGrams}));}} hint={enteredForServing(amount)?'The nutrients above are for this portion; its weight lets a later unit change rescale them.':undefined}/>
      </div>}
      {isSaveFood&&<Field
        id="food-barcode"
        name="barcode"
        label="Barcode (optional)"
        inputMode="numeric"
        maxLength={14}
        value={draft.barcode??''}
        validate={()=>draft.barcode&&!/^\d{8,14}$/.test(draft.barcode)?'Enter an 8–14 digit barcode or leave it blank.':undefined}
        onChange={event=>set('barcode',event.target.value.replace(/\D/g,''))}
        hint="Link this saved food to a packaged product for faster scans."
      />}
      {notice&&<CardFeedback tone="warning" message={notice}/>}
      {isSaveFood&&<PortionDefinitions portions={portionDrafts} measure={measure} error={portionError} onChange={next=>{setPortionDrafts(next);setPortionError('');}}/>}
      {!isSaveFood&&<FormError title="Check the serving sizes" message={portionError}/>}
      {!isProviderFood&&!isFatSecretSource(draft.source)&&<p className="source">{sourceNote(draft.source)}</p>}
      <FormError title="Food not saved" message={error}/>
      <div className="modal-actions">
        <Button variant="primary" disabled={busyPending} type="submit">{submitLabel}</Button>
      </div>
    </Form>
  </div>;
}
