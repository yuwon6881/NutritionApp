import {lazy,Suspense,useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import {Camera, History, LoaderCircle, ScanBarcode, Search, Star} from 'lucide-react';
import type {EnergyUnit} from '../types';
import {api,ApiError} from '../lib/api';
import {number} from '../lib/format';
import {Button} from './ui/Button';
import {Field} from './ui/Field';
import {Form} from './ui/Form';
import {BarcodeCamera} from './BarcodeCamera';
import {Modal} from './ui/Modal';
import {displayEnergy,energyLabel} from '../lib/units';
import {isFatSecretSource,shortSource} from '../lib/foodSources';
import {useSearchAsYouType,type SearchCache} from './useSearchAsYouType';
import {nativeBarcodeScannerAvailable} from '../lib/barcode/nativeScannerAvailability';
const NativeBarcodeScanner=lazy(()=>import('./NativeBarcodeScanner').then(module=>({default:module.NativeBarcodeScanner})));
import {FoodMacroSummary} from './FoodMacroSummary';
import {AddFoodButton} from './AddFoodButton';
import {lineFromPer100} from '../lib/foodBasket';
import {measureOf} from '../lib/portions';

type SearchResult = import('../types').FoodSearchResult;

export function nutritionSummary(result:SearchResult,energyUnit:EnergyUnit='kcal'){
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

export interface FoodPickerProps {
  tab:'search'|'barcode';
  query:string;
  setQuery:(q:string)=>void;
  results:SearchResult[];
  setResults:(r:SearchResult[])=>void;
  busy:boolean;
  pending?:boolean;
  error:string;
  setError:(err:string)=>void;
  camera:boolean;
  setCamera:(v:boolean|((prev:boolean)=>boolean))=>void;
  onChoose:(food:SearchResult)=>void;
  /** Optional account-aware lookup used for offline saved barcode mappings. */
  lookup?:(tab:'search'|'barcode',value:string)=>Promise<SearchResult|SearchResult[]>;
  /** The search field label can name the selection purpose without duplicating the panel. */
  searchLabel?:string;
  /** Lets the owner expose recovery actions for a barcode miss/outage. */
  onBarcodeError?:(code:string,error:ApiError)=>void;
  onSaveFood?:(food:SearchResult)=>void;
  isSaved?:(food:SearchResult)=>boolean;
  onToggleSave?:(food:SearchResult)=>void;
  /** Adds a food at its usual portion without a review; offered once its nutrition is known. */
  onAdd?:(food:SearchResult)=>Promise<boolean>;
  run:(fn:()=>Promise<void>)=>Promise<void>;
  open:boolean;
  step:string;
  energyUnit?:EnergyUnit;
  /** Search answers kept by the dialog, so coming back from a review spends no new call. */
  searchCache?:SearchCache;
}

export function FoodPicker({
  tab,
  query,
  setQuery,
  results,
  setResults,
  busy,
  pending=busy,
  error: _error,
  setError,
  camera,
  setCamera,
  onChoose,
  lookup:customLookup,
  searchLabel='Search term',
  onBarcodeError,
  onSaveFood: _onSaveFood,
  isSaved,
  onToggleSave,
  onAdd,
  run,
  open,
  step,
  energyUnit='kcal',
  searchCache,
}:FoodPickerProps){
  const requestId=useRef(0);
  const rowId=useId();
  useEffect(()=>{requestId.current++;return()=>{requestId.current++;};},[tab,step,open]);
  const {search,searching:typeaheadSearching}=useSearchAsYouType({
    enabled:tab==='search'&&open&&step==='selection',
    query,
    onResults:found=>{setError('');setResults(found);},
    onError:setError,
    cache:searchCache,
  });
  // The Android app scans with ML Kit behind its own viewfinder; the in-page camera remains the fallback.
  const [scanner,setScanner]=useState<'checking'|'native'|'in-page'>('checking');
  useEffect(()=>{
    let active=true;
    void nativeBarcodeScannerAvailable().then(available=>{if(active)setScanner(available?'native':'in-page');});
    return()=>{active=false;};
  },[]);
  // Typing and the keyboard's search key both search, so either one shows the same indicator.
  const searching=tab==='search'&&(typeaheadSearching||busy);
  const scanning=tab==='barcode'&&camera&&open&&step==='selection';
  const detected=(code:string)=>{
    setCamera(false);
    setQuery(code);
    lookup(code);
  };
  const cameraFailed=(message:string)=>{
    setError(message);
    setCamera(false);
  };
  const resolve=async(value:string)=>{
    if(tab==='search')return search(value);
    if(customLookup)return customLookup(tab,value);
    return tab==='barcode'
      ?await api<SearchResult>('/foods/barcode/'+encodeURIComponent(value))
      :await api<SearchResult[]>('/foods/search?q='+encodeURIComponent(value));
  };
  const lookup=(value:string)=>{
    const id=++requestId.current;
    void run(async()=>{try{const valueResult=await resolve(value);const found=Array.isArray(valueResult)?valueResult:[valueResult];if(id===requestId.current)setResults(found);}catch(error){
      if(id===requestId.current&&tab==='barcode'){
        const problem=error instanceof ApiError?error:new ApiError('Barcode lookup unavailable. Scan the label or enter this food manually.',503);
        if(([404,408,422,429].includes(problem.status)||problem.status>=500)&&onBarcodeError){onBarcodeError(value,problem);return;}
      }
      if(id===requestId.current)throw error;
    }});
  };

  return <>
    {/* The method tab already names this panel; the heading remains for screen-reader structure. */}
    <h3 className="food-search-heading sr-only">{tab==='barcode'?'Packaged food':'Food search'}</h3>
    {tab==='barcode'&&<div className="barcode-scan-hero">
      <span className="barcode-scan-hero-icon" aria-hidden="true"><ScanBarcode size={28}/></span>
      <div className="barcode-scan-hero-text">
        <strong>Scan a barcode or QR code</strong>
        <small>Or type the digits below.</small>
      </div>
      <Button type="button" variant="primary" className="barcode-scan-hero-action" aria-label={camera?'Stop barcode camera':'Scan barcode with camera'} onClick={()=>setCamera(value=>!value)}>
        <Camera size={18} aria-hidden="true"/>{camera?'Stop':'Scan barcode'}
      </Button>
    </div>}
    <Form onSubmit={event=>{
      event.preventDefault();
      if(!query.trim())return;
      // On a touch phone the keyboard's Search key is the way to put the keyboard away and see the
      // results; a mouse-and-keyboard user keeps the field focused to refine the query.
      if(window.matchMedia?.('(pointer: coarse)').matches&&document.activeElement instanceof HTMLElement)document.activeElement.blur();
      const id=++requestId.current;
      void run(async()=>{
        try{
          const valueResult=await resolve(query);
          const found=Array.isArray(valueResult)?valueResult:[valueResult];
          if(id===requestId.current)setResults(found);
        }catch(error){
          if(id===requestId.current&&tab==='barcode'){
            const problem=error instanceof ApiError?error:new ApiError('Barcode lookup unavailable. Scan the label or enter this food manually.',503);
            if(([404,408,422,429].includes(problem.status)||problem.status>=500)&&onBarcodeError){onBarcodeError(query,problem);return;}
          }
          if(id===requestId.current)throw error;
        }
      });
    }}>
      <div className="search-line">
        <Field
          id="food-search-input"
          name="query"
          key={tab}
          validate={()=>!query.trim()?undefined:tab==='barcode'&&!/^[0-9]{8,14}$/.test(query)?'Enter an 8–14 digit barcode.':tab==='search'&&(query.trim().length<2||query.trim().length>100)?'Enter 2–100 characters.':undefined}
          inputMode={tab==='barcode'?'numeric':undefined}
          enterKeyHint="search"
          autoComplete="off"
          // Brand and dish names are not dictionary words; autocorrect would rewrite the query.
          autoCorrect="off"
          spellCheck={false}
          label={tab==='barcode'?'Barcode digits':searchLabel}
          // Text search reads like a search bar: a glass and a prompt in the field, the label kept for assistive technology.
          className={tab==='barcode'?undefined:'field-search'}
          leading={tab==='barcode'?undefined:<Search size={18}/>}
          placeholder={tab==='barcode'?undefined:searchLabel==='Search term'?'Search foods by name or brand':'Search ingredients by name or brand'}
          hint={tab==='barcode'?'Enter 8–14 digits or scan with the camera.':undefined}
          value={query}
          onChange={event=>{
            requestId.current++;
            const next=event.target.value;
            setQuery(next);
            if(!next.trim()||(tab==='search'&&next.trim().length<3)){
              setResults([]);
            }
          }}
          insideAction={searching?(
            <span className="food-search-spinner" role="status" aria-label="Searching">
              <LoaderCircle size={18} aria-hidden="true"/>
            </span>
          ):tab==='barcode'?(
            <Button
              type="button"
              variant="tertiary"
              size="icon"
              className={`barcode-camera-btn ${camera?'active':''}`}
              aria-label={camera?'Stop barcode camera':'Scan barcode with camera'}
              title={camera?'Stop barcode camera':'Scan barcode with camera'}
              onClick={()=>setCamera(value=>!value)}
            >
              <Camera size={18} aria-hidden="true"/>
            </Button>
          ):null}
          // Text search runs as the person types (and on the keyboard's search key); barcode
          // digits are looked up only when asked, because a partial code is never a product.
          action={tab==='barcode'?<Button variant="primary" type="submit" disabled={pending}>{busy?'Searching…':'Search'}</Button>:undefined}
        />
      </div>
    </Form>

    {scanning&&scanner==='native'&&<Suspense fallback={<p role="status">Starting camera…</p>}><NativeBarcodeScanner
      onDetected={detected}
      onClose={()=>setCamera(false)}
      onUnavailable={()=>setScanner('in-page')}
      onError={cameraFailed}
    /></Suspense>}
    {scanning&&scanner==='in-page'&&<Modal open={camera} onClose={()=>setCamera(false)} width="sm" title="Scan barcode" closeLabel="Stop barcode camera">
      <div className="barcode-scanner-modal">
        <p className="source">Align the barcode or product QR code in the frame.</p>
        <BarcodeCamera onDetected={detected} onError={cameraFailed}/>
      </div>
    </Modal>}

    <p role="status" aria-live="polite" className="sr-only">
      {!searching&&results.length>0?`${results.length} ${results.length===1?'result':'results'} found.`:''}
    </p>
    {results.length>0&&<div className="food-search-results">
      {results.map((result,index)=>{
        const starred=isSaved?isSaved(result):false;
        const nutrition=result.basis==='per100g'?lineFromPer100(result):null;
        const id=`${rowId}-${index}`;
        return <div
          className="food-row interactive"
          style={{'--i':Math.min(index,8)} as CSSProperties}
          key={`${result.source}|${result.name}|${index}`}
        >
          {/* Covers the row so the whole card chooses the food; the star stays a separate control above it. */}
          <Button presentation="plain" className="food-row-choose" data-food-key={`${result.source}|${result.name}|${result.code??''}`} aria-labelledby={`${id}-name`} aria-describedby={`${id}-summary`} onClick={()=>onChoose(result)}/>
          <div className="food-description">
            <strong id={`${id}-name`}>
              {result.name}
              {result.saved&&<span className="food-badge recipe-badge food-row-saved">{result.saved==='recipe'?'Recipe':'Custom'}</span>}
              {result.logged&&<span className="food-row-logged" title="Logged before"><History size={14} aria-hidden="true"/><span className="sr-only">, logged before</span></span>}
            </strong>
            <small id={`${id}-summary`}>
              {nutritionSummary(result,energyUnit)}
              {!result.saved&&!isFatSecretSource(result.source)?` · ${shortSource(result.source)}`:''}
            </small>
            {nutrition&&<FoodMacroSummary protein={nutrition.protein} carbs={nutrition.carbs} fat={nutrition.fat}/>}
          </div>
          <Button
            variant="tertiary"
            className={`food-row-star ${starred?'starred':''}`}
            aria-pressed={starred}
            aria-label={starred?`Remove ${result.name} from saved foods`:`Save ${result.name} to your foods`}
            onClick={()=>onToggleSave?.(result)}
          >
            <Star size={18} fill={starred?'currentColor':'none'} aria-hidden="true"/>
          </Button>
          {onAdd&&(result.basis==='per100g'?<AddFoodButton name={result.name} onAdd={()=>onAdd(result)}/>:<span className="food-add-space" aria-hidden="true"/>)}
        </div>;
      })}
    </div>}
  </>;
}
