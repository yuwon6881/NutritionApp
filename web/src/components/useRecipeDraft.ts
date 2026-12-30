import {useRef,useState} from 'react';
import type {FoodSearchResult} from '../types';
import {emptyRecipeDraft,type RecipeDraft} from './RecipeEditor';

const snapshot=(draft:RecipeDraft,selected?:FoodSearchResult)=>JSON.stringify({draft,selected});

/** The recipe being built inside the food dialog, with dirty tracking against its starting point. */
export function useRecipeDraft(){
  const [draft,setDraft]=useState<RecipeDraft>(()=>emptyRecipeDraft());
  const [selected,setSelected]=useState<FoodSearchResult>();
  const initial=useRef(snapshot(emptyRecipeDraft()));

  /** Starts over with an empty recipe that counts as unchanged. */
  const reset=()=>{
    setDraft(emptyRecipeDraft());
    setSelected(undefined);
    initial.current=snapshot(emptyRecipeDraft());
  };
  const clearIngredient=()=>setSelected(undefined);
  const pickIngredient=(food:FoodSearchResult)=>setSelected(food);
  const addIngredient=(food:RecipeDraft['items'][number]['food'],grams:number)=>{
    setDraft(current=>({...current,items:[...current.items,{food,grams}]}));
    clearIngredient();
  };

  return {
    draft,setDraft,selected,
    dirty:snapshot(draft,selected)!==initial.current,
    reset,clearIngredient,pickIngredient,addIngredient,
  };
}
