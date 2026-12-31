import {CookingPot,Trash2} from 'lucide-react';
import {Form,FieldFrame} from './ui/Form';
import {FormError} from './ui/FormError';
import {useState} from 'react';
import type {FoodSearchResult} from '../types';
import type {NutritionStore} from '../useNutritionStore';
import {Button} from './ui/Button';
import {ModalBack} from './ui/modalParts';
import {Field} from './ui/Field';
import {RecipeIngredientStep} from './RecipeIngredientStep';
import {useAsyncAction} from './ui/useAsyncAction';
import {displayEnergy,energyLabel,unitsFor} from '../lib/units';
import {measureOf,serializePortions} from '../lib/portions';
import {FoodMacroSummary} from './FoodMacroSummary';

export interface RecipeIngredient {
  food:FoodSearchResult;
  grams:number;
}

export interface RecipeDraft {
  name:string;
  yieldGrams:number;
  servings:number;
  items:RecipeIngredient[];
}

export const emptyRecipeDraft=():RecipeDraft=>({name:'',yieldGrams:500,servings:4,items:[]});

const portionOf=({food,grams}:RecipeIngredient,macro:'protein'|'carbs'|'fat')=>food[macro]==null?null:food[macro]*grams/100;

function toIngredientFood(food:FoodSearchResult):FoodSearchResult {
  return {
    name: food.name,
    calories: food.calories,
    protein: food.protein,
    fat: food.fat,
    carbs: food.carbs,
    fiber: food.fiber,
    source: food.source,
    servingGrams: food.servingGrams || 100,
    portions: food.portions ?? [],
    code: food.code ?? null,
    basis: food.basis,
    ...(food.measure==='ml'?{measure:'ml' as const}:{}),
  };
}

