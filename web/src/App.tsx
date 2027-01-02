import {resetGoogleHealthState} from './lib/googleHealth';
import {hasConnectIntent} from './lib/googleHealthConnectIntent';
import {settingsSectionOnArrival,type SettingsSectionId} from './lib/settingsSections';
import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Utensils,LayoutDashboard,BookOpen,Plus,Scale,Camera,ScanBarcode,Zap,Compass,Settings as SettingsIcon,Sparkles,LogOut} from 'lucide-react';
import type {AiUiAction} from './lib/api/ai';
import {api,ApiError,clearApiCooldowns,setApiAccount} from './lib/api';
import {getLocalDatabaseFailure} from './lib/local';
import {hydrateAccount,clearAccountHydration} from './lib/accountHydration';
import {measurePerformance} from './lib/performance';
import {initials,longDate,splitAtSign,today} from './lib/format';
import {watchTheme} from './lib/theme';
import {useNutritionStore} from './useNutritionStore';
import type {Entry,Weight} from './types';
import {Button} from './components/ui/Button';
import {CardFeedback} from './components/ui/CardFeedback';
import {Brand} from './components/ui/Brand';
import {ProfileClockProvider} from './components/ui/ProfileClock';
import {ConnectionFeedback} from './components/ui/ConnectionFeedback';
import {ActionSheet,type ActionSheetOption} from './components/ui/ActionSheet';
import {Auth} from './components/Auth';
import {lazyCard} from './components/ui/LazyCard';
import {AiAssistantLauncher,warmAiAssistant} from './components/AiAssistantLauncher';
import {Today} from './components/Today';
import {OpeningDiary} from './components/OpeningDiary';
import {useOnlineStatus} from './components/ui/useOnlineStatus';
import {DetailPage,isDetail,preloadDetails,type Detail} from './components/dashboard/DetailPage';
import {ConflictReview} from './components/dashboard/ConflictReview';
import {useAutomaticMissedDays} from './useAutomaticMissedDays';
import {MotionScene,SelectionIndicator} from './components/ui/Motion';
import {TopbarActivity} from './components/TopbarActivity';
import {SyncStatus} from './components/ui/SyncStatus';
import {UndoToastHost} from './components/ui/UndoToast';
import {PageSkeleton} from './components/ui/PageSkeletons';
import {StartupScreen} from './components/StartupScreen';
import {canOpenFromCache} from './lib/startupCache';
import {ForegroundNotificationHandler,PwaUpdateNotice} from './components/ui/MobilePwa';
import {readPushDeviceCredential,savePushRevocation} from './lib/local';
import {getOrCreatePushDeviceId} from './lib/push/deviceId';
import {drainPendingPushRevocations} from './lib/push/revocations';
import {disableLocalPushForPlatform} from './lib/push/deviceLifecycle';
import {backCoordinator,isLayerEntry,pageDepth,readState,pagePaths,PAGE_KEY} from './lib/appHistory';
import {BACK_TO_HOME_EVENT,isNativeApp} from './lib/nativeApp';
import {clearNativeBackgroundOutbox} from './lib/outboxBackground';
import {useAfterLayersSettle} from './lib/useAfterLayersSettle';
import {captureNutritionShortcut,clearPendingNutritionShortcut} from './lib/nutritionShortcuts';
import {useReadyNutritionShortcut} from './components/useReadyNutritionShortcut';
import type {QuickAddPrefill} from './components/QuickAdd';
import type {FoodOpenStep} from './components/LogFoodProps';
import {loadSplitModule} from './lib/splitModules';
import {unitsFor} from './lib/units';

const PWA_SHARE_READY='nutrition-pwa-share-ready';

// The Dashboard is in the first bundle; the other views are fetched while it is idle and precached for offline use.
const WeightEntryDialog=lazy(()=>import('./components/WeightEntryDialog').then(module=>({default:module.WeightEntryDialog})));
const CopyDayDialog=lazy(()=>import('./components/CopyDayDialog').then(module=>({default:module.CopyDayDialog})));
const FoodScanInbox=lazyCard({name:'FoodScanInbox',load:()=>import('./components/FoodScanInbox').then(module=>module.FoodScanInbox)});
const IncomingPhoto=lazy(()=>import('./components/IncomingPhoto').then(module=>({default:module.IncomingPhoto})));
const FoodDiary=lazyCard({name:'FoodDiary',title:'Food Log',outline:<PageSkeleton page="food" label="Opening Food Log…"/>,load:()=>import('./components/FoodDiary').then(module=>module.FoodDiary)});
const Coach=lazyCard({name:'Coach',title:'Coach',outline:<PageSkeleton page="coach" label="Opening Coach…"/>,load:()=>import('./components/Coach').then(module=>module.Coach)});
const BodyPhotos=lazyCard({name:'PhysiquePhotos',title:'Body',outline:<PageSkeleton page="detail" label="Opening Body…"/>,load:()=>import('./components/PhysiquePhotos').then(module=>module.PhysiquePhotos)});
const Settings=lazy(()=>import('./components/Settings').then(module=>({default:module.Settings})));
// The food dialog mounts on first use; its chunk is warmed once the app is idle.
const loadLogFood=()=>loadSplitModule('LogFood',()=>import('./components/LogFood'));
const LogFood=lazy(()=>loadLogFood().then(module=>({default:module.LogFood})));

