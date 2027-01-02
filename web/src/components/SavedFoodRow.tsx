import {memo,useMemo,type CSSProperties} from 'react';
import {PencilLine,Star} from 'lucide-react';
import type {EnergyUnit,Food,FoodSearchResult} from '../types';
import {savedResult,type SavedFoodKind} from '../lib/savedFoodSearch';
import type {UsualLine} from '../lib/recentFoods';
import {displayEnergy,energyLabel} from '../lib/units';
import {measureOf} from '../lib/portions';
import {Button} from './ui/Button';
import {FoodMacroSummary} from './FoodMacroSummary';
import {AddFoodButton} from './AddFoodButton';
import {LastPortionSummary} from './FoodSearchResults';

/** One saved food. Drawn again only when the food itself or the diary changes, never for a letter typed above it. */
export const SavedFoodRow=memo(function SavedFoodRow({food,kind,index,energyUnit,usualLine,onChoose,onToggleFavourite,onEdit,onAdd}:{
  food:Food;
  kind:SavedFoodKind|undefined;
  /** Position in its list; staggers the entrance of the first few rows. */
  index:number;
  energyUnit:EnergyUnit;
  /** The portion the food opens with and its "+" adds. */
  usualLine:(food:FoodSearchResult)=>UsualLine;
  onChoose:(food:Food)=>void;
  onToggleFavourite:(food:Food)=>void;
  onEdit?:(food:Food)=>void;
  onAdd?:(food:Food)=>Promise<boolean>;
}){
  const usual=useMemo(()=>usualLine(savedResult(food)),[food,usualLine]);
  return <div className="food-row interactive" style={{'--i':Math.min(index,8)} as CSSProperties}>
    {/* Covers the row so the whole card chooses the food; Favourite and Edit stay separate controls above it. */}
    <Button presentation="plain" className="food-row-choose" aria-labelledby={`saved-${food.id}-name`} aria-describedby={`saved-${food.id}-summary`} onClick={()=>onChoose(food)}/>
    <div className="food-description">
      <div className="saved-food-title-row" id={`saved-${food.id}-name`}>
        <strong>{food.name}</strong>
        {kind==='recipe'&&<span className="food-badge recipe-badge">Recipe</span>}
        {kind==='custom'&&<span className="food-badge recipe-badge">Custom</span>}
      </div>
      {usual.logged?<LastPortionSummary id={`saved-${food.id}-summary`} line={usual.line} energyUnit={energyUnit}/>:<div className="saved-food-meta" id={`saved-${food.id}-summary`}>
        <span className="saved-food-energy">{displayEnergy(food.calories,energyUnit)} {energyLabel(energyUnit)} / 100 {measureOf(food)}</span>
        {(food.protein!=null||food.carbs!=null||food.fat!=null)&&(
          <FoodMacroSummary protein={food.protein} carbs={food.carbs} fat={food.fat}/>
        )}
      </div>}
    </div>
    <div className="food-row-actions">
      <Button
        variant="tertiary"
        className={`food-row-star ${food.favourite?'starred':''}`}
        aria-label={`${food.favourite?'Unfavourite':'Favourite'} ${food.name}`}
        onClick={()=>onToggleFavourite(food)}
      >
        <Star size={18} fill={food.favourite?'currentColor':'none'}/>
      </Button>
      {onEdit&&<Button variant="tertiary" size="icon" aria-label={`Edit ${food.name}`} onClick={()=>onEdit(food)}>
        <PencilLine size={18} aria-hidden="true"/>
      </Button>}
      {onAdd&&<AddFoodButton name={food.name} onAdd={()=>onAdd(food)}/>}
    </div>
  </div>;
});