export function RecipeEditor({
  store,
  draft,
  onDraftChange,
  selected,
  onAddIngredient,
  onBeginIngredient,
  onCancelIngredient,
  onClose,
  onSaved,
}: {
  store:NutritionStore;
  draft:RecipeDraft;
  onDraftChange:(draft:RecipeDraft)=>void;
  selected?:FoodSearchResult;
  onAddIngredient:(food:FoodSearchResult,grams:number)=>void;
  onBeginIngredient:()=>void;
  onCancelIngredient:()=>void;
  onClose:()=>void;
  onSaved?:()=>void;
}){
  const energyUnit=unitsFor(store.state!.settings).energy;
  const {busy,run,pending:busyPending}=useAsyncAction();
  const [error,setError]=useState('');

  const validateServing=()=>{
    if(!Number.isFinite(draft.servings)||draft.servings<=0)return 'Enter a positive number of servings.';
    try{serializePortions([{label:'serving',grams:draft.yieldGrams/draft.servings}]);}
    catch{return 'Each recipe serving must weigh 0.1–10,000 g. Adjust servings or cooked yield.';}
    return undefined;
  };

  const save=async()=>{
    if(busyPending)return;
    setError('');
    try{
      const portionsJson=serializePortions([{label:'serving',grams:draft.yieldGrams/draft.servings}]);
      const nutrient=(key:'calories'|'protein'|'fat'|'carbs'|'fiber')=>draft.items.some(item=>item.food[key]==null)?null:draft.items.reduce((sum,item)=>sum+item.food[key]!*item.grams/100,0)/draft.yieldGrams*100;
      await run(()=>store.mutate({
        kind:'food',
        recordId:crypto.randomUUID(),
        expectedRevision:0,
        delete:false,
        data:{
          name:draft.name,
          calories:nutrient('calories'),
          protein:nutrient('protein'),
          fat:nutrient('fat'),
          carbs:nutrient('carbs'),
          fiber:nutrient('fiber'),
          source:'Personal recipe',
          servingGrams:100,
          portionsJson,
          cookedYieldGrams:draft.yieldGrams,
          ingredientsJson:JSON.stringify(draft.items),
          favourite:false,
        }
      }));
      if(onSaved)onSaved();
      else onClose();
    }catch(ex){setError((ex as Error).message);}
  };

  const totalNutrient=(key:'calories'|'protein'|'fat'|'carbs'|'fiber')=>{
    if(draft.items.some(item=>item.food[key]==null))return null;
    return draft.items.reduce((sum,item)=>sum+item.food[key]!*item.grams/100,0);
  };
  const totalCalories=totalNutrient('calories');
  const totalProtein=totalNutrient('protein');
  const totalCarbs=totalNutrient('carbs');
  const totalFat=totalNutrient('fat');
  const perServingCalories=totalCalories!=null&&draft.servings>0?totalCalories/draft.servings:null;
  const perServingProtein=totalProtein!=null&&draft.servings>0?totalProtein/draft.servings:null;
  const perServingCarbs=totalCarbs!=null&&draft.servings>0?totalCarbs/draft.servings:null;
  const perServingFat=totalFat!=null&&draft.servings>0?totalFat/draft.servings:null;
  const per100Calories=totalCalories!=null&&draft.yieldGrams>0?totalCalories/draft.yieldGrams*100:null;
  const per100Protein=totalProtein!=null&&draft.yieldGrams>0?totalProtein/draft.yieldGrams*100:null;
  const per100Carbs=totalCarbs!=null&&draft.yieldGrams>0?totalCarbs/draft.yieldGrams*100:null;
  const per100Fat=totalFat!=null&&draft.yieldGrams>0?totalFat/draft.yieldGrams*100:null;

  if(selected)return <RecipeIngredientStep key={`${selected.source}|${selected.name}`} food={selected} entries={store.state!.entries} energyUnit={energyUnit}
    onAdd={grams=>onAddIngredient(toIngredientFood(selected),grams)} onCancel={onCancelIngredient}/>;

  return <div className="dialog-step recipe-editor">
    <ModalBack onClick={onClose}/>
    <Form onSubmit={()=>void save()}>
      <Field id="recipe-name" name="name" autoComplete="off" label="Recipe name" missing="Enter a recipe name." required maxLength={160} value={draft.name} onChange={event=>onDraftChange({...draft,name:event.target.value})}/>
      <FieldFrame label="Ingredients" className="recipe-ingredients" validate={()=>!draft.items.length?'Add at least one ingredient.':JSON.stringify(draft.items).length>12000?'This recipe has too many ingredients. Remove an ingredient before saving.':undefined}>
        <div className="recipe-ingredients-heading">
          <p data-validation-focus tabIndex={-1}>Ingredients · {draft.items.length}</p>
          <Button type="button" variant="secondary" onClick={onBeginIngredient}>Add ingredient</Button>
        </div>
        {!draft.items.length&&<p className="recipe-ingredients-empty"><CookingPot size={22} aria-hidden="true"/>Add ingredients by weight.</p>}
        <ul className="recipe-list">
          {draft.items.map((item,index)=>{
            const itemCalories=item.food.calories!=null?Math.round(item.food.calories*item.grams/100):0;
            return <li key={`${item.food.name}-${index}`} className="recipe-ingredient-row">
              <div className="recipe-ingredient-info">
                <strong>{item.food.name}</strong>
                <div className="food-line-details">
                  <span>{displayEnergy(itemCalories,energyUnit)} {energyLabel(energyUnit)}</span>
                  <FoodMacroSummary protein={portionOf(item,'protein')} carbs={portionOf(item,'carbs')} fat={portionOf(item,'fat')}/>
                </div>
              </div>
              <div className="recipe-ingredient-actions">
                <Field
                  label={`${measureOf(item.food)==='ml'?'Millilitres':'Grams'} for ${item.food.name}`}
                  missing="Enter an amount."
                  type="number"
                  min="0.1"
                  max="100000"
                  required
                  step="any"
                  value={item.grams}
                  onChange={event=>onDraftChange({...draft,items:draft.items.map((value,itemIndex)=>itemIndex===index?{...value,grams:Number(event.target.value)}:value)})}
                />
                <span className="recipe-ingredient-unit" aria-hidden="true">{measureOf(item.food)}</span>
                <Button type="button" variant="tertiary" size="icon" aria-label={`Remove ingredient ${index+1}`} onClick={()=>onDraftChange({...draft,items:draft.items.filter((_,itemIndex)=>itemIndex!==index)})}><Trash2 size={17} aria-hidden="true"/></Button>
              </div>
            </li>;
          })}
        </ul>
      </FieldFrame>

      {draft.items.length>0&&<div className="recipe-nutrition-card">
        <div className="section-heading">
          <div><h3>Recipe nutrition preview</h3><p>Based on {draft.items.length} {draft.items.length===1?'ingredient':'ingredients'} · {draft.yieldGrams} g cooked yield</p></div>
        </div>
        <div className="recipe-nutrition-rows">
          <div className="stat-card"><span className="eyebrow">Total batch</span><h2>{displayEnergy(totalCalories,energyUnit)} <small className="unit">{energyLabel(energyUnit)}</small></h2><FoodMacroSummary protein={totalProtein} carbs={totalCarbs} fat={totalFat}/></div>
          <div className="stat-card"><span className="eyebrow">Per serving</span><h2>{displayEnergy(perServingCalories,energyUnit)} <small className="unit">{energyLabel(energyUnit)}</small></h2><FoodMacroSummary protein={perServingProtein} carbs={perServingCarbs} fat={perServingFat}/></div>
          <div className="stat-card"><span className="eyebrow">Per 100 g cooked</span><h2>{displayEnergy(per100Calories,energyUnit)} <small className="unit">{energyLabel(energyUnit)}</small></h2><FoodMacroSummary protein={per100Protein} carbs={per100Carbs} fat={per100Fat}/></div>
        </div>
      </div>}

      <div className="recipe-yield"><Field id="recipe-servings" name="servings" validate={validateServing} required missing="Enter how many servings it makes." label="Servings in cooked yield" type="number" min="0.1" max="10000" step="any" value={draft.servings} onChange={event=>onDraftChange({...draft,servings:Number(event.target.value)})}/>
      <Field id="recipe-cooked-yield" name="yieldGrams" validate={()=>{for(const key of ['calories','protein','fat','carbs','fiber'] as const){if(draft.items.some(item=>item.food[key]==null))continue;const value=draft.items.reduce((sum,item)=>sum+item.food[key]!*item.grams/100,0)/draft.yieldGrams*100;if(!Number.isFinite(value)||value>(key==='calories'?20000:3000))return 'Increase the yield or reduce ingredients to keep per-100 g nutrients within the supported range.';}return undefined;}} required missing="Enter the cooked weight in grams." label="Cooked yield (grams)" type="number" min="1" max="100000" value={draft.yieldGrams} onChange={event=>onDraftChange({...draft,yieldGrams:Number(event.target.value)})}/></div>
      <FormError title="Recipe not saved" message={error}/>
      <div className="modal-actions"><Button variant="primary" disabled={busyPending} type="submit">{busy?'Saving…':'Save recipe'}</Button></div>
    </Form>
  </div>;
}
