import {Form} from './ui/Form';
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {Trash2,Plus} from 'lucide-react';
import type {EnergyUnit,Entry,Food,Measure,Nutrients} from '../types';
import {blankNutrients} from '../types';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {ModalBack} from './ui/modalParts';
import {Field,SelectField,TimePicker} from './ui/Field';

import {describeServing,nutrientRescaleWarning,rescaleNutrients} from '../lib/nutrients';
import {measureOf,parsePortions,serializePortions,validatePortions} from '../lib/portions';
import {energyLabel,energyValue,inputAmount,inputEnergy,parseEnergy} from '../lib/units';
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
type PortionDraft={label:string;grams:string};

function initialPortions(initial?:FoodEditorInitial){
  return Array.isArray(initial?.portions)
    ? parsePortions(JSON.stringify(initial.portions))
    : parsePortions(initial?.portionsJson);
}

function makeDraft(initial?:FoodEditorInitial):FoodDraft{
  const portions=initialPortions(initial);
  return {
    ...blankNutrients,
    quantity:1,
    unit:'serving',
    ...initial,
    calories:initial?.calories??NaN,
    portionLabel:initial?.portionLabel??null,
    portionGrams:initial?.portionGrams??null,
    portionsJson:serializePortions(portions),
    barcode:initial?.barcode??null,
    measure:measureOf(initial),
  };
}

