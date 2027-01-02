import {RefreshCw} from 'lucide-react';
import {useMobilePwa} from './MobilePwa';
import {TopbarPill} from './TopbarPill';
import './pwa-update-pill.css';

/**
 * A new version of the web app, offered from the top bar: nothing on the page moves for it, and it stays in reach while
 * the page scrolls. It waits quietly, because the next launch brings the new version anyway.
 */
export function PwaUpdatePill(){
  const {updateReady,updating,updateApp}=useMobilePwa();
  const words=updating?'Updating':'Update';
  return <>
    <span className="sr-only" role="status">{updateReady?updating?'Updating the app':'App update ready':''}</span>
    {updateReady&&<TopbarPill className="update-pill" tone="quiet" aria-label={`${words} app`} title="Reload into the new version" aria-disabled={updating||undefined} onClick={updating?undefined:updateApp}>
      <RefreshCw size={16} className="update-pill-mark" aria-hidden="true"/><span className="update-pill-words">{words}</span>
    </TopbarPill>}
  </>;
}
