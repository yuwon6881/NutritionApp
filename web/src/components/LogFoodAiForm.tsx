import {useCallback, useEffect, useRef, useState} from 'react';
import {Camera, Lightbulb, LoaderCircle, MessageSquareText, Plus, ScanText, Sparkles} from 'lucide-react';
import type {FoodScanDraft} from '../lib/foodScans';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {AiCaptureButtons, AiPhotoPicker} from './AiPhotoPicker';
import {AiPhotoPreview} from './AiPhotoPreview';
import {AiProgress} from './AiProgress';
import {TextArea} from './ui/Field';
import {SegmentedControl} from './ui/SegmentedControl';
import {Form} from './ui/Form';
import {ModalBack} from './ui/modalParts';
import {backCoordinator} from '../lib/appHistory';
import {isNativeApp} from '../lib/nativeApp';
import type {AiMode, PendingBarcode} from './useFoodScanDraft';
import './ai-logging.css';

const modes = [
  {value: 'description', label: 'Describe', hint: 'Type what you ate', ariaLabel: 'Describe meal', Icon: MessageSquareText},
  {value: 'photo', label: 'Photo', hint: 'Show your plate', ariaLabel: 'Meal photo', Icon: Camera},
  {value: 'label', label: 'Label', hint: 'Read a package', ariaLabel: 'Nutrition label', Icon: ScanText},
] as const;

const useIsMobile = () => {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return isNativeApp() || !!window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 640;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const check = () => {
      setIsMobile(isNativeApp() || !!window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 640);
    };
    window.addEventListener('resize', check);
    const media = window.matchMedia?.('(pointer: coarse)');
    media?.addEventListener('change', check);
    return () => {
      window.removeEventListener('resize', check);
      media?.removeEventListener('change', check);
    };
  }, []);

  return isMobile;
};

