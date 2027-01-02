import {lazy,Suspense,useEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {Barcode,CloudOff,LoaderCircle} from 'lucide-react';
import type {EnergyUnit} from '../types';
import {ApiError} from '../lib/api';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {EmptyState} from './ui/EmptyState';
import {Field} from './ui/Field';
import {Form} from './ui/Form';
import {BarcodeCamera} from './BarcodeCamera';
import {CapturePrompt} from './CapturePrompt';
import {Modal} from './ui/Modal';
import {typeaheadQuery,useSearchAsYouType,type SearchCache} from './useSearchAsYouType';
import type {ListReach} from './ui/useGrowingList';
import {nativeBarcodeScannerAvailable} from '../lib/barcode/nativeScannerAvailability';
const NativeBarcodeScanner=lazy(()=>import('./NativeBarcodeScanner').then(module=>({default:module.NativeBarcodeScanner})));
import {FoodSearchField} from './FoodSearchField';
import {FoodSearchResults} from './FoodSearchResults';
import type {UsualLine} from '../lib/recentFoods';
import {NO_MATCH_HINT,quotedSearch,SEARCH_MAX_LENGTH} from '../lib/searchWords';

type SearchResult = import('../types').FoodSearchResult;

export interface FoodPickerProps {
  tab:'search'|'barcode';
  query:string;
  setQuery:(q:string)=>void;
  results:SearchResult[];
  setResults:(r:SearchResult[])=>void;
  busy:boolean;
  pending?:boolean;
  /** Why the last search or barcode lookup gave no answer. */
  error:string;
  setError:(err:string)=>void;
  online?:boolean;
  camera:boolean;
  setCamera:(v:boolean|((prev:boolean)=>boolean))=>void;
  onChoose:(food:SearchResult)=>void;
  /** Finds a barcode; the account's own saved mappings answer first, offline too. */
  lookupBarcode:(code:string)=>Promise<SearchResult>;
  /** The search field label can name the selection purpose without duplicating the panel. */
  searchLabel?:string;
  /** Lets the owner expose recovery actions for a barcode miss/outage. */
  onBarcodeError?:(code:string,error:ApiError)=>void;
  isSaved?:(food:SearchResult)=>boolean;
  onToggleSave?:(food:SearchResult)=>void;
  /** The portion a food opens with and its "+" adds. */
  usualLine:(food:SearchResult)=>UsualLine;
  /** Adds a food at its usual portion without a review; offered once its nutrition is known. */
  onAdd?:(food:SearchResult)=>Promise<boolean>;
  run:(fn:()=>Promise<void>)=>Promise<void>;
  open:boolean;
  step:string;
  energyUnit?:EnergyUnit;
  /** Search answers kept by the dialog, so coming back from a review spends no new call. */
  searchCache?:SearchCache;
  /** How far down the results had been drawn, kept by the dialog while a food is reviewed. */
  reach?:RefObject<ListReach|null>;
  /** Foods logged before that the words name, shown after the results while the catalogue cannot answer. */
  loggedBefore?:ReactNode;
  /** Ways to add a food without a search; they keep their place when a search finds nothing. */
  shortcuts?:ReactNode;
  /** Opens a blank food under the searched name, offered when a search finds nothing. */
  onAddByHand?:(name:string)=>void;
}

export function FoodPicker({
  tab,
  query,
  setQuery,
  results,
  setResults,
  busy,
  pending=busy,
  error,
  setError,
  online=true,
  camera,
  setCamera,
  onChoose,
  lookupBarcode,
  searchLabel='Search term',
  onBarcodeError,
  isSaved,
  onToggleSave,
  usualLine,
  onAdd,
  run,
  open,
  step,
  energyUnit='kcal',
  searchCache,
  reach,
  loggedBefore,
  shortcuts,
  onAddByHand,
}:FoodPickerProps){
  const requestId=useRef(0);
  useEffect(()=>{requestId.current++;return()=>{requestId.current++;};},[tab,step,open]);
  const {search,searching:typeaheadSearching,foundNothing,settled}=useSearchAsYouType({
    enabled:tab==='search'&&open&&step==='selection',
    online,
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
  const offline=tab==='search'&&!online&&typeaheadQuery(query)!==null;
  const nothing=!searching&&!error&&results.length===0&&!loggedBefore;
  // A failed search keeps its own message, and the person's own foods can answer where the catalogue has none.
  const noMatch=tab==='search'&&nothing&&(offline?settled:foundNothing)?`No ${offline?'saved foods':'foods'} match ${quotedSearch(query)}`:'';
  const noMatchHint=offline?'You’re offline, so only the foods on this device were searched.':NO_MATCH_HINT;
  // A barcode can take a few seconds to find, so its digits stay in sight and a second scan has to wait.
  const lookingUp=tab==='barcode'&&pending;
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
  const lookup=(value:string)=>{
    const id=++requestId.current;
    void run(async()=>{
      try{
        const answer=tab==='search'?await search(value):await lookupBarcode(value);
        if(id===requestId.current)setResults(Array.isArray(answer)?answer:[answer]);
      }catch(error){
        if(id!==requestId.current)return;
        if(tab==='barcode'){
          const problem=error instanceof ApiError?error:new ApiError('Barcode lookup unavailable. Scan the label or enter this food manually.',503);
          if(([404,408,422,429].includes(problem.status)||problem.status>=500)&&onBarcodeError){onBarcodeError(value,problem);return;}
        }
        throw error;
      }
    });
  };

  const changeQuery=(next:string)=>{
    requestId.current++;
    setQuery(next);
    if(!next.trim()||(tab==='search'&&next.trim().length<3)){
      setResults([]);
    }
    if(!next)setError('');
  };

  return <>
    {/* The method tab already names this panel; the heading remains for screen-reader structure. */}
    <h3 className="food-search-heading sr-only">{tab==='barcode'?'Packaged food':'Food search'}</h3>
    {tab==='barcode'&&<div className="barcode-ask"><CapturePrompt icon={Barcode} title="Scan a barcode or QR code">
      <Button type="button" variant="primary" aria-label={camera?'Stop barcode camera':'Scan barcode with camera'} disabled={lookingUp} onClick={()=>setCamera(value=>!value)}>{camera?'Stop':'Scan barcode'}</Button>
    </CapturePrompt></div>}
    <Form onSubmit={event=>{
      event.preventDefault();
      if(!query.trim())return;
      // On a touch phone the keyboard's Search key is the way to put the keyboard away and see the
      // results; a mouse-and-keyboard user keeps the field focused to refine the query.
      if(window.matchMedia?.('(pointer: coarse)').matches&&document.activeElement instanceof HTMLElement)document.activeElement.blur();
      // Offline there is nobody to ask, and the foods on this device are already listed.
      if(tab==='barcode'||online)lookup(query);
    }}>
      <div className="search-line">
        {tab==='barcode'?<Field
          id="food-search-input"
          name="query"
          key="barcode"
          validate={()=>!query.trim()||/^[0-9]{8,14}$/.test(query)?undefined:'Enter an 8–14 digit barcode.'}
          inputMode="numeric"
          enterKeyHint="search"
          autoComplete="off"
          label="Barcode digits"
          placeholder="8–14 digits"
          value={query}
          onChange={event=>changeQuery(event.target.value)}
          // Digits are looked up only when asked, because a partial code is never a product.
          action={<Button variant="secondary" type="submit" disabled={pending}>{busy?'Searching…':'Search'}</Button>}
        />:<FoodSearchField
          id="food-search-input"
          key="search"
          validate={()=>query.trim()&&(query.trim().length<2||query.trim().length>SEARCH_MAX_LENGTH)?'Enter 2–100 characters.':undefined}
          // Searches as the person types, and on the keyboard's search key.
          enterKeyHint="search"
          maxLength={SEARCH_MAX_LENGTH}
          label={searchLabel}
          placeholder={searchLabel==='Search term'?'Search foods by name or brand':'Search ingredients by name or brand'}
          value={query}
          onChange={changeQuery}
          busy={searching&&<span className="food-search-spinner" role="status" aria-label="Searching">
            <LoaderCircle size={18} aria-hidden="true"/>
          </span>}
        />}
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
        <BarcodeCamera onDetected={detected} onError={cameraFailed}/>
      </div>
    </Modal>}

    {lookingUp&&<p className="barcode-looking-up" role="status"><LoaderCircle size={18} aria-hidden="true"/>Looking up {query}…</p>}
    {error&&<CardFeedback title={tab==='barcode'?'Barcode lookup failed':'Food lookup failed'} message={error}/>}
    {offline&&(results.length>0||loggedBefore)&&<p className="food-search-offline" role="status"><CloudOff size={16} aria-hidden="true"/>You’re offline. These are the foods on this device.</p>}
    <p role="status" aria-live="polite" className="sr-only">
      {!searching&&results.length>0?`${results.length} ${results.length===1?'result':'results'} found.`:noMatch&&`${noMatch}. ${noMatchHint}`}
    </p>
    {results.length>0&&<FoodSearchResults results={results} listKey={`${tab}|${query.trim().toLowerCase()}`} reach={reach} energyUnit={energyUnit} usualLine={usualLine} isSaved={isSaved} onChoose={onChoose} onToggleSave={onToggleSave} onAdd={onAdd}/>}
    {loggedBefore}
    {shortcuts}
    {noMatch&&<EmptyState announce={false} className="food-no-match" title={noMatch} description={noMatchHint}
      action={onAddByHand&&<Button variant="secondary" onClick={()=>onAddByHand(query.trim())}>Add it yourself</Button>}/>}
  </>;
}
