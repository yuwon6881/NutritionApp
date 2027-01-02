import {useMemo,type RefObject} from 'react';
import {Plus} from 'lucide-react';
import type {EnergyUnit,Entry,Food,FoodSearchResult} from '../types';
import {savedFoodKind} from '../lib/savedFoodSearch';
import {NO_MATCH_HINT} from '../lib/searchWords';
import type {UsualLine} from '../lib/recentFoods';
import {Button} from './ui/Button';
import {EmptyState} from './ui/EmptyState';
import {FoodSearchField} from './FoodSearchField';
import {SegmentedControl} from './ui/SegmentedControl';
import {SelectField} from './ui/Select';
import {useWindowTier} from './ui/useWindowTier';
import {useGrowingList,type ListReach} from './ui/useGrowingList';
import {useStableCallback} from './ui/useStableCallback';
import {RecentFoodCard} from './RecentFoodCard';
import {SavedFoodRow} from './SavedFoodRow';
import {TYPEAHEAD_MIN_LENGTH} from './useSearchAsYouType';

export type SavedFilter='all'|'favourites'|'custom'|'recipes'|'recent';

/** What each list says before it holds anything, and when a search in it finds nothing. */
const EMPTY_LISTS:Record<SavedFilter,{none:string;hint?:string;noMatch:string}>={
  all:{none:'No saved foods yet',noMatch:'No matching saved foods'},
  favourites:{none:'No favourite foods yet',hint:'Star foods to find them quickly here.',noMatch:'No matching favourites'},
  custom:{none:'No custom foods yet',noMatch:'No matching custom foods'},
  recipes:{none:'No recipes yet',noMatch:'No matching recipes'},
  recent:{none:'No recent foods',noMatch:'No matching recent foods'},
};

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
  onSearchAll,
  reach,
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
  /** Asks the food search for the same words. */
  onSearchAll:()=>void;
  /** How far down the list had been drawn, kept by the dialog while a food is reviewed. */
  reach?:RefObject<ListReach|null>;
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
  const choose=useStableCallback(onChoose);
  const toggleFavourite=useStableCallback(onToggleFavourite);
  const edit=useStableCallback(onEdit);
  const add=useStableCallback(onAdd);
  const pickRecent=useStableCallback(onPickRecent);
  const addRecent=useStableCallback(onAddRecent);

  const words=query.trim().toLowerCase();
  const named=(food:{name:string})=>food.name.toLowerCase().includes(words);
  const foods=savedFoods.filter(food=>{
    if(!logging&&kinds.get(food.id)==='recipe')return false;
    if(!named(food))return false;
    if(filter==='favourites')return food.favourite;
    if(filter==='custom')return kinds.get(food.id)==='custom';
    if(filter==='recipes')return kinds.get(food.id)==='recipe';
    return true;
  }).sort((a,b)=>Number(b.favourite)-Number(a.favourite));
  const recentGrid=(entries:Entry[])=><div className="recent-foods-grid">
    {entries.map((entry,index)=><RecentFoodCard key={entry.id} index={index} entry={entry} energyUnit={energyUnit} onSelect={pickRecent} onAdd={addRecent}/>)}
  </div>;
  const foodRow=(food:Food,index:number)=><SavedFoodRow key={food.id} food={food} kind={kinds.get(food.id)} index={index} energyUnit={energyUnit}
    usualLine={usualLine} onChoose={choose} onToggleFavourite={toggleFavourite} onEdit={logging?edit:undefined} onAdd={logging?add:undefined}/>;
  // The overview is split into labelled groups, favourites first, so a starred food is not buried in one long
  // list. A favourite shows only under Favourites; the rest fall under what they are.
  const sectioned=logging&&filter==='all'&&!words;
  const groups:{id:string;title:string;items:Food[]}[]=sectioned?[
    {id:'favourite-foods-heading',title:'Favourites',items:foods.filter(food=>food.favourite)},
    ...([['custom','Custom foods'],['recipe','Recipes'],['provider','Other saved foods']] as const).map(([kind,title])=>({
      id:kind==='provider'?'saved-foods-heading':`${kind}-foods-heading`,title,items:foods.filter(food=>!food.favourite&&kinds.get(food.id)===kind),
    })),
  ]:[];
  // A library of hundreds of foods is drawn as it is scrolled; the groups share one count, in reading order.
  const {rows,end}=useGrowingList(foods.length,`${purpose}|${filter}|${words}`,reach);
  let before=0;
  const shownGroups=groups.map(group=>{
    const items=group.items.slice(0,Math.max(0,rows-before));
    before+=group.items.length;
    return {...group,items};
  });

  const recents=recentEntries.filter(named);
  const empty=EMPTY_LISTS[filter];
  const nothingHere=words
    ?<EmptyState title={empty.noMatch} description={NO_MATCH_HINT}
      action={words.length>=TYPEAHEAD_MIN_LENGTH&&<Button variant="secondary" onClick={onSearchAll}>Search all foods</Button>}/>
    :<EmptyState title={empty.none} description={empty.hint}/>;

  return <>
    <h3 className="sr-only">Your foods</h3>
    <div className="search-line">
      <FoodSearchField id="log-food-search" label="Find your food" placeholder="Search your foods and recipes" value={query} onChange={onQueryChange}/>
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
      ?(recents.length>0?recentGrid(recents):nothingHere)
      :<>
        {sectioned&&recentEntries.length>0&&<section className="recent-foods-section" aria-labelledby="recent-section-heading">
          <div className="recent-foods-heading"><h4 id="recent-section-heading">Recent items</h4>{recentEntries.length>4&&<Button variant="tertiary" size="sm" onClick={()=>onFilterChange('recent')}>See all {recentEntries.length}</Button>}</div>
          {recentGrid(recentEntries.slice(0,4))}
        </section>}
        {foods.length===0
          ?nothingHere
          :sectioned
          ?shownGroups.map(({id,title,items})=>items.length>0&&<section className="recent-foods-section" aria-labelledby={id} key={id}>
            <div className="recent-foods-heading"><h4 id={id}>{title}</h4></div>
            {items.map(foodRow)}
          </section>)
          :foods.slice(0,rows).map(foodRow)}
        {end}
      </>}
  </>;
}
