import {macroGrams,number} from '../lib/format';

type MacroValues={protein:number|null;carbs:number|null;fat:number|null};

const macros=[
  {key:'protein',short:'P',label:'Protein'},
  {key:'carbs',short:'C',label:'Carbs'},
  {key:'fat',short:'F',label:'Fat'},
] as const;

/**
 * The one way a food row states its macros: a coloured letter and whole grams in three columns of a fixed
 * width, so P, C and F stand in the same place whatever the digits. The spoken name keeps the exact grams.
 */
export function FoodMacroSummary({protein,carbs,fat,className='',label='Macros'}:MacroValues&{className?:string;label?:string}){
  const values={protein,carbs,fat};
  const accessible=macros.map(item=>`${item.label} ${number(values[item.key],1)} g`).join(', ');
  return <div className={`food-macro-summary${className?` ${className}`:''}`} role="group" aria-label={`${label}: ${accessible}`}>
    {macros.map(item=><span key={item.key} className={`food-macro ${item.key}`} aria-hidden="true"><b>{item.short}</b> {macroGrams(values[item.key])}</span>)}
  </div>;
}
