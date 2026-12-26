import {useMemo,type CSSProperties} from 'react';
import {BookOpen,Clock,PencilLine,Plus,Search,Star,Utensils,UtensilsCrossed} from 'lucide-react';
import type {EnergyUnit,Entry,Food,FoodSearchResult} from '../types';
import {savedFoodKind} from '../lib/savedFoodSearch';
import {foodToSearchResult} from '../lib/logFood';
import type {UsualLine} from '../lib/recentFoods';
import {displayEnergy,energyLabel} from '../lib/units';
import {measureOf} from '../lib/portions';
import {Button} from './ui/Button';
import {EmptyState} from './ui/EmptyState';
import {Field} from './ui/Field';
import {SegmentedControl} from './ui/SegmentedControl';
import {SelectField} from './ui/Select';
import {useWindowTier} from './ui/useWindowTier';
import {FoodMacroSummary} from './FoodMacroSummary';
import {RecentFoodCard} from './RecentFoodCard';
import {AddFoodButton} from './AddFoodButton';
import {LastPortionSummary} from './FoodSearchResults';

export type SavedFilter='all'|'favourites'|'custom'|'recipes'|'recent';

/** The "Your foods" tab: favourites, custom foods, recipes, other saved foods, and recent diary items. */
export function LogFoodSavedFoods({
  purpose,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  savedFoods,
  recentEntries,
  energyUnit,
  onPickRecent,
  onAddRecent,
  onChoose,
  usualLine,
  onAdd,
  onToggleFavourite,
  onEdit,
  onCustomFood,
  onNewRecipe,
}:{
  purpose:'log'|'recipe';
  query:string;
  onQueryChange:(value:string)=>void;
  filter:SavedFilter;
  onFilterChange:(value:SavedFilter)=>void;
  savedFoods:Food[];
  recentEntries:Entry[];
  energyUnit:EnergyUnit;
  onPickRecent:(entry:Entry)=>void;
  onAddRecent:(entry:Entry)=>Promise<boolean>;
  onChoose:(food:Food)=>void;
  /** The portion a food opens with and its "+" adds. */
  usualLine:(food:FoodSearchResult)=>UsualLine;
  /** Adds a saved food to the batch at its usual portion, without a review. */
  onAdd:(food:Food)=>Promise<boolean>;
  onToggleFavourite:(food:Food)=>void;
  onEdit:(food:Food)=>void;
  onCustomFood:()=>void;
  onNewRecipe:()=>void;
}){
  const logging=purpose==='log';
  const filters:{value:SavedFilter;label:string}[]=[
    {value:'all',label:'All'},
    {value:'favourites',label:'Favourites'},
    {value:'custom',label:'Custom'},
    ...(logging?[{value:'recipes' as const,label:'Recipes'},{value:'recent' as const,label:'Recent'}]:[]),
  ];
  // Five filters crowd a phone, so there they open as a menu beside the two ways to add.
  const menu=useWindowTier()==='compact'&&logging;

  // The kind parses each food's ingredients; do it once per library rather than per use per render.
  const kinds=useMemo(()=>new Map(savedFoods.map(food=>[food.id,savedFoodKind(food)])),[savedFoods]);
  const usual=useMemo(()=>new Map(savedFoods.map(food=>[food.id,usualLine(foodToSearchResult(food))])),[savedFoods,usualLine]);
  const recipes={has:(id:string)=>kinds.get(id)==='recipe'};

  const foods=savedFoods.filter(food=>{
    if(!logging&&recipes.has(food.id))return false;
    const matchesQuery=!query.trim()||food.name.toLowerCase().includes(query.toLowerCase().trim());
    if(!matchesQuery)return false;
    if(filter==='favourites')return food.favourite;
    if(filter==='custom')return kinds.get(food.id)==='custom';
    if(filter==='recipes')return recipes.has(food.id);
    return true;
  }).sort((a,b)=>Number(b.favourite)-Number(a.favourite));
  const recentGrid=(entries:Entry[])=><div className="recent-foods-grid">
    {entries.map((entry,index)=><RecentFoodCard key={entry.id} index={index} entry={entry} energyUnit={energyUnit} onSelect={onPickRecent} onAdd={onAddRecent}/>)}
  </div>;
  const foodRow=(food:Food,index:number)=><div
    className="food-row interactive"
    style={{'--i':Math.min(index,8)} as CSSProperties}
    key={food.id}
  >
    {/* Covers the row so the whole card chooses the food; Favourite and Edit stay separate controls above it. */}
    <Button presentation="plain" className="food-row-choose" aria-labelledby={`saved-${food.id}-name`} aria-describedby={`saved-${food.id}-summary`} onClick={()=>onChoose(food)}/>
    <div className="food-description">
      <div className="saved-food-title-row" id={`saved-${food.id}-name`}>
        <strong>{food.name}</strong>
        {recipes.has(food.id)&&<span className="food-badge recipe-badge">Recipe</span>}
        {kinds.get(food.id)==='custom'&&<span className="food-badge recipe-badge">Custom</span>}
      </div>
      {usual.get(food.id)?.logged?<LastPortionSummary id={`saved-${food.id}-summary`} line={usual.get(food.id)!.line} energyUnit={energyUnit}/>:<div className="saved-food-meta" id={`saved-${food.id}-summary`}>
        <span className="saved-food-energy">{displayEnergy(food.calories,energyUnit)} {energyLabel(energyUnit)} / 100 {measureOf(food)}</span>
        {(food.protein!=null||food.carbs!=null||food.fat!=null)&&(
          <FoodMacroSummary protein={food.protein} carbs={food.carbs} fat={food.fat} className="food-macro-summary-inline"/>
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
      {logging&&<Button
        variant="tertiary"
        size="icon"
        aria-label={`Edit ${food.name}`}
        onClick={()=>onEdit(food)}
      >
        <PencilLine size={18} aria-hidden="true"/>
      </Button>}
      {logging&&<AddFoodButton name={food.name} onAdd={()=>onAdd(food)}/>}
    </div>
  </div>;
  // The overview is split into labelled groups, favourites first, so a starred food is not buried in one long
  // list. A favourite shows only under Favourites; the rest fall under what they are.
  const sectioned=logging&&filter==='all'&&!query.trim();
  const favourites=sectioned?foods.filter(food=>food.favourite):[];
  const rest=sectioned?foods.filter(food=>!food.favourite):[];
  const customFoods=rest.filter(food=>kinds.get(food.id)==='custom');
  const recipeFoods=rest.filter(food=>kinds.get(food.id)==='recipe');
  const others=rest.filter(food=>kinds.get(food.id)==='provider');
  const group=(id:string,title:string,count:number|null,items:Food[])=>items.length>0&&<section className="recent-foods-section" aria-labelledby={id} key={id}>
    <div className="recent-foods-heading"><h4 id={id}>{title}{count!=null&&` (${count})`}</h4></div>
    {items.map(foodRow)}
  </section>;

  return <>
    <h3 className="sr-only">Your foods</h3>
    <div className="search-line">
      <Field id="log-food-search" name="query" className="field-search" leading={<Search size={18}/>} autoComplete="off" autoCorrect="off" spellCheck={false} label="Find your food" placeholder="Search your foods and recipes" value={query} onChange={event=>onQueryChange(event.target.value)}/>
    </div>
    {logging&&<div className="dialog-toolbar food-entry-shortcuts">
      {menu&&<SelectField className={`select-compact saved-filter-menu${filter==='all'?'':' is-filtered'}`} label="Foods to show" value={filter}
        options={filters.map(option=>option.value==='all'?{...option,label:'All foods'}:option)} onChange={value=>onFilterChange(value as SavedFilter)}/>}
      <Button variant="tertiary" size="sm" aria-label="Custom food" onClick={onCustomFood}><Plus size={16} aria-hidden="true"/><span className="tab-label-full">Custom food</span><span className="tab-label-short">Food</span></Button>
      <Button variant="tertiary" size="sm" aria-label="New recipe" onClick={onNewRecipe}><Plus size={16} aria-hidden="true"/><span className="tab-label-full">New recipe</span><span className="tab-label-short">Recipe</span></Button>
    </div>}
    {!menu&&<SegmentedControl<SavedFilter>
      layout="scroll"
      className="saved-filter-segments"
      label="Filter your foods"
      value={filter}
      options={filters}
      onChange={onFilterChange}
    />}
    {logging&&filter==='recent'
      ?(recentEntries.length>0?recentGrid(recentEntries):<EmptyState icon={Clock} title="No recent foods"/>)
      :<>
        {logging&&filter==='all'&&!query.trim()&&recentEntries.length>0&&<section className="recent-foods-section" aria-labelledby="recent-section-heading">
          <div className="recent-foods-heading"><h4 id="recent-section-heading">Recent items</h4>{recentEntries.length>4&&<Button variant="tertiary" size="sm" onClick={()=>onFilterChange('recent')}>See all {recentEntries.length}</Button>}</div>
          {recentGrid(recentEntries.slice(0,4))}
        </section>}
        {foods.length===0
          ?(query.trim()
            ?<EmptyState icon={Search} title="No matching saved foods" description="Try a different search."/>
            :filter==='favourites'
            ?<EmptyState icon={Star} title="No favourite foods yet" description="Star foods to find them quickly here."/>
            :filter==='custom'
            ?<EmptyState icon={UtensilsCrossed} title="No custom foods yet"/>
            :filter==='recipes'
            ?<EmptyState icon={BookOpen} title="No recipes yet"/>
            :<EmptyState icon={Utensils} title="No saved foods yet"/>)
          :sectioned
          ?<>
            {group('favourite-foods-heading','Favourites',null,favourites)}
            {group('custom-foods-heading','Custom foods',null,customFoods)}
            {group('recipe-foods-heading','Recipes',null,recipeFoods)}
            {group('saved-foods-heading','Other saved foods',null,others)}
          </>
          :foods.map(foodRow)}
      </>}
  </>;
}
