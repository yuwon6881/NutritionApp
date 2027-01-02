import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Camera,Search,ScanBarcode,Star,ListChecks} from 'lucide-react';
import type {LogFoodProps} from './LogFoodProps';
import type {Entry,Food} from '../types';
import {prepareImage} from '../lib/image';
import {lookUpBarcode} from '../lib/barcodeLookup';
import {barcodeFoodPer100,foodToSearchResult,labelFoodDraft,labelManualEntryDraft,savedBarcodeResult} from '../lib/logFood';
import {aiFoodLineKey,lineFromPer100,lineKey,type BasketLine} from '../lib/foodBasket';
import {parsePortions} from '../lib/portions';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {useHeldView,useScanHandover} from './useHeldView';
import {LogFoodReady} from './LogFoodReady';
import {FoodEditor,type FoodDraft} from './FoodEditor';
import {RecipeEditor} from './RecipeEditor';
import {useRecipeDraft} from './useRecipeDraft';
import {QuickAdd} from './QuickAdd';
import {FoodPicker} from './FoodPicker';
import {FoodEntryShortcuts} from './FoodEntryShortcuts';
import {FoodBasket} from './FoodBasket';
import {mealTime,scanMealTime} from '../lib/foodDiary';
import {openBatchLabel} from '../lib/foodScanSummary';
import {useHistoryWindow} from '../useHistoryWindow';
import {useFoodBasket} from '../useFoodBasket';
import {useBackLayer} from '../lib/useBackLayer';
import {Modal} from './ui/Modal';
import {ModalBack} from './ui/modalParts';
import {AiResultBanner,type AiArrival} from './AiResultBanner';
import {SegmentedControl} from './ui/SegmentedControl';
import {MotionPanel} from './ui/Motion';
import {useOpeningFrame} from './ui/useOpeningFrame';
import {useFoodStepFocus} from './useFoodStepFocus';
import {useAddToBatch} from './useAddToBatch';
import {useAsyncAction} from './ui/useAsyncAction';
import {showUndo} from './ui/UndoToast';
import {ToastCard} from './ui/ToastCard';
import {UNDO_WINDOW_MS} from '../lib/heldMutations';
import {useNotice} from './ui/useNotice';
import {useOnlineStatus} from './ui/useOnlineStatus';
import type {ListReach} from './ui/useGrowingList';
import {useFoodSuggestions} from './useFoodSuggestions';
import {unitsFor} from '../lib/units';
import {LogFoodSavedFoods,type SavedFilter} from './LogFoodSavedFoods';
import {LogFoodAiForm} from './LogFoodAiForm';
import {LoggedFoods,LogFoodRecents} from './LogFoodRecents';
import {entryForEditing,lineForSearchResult,lineFromEntry} from '../lib/recentFoods';
import {longDate,shortDate,today} from '../lib/format';
import {hapticTick} from '../lib/haptics';
import {useFoodScanAnalysis} from './useFoodScanAnalysis';
import {dismissFoodScan} from '../lib/foodScanQueue';
import './logfood.css';
import './food-list.css';
import {findSavedFood} from '../lib/savedFoods';
import {SEARCH_MAX_LENGTH} from '../lib/searchWords';
import {useFoodScanDraft,type PendingBarcode} from './useFoodScanDraft';
import {useFoodDetail} from './useFoodDetail';
import {FoodDetailReview} from './FoodDetailReview';
import {applyConfirmedFood} from '../lib/foodConfirmation';

type SearchResult=import('../types').FoodSearchResult;
type FoodStep='selection'|'detail'|'quick'|'editor'|'recipe'|'batch';

