import {lazy} from 'react';
import {loadSplitModule} from '../lib/splitModules';
import {runWhenIdle} from '../lib/idleQueue';
import {warmAiAssistant} from './AiAssistantLauncher';
import {detailCards} from './dashboard/DetailPage';
import {lazyCard} from './ui/LazyCard';
import {lazyDialog} from './ui/lazyDialog';
import {PageSkeleton} from './ui/PageSkeletons';

// The Dashboard is in the first bundle; the other views are fetched while it is idle and precached for offline use.
export const FoodDiary=lazyCard({name:'FoodDiary',title:'Food Log',outline:<PageSkeleton page="food" label="Opening Food Log…"/>,load:()=>import('./FoodDiary').then(module=>module.FoodDiary)});
export const Coach=lazyCard({name:'Coach',title:'Coach',outline:<PageSkeleton page="coach" label="Opening Coach…"/>,load:()=>import('./Coach').then(module=>module.Coach)});
export const BodyPhotos=lazyCard({name:'PhysiquePhotos',title:'Body',outline:<PageSkeleton page="detail" label="Opening Body…"/>,load:()=>import('./PhysiquePhotos').then(module=>module.PhysiquePhotos)});
export const FoodScanInbox=lazyCard({name:'FoodScanInbox',load:()=>import('./FoodScanInbox').then(module=>module.FoodScanInbox)});
export const Settings=lazy(()=>import('./Settings').then(module=>({default:module.Settings})));
export const IncomingPhoto=lazy(()=>import('./IncomingPhoto').then(module=>({default:module.IncomingPhoto})));
// The dialogs mount on first use; the code of the food and weight ones is warmed once the app is idle.
export const LogFood=lazyDialog(()=>loadSplitModule('LogFood',()=>import('./LogFood')).then(module=>module.LogFood));
export const WeightEntryDialog=lazyDialog(()=>loadSplitModule('WeightEntryDialog',()=>import('./WeightEntryDialog')).then(module=>module.WeightEntryDialog));
export const CopyDayDialog=lazyDialog(()=>import('./CopyDayDialog').then(module=>module.CopyDayDialog));

/** Prepares everything the Dashboard leads to, nearest first: the Food Log and what the Add button opens, then the tiles' pages. */
export const warmPages=()=>runWhenIdle([
  FoodDiary.preload,LogFood.preload,WeightEntryDialog.preload,...detailCards.map(card=>card.preload),BodyPhotos.preload,Coach.preload,warmAiAssistant,
],1000);
