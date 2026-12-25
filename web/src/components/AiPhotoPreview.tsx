import {Camera, Images, UploadCloud, X} from 'lucide-react';
import {Button} from './ui/Button';
import {ScanOverlay} from './ui/ScanOverlay';

/** The chosen photo. A label is shown whole, so its table is never cropped out of the preview. */
export function AiPhotoPreview({photo,mode,busy,pending,isMobile,onCamera,onGallery,onClear}:{
  photo:string;
  mode:'photo'|'label';
  busy:boolean;
  pending:boolean;
  isMobile:boolean;
  onCamera:()=>void;
  onGallery:()=>void;
  onClear?:()=>void;
}){
  const label=mode==='label';
  const src=`data:image/jpeg;base64,${photo}`;
  return <figure className={`ai-photo-preview${busy?' is-scanning':''}`} data-mode={mode}>
    {label&&<span className="ai-photo-backdrop" style={{backgroundImage:`url("${src}")`}} aria-hidden="true"/>}
    <img src={src} alt={label?'Selected nutrition label photo':'Selected meal photo'}/>
    <ScanOverlay active={busy} reading={label} label={label?'Reading label':'Scanning meal'}/>
    {!busy&&<div className="ai-photo-preview-bar">
      {isMobile?<>
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={onCamera}><Camera size={16} aria-hidden="true"/><span>Retake</span></Button>
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={onGallery}><Images size={16} aria-hidden="true"/><span>Replace</span></Button>
      </>:<Button type="button" variant="secondary" size="sm" disabled={pending} onClick={onGallery}><UploadCloud size={16} aria-hidden="true"/><span>Change photo</span></Button>}
      {onClear&&<Button type="button" variant="secondary" size="icon" className="ai-photo-remove" disabled={pending} onClick={onClear} aria-label="Remove photo" title="Remove photo"><X size={17} aria-hidden="true"/></Button>}
    </div>}
  </figure>;
}
