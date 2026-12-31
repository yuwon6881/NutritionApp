import {Plus,Trash2} from 'lucide-react';
import type {Measure} from '../types';
import {MAX_PORTIONS,MAX_PORTION_LABEL} from '../lib/portions';
import {Button} from './ui/Button';
import {FieldError} from './ui/Form';
import {Field} from './ui/Field';

export type PortionDefinitionDraft={label:string;grams:string};

/** The servings a saved food offers whenever it is logged. */
export function PortionDefinitions({portions,measure,error,onChange}:{
  portions:PortionDefinitionDraft[];
  measure:Measure;
  error:string;
  onChange:(portions:PortionDefinitionDraft[])=>void;
}){
  const update=(index:number,edit:Partial<PortionDefinitionDraft>)=>onChange(portions.map((item,itemIndex)=>itemIndex===index?{...item,...edit}:item));
  return <fieldset className="portion-definitions">
    <legend>Saved portion definitions</legend>
    {portions.map((portion,index)=><div className="portion-definition-row" key={index}>
      <Field id={`food-portion-definition-${index}-label`} name={`portion_${index}_label`} label="Label" missing="Name this portion." required maxLength={MAX_PORTION_LABEL} value={portion.label} onChange={event=>update(index,{label:event.target.value})}/>
      <Field id={`food-portion-definition-${index}-grams`} name={`portion_${index}_grams`} label={`${measure==='ml'?'Volume':'Weight'} (${measure})`} missing={`Enter its ${measure==='ml'?'volume':'weight'}.`} required type="number" min="0.1" max="10000" step="any" value={portion.grams} onChange={event=>update(index,{grams:event.target.value})}/>
      <Button variant="tertiary" aria-label={`Remove portion ${portion.label||index+1}`} onClick={()=>onChange(portions.filter((_,itemIndex)=>itemIndex!==index))}><Trash2 size={16}/></Button>
    </div>)}
    {portions.length<MAX_PORTIONS&&<Button variant="secondary" onClick={()=>onChange([...portions,{label:'',grams:''}])}><Plus size={16}/>Add portion</Button>}
    {error&&<FieldError>{error}</FieldError>}
  </fieldset>;
}