export function FoodEditor({
  initial,
  onSave,
  onClose,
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
  /** Heads the form when the values were read for the person, e.g. from a label photo. */
  banner?:ReactNode;
  title?:string;
  onDirtyChange?:(dirty:boolean)=>void;
  labelNote?:string;
  energyUnit?:EnergyUnit;
}){
  const [draft,setDraft]=useState<FoodDraft>(()=>makeDraft(initial));
  const [typed,setTyped]=useState<Partial<Record<keyof FoodDraft,TypedAmount>>>({});
  const typedValue=(key:'quantity'|'calories'|'portionGrams'|'protein'|'carbs'|'fat'|'fiber',formatted:number|'')=>amountText(typed[key],draft[key],formatted);
  const lastValidQty=useRef<number>(initial?.quantity&&initial.quantity>0?initial.quantity:1);
  const [portionDrafts,setPortionDrafts]=useState<PortionDraft[]>(()=>initialPortions(initial).map(portion=>({label:portion.label,grams:String(portion.grams)})));
  const [error,setError]=useState('');
  const [portionError,setPortionError]=useState('');
  const [basisWarning,setBasisWarning]=useState('');
  const [customServing,setCustomServing]=useState({label:'serving',grams:''});
  const [showServingSize,setShowServingSize]=useState(false);
  const {busy,run,pending:busyPending}=useAsyncAction();
  const initialDraft=useRef(JSON.stringify({
    draft:makeDraft(initial),
    portionDrafts:initialPortions(initial).map(portion=>({label:portion.label,grams:String(portion.grams)})),
  }));

  useEffect(()=>onDirtyChange?.(JSON.stringify({draft,portionDrafts})!==initialDraft.current||customServing.grams!==''||customServing.label!=='serving'),[draft,portionDrafts,customServing,onDirtyChange]);

  const set=(key:keyof FoodDraft,value:unknown)=>setDraft(current=>{
    if(key==='quantity'){
      const num=typeof value==='number'?value:Number(value);
      if(!Number.isFinite(num)||num<=0){
        return {...current,quantity:num};
      }
      const baseQty=Number.isFinite(current.quantity)&&current.quantity>0?current.quantity:lastValidQty.current;
      lastValidQty.current=num;
      const effectiveCurrent={...current,quantity:baseQty};
      return rescaleNutrients(effectiveCurrent,num);
    }
    return {...current,[key]:value};
  });

  /** Stores an amount and keeps the text it was typed as. */
  const setTypedAmount=(key:keyof FoodDraft,text:string,value:number|null)=>{
    setTyped(current=>({...current,[key]:{text,value}}));
    set(key,value);
  };

  const setBasis=(next:Partial<Pick<FoodDraft,'quantity'|'unit'|'portionLabel'|'portionGrams'>>)=>{
    setBasisWarning(nutrientRescaleWarning(draft,next)??'');
    setDraft(current=>{
      const baseQty=Number.isFinite(current.quantity)&&current.quantity>0?current.quantity:lastValidQty.current;
      const effectiveCurrent={...current,quantity:baseQty};
      const rescaled=rescaleNutrients(effectiveCurrent,next);
      if(typeof rescaled.quantity==='number'&&Number.isFinite(rescaled.quantity)&&rescaled.quantity>0){
        lastValidQty.current=rescaled.quantity;
      }
      return rescaled;
    });
  };

  const portions=parsePortions(draft.portionsJson);
  const measure=measureOf(draft);
  const amountNoun=measure==='ml'?'volume':'weight';
  const isSaveFood=title.startsWith('Save food');
  const isBatchEdit=title.startsWith('Edit batch');
  // Saved foods are stored per 100 g/ml, so a fixed "100 g" quantity/unit pair is not worth two locked fields.
  const showBasisFields=!(isSaveFood&&draft.unit==='g');
  const isProviderFood = !isSaveFood && draft.source !== 'manual' && draft.source !== 'Quick add' && !(isBatchEdit && draft.source.startsWith('AI')) && (draft.source !== 'AI label estimate' || Boolean((draft as {key?: string}).key));
  const unitChoice=draft.unit==='g'?'g':draft.portionLabel?`portion:${draft.portionLabel}`:'serving';
  const unitOptions=[
    {value:'g',label:measure==='ml'?'Millilitres':'Grams'},
    ...portions.map(portion=>({value:`portion:${portion.label}`,label:`${portion.label} · ${inputAmount(portion.grams,3)} ${measure}`})),
    ...(draft.portionLabel&&!portions.some(portion=>portion.label.toLocaleLowerCase()===draft.portionLabel!.toLocaleLowerCase())
      ?[{value:`portion:${draft.portionLabel}`,label:`${draft.portionLabel}${draft.portionGrams==null?'':` · ${inputAmount(draft.portionGrams,3)} ${measure}`}`}]
      :[]),
    // A provider food's nutrients are per 100 g (or ml), so a serving without an amount cannot be
    // scaled from them; it is offered only for hand-entered food or when already chosen.
    ...(!isProviderFood||unitChoice==='serving'?[{value:'serving',label:'Serving (weight unknown)'}]:[]),
  ];
  const showPortionDefinitions=isSaveFood||Boolean(initial?.portionsJson)||Boolean(initial?.portions?.length);

  const syncPortionDrafts=(next:PortionDraft[])=>{
    setPortionDrafts(next);
    if(next.every(item=>item.label.trim()&&Number.isFinite(Number(item.grams)))){
      try{
        setDraft(current=>({...current,portionsJson:serializePortions(next.map(item=>({label:item.label,grams:Number(item.grams)})))}));
        setPortionError('');
      }catch(ex){setPortionError((ex as Error).message);}
    }
  };

  const save=async(event:FormEvent)=>{
    event.preventDefault();if(busyPending)return;setError('');
    const amountError=foodAmountError(draft);
    if(amountError){
      setError(amountError);
      return;
    }
    try{
      let next=draft;
      if(showPortionDefinitions){
        try{
          const portions=validatePortions(portionDrafts.map(item=>({label:item.label,grams:Number(item.grams)})));
          next={...draft,portionsJson:serializePortions(portions)};
          setPortionError('');
        }catch(ex){setPortionError((ex as Error).message);return;}
      }
      await run(()=>onSave(next));
    }
    catch(ex){setError((ex as Error).message);}
  };

  const submitLabel = busy ? 'Saving…' : isSaveFood ? 'Save custom food' : title.startsWith('Edit') ? 'Save changes' : 'Add to batch';

  return <div className="dialog-step editor">
    <Form onSubmit={save}>
      {onClose&&<ModalBack onClick={onClose}/>}
      {banner}
      {isProviderFood ? (
        <>
          <div className="review-food-pinned">
            <div className="review-food-heading">
              <h3>{draft.name}</h3>
              {!isFatSecretSource(draft.source)&&<small className="source">{draft.source}</small>}
            </div>

          <div className="live-calorie-card">
            <div className="live-calorie-header">
              <span className="live-calorie-tag">Calories</span>
              <div className="live-calorie-value">
                <strong>{inputEnergy(draft.calories, energyUnit, 0)}</strong> <span className="unit">{energyLabel(energyUnit)}</span>
              </div>
            </div>
            <div className="live-calorie-meta">
              <span className="live-macros">
                Protein {number(draft.protein, 1)} g · Carbs {number(draft.carbs, 1)} g · Fat {number(draft.fat, 1)} g
              </span>
            </div>
          </div>
          </div>

          <div className="form-grid">
            <Field id="food-quantity" name="quantity" data-modal-autofocus={isBatchEdit?'':undefined} label="Quantity" type="number" min="0.001" max="100000" step="any" required validate={()=>foodAmountError(draft)} value={typedValue('quantity',inputAmount(draft.quantity,3))} onChange={event=>setTypedAmount('quantity',event.target.value,Number(event.target.value))}/>
            <SelectField id="food-unit" name="unit" label="Unit" value={unitChoice} onChange={value=>{
              if(value==='g')setBasis({unit:'g',portionLabel:null,portionGrams:null});
              else if(value==='serving')setBasis({quantity:1,unit:'serving',portionLabel:null,portionGrams:null});
              else{
                const selected=portions.find(portion=>`portion:${portion.label}`===value);
                if(selected)setBasis({quantity:1,unit:'serving',portionLabel:selected.label,portionGrams:selected.grams});
              }
            }} options={unitOptions}/>
            {!isBatchEdit&&<TimePicker id="food-time" name="time" className="form-grid-span-all" label="Meal time" value={draft.time??''} onChange={val=>set('time',val||null)}/>}
          </div>
        </>
      ) : (
        <>
          <Field id="food-name" name="name" autoComplete="off" data-modal-autofocus={isBatchEdit ? '' : undefined} label="Food name" required maxLength={160} value={draft.name} onChange={event=>set('name',event.target.value)}/>
          <div className="form-grid editor-amount">
            {showBasisFields&&<>
              <Field id="food-quantity" name="quantity" readOnly={isSaveFood} label="Quantity" type="number" min="0.001" max="100000" step="any" required value={typedValue('quantity',inputAmount(draft.quantity,3))} onChange={event=>setTypedAmount('quantity',event.target.value,Number(event.target.value))}/>
              <SelectField id="food-unit" name="unit" disabled={isSaveFood} label="Unit" value={unitChoice} onChange={value=>{
                if(value==='g')setBasis({unit:'g',portionLabel:null,portionGrams:null});
                else if(value==='serving')setBasis({quantity:1,unit:'serving',portionLabel:null,portionGrams:null});
                else{
                  const selected=portions.find(portion=>`portion:${portion.label}`===value);
                  if(selected)setBasis({quantity:1,unit:'serving',portionLabel:selected.label,portionGrams:selected.grams});
                }
              }} options={unitOptions}/>
            </>}
            {isSaveFood&&<SelectField id="food-measure" name="measure" className="form-grid-span-all" label="Measured in" value={measure} onChange={value=>set('measure',value==='ml'?'ml':'g')} options={[{value:'g',label:'Grams (g)'},{value:'ml',label:'Millilitres (ml)'}]} hint={showBasisFields?"Match the food's label: drinks are usually per 100 ml.":`Nutrients below are per 100 ${measure}. Drinks are usually per 100 ml.`}/>}
            {!isSaveFood&&!isBatchEdit&&<TimePicker id="food-time" name="time" className="editor-time" label="Meal time" value={draft.time??''} onChange={val=>set('time',val||null)}/>}
          </div>
          <section className="editor-nutrition" aria-labelledby="editor-nutrition-title">
            <h4 id="editor-nutrition-title">Nutrition <small>{isSaveFood&&!showBasisFields?`per 100 ${measure}`:'for this amount'}</small></h4>
            <div className="form-grid nutrient-grid">
            <Field id="food-calories" name="calories" className="energy-field" label={`Calories (${energyLabel(energyUnit)})`} type="number" min="0" max={energyUnit==='kj'?83680:20000} step="any" required value={typedValue('calories',inputAmount(energyValue(draft.calories,energyUnit),1))} onChange={event=>setTypedAmount('calories',event.target.value,event.target.value===''?NaN:parseEnergy(event.target.value,energyUnit))}/>
            {(['protein','carbs','fat','fiber'] as const).map(key=><Field id={`food-${key}`} name={key} key={key} className={`macro-field ${key}`} label={`${key[0].toUpperCase()+key.slice(1)} (g)`} type="number" min="0" max="3000" step="any" value={typedValue(key,inputAmount(draft[key]))} placeholder="Unknown" onChange={event=>setTypedAmount(key,event.target.value,event.target.value===''?null:Number(event.target.value))}/>)}
            </div>
          </section>
        </>
      )}
      {labelNote&&<CardFeedback tone="info" title="Label note" message={labelNote}/>}
      {!isProviderFood && draft.unit==='serving'&&<div className="form-grid">
        <Field id="food-portion-label" name="portionLabel" label="Portion label (optional)" maxLength={24} validate={()=>draft.portionGrams!=null&&!draft.portionLabel?'Add a portion label or clear its weight.':undefined} value={draft.portionLabel??''} onChange={event=>{const portionLabel=event.target.value||null;setDraft(current=>describeServing(current,{portionLabel,portionGrams:current.portionGrams??null}));}}/>
        <Field id="food-portion-grams" name="portionGrams" label={`Portion ${amountNoun} (${measure})`} type="number" min="0.1" max="10000" step="any" validate={()=>draft.portionLabel&&draft.portionGrams==null?'Add a portion weight or clear its label.':undefined} value={typedValue('portionGrams',inputAmount(draft.portionGrams,3))} onChange={event=>{const text=event.target.value;const portionGrams=text===''?null:Number(text);setTyped(current=>({...current,portionGrams:{text,value:portionGrams}}));setDraft(current=>describeServing(current,{portionLabel:current.portionLabel??null,portionGrams}));}} hint="The nutrients above are for this portion; its weight lets a later unit change rescale them."/>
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
      {isProviderFood&&portions.length===0&&(!showServingSize&&!customServing.grams?<Button type="button" variant="tertiary" onClick={()=>setShowServingSize(true)}>Add a serving size</Button>:<fieldset className="portion-definitions">
        <legend>Serving {amountNoun}</legend>
        <div className="form-grid">
          <Field id="review-serving-label" name="servingLabel" label="Serving label" maxLength={24} value={customServing.label} onChange={event=>setCustomServing(current=>({...current,label:event.target.value}))}/>
          <Field id="review-serving-grams" name="servingGrams" label={`Serving ${amountNoun} (${measure})`} type="number" min="0.1" max="10000" step="any" value={customServing.grams} onChange={event=>setCustomServing(current=>({...current,grams:event.target.value}))}/>
        </div>
        <Button type="button" disabled={!customServing.label.trim()||!Number.isFinite(Number(customServing.grams))||Number(customServing.grams)<0.1||Number(customServing.grams)>10000} onClick={()=>{
          const portion={label:customServing.label.trim(),grams:Number(customServing.grams)};
          setBasisWarning(nutrientRescaleWarning(draft,{quantity:1,unit:'serving',portionLabel:portion.label,portionGrams:portion.grams})??'');
          lastValidQty.current=1;
          setDraft(current=>({...rescaleNutrients(current,{quantity:1,unit:'serving',portionLabel:portion.label,portionGrams:portion.grams}),portionsJson:serializePortions([portion])}));
        }}>Use this serving</Button>
      </fieldset>)}
      {basisWarning&&<CardFeedback tone="warning" message={basisWarning}/>}
      {!isProviderFood && showPortionDefinitions&&<fieldset className="portion-definitions">
        <legend>Saved portion definitions</legend>
        {portionDrafts.map((portion,index)=><div className="portion-definition-row" key={index}>
          <Field id={`food-portion-definition-${index}-label`} name={`portion_${index}_label`} label="Label" maxLength={24} value={portion.label} onChange={event=>syncPortionDrafts(portionDrafts.map((item,itemIndex)=>itemIndex===index?{...item,label:event.target.value}:item))}/>
          <Field id={`food-portion-definition-${index}-grams`} name={`portion_${index}_grams`} label={`${amountNoun[0].toUpperCase()+amountNoun.slice(1)} (${measure})`} type="number" min="0.1" max="10000" step="any" value={portion.grams} onChange={event=>syncPortionDrafts(portionDrafts.map((item,itemIndex)=>itemIndex===index?{...item,grams:event.target.value}:item))}/>
          <Button type="button" variant="tertiary" aria-label={`Remove portion ${portion.label||index+1}`} onClick={()=>syncPortionDrafts(portionDrafts.filter((_,itemIndex)=>itemIndex!==index))}><Trash2 size={16}/></Button>
        </div>)}
        <Button type="button" variant="secondary" onClick={()=>setPortionDrafts(current=>[...current,{label:'',grams:''}])}><Plus size={16}/>Add portion</Button>
        {portionError&&<p className="error" role="alert">{portionError}</p>}
      </fieldset>}
      {!isProviderFood&&!isFatSecretSource(draft.source)&&<p className="source">{sourceNote(draft.source)}</p>}
      {error&&<p role="alert" className="error">{error}</p>}
      <div className="modal-actions">
        <Button variant="primary" disabled={busyPending} type="submit">{submitLabel}</Button>
      </div>
    </Form>
  </div>;
}
