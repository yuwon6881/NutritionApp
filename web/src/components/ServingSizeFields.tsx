import {useLayoutEffect,useRef} from 'react';
import type {Measure} from '../types';
import type {AmountBasis} from '../lib/foodAmount';
import {MAX_PORTION_LABEL,validPortion,type Portion} from '../lib/portions';
import {inputAmount} from '../lib/units';
import {Button} from './ui/Button';
import {Field} from './ui/Field';

/** A serving size being typed, and the amount to return to when it is taken back. */
export interface ServingSizeDraft{
  label:string;
  grams:string;
  before:AmountBasis;
  typed:boolean;
}

/** Starts from the serving in use, or from an unnamed one when the food is counted in grams. */
export function openServingSize(before:AmountBasis):ServingSizeDraft{
  const inUse=before.unit==='serving';
  return {
    label:inUse&&before.portionLabel?before.portionLabel:'serving',
    grams:inUse&&before.portionGrams!=null?String(inputAmount(before.portionGrams,3)):'',
    before,
    typed:false,
  };
}

/**
 * Counts a food in a serving of the person's own. It applies while it is typed, so the calories above always
 * belong to what will be added, and there is no separate step to forget.
 */
export function ServingSizeFields({value,measure,known,onOpen,onChange,onCancel}:{
  value:ServingSizeDraft|null;
  measure:Measure;
  /** The food is already counted in a serving with a weight. */
  known:boolean;
  onOpen:()=>void;
  onChange:(next:ServingSizeDraft,portion:Portion|undefined)=>void;
  onCancel:()=>void;
}){
  const opener=useRef<HTMLButtonElement>(null);
  const root=useRef<HTMLFieldSetElement>(null);
  const wasOpen=useRef(false);
  const open=value!==null;
  // The control that was pressed is replaced, so focus moves on to what took its place.
  useLayoutEffect(()=>{
    if(open===wasOpen.current)return;
    wasOpen.current=open;
    if(open)root.current?.querySelector<HTMLInputElement>('#review-serving-grams')?.focus();
    else if(!document.activeElement||document.activeElement===document.body)opener.current?.focus({preventScroll:true});
  },[open]);
  if(!value)return <Button ref={opener} className="serving-size-open" size="sm" variant="tertiary" onClick={onOpen}>{known?'Change serving size':'Add a serving size'}</Button>;
  const change=(edit:Partial<Pick<ServingSizeDraft,'label'|'grams'>>)=>{
    const next={...value,...edit,typed:true};
    onChange(next,validPortion({label:next.label,grams:next.grams}));
  };
  const amount=measure==='ml'?'volume':'weight';
  return <fieldset ref={root} className="portion-definitions serving-size">
    <legend>Serving size</legend>
    <div className="form-grid">
      <Field id="review-serving-label" name="servingLabel" label="Serving label" maxLength={MAX_PORTION_LABEL} validate={()=>value.typed&&!value.label.trim()?'Name this serving, or cancel it.':undefined} value={value.label} onChange={event=>change({label:event.target.value})}/>
      <Field id="review-serving-grams" name="servingGrams" label={`Serving ${amount} (${measure})`} type="number" min="0.1" max="10000" step="any" validate={()=>value.typed&&!value.grams?`Enter the ${amount} of one serving, or cancel it.`:undefined} value={value.grams} onChange={event=>change({grams:event.target.value})}/>
    </div>
    <Button size="sm" variant="tertiary" onClick={onCancel}>Cancel</Button>
  </fieldset>;
}