// Energy, weight, activity and body are the pages behind the Dashboard's tiles: each has its own
// history entry but no dock item, so the Dashboard stays highlighted while one is open.
type Page='today'|'food'|'coach'|'settings'|Detail|'body';
const PAGES:readonly Page[]=['today','food','coach','settings','energy','weight','activity','body'];
const PAGE_TITLES:Partial<Record<Page,string>>={food:'Food Log',coach:'Coach',settings:'Settings',energy:'Energy',weight:'Weight',activity:'Activity',body:'Body records'};
const asPage=(value:unknown):Page|undefined=>PAGES.find(page=>page===value);

function Workspace({user,authReady,onLogout,onUsable,onSessionExpired}:{user:string;authReady:boolean;onLogout:()=>Promise<void>;onUsable?:()=>void;onSessionExpired?:()=>void}){
  const firstUsable=useRef<(()=>void)|undefined>(undefined);
  if(!firstUsable.current)firstUsable.current=measurePerformance('dashboard.usable');
  const store=useNutritionStore(user,onSessionExpired,authReady);

  const dashboardMarked=useRef(false);
  useEffect(()=>{
    if(!store.state||dashboardMarked.current)return;
    dashboardMarked.current=true;
    const frame=requestAnimationFrame(()=>{firstUsable.current?.();onUsable?.();});
    return()=>cancelAnimationFrame(frame);
  },[!!store.state]);
  const initialPage=typeof window==='undefined'?'today':window.location.search.includes('google_health')||hasConnectIntent()?'settings':asPage(Object.keys(pagePaths).find(key=>pagePaths[key as Page]===window.location.pathname))??'today';
  const [page,setPage]=useState<Page>(initialPage);
  const [settingsSection,setSettingsSection]=useState<SettingsSectionId|null>(()=>initialPage==='settings'?settingsSectionOnArrival(window.location.search,hasConnectIntent()):null);
  useEffect(()=>{const title=PAGE_TITLES[page];document.title=title?`${title} | Nutrition`:'Nutrition';return()=>{document.title='Nutrition';};},[page]);
  const online=useOnlineStatus();
  const [foodOpen,setFoodOpen]=useState(false);
  const foodOpening=useRef<(()=>void)|undefined>(undefined);
  const foodMounted=useRef(false);
  if(foodOpen)foodMounted.current=true;
  useEffect(()=>{
    if(!store.state)return;
    const warm=()=>{FoodDiary.preload();preloadDetails();BodyPhotos.preload();Coach.preload();void loadLogFood().catch(()=>{});void warmAiAssistant().catch(()=>{});};
    if(typeof window.requestIdleCallback==='function'){const id=window.requestIdleCallback(warm,{timeout:4000});return()=>window.cancelIdleCallback(id);}
    const timer=window.setTimeout(warm,2000);
    return()=>window.clearTimeout(timer);
  },[!!store.state]);
  const [foodDate,setFoodDate]=useState(today());
  const [foodInitialTime,setFoodInitialTime]=useState<string>();
  const [foodInitialQuery,setFoodInitialQuery]=useState<string>();
  const [foodInitialQuickAdd,setFoodInitialQuickAdd]=useState<QuickAddPrefill>();
  const [foodInitialAiDescription,setFoodInitialAiDescription]=useState<string>();
  const [foodEditing,setFoodEditing]=useState<Entry>();
  const [foodInitialTab,setFoodInitialTab]=useState<'search'|'saved'|'barcode'|'ai'>('search');
  const [foodInitialStep,setFoodInitialStep]=useState<FoodOpenStep>('selection');
  const [foodReturnFocus,setFoodReturnFocus]=useState<HTMLElement|null>(null);
  const [foodOriginPage,setFoodOriginPage]=useState<Page>('today');
  const [weightOpen,setWeightOpen]=useState(false);
  const weightMounted=useRef(false);
  if(weightOpen)weightMounted.current=true;
  const [weightDate,setWeightDate]=useState(today());
  const [weightEditing,setWeightEditing]=useState<Weight>();
  const [weightInitialKg,setWeightInitialKg]=useState<number>();
  const [weightReturnFocus,setWeightReturnFocus]=useState<HTMLElement|null>(null);
  const [hasPwaIncoming,setHasPwaIncoming]=useState(false);
  const [copyOpen,setCopyOpen]=useState(false);
  const copyMounted=useRef(false);
  if(copyOpen)copyMounted.current=true;
  const [copyDate,setCopyDate]=useState(today());
  const [copyEntries,setCopyEntries]=useState<Entry[]>([]);
  const [copyReturnFocus,setCopyReturnFocus]=useState<HTMLElement|null>(null);
  const [showAddSheet,setShowAddSheet]=useState(false);
  const [addReturnFocus,setAddReturnFocus]=useState<HTMLElement|null>(null);
  const [aiOpen,setAiOpen]=useState(false);

  const runAiActions=(actions:AiUiAction[])=>{
    for(const action of actions){
      switch(action.type){
        case 'openFoodLog':
          if(typeof action.payload.date==='string')setFoodDate(action.payload.date);
          requestPage('food');
          break;
        case 'openAddFoodDraft':
          openFood(typeof action.payload.date==='string'?action.payload.date:selectedEntryDate,undefined,'search',null,typeof action.payload.time==='string'?action.payload.time:undefined,typeof action.payload.query==='string'?action.payload.query:undefined);
          break;
        case 'openQuickAddDraft':{
          const quickDate=typeof action.payload.date==='string'?action.payload.date:selectedEntryDate;
          const quickTime=typeof action.payload.time==='string'?action.payload.time:undefined;
          const quickPrefill:QuickAddPrefill={
            calories:typeof action.payload.calories==='number'?action.payload.calories:undefined,
            label:typeof action.payload.label==='string'?action.payload.label:undefined,
            protein:typeof action.payload.protein==='number'?action.payload.protein:undefined,
            carbs:typeof action.payload.carbs==='number'?action.payload.carbs:undefined,
            fat:typeof action.payload.fat==='number'?action.payload.fat:undefined,
            time:quickTime,
          };
          openFood(quickDate,undefined,'search',null,quickTime,undefined,'quick',quickPrefill);
          break;
        }
        case 'openAiFoodDescription':{
          const aiDate=typeof action.payload.date==='string'?action.payload.date:selectedEntryDate;
          const aiTime=typeof action.payload.time==='string'?action.payload.time:undefined;
          const aiDescription=typeof action.payload.description==='string'?action.payload.description:undefined;
          openFood(aiDate,undefined,'ai',null,aiTime,undefined,'selection',undefined,aiDescription);
          break;
        }
        case 'openWeightEntry':{
          const weightKg=typeof action.payload.kg==='number'?action.payload.kg:undefined;
          openWeight((action.payload.date as string)||activeDate,undefined,null,weightKg);
          break;
        }
        case 'openCoaching':
          requestPage('coach');
          break;
        case 'openExpenditure':
          requestPage('energy');
          break;
        case 'openBarcodeScanner':
          openFood(selectedEntryDate,undefined,'barcode');
          break;
      }
    }
  };
  const handleAiActions=useAfterLayersSettle<AiUiAction[]>(runAiActions);
  const needsProfile=!!store.state&&(!store.state.profile||!store.state.plans.some(plan=>!plan.deleted));
  // A saved copy may lack food logged on another device, so no past day is decided before the server has answered.
  useAutomaticMissedDays(store,store.serverAnswered&&!needsProfile&&!!store.state?.profile);

  const pageRef=useRef(page);
  pageRef.current=page;
  // A page change requested while a dialog is closing waits for that dialog's
  // history entry to unwind, then records itself on top of the page below.
  const pendingPage=useRef<Page|null>(null);
  const showPage=(next:Page)=>{
    const finish=measurePerformance('navigation');
    setPage(next);window.scrollTo({top:0,behavior:'instant'});
    window.requestAnimationFrame(finish);
  };
  const requestPage=(next:Page)=>{
    if(next===pageRef.current)return;
    if(!isLayerEntry(readState(window.history))){backCoordinator().pushPage(next);showPage(next);return;}
    pendingPage.current=next;
    showPage(next);
    window.setTimeout(()=>{
      if(pendingPage.current!==next)return;
      pendingPage.current=null;
      backCoordinator().pushPage(next);
    },600);
  };

  // Record the first page once so Back from later pages can return to it.
  useEffect(()=>{backCoordinator().replacePage(initialPage);},[]);
  useEffect(()=>{
    const onPopState=()=>{
      const state=readState(window.history);
      if(pendingPage.current){
        // Dialog and layer entries are still unwinding; the requested page is already showing.
        if(isLayerEntry(state))return;
        const next=pendingPage.current;
        pendingPage.current=null;
        backCoordinator().pushPage(next);
        if(next!==pageRef.current)showPage(next);
        return;
      }
      const target=asPage(state[PAGE_KEY])??'today';
      if(target!==pageRef.current)showPage(target);
    };
    const goHome=()=>{backCoordinator().replacePage('today',true);showPage('today');};
    window.addEventListener('popstate',onPopState);
    window.addEventListener(BACK_TO_HOME_EVENT,goHome);
    return()=>{window.removeEventListener('popstate',onPopState);window.removeEventListener(BACK_TO_HOME_EVENT,goHome);};
  },[]);
  useEffect(()=>{if(needsProfile){backCoordinator().replacePage('coach');setPage('coach');}},[needsProfile]);
  useEffect(()=>{
    // Push taps route to Coach; App Links may also open the Dashboard or Settings.
    const openRoute=(event:Event)=>{
      const route=(event as CustomEvent<{route?:string}>).detail?.route;
      const target=route==='/coach'?'coach':route==='/settings'?'settings':route==='/food-log'?'food':route==='/'?'today':null;
      if(!target)return;
      setFoodOpen(false);setWeightOpen(false);setCopyOpen(false);setShowAddSheet(false);
      requestPage(target);
    };
    window.addEventListener('nutrition-push-navigation',openRoute);
    return()=>window.removeEventListener('nutrition-push-navigation',openRoute);
  },[]);
  // A profile arriving from a waking server may carry another time zone; re-dating an open dialog
  // would change its key and remount it, discarding a photo captured there. Each opener sets its own date.
  useEffect(()=>{if(store.state?.profile){const current=today(store.state.profile.timeZone);if(!foodOpen)setFoodDate(current);if(!weightOpen)setWeightDate(current);if(!copyOpen)setCopyDate(current);}},[store.state?.profile?.timeZone]);

  const openFood=(selectedDate:string,entry?:Entry,tab:'search'|'saved'|'barcode'|'ai'|boolean='search',restoreFocus?:HTMLElement|null,initialTime?:string,initialQuery?:string,initialStep?:FoodOpenStep,initialQuickAdd?:QuickAddPrefill,initialAiDescription?:string)=>{
    foodOpening.current?.();
    foodOpening.current=measurePerformance('food.open');
    const initialSection=typeof tab==='string'?tab:tab?'barcode':'search';
    setFoodDate(selectedDate);setFoodEditing(entry);setFoodInitialTab(initialSection);setFoodInitialStep(initialStep??'selection');setFoodInitialTime(initialTime);setFoodInitialQuery(initialQuery);setFoodInitialQuickAdd(initialQuickAdd);setFoodInitialAiDescription(initialAiDescription);setFoodReturnFocus(restoreFocus??null);setFoodOriginPage(page);setFoodOpen(true);
  };
  const openWeight=(selectedDate:string,entry?:Weight,restoreFocus?:HTMLElement|null,initialWeightKg?:number)=>{
    setWeightDate(selectedDate);setWeightEditing(entry);setWeightInitialKg(initialWeightKg);setWeightReturnFocus(restoreFocus??null);setWeightOpen(true);
  };
  const openCopy=(sourceDate:string,entries:Entry[],restoreFocus?:HTMLElement|null)=>{
    setCopyDate(sourceDate);setCopyEntries(entries);setCopyReturnFocus(restoreFocus??null);setCopyOpen(true);
  };
  // Derived on every render so a long-open app moves to the new day as soon as it next renders after midnight.
  const activeDate=today(store.state?.profile?.timeZone);
  const selectedEntryDate=page==='food'?foodDate:activeDate;
  useEffect(()=>{
    if(isNativeApp()||!authReady||needsProfile||!store.state)return;
    let active=true;
    const check=()=>{
      void import('./lib/pwaIncomingClient')
        .then(module=>module.peekPwaIncomingImage())
        .then(value=>{if(active&&value)setHasPwaIncoming(true);})
        .catch(()=>{});
    };
    check();
    window.addEventListener(PWA_SHARE_READY,check);
    window.addEventListener('focus',check);
    return()=>{active=false;window.removeEventListener(PWA_SHARE_READY,check);window.removeEventListener('focus',check);};
  },[authReady,needsProfile,!!store.state,user]);
  useEffect(()=>{
    if(!isNativeApp()||!authReady||needsProfile||!store.state)return;
    void import('./lib/nativeWidget').then(module=>module.syncNativeWidgetSummary(store.state!)).catch(()=>{});
  },[authReady,needsProfile,store.state]);
  useReadyNutritionShortcut(authReady,!!store.state?.profile&&!needsProfile,action=>{
    setPage('today');
    if(action==='log-food'||action==='scan-barcode'){
      setFoodDate(activeDate);
      setFoodEditing(undefined);
      setFoodInitialTime(undefined);
      setFoodInitialQuery(undefined);
      setFoodInitialQuickAdd(undefined);
      setFoodInitialAiDescription(undefined);
      setFoodInitialTab(action==='scan-barcode'?'barcode':'search');
      setFoodInitialStep('selection');
      setFoodReturnFocus(null);
      setFoodOriginPage('today');
      setFoodOpen(true);
    }else{
      setWeightDate(activeDate);
      setWeightEditing(undefined);
      setWeightInitialKg(undefined);
      setWeightReturnFocus(null);
      setWeightOpen(true);
    }
  },()=>foodOpen||weightOpen||copyOpen||showAddSheet||aiOpen);
  const addOptions:ActionSheetOption[]=[
    {id:'food',label:'Log food',icon:<Utensils size={20}/>,onClick:()=>openFood(selectedEntryDate,undefined,'search',addReturnFocus)},
    {id:'weight',label:'Log weight',icon:<Scale size={20}/>,onClick:()=>openWeight(selectedEntryDate,undefined,addReturnFocus)},
    {id:'scan',label:'Scan food or label',icon:<Camera size={20}/>,onClick:()=>openFood(selectedEntryDate,undefined,'ai',addReturnFocus)},
    {id:'barcode',label:'Scan barcode',icon:<ScanBarcode size={20}/>,onClick:()=>openFood(selectedEntryDate,undefined,'barcode',addReturnFocus)},
    {id:'quick',label:'Quick add',icon:<Zap size={20}/>,onClick:()=>openFood(selectedEntryDate,undefined,'search',addReturnFocus,undefined,undefined,'quick')},
  ];
  // Back to the Dashboard by unwinding the entry the page pushed, so the Dashboard keeps its scroll.
  const leaveDetail=()=>{
    if(pageDepth(readState(window.history))>0)window.history.back();
    else{backCoordinator().replacePage('today',true);showPage('today');}
  };
  const navigate=(next:Page,settings:SettingsSectionId|null=null)=>{
    if(next==='settings')setSettingsSection(settings);
    if(next===page){
      const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({top:0,behavior:reduce?'instant':'smooth'});
      return;
    }
    if(next==='food')setFoodDate(activeDate);
    requestPage(next);
  };
  const foodSavedPage=foodOriginPage==='food'?'food':'today';
  const behindTile=isDetail(page)||page==='body';
  const [navPage,outline]=behindTile?(['today','detail'] as const):[page,page];
  const nav=[
    {id:'today',label:'Dashboard',icon:LayoutDashboard},
    {id:'food',label:'Food Log',icon:BookOpen},
    {id:'coach',label:'Coach',icon:Compass},
    {id:'settings',label:'Settings',icon:SettingsIcon},
  ] as const;

  // Background sync indicators update independently of the live page's data.
  const pageContent=useMemo(()=>!needsProfile&&page==='today'?<Today store={store} onCoach={()=>navigate('coach')} onOpen={requestPage} onLogFood={trigger=>openFood(activeDate,undefined,'search',trigger)}/>:!needsProfile&&isDetail(page)?<DetailPage detail={page} store={store} onBack={leaveDetail} onSettings={()=>navigate('settings','connections')} onLogWeight={trigger=>openWeight(activeDate,undefined,trigger)}/>:!needsProfile&&page==='body'?<BodyPhotos store={store} onExit={leaveDetail}/>:!needsProfile&&page==='food'?<FoodDiary store={store} date={foodDate} setDate={setFoodDate} onLog={time=>openFood(foodDate,undefined,false,null,time)} onEdit={entry=>openFood(entry.date,entry)} onCopyDay={openCopy}/>:needsProfile||page==='coach'?<Coach store={store} onboarding={needsProfile}/>:<Settings store={store} section={settingsSection} onSection={setSettingsSection} onLogout={onLogout}/>,[needsProfile,page,settingsSection,store.state,store.local,store.error,store.busy,page==='activity'&&store.trainingLoading,store.trainingResolved,store.trainingError,store.calendarDate,store.checkingServer,store.serverAnswered,foodDate,activeDate,onLogout]);

  const [accountHead,accountTail]=splitAtSign(store.state?.displayName??'');

  return <ProfileClockProvider zone={store.state?.profile?.timeZone}><div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="Nutrition home"><Brand/><span>Nutrition</span></a>
      <nav aria-label="Main navigation">
        <SelectionIndicator active={navPage} className="nav-mobile-items nav-selection">
          <Button data-selection-key="today" disabled={needsProfile} variant="tertiary" className={navPage==='today'?'nav-active':''} aria-current={navPage==='today'?'page':undefined} onClick={()=>navigate('today')}><LayoutDashboard size={20} aria-hidden="true"/><span>Dashboard</span></Button>
          <Button data-selection-key="food" disabled={needsProfile} variant="tertiary" className={navPage==='food'?'nav-active':''} aria-current={navPage==='food'?'page':undefined} onClick={()=>navigate('food')}><BookOpen size={20} aria-hidden="true"/><span>Food Log</span></Button>
          <Button disabled={needsProfile} variant="primary" className="nav-center-add" aria-label="Add entry" onClick={event=>{setAddReturnFocus(event.currentTarget);setShowAddSheet(true);}}><Plus size={22} className="nav-icon" aria-hidden="true"/><span>Add</span></Button>
          <Button data-selection-key="coach" variant="tertiary" className={navPage==='coach'?'nav-active':''} aria-current={navPage==='coach'?'page':undefined} onClick={()=>navigate('coach')}><Compass size={20} aria-hidden="true"/><span>Coach</span></Button>
          <Button data-selection-key="settings" disabled={needsProfile} variant="tertiary" className={navPage==='settings'?'nav-active':''} aria-current={navPage==='settings'?'page':undefined} onClick={()=>navigate('settings')}><SettingsIcon size={20} aria-hidden="true"/><span>Settings</span></Button>
        </SelectionIndicator>
        <SelectionIndicator active={navPage} className="nav-desktop-items nav-selection">
          <Button disabled={needsProfile} variant="primary" className="nav-add-desktop" aria-label="Add entry" title="Add entry" onClick={event=>{setAddReturnFocus(event.currentTarget);setShowAddSheet(true);}}><Plus size={19} aria-hidden="true"/><span>Add entry</span></Button>
          {nav.map(item=>{const Icon=item.icon;return <Button data-selection-key={item.id} key={item.id} disabled={needsProfile&&item.id!=='coach'} variant="tertiary" className={navPage===item.id?'nav-active':''} aria-current={navPage===item.id?'page':undefined} onClick={()=>navigate(item.id)}><Icon size={21} aria-hidden="true"/><span>{item.label}</span></Button>;})}
          <Button data-selection-key="ask-ai" disabled={needsProfile} variant="tertiary" aria-label="Ask AI" onClick={()=>setAiOpen(true)}><Sparkles size={21} aria-hidden="true"/><span>Ask AI</span></Button>
        </SelectionIndicator>
      </nav>
      <div className="sidebar-account">
        <div className="account-identity" title={store.state?.displayName}>
          <span className="account-avatar" aria-hidden="true">{store.state?initials(store.state.displayName):''}</span>
          <span className="account-name">{accountHead}<wbr/>{accountTail}</span>
        </div>
        <Button variant="tertiary" size="sm" className="account-signout" title="Sign out" onClick={()=>void onLogout()}><LogOut size={18} aria-hidden="true"/><span className="account-signout-label">Sign out</span></Button>
      </div>
    </aside>
    <main id="main-content" className="main-content" tabIndex={-1}>
      <div className="topbar">
        <span className="topbar-brand" aria-hidden="true"><Brand size={24}/><span>Nutrition</span></span>
        {/* The Dashboard says on its own card that its saved figures are being checked. */}
        <TopbarActivity active={store.isActivityActive&&!(page==='today'&&!!store.state&&store.checkingServer)}/>
        {needsProfile&&<Button variant="tertiary" size="icon" className="topbar-signout" aria-label="Sign out" title="Sign out" onClick={()=>void onLogout()}><LogOut size={20} aria-hidden="true"/></Button>}
        <Button disabled={needsProfile} variant="tertiary" size="icon" className="topbar-ai" aria-label="Ask AI" title="Ask AI" onClick={()=>setAiOpen(true)}><Sparkles size={20} aria-hidden="true"/></Button>
      </div>
      <SyncStatus store={store}/>
      <UndoToastHost/>
      <PwaUpdateNotice/>
      <ConnectionFeedback message={store.error} drain={store.drain} refresh={store.refresh}/>
      {store.state&&<ConflictReview key={store.state.id} store={store}/>}
      {store.state&&authReady&&!needsProfile&&<FoodScanInbox key={user} accountId={user} zone={store.state.profile?.timeZone} energyUnit={unitsFor(store.state.settings).energy} show={page==='today'||page==='food'} onOpen={(date,step)=>openFood(date,undefined,step==='scan'?'ai':'search',null,undefined,undefined,step)}/>}
      {!store.state?<OpeningDiary page={outline} online={online} onSignOut={()=>void onLogout()}/>:<Suspense fallback={<PageSkeleton page={needsProfile?'coach':outline} label="Opening this page…"/>}><MotionScene sceneKey={needsProfile?'coach':page} depth={behindTile?1:0}>
        {pageContent}
      </MotionScene></Suspense>}
      {store.state&&<>
        {foodMounted.current&&<Suspense fallback={null}><LogFood key={`${foodDate}:${foodEditing?.id??'new'}:${foodInitialTab}:${foodInitialStep}:${foodInitialTime??''}:${foodInitialQuickAdd?JSON.stringify(foodInitialQuickAdd):''}:${foodInitialAiDescription??''}`} open={foodOpen} store={store} date={foodDate} editing={foodEditing} initialTab={foodInitialTab} initialStep={foodInitialStep} initialAi={foodInitialTab==='ai'} onReady={()=>foodOpening.current?.()} initialTime={foodInitialTime} initialQuery={foodInitialQuery} initialQuickAdd={foodInitialQuickAdd} initialAiDescription={foodInitialAiDescription} restoreFocus={foodReturnFocus} onClose={()=>setFoodOpen(false)} onSaved={()=>{setFoodOpen(false);setFoodDate(foodDate);requestPage(foodSavedPage);}}/></Suspense>}
        {(isNativeApp()||hasPwaIncoming)&&authReady&&!needsProfile&&store.state&&<Suspense fallback={null}><IncomingPhoto key={user} accountId={user} displayName={store.state.displayName} initialDate={activeDate} blocked={foodOpen||weightOpen} onAttached={day=>openFood(day,undefined,'ai',null)}/></Suspense>}
        {weightMounted.current&&<Suspense fallback={null}><WeightEntryDialog open={weightOpen} store={store} date={weightDate} initial={weightEditing} initialWeightKg={weightInitialKg} restoreFocus={weightReturnFocus} onClose={()=>setWeightOpen(false)}/></Suspense>}
        {copyMounted.current&&<Suspense fallback={null}><CopyDayDialog open={copyOpen} store={store} sourceDate={copyDate} entries={copyEntries} restoreFocus={copyReturnFocus} onClose={()=>setCopyOpen(false)}/></Suspense>}
      </>}
      <AiAssistantLauncher isOpen={aiOpen} onClose={()=>setAiOpen(false)} onActions={handleAiActions} surface={page} units={store.state?unitsFor(store.state.settings):undefined}/>
    </main>
    <ActionSheet isOpen={showAddSheet} onClose={()=>setShowAddSheet(false)} restoreFocus={addReturnFocus} title="Add" subtitle={`${selectedEntryDate===activeDate?'Today · ':''}${longDate(selectedEntryDate)}`} options={addOptions}/>
  </div></ProfileClockProvider>;
}

