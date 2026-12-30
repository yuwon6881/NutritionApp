import {useState} from 'react';
import type {EnergyUnit,Entry,FoodSearchResult} from '../types';
import {startAmount} from '../lib/foodAmount';
import {lineFromPer100} from '../lib/foodBasket';
import {number} from '../lib/format';
import {resolveGrams} from '../lib/portions';
import {usualLine} from '../lib/recentFoods';
import {displayEnergy,energyLabel} from '../lib/units';
import {FoodAmountFields} from './FoodAmountFields';
import {Button} from './ui/Button';
import {Form} from './ui/Form';
import {ModalBack} from './ui/modalParts';

/** How much of one food goes into a recipe, starting at 100 g (or ml) with every serving the food is known by. */
export function RecipeIngredientStep({food,entries,energyUnit,onAdd,onCancel}:{
  food:FoodSearchResult;
  entries:readonly Entry[];
  energyUnit:EnergyUnit;
  onAdd:(grams:number)=>void;
  onCancel:()=>void;
}){
  const [amount,setAmount]=useState(()=>startAmount(lineFromPer100({...food,portions:[]}),usualLine(food,entries).line.portions));
  const {draft}=amount;
  const grams=resolveGrams(draft);
  return <div className="dialog-step recipe-quantity-step" aria-labelledby="recipe-quantity-title">
    <div className="section-heading">
      <div>
        <h3 id="recipe-quantity-title">Set ingredient quantity</h3>
        <p>{food.name}</p>
      </div>
      <ModalBack label="Back to recipe" onClick={onCancel}/>
    </div>

    <div className="live-calorie-card">
      <div className="live-calorie-header">
        <span className="live-calorie-tag">Ingredient contribution</span>
        <div className="live-calorie-value">
          <strong>{displayEnergy(draft.calories,energyUnit)}</strong> <span className="unit">{energyLabel(energyUnit)}</span>
        </div>
      </div>
      <div className="live-calorie-meta">
        <span className="live-macros">
          Protein {number(draft.protein,1)} g · Carbs {number(draft.carbs,1)} g · Fat {number(draft.fat,1)} g
          {draft.fiber!=null?` · Fiber ${number(draft.fiber,1)} g`:''}
        </span>
      </div>
    </div>

    <Form onSubmit={()=>{if(grams!=null)onAdd(Number(grams.toFixed(3)));}}>
      <div className="form-grid"><FoodAmountFields amount={amount} onChange={setAmount}/></div>
      <div className="modal-actions"><Button variant="primary" type="submit">Add ingredient</Button></div>
    </Form>
  </div>;
}