/** AI logging from a description, meal photo, or nutrition label; results stay editable drafts. */
export function LogFoodAiForm({
  date,
  busy:shownBusy,
  preparingPhoto=false,
  pending:actionPending=shownBusy||preparingPhoto,
  pendingBarcode,
  mode,
  onModeChange,
  description,
  onDescriptionChange,
  photo,
  onPhotoFile,
  onClearPhoto,
  hasSavedReview,
  scanDraft,
  storageError,
  error='',
  onSubmit,
  onStartAnother,
  onBackToBarcode,
  onQuickAdd,
  autoCapture=false,
  onAutoCaptureDone,
}:{
  autoCapture?:boolean;
  onAutoCaptureDone?:()=>void;
  date:string;
  busy:boolean;
  preparingPhoto?:boolean;
  pending?:boolean;
  pendingBarcode?:PendingBarcode;
  mode:AiMode;
  onModeChange:(mode:AiMode)=>void;
  description:string;
  onDescriptionChange:(value:string)=>void;
  photo:string|null;
  onPhotoFile:(file:File)=>void;
  onClearPhoto?:()=>void;
  hasSavedReview:boolean;
  scanDraft:FoodScanDraft|null;
  storageError:string;
  error?:string;
  onSubmit:()=>void;
  /** Offered while a scan runs: it carries on in the background and the form is free again. */
  onStartAnother?:()=>void;
  onBackToBarcode:()=>void;
  onQuickAdd?:()=>void;
}){
  // The action reports busy after a short delay; a request already sent is running, not waiting to be resumed.
  const busy=shownBusy||actionPending&&scanDraft?.status==='submitted';
  const pending=actionPending||scanDraft?.status==='submitted';
  const isMobile = useIsMobile();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Optional details stay out of the way until asked for, but never hide text already typed.
  const [detailsOpen, setDetailsOpen] = useState(() => !isMobile || description.trim().length > 0);
  useEffect(() => {
    if (description.trim()) setDetailsOpen(true);
  }, [description]);
  const cameraActiveRef = useRef(false);
  const unregisterCameraBack = useRef<(() => void) | null>(null);

  const disarmCameraGuard = useCallback(() => {
    cameraActiveRef.current = false;
    if (unregisterCameraBack.current) {
      unregisterCameraBack.current();
      unregisterCameraBack.current = null;
    }
  }, []);

  const armCameraGuard = useCallback(() => {
    if (cameraActiveRef.current || !isMobile || typeof window === 'undefined') return;
    cameraActiveRef.current = true;
    unregisterCameraBack.current = backCoordinator().register(() => {
      disarmCameraGuard();
    });
    const onFocus = () => {
      window.setTimeout(disarmCameraGuard, 350);
    };
    window.addEventListener('focus', onFocus, { once: true });
  }, [disarmCameraGuard, isMobile]);

  useEffect(() => {
    return () => {
      disarmCameraGuard();
    };
  }, [disarmCameraGuard]);

  useEffect(() => {
    const input = fileInputRef.current;
    if (!input) return;
    const onCancel = (e: Event) => {
      e.stopPropagation();
      disarmCameraGuard();
    };
    input.addEventListener('cancel', onCancel);
    return () => input.removeEventListener('cancel', onCancel);
  }, [disarmCameraGuard]);

  const triggerCamera = () => {
    const input = fileInputRef.current;
    if (!input || pending) return;
    armCameraGuard();
    input.setAttribute('capture', 'environment');
    input.click();
  };

  // After a barcode no provider knows, open the label camera at once. A browser may refuse a
  // programmatic camera open without a fresh tap, so the Take photo button stays as the fallback.
  useEffect(() => {
    if (!autoCapture) return;
    onAutoCaptureDone?.();
    if (isMobile && mode === 'label' && !photo) triggerCamera();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCapture]);

  const triggerGallery = () => {
    const input = fileInputRef.current;
    if (!input || pending) return;
    armCameraGuard();
    input.removeAttribute('capture');
    try {
      input.click();
    } finally {
      if (isMobile) {
        input.setAttribute('capture', 'environment');
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    disarmCameraGuard();
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) onPhotoFile(file);
  };


  const inputMatchesDraft = scanDraft?.date === date
    && scanDraft.mode === mode
    && (mode === 'description' ? scanDraft.description === description : scanDraft.imageBase64 === photo);
  const failed = inputMatchesDraft && scanDraft?.status === 'failed' && !!scanDraft.error;
  const interrupted = failed && scanDraft?.error === 'Upload interrupted. Try again.';
  const activeError = busy ? '' : (error || (failed ? scanDraft!.error! : ''));
  const photoInputLabel = mode === 'label' ? 'Photograph the nutrition label' : 'Photograph your food';
  const failedTitle = mode === 'label' ? 'Could not read label'
    : mode === 'photo' ? 'Could not analyze photo'
    : 'Could not estimate meal';
  const submitLabel = busy ? (mode === 'label' ? 'Analyzing label…' : 'Analyzing meal…')
    : hasSavedReview ? 'Review saved analysis'
    : failed ? (interrupted ? 'Retry analysis' : 'Try again')
    : scanDraft?.status === 'submitted' ? 'Resume analysis'
    : mode === 'label' ? 'Analyze label' : 'Analyze meal';

  const photoMode = mode === 'description' ? null : mode;
  const submitted = scanDraft?.status === 'submitted';
  // Until there is something to send, taking or choosing the photo is the step's one action.
  const awaitingPhoto = !!photoMode && !photo && !hasSavedReview && !submitted;

  return <Form onSubmit={onSubmit} className="ai-logging-form">
    {pendingBarcode ? <>
      <ModalBack label="Back to barcode" onClick={onBackToBarcode}/>
      <div className="ai-barcode-context">
        <span className="modal-mark" aria-hidden="true"><ScanText size={20}/></span>
        <div><h3>Scan nutrition label</h3><p>Barcode {pendingBarcode.code}</p></div>
      </div>
    </> : <>
      <h3 className="sr-only">Analyze meal</h3>
      <div className="ai-modes" data-hidden={pending || undefined} inert={pending || undefined}><SegmentedControl<AiMode>
        id="ai-log-mode"
        layout="equal"
        className="ai-mode-choice"
        label="How would you like to log?"
        value={mode}
        onChange={value => { if (!pending) onModeChange(value); }}
        options={modes.map(({value, label, hint, ariaLabel, Icon}) => ({
          value, ariaLabel, disabled: pending && mode !== value,
          label: <><Icon size={20} aria-hidden="true"/><span className="ai-mode-text"><span>{label}</span><small aria-hidden="true">{hint}</small></span></>,
        }))}
      /></div>
    </>}

    <div className="ai-stage" data-mode={mode} data-state={busy ? 'working' : photoMode && !photo ? 'empty' : 'ready'}>
      <div className="ai-stage-main">
        {mode === 'description' && <div className={busy ? 'ai-description-field is-analyzing' : 'ai-description-field'} aria-busy={busy || undefined}>
          <TextArea
            id="ai-meal-description"
            name="description"
            disabled={pending}
            required
            label="Meal description and portions"
            maxLength={3000}
            value={description}
            onChange={event => onDescriptionChange(event.target.value)}
            placeholder="150 g coconut rice, one egg, sambal, cucumber, peanuts…"
          />
          {busy && <span className="ai-description-progress" aria-hidden="true" />}
        </div>}
        {photoMode && <>
          <label htmlFor="ai-photo-input" className="file-input-label sr-only">
            <span>{photoInputLabel}</span>
          </label>
          <input
            ref={fileInputRef}
            id="ai-photo-input"
            name="photo"
            type="file"
            accept="image/*"
            aria-label={photoInputLabel}
            capture={isMobile ? 'environment' : undefined}
            disabled={pending}
            className="accessible-native-file"
            tabIndex={-1}
            onChange={handleFileChange}
          />
          {photo
            ? <AiPhotoPreview photo={photo} mode={photoMode} busy={busy} pending={pending} isMobile={isMobile} onCamera={triggerCamera} onGallery={triggerGallery} onClear={onClearPhoto}/>
            : <AiPhotoPicker mode={photoMode} isMobile={isMobile} pending={pending} preparing={preparingPhoto} onCamera={triggerCamera} onGallery={triggerGallery} onFile={onPhotoFile}/>}
        </>}
      </div>

      <div className="ai-stage-side">
        {mode === 'description' && !pending && !activeError && <p className="ai-tip"><Lightbulb size={16} aria-hidden="true"/>Amounts, sauces and drinks make the estimate closer.</p>}
        {photoMode && (photo || description.trim()) && (detailsOpen ? (
          <div className={busy ? 'ai-details-field is-analyzing' : 'ai-details-field'}>
            <TextArea
              id="ai-photo-details"
              name="details"
              disabled={pending}
              label="Additional details (optional)"
              rows={2}
              maxLength={3000}
              value={description}
              onChange={event => onDescriptionChange(event.target.value)}
              placeholder={mode === 'photo' ? 'e.g. dish name, large bowl, extra oil/sauce, or half eaten' : 'e.g. per-serving column or 2 servings eaten'}
            />
          </div>
        ) : !pending && (
          <Button type="button" variant="tertiary" size="sm" className="ai-details-toggle" onClick={() => setDetailsOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            Add details
          </Button>
        ))}
        {!storageError && !activeError && submitted && <AiProgress mode={mode} active={busy}/>}
        {!storageError && !activeError && hasSavedReview && (
          <CardFeedback tone="success" title="Analysis ready" message="Your saved estimate is ready to review." />
        )}
        {photo && preparingPhoto && <p className="ai-form-hint" role="status"><LoaderCircle size={15} className="spin-icon" aria-hidden="true" /><span>Preparing photo…</span></p>}
        {busy && (mode === 'description' || !photo) && (
          <span className="sr-only" role="status">
            {mode === 'label' ? 'Analyzing label…' : 'Analyzing meal…'}
          </span>
        )}
        {storageError && <CardFeedback tone="error" title="Could not save on this device" message={storageError} />}
        {!storageError && activeError && (
          interrupted && !error
            ? <CardFeedback tone="warning" title="Upload interrupted" message="Your photo is saved on this device. Retry to resume." />
            : <CardFeedback
                tone="error"
                title={failedTitle}
                message={activeError}
                action={!interrupted && onQuickAdd ? { label: 'Quick add', onClick: onQuickAdd } : undefined}
              />
        )}
        {photoMode && !photo && !awaitingPhoto && isMobile && <div className="ai-capture-inline"><AiCaptureButtons pending={pending} primary={false} onCamera={triggerCamera} onGallery={triggerGallery}/></div>}
      </div>
    </div>

    {(!awaitingPhoto || isMobile) && <div className="modal-actions">
      {awaitingPhoto ? <AiCaptureButtons pending={pending} primary onCamera={triggerCamera} onGallery={triggerGallery}/> : <>
        {onStartAnother && !storageError && submitted && (
          <Button type="button" variant="secondary" onClick={onStartAnother}>
            {mode === 'description' ? 'Describe another' : 'Scan another'}
          </Button>
        )}
        <Button variant="primary" className={busy ? 'is-working' : undefined} disabled={actionPending || !!storageError} type="submit">
          {busy ? <LoaderCircle size={18} className="spin-icon" aria-hidden="true" /> : !failed && !hasSavedReview && !submitted && <Sparkles size={18} aria-hidden="true"/>}
          {submitLabel}
        </Button>
      </>}
    </div>}
  </Form>;
}
