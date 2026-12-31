import {useEffect,useState,type Dispatch,type SetStateAction} from 'react';
import {basisOf,chooseUnitOption,countInServing,unitChoiceOf,unitOptionsOf,withBasis,type AmountDraft,type FoodAmount} from '../lib/foodAmount';
import {foodAmountError} from '../lib/foodBasket';
import {measureOf} from '../lib/portions';
import {amountText,type TypedAmount} from '../lib/typedAmounts';
import {inputAmount} from '../lib/units';
import {openServingSize,ServingSizeFields,type ServingSizeDraft} from './ServingSizeFields';
import {Field,SelectField} from './ui/Field';

/** How much of a food whose nutrients are known by weight: its quantity, unit, and a serving size of one's own. */
export function FoodAmountFields<T extends AmountDraft>({amount,onChange,onUnfinished,autoFocus=false}:{
  amount:FoodAmount<T>;
  onChange:Dispatch<SetStateAction<FoodAmount<T>>>;
  /** A serving size is being typed, so leaving now would lose it. */
  onUnfinished?:(unfinished:boolean)=>void;
  autoFocus?:boolean;
}){
  const {draft}=amount;
  const [typed,setTyped]=useState<TypedAmount>();
  const [servingSize,setServingSize]=useState<ServingSizeDraft|null>(null);
  const unfinished=servingSize?.typed??false;
  useEffect(()=>onUnfinished?.(unfinished),[unfinished,onUnfinished]);

  const changeQuantity=(text:string)=>{
    const quantity=Number(text);
    setTyped({text,value:quantity});
    onChange(current=>withBasis(current,{quantity}));
  };
  const changeUnit=(value:string)=>{
    setServingSize(null);
    onChange(current=>chooseUnitOption(current,value));
  };
  const cancelServingSize=()=>{
    const {before}=servingSize!;
    setServingSize(null);
    onChange(current=>countInServing(current,before,undefined));
  };

  return <>
    <Field id="food-quantity" name="quantity" data-modal-autofocus={autoFocus?'':undefined} label="Quantity" missing="Enter a quantity." type="number" min="0.001" max="100000" step="any" required
      validate={()=>foodAmountError(draft)} value={amountText(typed,draft.quantity,inputAmount(draft.quantity,3))} onChange={event=>changeQuantity(event.target.value)}/>
    <SelectField id="food-unit" name="unit" label="Unit" value={unitChoiceOf(draft)} onChange={changeUnit} options={unitOptionsOf(amount,false)}/>
    <ServingSizeFields value={servingSize} measure={measureOf(draft)} known={draft.unit==='serving'&&draft.portionGrams!=null}
      onOpen={()=>setServingSize(openServingSize(basisOf(draft)))}
      onChange={(next,portion)=>{setServingSize(next);onChange(current=>countInServing(current,next.before,portion));}}
      onCancel={cancelServingSize}/>
  </>;
}
