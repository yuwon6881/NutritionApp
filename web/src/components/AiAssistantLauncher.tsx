import {lazy,Suspense,useEffect,useState,type ComponentProps} from 'react';
import type {AiAssistantPanel as Panel} from './AiAssistantPanel';
import {loadSplitModule} from '../lib/splitModules';
import {Modal} from './ui/Modal';
import {SkeletonChat,SkeletonRegion} from './ui/Skeleton';
import './AiAssistantLauncher.css';

export const warmAiAssistant=()=>loadSplitModule('AiAssistantPanel',()=>import('./AiAssistantPanel'));
const AiAssistantPanel=lazy(()=>warmAiAssistant().then(module=>({default:module.AiAssistantPanel})));

/** Show the dialog immediately even when the offline chunk has not loaded yet. */
export function AiAssistantLauncher(props:Omit<ComponentProps<typeof Panel>,'headerTarget'>){
  const [headerTarget,setHeaderTarget]=useState<HTMLSpanElement|null>(null);
  const [hasOpened,setHasOpened]=useState(false);
  useEffect(()=>{ if(props.isOpen)setHasOpened(true); },[props.isOpen]);
  return <Modal open={props.isOpen} keepMounted={hasOpened} title="Ask AI" width="lg" className="ai-assistant-modal" onClose={props.onClose}
    headerActions={<span ref={setHeaderTarget}/>}>
    <Suspense fallback={<SkeletonRegion label="Loading conversation…" className="ai-assistant-opening"><SkeletonChat/></SkeletonRegion>}>
      {(props.isOpen||hasOpened)&&<AiAssistantPanel {...props} headerTarget={headerTarget}/>}
    </Suspense>
  </Modal>;
}
