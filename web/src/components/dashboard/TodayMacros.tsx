import type {CSSProperties} from 'react';
import type {Day,Entry,TodayNutritionView} from '../../types';
import {number} from '../../lib/format';
import {macroStanding,macroStandingCaption,macroStandingLabel} from '../../lib/macroStanding';
import {dayIntake} from '../../lib/weekNutrition';
import {useEasedFigures} from '../ui/useEasedFigures';

type Macro='protein'|'carbs'|'fat';
type MacroTargets=Record<Macro,number|null|undefined>;

const MACROS:{key:Macro;label:string}[]=[
  {key:'protein',label:'Protein'},
  {key:'carbs',label:'Carbs'},
  {key:'fat',label:'Fat'},
];

/**
 * The Dashboard's macros for one date against its targets: the three macros only, so the card
 * stays a glance (fiber lives in the Food Log). Calories own the ring; each macro is one bar, as in
 * the Food Log. What is left (or over) leads and the ring's switch swaps it with what is logged; where the
 * macros are rows, the other of the two sits small beside the name. A nutrient no food reports reads as
 * unknown (—), never as zero.
 */
export function TodayMacros({entries,savedDay,targets,view='remaining'}:{entries:Entry[];savedDay:Day|undefined;targets:MacroTargets;view?:TodayNutritionView}){
  const {intake}=dayIntake(entries,savedDay);
  // Nothing logged yet today is a known zero; a nutrient no logged food reports stays unknown.
  const empty=!entries.length;
  const values:Record<Macro,number|null>={protein:null,carbs:null,fat:null};
  for(const {key} of MACROS)values[key]=intake[key]??(empty?0:null);
  const drawnValues=useEasedFigures(values);
  const drawnTargets=useEasedFigures<Record<Macro,number|null>>({protein:targets.protein??null,carbs:targets.carbs??null,fat:targets.fat??null});
  const moving=MACROS.some(({key})=>drawnValues[key]!==values[key]||drawnTargets[key]!==(targets[key]??null));
  return <div className="macros" data-view={view} data-moving={moving||undefined}>
    <h3 className="sr-only">Macronutrients</h3>
    {MACROS.map(({key,label})=>{
      const value=drawnValues[key];
      const target=drawnTargets[key];
      const standing=macroStanding(value,target);
      const onTarget=view==='remaining'&&standing.kind==='on';
      const measured=target!=null&&standing.kind!=='unknown';
      const logged=measured?`${number(value)} / ${number(target)} g`:null;
      const left=measured?standing.kind==='on'?'On target':`${number(standing.grams)} ${macroStandingCaption(standing)}`:null;
      const other=view==='current'?left:logged;
      return <div className={`macro ${key} is-${standing.kind}`} key={key}>
        <span className="sr-only">{macroStandingLabel(label,values[key],targets[key])}</span>
        <span className="macro-name" aria-hidden="true">{label}</span>
        {other&&<small className="macro-other" aria-hidden="true">{other}</small>}
        <span className="macro-figure" aria-hidden="true">
          {!onTarget&&<strong>{number(view==='current'?value:standing.grams)}</strong>}
          <small>{view==='current'&&measured?`/ ${number(target)} g`:macroStandingCaption(standing,view)}</small>
        </span>
        <span className="macro-bar" aria-hidden="true" style={{'--fill':standing.fill,'--overflow':standing.overflow} as CSSProperties}>
          {/* There at zero too, so a first figure grows from the start of the bar without the launch's own delay. */}
          <span className="macro-bar-fill"/>
          {/* Past the target the bar is full, and its deeper end says by how much. */}
          {standing.overflow>0&&<span className="macro-bar-overflow"/>}
        </span>
      </div>;
    })}
  </div>;
}
