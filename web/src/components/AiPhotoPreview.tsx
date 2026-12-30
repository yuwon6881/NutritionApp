import type {ReactNode} from 'react';
import {X} from 'lucide-react';
import {Button} from './ui/Button';

/**
 * The chosen photo, the same size before, during and after the request. A label is shown whole, so its
 * table is never cropped out. Nothing is drawn over the picture while an answer is awaited, because the
 * app does not know what the AI has found or how far it is; `AiProgress` under it carries the words.
 * Once the photo is sent its own controls leave, and what was sent stays as it was.
 */
export function AiPhotoPreview({photo,mode,pending,isMobile,onCamera,onGallery,onClear,children}:{
  photo:string;
  mode:'photo'|'label';
  pending:boolean;
  isMobile:boolean;
  onCamera:()=>void;
  onGallery:()=>void;
  onClear?:()=>void;
  /** An optional step that belongs to the photo, on the leading side of its actions. */
  children?:ReactNode;
}){
  return <>
    <figure className="ai-photo-preview" data-mode={mode}>
      <img src={`data:image/jpeg;base64,${photo}`} alt={mode==='label'?'Selected nutrition label photo':'Selected meal photo'}/>
      {!pending&&onClear&&<Button type="button" variant="tertiary" size="icon" className="ai-photo-remove" onClick={onClear} aria-label="Remove photo" title="Remove photo"><X size={16} aria-hidden="true"/></Button>}
    </figure>
    {!pending&&<div className="ai-photo-actions">
      {children}
      <span>
        {isMobile?<>
          <Button type="button" variant="tertiary" size="sm" onClick={onCamera}>Retake</Button>
          <Button type="button" variant="tertiary" size="sm" onClick={onGallery}>Replace</Button>
        </>:<Button type="button" variant="tertiary" size="sm" onClick={onGallery}>Change photo</Button>}
      </span>
    </div>}
  </>;
}
