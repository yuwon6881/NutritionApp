import {memo,useId,useMemo,type CSSProperties,type RefObject} from 'react';
import {History,Star} from 'lucide-react';
import type {EnergyUnit,FoodSearchResult} from '../types';
import type {BasketLine} from '../lib/foodBasket';
import type {UsualLine} from '../lib/recentFoods';
import {number} from '../lib/format';
import {isFatSecretSource,shortSource} from '../lib/foodSources';
import {displayPortion,measureOf} from '../lib/portions';
import {displayEnergy,energyLabel} from '../lib/units';
import {Button} from './ui/Button';
import {AddFoodButton} from './AddFoodButton';
import {FoodMacroSummary} from './FoodMacroSummary';
import {useGrowingList,type ListReach} from './ui/useGrowingList';
import {useStableCallback} from './ui/useStableCallback';

export function nutritionSummary(result:FoodSearchResult,energyUnit:EnergyUnit='kcal'){
  // A row whose per-100 basis the provider could not confirm shows no figures until its product is read.
  if(result.basis!=='per100g')return 'Nutrition loads when opened';
  const measure=measureOf(result);
  const serving=result.portions?.[0];
  if(serving){
    const calories=result.servingCalories??result.calories*serving.grams/100;
    const trimmed=serving.label.trim();
    // "1 Bottle (330 g)" already states its amount; repeating it would read "(330 g) (330 g)".
    const label=/^\d+(?:[.,]\d+)?\s*(?:g|ml)$/i.test(trimmed)
      ?`${number(serving.grams,1)} ${measure}`
      :/\d\s*(?:g|ml)\b/i.test(trimmed)?trimmed:`${trimmed} (${number(serving.grams,1)} ${measure})`;
    return `${displayEnergy(calories,energyUnit)} ${energyLabel(energyUnit)} / ${label}`;
  }
  return `${displayEnergy(result.calories,energyUnit)} ${energyLabel(energyUnit)} / 100 ${measure}`;
}

/** A food logged before states its last portion and what that portion holds: exactly what "+" adds. */
export function LastPortionSummary({id,line,energyUnit,source}:{id:string;line:BasketLine;energyUnit:EnergyUnit;source?:string}){
  return <div className="food-row-last">
    <p id={id} className="food-row-last-portion">
      <History size={14} aria-hidden="true"/>
      <span>Last: <b>{displayPortion(line)}</b><span className="sr-only">, {displayEnergy(line.calories,energyUnit)} {energyLabel(energyUnit)}</span></span>
      {source&&<span className="food-row-last-source">· {source}</span>}
    </p>
    <div className="food-row-last-figures">
      {/* The macros come first, where every other row of the list has them. */}
      <FoodMacroSummary protein={line.protein} carbs={line.carbs} fat={line.fat}/>
      <span className="food-row-last-energy" aria-hidden="true">{displayEnergy(line.calories,energyUnit)} {energyLabel(energyUnit)}</span>
    </div>
  </div>;
}

type FoodSearchRowProps={
  id:string;
  result:FoodSearchResult;
  index:number;
  energyUnit:EnergyUnit;
  usualLine:(food:FoodSearchResult)=>UsualLine;
  starred:boolean;
  onChoose:(food:FoodSearchResult)=>void;
  onToggleSave:(food:FoodSearchResult)=>void;
  onAdd?:(food:FoodSearchResult)=>Promise<boolean>;
};