export function LogFood({
  open,
  store,
  date,
  editing,
  onClose,
  onSaved,
  onReady,
  initialAi=false,
  initialTab,
  initialStep,
  initialTime,
  initialQuery,
  initialQuickAdd,
  initialAiDescription,
  restoreFocus,
}:LogFoodProps){
  const defaultTab=initialTab??(initialAi?'ai':'search');
  useOpeningFrame(open,onReady);
  const history=useHistoryWindow(store,date,open);
  useEffect(()=>{if(open)void store.loadSavedFoods();},[open,store.loadSavedFoods]);
  const basket=useFoodBasket(open,store.state!.id,date);
  const openingStep:FoodStep=editing?'editor':initialStep==='scan'?'selection':initialStep??'selection';
  const [step,setStep]=useState<FoodStep>(openingStep);
  const [selectionPurpose,setSelectionPurpose]=useState<'log'|'recipe'>('log');
  const recipe=useRecipeDraft();
  const [pendingBarcode,setPendingBarcode]=useState<PendingBarcode>();
  const [autoLabelCamera,setAutoLabelCamera]=useState(false);
  const [stepDirty,setStepDirty]=useState(false);
  const [batchEditing,setBatchEditing]=useState<string>();
  const [tab,setTab]=useState(defaultTab);
  const [query,setQuery]=useState('');
  const [savedFilter,setSavedFilter]=useState<SavedFilter>('all');
  const [results,setResults]=useState<SearchResult[]>([]);
  const openedEntry=()=>editing&&entryForEditing(editing,store.state!.entries);
  const [draft,setDraft]=useState<Partial<Entry&Food>|undefined>(openedEntry);
  const [saveFood,setSaveFood]=useState<Food|true|false>(false);
  const [labelNote,setLabelNote]=useState('');
  const [arrival,setArrival]=useState<AiArrival|null>(null);
  // A search, scan or lookup that failed says so in its own panel; a '+' or a star that failed says so over the list.
  const [error,setError]=useState('');
  const [actionError,setActionError]=useNotice(UNDO_WINDOW_MS);
  const standaloneLabelScan=useRef<string|null>(null);
  const {busy,run:runAction,pending:busyPending,reset:resetAction}=useAsyncAction();
  const [camera,setCamera]=useState(false);
  const selectionRef=useRef<HTMLDivElement>(null);
  const selectionFocus=useRef<HTMLElement|null>(null);
  const pendingSearchFood=useRef<SearchResult|null>(null);
  // Leaving a review returns to the same query, answers, and scroll position.
  const searchCache=useRef(new Map<string,SearchResult[]>());
  const selectionScroll=useRef<number|null>(null);
  const reach=useRef<ListReach|null>(null);
  const online=useOnlineStatus();
  const energyUnit=unitsFor(store.state!.settings).energy;

  const wasOpen=useRef(false);

  useEffect(()=>{
    if(open&&!wasOpen.current){
      standaloneLabelScan.current=null;
      setStep(openingStep);
      setSelectionPurpose('log');
      recipe.reset();
      setPendingBarcode(undefined);
      setStepDirty(false);
      setBatchEditing(undefined);
      setTab(defaultTab);
      setQuery((initialQuery??'').slice(0,SEARCH_MAX_LENGTH));
      setSavedFilter('all');
      setResults([]);
      setDraft(openedEntry());
      setSaveFood(false);
      setLabelNote('');
      setArrival(null);
      setError('');
      setCamera(false);
      searchCache.current.clear();
    }
    wasOpen.current=open;
  },[open,editing?.id,date,defaultTab,basket,initialStep]);

  const accountId=store.state!.id;
  const appliedAiSeed=useRef(false);
  const scan=useFoodScanDraft({open,accountId,date,pendingBarcode,onRestore:saved=>{
    setPendingBarcode(saved?.pendingBarcode);
    if(saved){setTab('ai');return;}
    // "Photo or label" was the choice, so the camera is the next tap. A text handed over opens as the description it is.
    if(initialAi&&!initialAiDescription)setMode('photo');
    if(initialAiDescription&&!appliedAiSeed.current){
      appliedAiSeed.current=true;
      setMode('description');
      setDescription(initialAiDescription);
    }
  }});
  const {description,setDescription,mode,setMode,photo,setPhoto,scanDraft,scanDraftRef}=scan;
  // A failed scan let go leaves the top bar too; the form empties once it is gone.
  const discardScan=()=>{setError('');setPhoto(null);if(scanDraft?.status==='failed')void dismissFoodScan(accountId,scanDraft).catch(()=>{ /* It stays listed, so it can be tried again. */ });};
  useEffect(()=>{if(!open)appliedAiSeed.current=false;},[open]);
  const removeScanDraft=scan.remove;
  const setScanDraftStorageError=scan.setStorageError;

  useEffect(()=>{if(!open||tab!=='barcode'||step!=='selection')setCamera(false);},[open,tab,step]);

  useLayoutEffect(()=>{
    if(step!=='selection')return;
    selectionRef.current?.closest<HTMLElement>('.modal-body')?.scrollTo({top:selectionScroll.current??0,left:0,behavior:'auto'});
    selectionScroll.current=null;
  },[step,tab]);

  useFoodStepFocus(open,step,tab,selectionFocus);

  const run=async(fn:()=>Promise<void>)=>{setError('');try{await runAction(fn);}catch(ex){hapticTick('warning');setError((ex as Error).message);}};
  const analysis=useFoodScanAnalysis({
    open,accountId,date,inView:step==='selection'&&tab==='ai',scan,basket,pendingBarcode,initialTime,
    zone:store.state!.profile?.timeZone,resetAction,
    onLabel:(food,request)=>{
      const barcodeContext=request.pendingBarcode;
      setArrival({mode:'label',photo:request.imageBase64,count:1,keys:[]});
      setLabelNote(food.notes||'');
      if(barcodeContext){
        setSaveFood(true);
        setPendingBarcode(barcodeContext);
        setDraft(labelFoodDraft(food,barcodeContext.code));
        setDescription('');setPhoto(null);
      }else{
        setSaveFood(false);
        setDraft(labelManualEntryDraft(food,request.mealTime??initialTime??scanMealTime(request,store.state!.profile?.timeZone)));
        standaloneLabelScan.current=request.id;
      }
      go('editor');
    },
    onBatch:(request,count)=>{setArrival({mode:request.mode,photo:request.imageBase64,count,keys:Array.from({length:count},(_,index)=>aiFoodLineKey(request.id,index))});setDescription('');setPhoto(null);setLabelNote('');go('batch');},
  });
  // Opened from a finished label: go straight to its review instead of asking for one more tap.
  const reviewedScan=useRef(false);
  useEffect(()=>{
    if(!open){reviewedScan.current=false;return;}
    if(initialStep!=='scan'||reviewedScan.current||!scan.ready||!scan.hasSavedReview)return;
    reviewedScan.current=true;
    void run(analysis.analyze);
  },[open,initialStep,scan.ready,scan.hasSavedReview]);
  // Foods arriving while the batch is on screen are already visible there.
  useEffect(()=>{if(step==='batch'&&basket.arrivals.length)basket.clearArrivals();},[step,basket.arrivals.length,basket.clearArrivals]);
  const toggleFavourite=(food:SearchResult)=>{
    setActionError('');
    void store.toggleFoodFavourite(food).catch(error=>setActionError(error instanceof Error?error.message:'Could not change the favourite.'));
  };
  const go=(next:FoodStep,keepSearch=false)=>{if(next==='selection'&&!keepSearch){setQuery('');setResults([]);setError('');selectionScroll.current=null;reach.current=null;}setStepDirty(false);setBatchEditing(undefined);setStep(next);};
  const selectTab=(next:'search'|'saved'|'barcode'|'ai')=>{
    if(next!==tab)hapticTick('selection');
    setSavedFilter('all');reach.current=null;
    setQuery('');setResults([]);setError('');setActionError('');setCamera(false);setTab(next);
    if(next!=='ai')setPendingBarcode(undefined);
    window.requestAnimationFrame(()=>selectionRef.current?.closest<HTMLElement>('.modal-body')?.scrollTo({top:0,left:0,behavior:'auto'}));
  };
  // From a search of the person's own foods that found nothing: the same words, asked of every food.
  const searchAllFoods=()=>{
    selectTab('search');
    setQuery(query.trim().slice(0,SEARCH_MAX_LENGTH));
    selectionRef.current?.querySelector<HTMLElement>('.food-methods [data-selection-key="search"]')?.focus({preventScroll:true});
  };
  // A name comes from a search that found nothing, so leaving the form returns to that search.
  const enterByHand=(name='')=>{
    if(name)selectionScroll.current=selectionRef.current?.closest<HTMLElement>('.modal-body')?.scrollTop??0;
    setSaveFood(false);setDraft({name,quantity:1,unit:'serving',time:newTime()});go('editor');
  };
  const startRecipe=()=>{
    setSelectionPurpose('log');
    recipe.reset();
    setStep('recipe');
  };
  const beginRecipeIngredient=()=>{
    setSelectionPurpose('recipe');
    recipe.clearIngredient();
    selectTab('search');
    setStep('selection');
  };
  const cancelRecipe=()=>{
    setSelectionPurpose('log');
    recipe.reset();
    setTab('saved');
    go('selection');
  };
  const cancelRecipeIngredient=()=>{
    recipe.clearIngredient();
    setStep('recipe');
  };
  const finishRecipe=cancelRecipe;
  const recipeDirty=recipe.dirty;
  const newTime=()=>initialTime??mealTime(store.state!.profile?.timeZone);

  const leaveEditor=()=>{
    standaloneLabelScan.current=null;
    // A label read for a barcode goes back to that barcode's own form, which still offers the reading.
    if(saveFood){setSaveFood(false);setLabelNote('');}
    const reading=scanDraftRef.current;
    if(pendingBarcode&&reading?.status==='review')setDescription(reading.description);
    setDraft(undefined);go('selection',selectionScroll.current!=null);
  };
  const leaveBarcodeLabel=()=>{setQuery(pendingBarcode?.code??'');setPendingBarcode(undefined);setTab('barcode');};
  const leaveBatchEdit=()=>{setStepDirty(false);setBatchEditing(undefined);};
  // Back steps out of an inner step before it closes the sheet. A step with
  // unsaved input falls through to the Modal's own discard confirmation.
  const choosingIngredient=step==='selection'&&selectionPurpose==='recipe';
  const labelForBarcode=step==='selection'&&!!pendingBarcode;
  const inner=step!=='selection'||choosingIngredient||labelForBarcode;
  const stepBack=()=>{
    if(step==='detail')leaveDetail();
    else if(labelForBarcode)leaveBarcodeLabel();
    else if(choosingIngredient)cancelRecipeIngredient();
    else if(step==='recipe')cancelRecipe();
    else if(step==='editor')leaveEditor();
    else if(step==='batch'&&batchEditing)leaveBatchEdit();
    else go('selection');
  };
  useBackLayer(open&&!editing&&!stepDirty&&!recipeDirty&&inner,stepBack);
  const cancel=()=>{if(editing||!inner)onClose();else stepBack();};
  const discard=async(source:'close'|'cancel')=>{
    if(source==='cancel'&&step==='editor'&&!editing){leaveEditor();return;}
    if(source==='cancel'&&step==='quick'){go('selection');return;}
    if(source==='cancel'&&step==='batch'){leaveBatchEdit();return;}
    if(source==='cancel'&&choosingIngredient){cancelRecipeIngredient();return;}
    // The batch stays: it is saved work that the Dashboard and Food Log keep offering until it is logged or cleared.
    const held=scanDraftRef.current;
    const reviewing=held?.status==='review'&&step==='editor'&&(standaloneLabelScan.current===held.id||(saveFood===true&&!!pendingBarcode));
    if(held&&(reviewing||held.status==='captured'))await removeScanDraft(date).catch(()=>undefined);
    setDescription('');setPhoto(null);setLabelNote('');setStepDirty(false);recipe.reset();setSaveFood(false);setDraft(undefined);setPendingBarcode(undefined);
    onClose();
  };

  const log=async(data:FoodDraft)=>{
    if(saveFood){
      const barcodeContext=pendingBarcode;
      let savedData:FoodDraft={...data,barcode:data.barcode?.trim()||null};
      if(barcodeContext)savedData=barcodeFoodPer100(data,barcodeContext.code);
      const scanFoodId=saveFood===true&&scanDraftRef.current?.status==='review'?scanDraftRef.current.id:null;
      const foodId=saveFood===true?(scanFoodId??crypto.randomUUID()):saveFood.id;
      const alreadySaved=!!scanFoodId&&store.state!.foods.some(food=>food.id===scanFoodId&&!food.deleted);
      if(!alreadySaved)await store.mutate({kind:'food',recordId:foodId,expectedRevision:saveFood===true?0:saveFood.revision,delete:false,data:{...savedData,servingGrams:100,favourite:saveFood===true?false:saveFood.favourite,ingredientsJson:saveFood===true?'[]':saveFood.ingredientsJson,cookedYieldGrams:saveFood===true?null:saveFood.cookedYieldGrams},basedOn:saveFood===true?undefined:saveFood});
      if(scanFoodId)await removeScanDraft(date).catch(()=>setScanDraftStorageError('The reviewed scan is still saved on this device. It can be safely cleared after this food finishes saving.'));
      setSaveFood(false);setDraft(undefined);
      setLabelNote('');
      if(barcodeContext){
        setPendingBarcode(undefined);
        const result=savedBarcodeResult(savedData,barcodeContext.code);
        if(barcodeContext.purpose==='recipe'){
          setSelectionPurpose('recipe');
          chooseRecipe(result);
        }else{
          setSelectionPurpose('log');
          setDraft({...lineFromPer100(result),time:newTime()});
          setStep('editor');
        }
      }else go('selection');
    }else if(editing){
      const id=await store.mutate({kind:'entry',recordId:editing.id,expectedRevision:editing.revision,delete:false,data:{...data,date},basedOn:editing},{holdMs:UNDO_WINDOW_MS});
      showUndo(`Edited ${editing.name}`,()=>store.undo([id]),undefined,()=>void store.releaseHeld([id]));
      onSaved();
    }else{
      const labelScanId=standaloneLabelScan.current;
      if(data.time)basket.setTime(data.time);
      await basket.addLineDurably({
        key:labelScanId?aiFoodLineKey(labelScanId,0):`${lineKey(data.name,data.source)}_${crypto.randomUUID().slice(0,8)}`,
        name:data.name,
        calories:data.calories,
        protein:data.protein,
        carbs:data.carbs,
        fat:data.fat,
        fiber:data.fiber,
        source:data.source,
        quantity:data.quantity,
        unit:data.unit,
        portionLabel:data.portionLabel,
        portionGrams:data.portionGrams,
        ...(data.measure==='ml'?{measure:'ml' as const}:{}),
        portions:parsePortions(data.portionsJson),
      });
      if(labelScanId&&scanDraftRef.current?.id===labelScanId){
        await removeScanDraft(date);
        standaloneLabelScan.current=null;
        setDescription('');setPhoto(null);setLabelNote('');
      }
      go('batch');
    }
  };
  const resolveBarcode=(code:string,signal?:AbortSignal,skipAvailabilityRetry=false)=>lookUpBarcode(store.state!.foods,code,signal,skipAvailabilityRetry);
  const openReview=(line:BasketLine)=>{
    if(step==='selection')selectionScroll.current=selectionRef.current?.closest<HTMLElement>('.modal-body')?.scrollTop??0;
    setSaveFood(false);setDraft({...line,time:newTime()});go('editor');
  };
  const choose=(food:SearchResult)=>openReview(lineForSearchResult(food,store.state!.entries));
  // A tap on a food opens its portion review; the "+" beside it adds that same portion straight away.
  const reviewRecent=(entry:Entry)=>{
    selectionFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    hapticTick('selection');
    openReview(lineFromEntry(entry,store.state!.entries));
  };
  const quickBatch=useAddToBatch({basket,active:open&&step==='selection',mealTime:newTime,onError:setActionError});
  const addRecent=(entry:Entry)=>quickBatch.add(lineFromEntry(entry,store.state!.entries));
  const chooseRecipe=(food:SearchResult)=>{
    recipe.pickIngredient(food);
    setStep('recipe');
  };
  const chooseForPurpose=(food:SearchResult)=>selectionPurpose==='recipe'?chooseRecipe(food):choose(food);
  const detailLookup=useFoodDetail({enabled:open&&step==='detail',resolve:resolveBarcode,onResolved:food=>{
    const previous=pendingSearchFood.current;
    pendingSearchFood.current=null;
    // A successful opening also repairs this dialog's unconfirmed rows, so returning shows them filled in.
    for(const [key,rows] of searchCache.current){
      searchCache.current.set(key,applyConfirmedFood(rows,food));
    }
    setResults(rows=>applyConfirmedFood(rows,food));
    chooseForPurpose(previous?.lastPortion&&!food.lastPortion?{...food,lastPortion:previous.lastPortion}:food);
  }});
  const leaveDetail=()=>{pendingSearchFood.current=null;detailLookup.cancel();go('selection',true);};
  const chooseSearch=(food:SearchResult)=>{
    selectionFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    // A confirmed 100 g result is ready even when the provider declares no serving.
    if(food.basis==='per100g'){chooseForPurpose(food);return;}
    pendingSearchFood.current=food;
    selectionScroll.current=selectionRef.current?.closest<HTMLElement>('.modal-body')?.scrollTop??0;
    go('detail');
    void detailLookup.load(food);
  };
  const suggestions=useFoodSuggestions({open,store,search:{active:tab==='search',query,results,includeRecipes:selectionPurpose==='log',unanswered:!online||!!error}});
  const {savedFoods,recentEntries,recentSections,usualFoodLine,rows:searchRows}=suggestions;
  const barcodeFailed=(code:string)=>{
    setResults([]);setPendingBarcode({code,purpose:selectionPurpose});setCamera(false);
    setMode('label');setDescription('');setPhoto(null);setError('');setAutoLabelCamera(true);setTab(selectionPurpose==='recipe'?'barcode':'ai');
  };
  const chooseSaved=(food:Food)=>chooseForPurpose(foodToSearchResult(food));

  const title=step==='batch'?`Batch (${basket.lines.length} ${basket.lines.length===1?'food':'foods'})`:step==='selection'?(selectionPurpose==='recipe'?'Choose ingredient':initialAi&&tab==='ai'&&!(scan.ready&&mode==='description')?'Photo or label':'Log food'):step==='quick'?'Quick add':step==='recipe'?'New recipe':editing?'Edit food':saveFood?'Save custom food':'Review food';
  const descriptionText=step==='selection'?(date===today(store.state!.profile?.timeZone)?`Today · ${shortDate(date)}`:longDate(date)):undefined;
  const hasSavedScanReview=scan.hasSavedReview;
  const handEntry=selectionPurpose==='log'&&!editing;

  const selection=<div ref={selectionRef} className="dialog-step food-selection">
    {selectionPurpose==='recipe'&&<ModalBack label="Back to recipe" onClick={cancelRecipeIngredient}/>}
    <SegmentedControl<'search'|'saved'|'barcode'|'ai'> layout="equal" className="section-segments food-methods" label="Food logging method" value={tab} options={[
      {value:'search',label:<><Search size={16}/><span>Search</span></>,ariaLabel:'Search'},
      {value:'saved',label:<><Star size={16}/><span>Your foods</span></>,ariaLabel:'Your foods'},
      {value:'barcode',label:<><ScanBarcode size={16}/><span>Barcode</span></>,ariaLabel:'Barcode'},
      ...(selectionPurpose==='log'?[{value:'ai' as const,label:<><Camera size={16}/><span>Analyze</span></>,ariaLabel:'Analyze'}]:[]),
    ]} onChange={selectTab}/>
    {basket.arrivals.length>0&&<CardFeedback tone="success" title="Estimate added to your batch" message={openBatchLabel(basket.arrivals)} action={{label:'View batch',onClick:()=>go('batch')}}/>}
    <MotionPanel motionKey={tab} axis="fade" className="food-method-panel">
    {tab==='saved'&&<LogFoodSavedFoods
      purpose={selectionPurpose}
      query={query}
      onQueryChange={setQuery}
      filter={savedFilter}
      onFilterChange={setSavedFilter}
      savedFoods={savedFoods}
      recentEntries={recentEntries}
      energyUnit={energyUnit}
      onPickRecent={reviewRecent}
      onAddRecent={addRecent}
      usualLine={usualFoodLine}
      onAdd={food=>quickBatch.add(lineForSearchResult(foodToSearchResult(food),store.state!.entries))}
      onChoose={chooseSaved}
      onToggleFavourite={food=>toggleFavourite(foodToSearchResult(food))}
      onEdit={food=>{setSaveFood(food);setDraft({...food,quantity:100,unit:'g'});go('editor');}}
      onCustomFood={()=>{setSaveFood(true);setDraft({quantity:100,unit:'g'});go('editor');}}
      onNewRecipe={startRecipe}
      onSearchAll={searchAllFoods}
      reach={reach}
    />}
    {(tab==='search'||tab==='barcode')&&!pendingBarcode&&<FoodPicker
      tab={tab} searchLabel={selectionPurpose==='recipe'?'Search ingredients':'Search term'}
      query={query} setQuery={setQuery} results={searchRows} setResults={setResults}
      busy={busy} pending={busyPending} error={error} setError={setError} online={online} camera={camera} setCamera={setCamera}
      onChoose={food=>void chooseSearch(food)}
      lookupBarcode={code=>resolveBarcode(code,undefined,true)}
      onBarcodeError={barcodeFailed}
      isSaved={food=>findSavedFood(store.state!.foods,food)?.favourite===true}
      onToggleSave={toggleFavourite} usualLine={usualFoodLine} onAdd={selectionPurpose==='log'?food=>quickBatch.add(lineForSearchResult(food,store.state!.entries)):undefined} run={run} open={open} step={step} energyUnit={energyUnit} searchCache={searchCache} reach={reach}
      loggedBefore={suggestions.loggedBefore.length>0&&<LoggedFoods id="search-logged-heading" title="Logged before" entries={suggestions.loggedBefore} energyUnit={energyUnit} onPick={reviewRecent} onAdd={addRecent}/>}
      shortcuts={tab==='search'&&handEntry&&<FoodEntryShortcuts onQuickAdd={()=>go('quick')} onManualEntry={()=>enterByHand()}/>}
      onAddByHand={handEntry?enterByHand:undefined}
    />}
    {tab==='search'&&selectionPurpose==='log'&&!pendingBarcode&&!query.trim()&&!searchRows.length&&<LogFoodRecents sections={recentSections} minutes={suggestions.minutes} energyUnit={energyUnit} onPick={reviewRecent} onAdd={addRecent}/>}
    {(tab==='ai'||pendingBarcode)&&<LogFoodAiForm
      date={date} busy={busy&&analysis.action==='analyze'} preparingPhoto={busy&&analysis.action==='prepare'} pending={busyPending} pendingBarcode={pendingBarcode} mode={mode}
      onModeChange={value=>{setError('');setMode(value);setPhoto(null);}}
      description={description} onDescriptionChange={value=>{if(error)setError('');setDescription(value);}} photo={photo}
      onPhotoFile={file=>void run(()=>analysis.prepare(()=>prepareImage(file)))}
      onClearPhoto={()=>{if(description.trim()){setError('');setPhoto(null);}else discardScan();}} onDiscard={discardScan} hasSavedReview={hasSavedScanReview}
      scanDraft={scanDraft} storageError={scan.storageError} error={error}
      onQuickAdd={selectionPurpose==='log'&&!editing&&!pendingBarcode?()=>{setError('');go('quick');}:undefined}
      onSubmit={()=>void run(analysis.analyze)}
      onStartAnother={pendingBarcode?undefined:()=>void analysis.startAnother().then(()=>setError('')).catch(ex=>setError((ex as Error).message))}
      autoCapture={autoLabelCamera} onAutoCaptureDone={()=>setAutoLabelCamera(false)}
      onBackToBarcode={leaveBarcodeLabel}
    />}
    </MotionPanel>
    {actionError?<ToastCard className="batch-added" message={actionError} onDismiss={()=>setActionError('')}/>:quickBatch.added&&<ToastCard className="batch-added" message={`Added ${quickBatch.added.name}`} onUndo={()=>void quickBatch.undo()} onDismiss={quickBatch.dismiss}/>}
  </div>;

  const child=step==='batch'
    ?<FoodBasket editingKey={batchEditing} onEditingChange={setBatchEditing} onDirtyChange={setStepDirty} arrival={arrival&&arrival.mode!=='label'?arrival:null} basket={basket} store={store} date={date} onBack={()=>{selectTab('search');go('selection');}} onSaved={onSaved} initialTime={basket.time} onTimeChange={basket.setTime} onScanAnother={tab==='barcode'?()=>{selectTab('barcode');go('selection');setCamera(true);}:undefined}/>
    :step==='detail'&&detailLookup.detail?<FoodDetailReview detail={detailLookup.detail} onBack={leaveDetail} onRetry={()=>void detailLookup.load(detailLookup.detail!.food)} onManual={selectionPurpose==='log'?()=>{
      const food=detailLookup.detail!.food;
      detailLookup.cancel();setSaveFood(false);setDraft({name:food.name,quantity:100,unit:'g',time:newTime()});go('editor');
    }:undefined}/>
    :step==='quick'?<QuickAdd
      store={store}
      date={date}
      initialTime={initialTime}
      prefill={initialQuickAdd}
      onDone={onSaved}
      onAddToBatch={basket.lines.length>0?async line=>{await basket.addLineDurably(line);go('batch');}:undefined}
      onBack={()=>go('selection')}
      onDirtyChange={setStepDirty}
    />
    :step==='editor'&&draft?<FoodEditor key={JSON.stringify(draft)} initial={draft} title={saveFood?'Save food · per 100 g or ml':editing?'Edit entry':'Review'} labelNote={labelNote} banner={arrival?.mode==='label'&&(standaloneLabelScan.current||pendingBarcode)?<AiResultBanner arrival={arrival}/>:undefined} energyUnit={energyUnit} onSave={log} onClose={editing?undefined:leaveEditor} onDirtyChange={setStepDirty}/>
    :step==='recipe'?<RecipeEditor
      store={store} draft={recipe.draft} onDraftChange={recipe.setDraft} selected={recipe.selected}
      onAddIngredient={recipe.addIngredient} onBeginIngredient={beginRecipeIngredient}
      onCancelIngredient={cancelRecipeIngredient} onClose={cancelRecipe} onSaved={finishRecipe}
    />
    :selection;
  const handingOver=useScanHandover(analysis.action==='analyze',scan.scanDraft?.status==='submitted')&&step==='selection';
  const shownChild=useHeldView(child,handingOver);
  const steps:FoodStep[]=['selection','detail','quick','editor','recipe','batch'];
  const previousStep=useRef(step);
  const stepDirection:1|-1=steps.indexOf(step)>=steps.indexOf(previousStep.current)?1:-1;
  useEffect(()=>{previousStep.current=step;},[step]);
  const animatedChild=<MotionPanel motionKey={step==='detail'?'editor':step} direction={stepDirection} axis="fade">{shownChild}</MotionPanel>;

  const batchAction=step==='selection'&&!handingOver&&basket.lines.length>0?<Button className="batch-header-button" variant="secondary" aria-label={`View batch, ${basket.lines.length} ${basket.lines.length===1?'food':'foods'}`} onClick={()=>go('batch')}><ListChecks size={16} aria-hidden="true"/><span>Batch</span><span className="batch-header-separator" aria-hidden="true">·</span><span className="batch-header-count">{basket.lines.length}</span></Button>:undefined;
  // Closing resets the draft beneath the dialog; what was on screen leaves with it.
  const shown=useHeldView({title,description:descriptionText,actions:batchAction,content:<LogFoodReady history={history} basket={basket}>{animatedChild}</LogFoodReady>},!open);
  return <>
    <Modal open={open} onClose={onClose} onCancel={cancel} onDiscard={discard} restoreFocus={restoreFocus} title={shown.title} description={shown.description} headerActions={shown.actions} dirty={stepDirty||recipeDirty} width="lg" className="food-modal">{shown.content}</Modal>
  </>;
}