export default function App({onUsable}:{onUsable?:()=>void}={}){
  const [user,updateUser]=useState<string|null>();
  const setUser=useCallback((id:string|null)=>{setApiAccount(id);updateUser(id);},[]);
  const [sessionExpired,setSessionExpired]=useState(false);
  // Same as an expired session found at startup: return to sign-in without the signed-out marker
  // or clearing the account, so its saved local work syncs after the user signs in again.
  const expireSession=useCallback(()=>{resetGoogleHealthState();setSessionExpired(true);setUser(null);},[setUser]);
  useEffect(()=>{clearApiCooldowns();},[user]);
  const [authReady,setAuthReady]=useState(false);
  const [pwaShareIssue,setPwaShareIssue]=useState('');
  const [localDatabaseError,setLocalDatabaseError]=useState(getLocalDatabaseFailure);
  useEffect(()=>{
    const onDatabaseFailure=(event:Event)=>setLocalDatabaseError((event as CustomEvent<string>).detail||getLocalDatabaseFailure());
    window.addEventListener('nutrition-local-database-error',onDatabaseFailure);
    setLocalDatabaseError(getLocalDatabaseFailure());
    return()=>window.removeEventListener('nutrition-local-database-error',onDatabaseFailure);
  },[]);
  useEffect(()=>{
    const drain=()=>{void drainPendingPushRevocations().catch(()=>{});};
    drain();
    window.addEventListener('online',drain);
    window.addEventListener('focus',drain);
    return()=>{
      window.removeEventListener('online',drain);
      window.removeEventListener('focus',drain);
    };
  },[]);
  useEffect(()=>{
    let active=true;
    void (async()=>{
      try{
        const shortcut=captureNutritionShortcut(window.location.href,window.localStorage);
        if(shortcut)window.history.replaceState(null,'',shortcut.cleanUrl);
      }catch{/* Keep the original shortcut URL if browser storage is blocked. */}
      const params=typeof window!=='undefined'?new URLSearchParams(window.location.search):null;
      const pwaShare=params?.get('pwaShare');
      if(pwaShare){
        const cleaned=new URL(window.location.href);
        cleaned.searchParams.delete('pwaShare');
        window.history.replaceState(null,'',cleaned.pathname+cleaned.search+cleaned.hash);
        if(pwaShare==='1')window.dispatchEvent(new Event(PWA_SHARE_READY));
        else if(pwaShare==='too-large')setPwaShareIssue('The shared photo is larger than the 20 MB limit. Choose a smaller photo.');
        else if(pwaShare==='error')setPwaShareIssue('The shared photo could not be saved on this device. Try sharing it again.');
        else setPwaShareIssue('The shared file could not be read as a JPEG, PNG, or WebP meal photo.');
      }
      if(params?.has('auth')){
        try{localStorage.removeItem('nutrition-signed-out');}catch{}
        const cleanUrl=window.location.pathname+(window.location.hash||'');
        window.history.replaceState(null,'',cleanUrl);
      }
      if(localStorage.getItem('nutrition-signed-out')==='1'){setUser(null);setAuthReady(true);return;}
      const previous=localStorage.getItem('nutrition-account');let cached=false;
      const finishHydration=measurePerformance('startup.hydration');
      const validation=api<{id:string;displayName?:string}>('/auth/me');
      // Attach a rejection handler while local storage is opening; validation proceeds in parallel.
      void validation.catch(()=>{});
      try{cached=!!previous&&!!await hydrateAccount(previous);}catch{/* Try the server if local storage is unavailable. */}
      finally{finishHydration();}
      const sameSessionAccount=previous!=null&&document.cookie.split(';').some(cookie=>cookie.trim()===`nutrition-account-hint=${previous}`);
      const canOpenCache=canOpenFromCache({cached,sameSessionAccount,online:navigator.onLine,native:isNativeApp()});
      if(active&&canOpenCache)setUser(previous);
      try{
        const account=await validation;
        if(active&&localStorage.getItem('nutrition-signed-out')!=='1'){
          if(previous!==account.id)resetGoogleHealthState();
          localStorage.setItem('nutrition-account',account.id);setUser(account.id);setAuthReady(true);
        }
      }catch(ex){if(active){if(!canOpenCache||(ex instanceof ApiError&&[401,403].includes(ex.status))){resetGoogleHealthState();setUser(null);}else setUser(previous);setAuthReady(true);}}
    })();
    return()=>{active=false;};
  },[]);
  useEffect(()=>{
    if(user===undefined)return;
    return watchTheme(!!user);
  },[user]);

  const logout=useCallback(async()=>{// One per account: a new one would redraw the open page.
    resetGoogleHealthState();
    clearAccountHydration();
    if(user){
      try{
        const deviceId=getOrCreatePushDeviceId();
        const credential=await readPushDeviceCredential(user,deviceId);
        if(credential){
          await savePushRevocation(user,deviceId,credential.fcmToken);
          await disableLocalPushForPlatform().catch(()=>{});
          await drainPendingPushRevocations({signal:AbortSignal.timeout(3000)});
        }
      }catch{/* Keep the exact account/device/token revocation for a later retry. */}
      await clearNativeBackgroundOutbox(user);
    }
    if(isNativeApp())await import('./lib/nativeWidget').then(module=>module.clearNativeWidgetSummary()).catch(()=>{});
    // A shared photo waiting for review is device-wide; never offer it to the next account.
    await import('./lib/pwaIncomingClient').then(module=>module.discardPwaIncomingImage()).catch(()=>{});
    try{clearPendingNutritionShortcut(window.localStorage);}catch{/* The action cannot be retained when browser storage is blocked. */}
    localStorage.setItem('nutrition-signed-out','1');
    localStorage.removeItem('nutrition-account');
    setUser(null);
    try{await api('/auth/logout',{},undefined,user?{headers:{'X-Nutrition-Account':user}}:undefined);}catch{/* Explicit signed-out marker prevents an offline logout from reopening via an old cookie. */}
  },[user]);
  if(user===undefined)return <StartupScreen/>;
  return <>
    {localDatabaseError&&<CardFeedback title="Local storage unavailable" message={localDatabaseError}/>}
    {pwaShareIssue&&<CardFeedback title="Shared photo unavailable" message={pwaShareIssue} action={{label:'Dismiss',onClick:()=>setPwaShareIssue('')}}/>}
    <ForegroundNotificationHandler userId={user} authReady={authReady}/>
    {user?<Workspace key={user} user={user} authReady={authReady} onLogout={logout} onUsable={onUsable} onSessionExpired={expireSession}/>:<Auth sessionExpired={sessionExpired} onLogin={id=>{localStorage.removeItem('nutrition-signed-out');setUser(id);void drainPendingPushRevocations().catch(()=>{});}}/>}
  </>;
}
