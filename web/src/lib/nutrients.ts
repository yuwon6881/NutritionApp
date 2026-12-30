import {resolveGrams,type PortionBasis} from './portions';

export const QUICK_ADD_SOURCE='Quick add';

type BasisCarrier={quantity:number;unit:'g'|'serving';portionLabel?:string|null;portionGrams?:number|null};
export type NutrientValues={calories:number;protein:number|null;fat:number|null;carbs:number|null;fiber:number|null};
type BasisChange=Partial<PortionBasis>;

function basis(current:BasisCarrier,next:BasisChange|number):PortionBasis{
  if(typeof next==='number')return {quantity:next,unit:current.unit,portionLabel:current.portionLabel??null,portionGrams:current.portionGrams??null};
  return {
    quantity:next.quantity??current.quantity,
    unit:next.unit??current.unit,
    portionLabel:next.portionLabel===undefined?(current.portionLabel??null):next.portionLabel,
    portionGrams:next.portionGrams===undefined?(current.portionGrams??null):next.portionGrams,
  };
}

function applyBasis<T extends BasisCarrier>(current:T,next:BasisChange|number):T{
  const after=basis(current,next);
  return {...current,...after} as T;
}

/** The same food, `ratio` times as much. An unknown nutrient stays unknown. */
export function scaleNutrients({calories,protein,fat,carbs,fiber}:NutrientValues,ratio:number):NutrientValues{
  const times=(value:number|null)=>value==null?null:value*ratio;
  return {calories:calories*ratio,protein:times(protein),fat:times(fat),carbs:times(carbs),fiber:times(fiber)};
}

export function rescaleNutrients<T extends NutrientValues & BasisCarrier>(current:T,next:BasisChange|number):T{
  const after=basis(current,next);
  const beforeGrams=resolveGrams(current as PortionBasis);
  const afterGrams=resolveGrams(after);
  const onlyQuantity=typeof next==='number'||Object.keys(next).every(key=>key==='quantity');
  const quantityChanged=after.quantity!==current.quantity;
  const canUseQuantityRatio=onlyQuantity&&quantityChanged&&Number.isFinite(current.quantity)&&current.quantity>0&&Number.isFinite(after.quantity)&&after.quantity>0;

  if (beforeGrams!=null&&afterGrams!=null) return {...current,...scaleNutrients(current,afterGrams/beforeGrams),...after} as T;
  if (canUseQuantityRatio) return {...current,...scaleNutrients(current,after.quantity/current.quantity),...after} as T;
  return applyBasis(current,next);
}
