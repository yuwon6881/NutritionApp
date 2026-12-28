import {displayPortion,type PortionBasis} from '../lib/portions';

/** How much was eaten. When it takes two lines it breaks before the amount, never between "500" and "ml". */
export function FoodPortion({basis}:{basis:Partial<PortionBasis>}){
  const text=displayPortion(basis);
  const cut=text.lastIndexOf(' · ')+3;
  return cut<3?text:<>{text.slice(0,cut)}<span className="food-amount">{text.slice(cut)}</span></>;
}