const FoodSearchRow=memo(function FoodSearchRow({id,result,index,energyUnit,usualLine,starred,onChoose,onToggleSave,onAdd}:FoodSearchRowProps){
  const portion=useMemo(()=>result.basis==='per100g'?usualLine(result):null,[result,usualLine]);
  const source=!result.saved&&!isFatSecretSource(result.source)?shortSource(result.source):undefined;
  return <div className="food-row interactive" style={{'--i':Math.min(index,8)} as CSSProperties}>
    {/* Covers the row so the whole card chooses the food; the star stays a separate control above it. */}
    <Button presentation="plain" className="food-row-choose" data-food-key={`${result.source}|${result.name}|${result.code??''}`} aria-labelledby={`${id}-name`} aria-describedby={`${id}-summary`} onClick={()=>onChoose(result)}/>
    <div className="food-description">
      <strong id={`${id}-name`}>
        {result.name}
        {result.saved&&<span className="food-badge recipe-badge food-row-saved">{result.saved==='recipe'?'Recipe':'Custom'}</span>}
        {/* Logged before, but in an amount that cannot be repeated here. */}
        {result.logged&&!portion?.logged&&<span className="food-row-logged" title="Logged before"><History size={14} aria-hidden="true"/><span className="sr-only">, logged before</span></span>}
      </strong>
      {portion?.logged
        ?<LastPortionSummary id={`${id}-summary`} line={portion.line} energyUnit={energyUnit} source={source}/>
        :<>
          <small id={`${id}-summary`}>{nutritionSummary(result,energyUnit)}{source?` · ${source}`:''}</small>
          {portion&&<FoodMacroSummary protein={portion.line.protein} carbs={portion.line.carbs} fat={portion.line.fat}/>}
        </>}
    </div>
    <Button
      variant="tertiary"
      className={`food-row-star ${starred?'starred':''}`}
      aria-pressed={starred}
      aria-label={starred?`Remove ${result.name} from saved foods`:`Save ${result.name} to your foods`}
      onClick={()=>onToggleSave(result)}
    >
      <Star size={18} fill={starred?'currentColor':'none'} aria-hidden="true"/>
    </Button>
    {onAdd&&(result.basis==='per100g'?<AddFoodButton name={result.name} onAdd={()=>onAdd(result)}/>:<span className="food-add-space" aria-hidden="true"/>)}
  </div>;
});

/** Search and barcode results. The row opens the food's review; the star and "+" are controls of their own. */
export function FoodSearchResults({results,listKey,reach,energyUnit,usualLine,isSaved,onChoose,onToggleSave,onAdd}:{
  results:readonly FoodSearchResult[];
  /** Names the search these rows answer, so the next search starts at the top of its own list. */
  listKey:string;
  /** How far down the list had been drawn, kept by the dialog while a food is reviewed. */
  reach?:RefObject<ListReach|null>;
  energyUnit:EnergyUnit;
  usualLine:(food:FoodSearchResult)=>UsualLine;
  isSaved?:(food:FoodSearchResult)=>boolean;
  onChoose:(food:FoodSearchResult)=>void;
  onToggleSave?:(food:FoodSearchResult)=>void;
  onAdd?:(food:FoodSearchResult)=>Promise<boolean>;
}){
  const listId=useId();
  const choose=useStableCallback(onChoose);
  const toggleSave=useStableCallback((food:FoodSearchResult)=>onToggleSave?.(food));
  const add=useStableCallback((food:FoodSearchResult)=>onAdd?.(food)??Promise.resolve(false));
  const {rows,end}=useGrowingList(results.length,listKey,reach);
  // A row keeps its place on screen when foods arrive above it, so only what is new is drawn. A provider can repeat a food.
  const seen=new Map<string,number>();
  return <div className="food-search-results">
    {results.slice(0,rows).map((result,index)=>{
      const food=`${result.source}|${result.name}|${result.code??''}`;
      const repeat=seen.get(food)??0;
      seen.set(food,repeat+1);
      return <FoodSearchRow key={`${food}|${repeat}`} id={`${listId}-${index}`} result={result} index={index} energyUnit={energyUnit} usualLine={usualLine}
        starred={isSaved?.(result)??false} onChoose={choose} onToggleSave={toggleSave} onAdd={onAdd?add:undefined}/>;
    })}
    {end}
  </div>;
}
