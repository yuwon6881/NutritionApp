import {useCallback, useEffect, useRef, useState} from 'react';
import {ArrowLeft, Camera, Clock, Images, LoaderCircle, MessageSquareText, Plus, ScanText, UploadCloud, X} from 'lucide-react';
import type {FoodScanDraft} from '../lib/foodScans';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {AiPhotoPicker} from './AiPhotoPicker';
import {TextArea} from './ui/Field';
import {SegmentedControl} from './ui/SegmentedControl';
import {Form} from './ui/Form';
import {ScanOverlay} from './ui/ScanOverlay';
import {backCoordinator} from '../lib/appHistory';
import {isNativeApp} from '../lib/nativeApp';
import type {AiMode, PendingBarcode} from './useFoodScanDraft';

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
  busy,
  preparingPhoto=false,
  pending:actionPending=busy||preparingPhoto,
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
  const pending=actionPending||scanDraft?.status==='submitted';
  const isMobile = useIsMobile();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Optional details stay out of the way until asked for, but never hide text already typed.
  const [detailsOpen, setDetailsOpen] = useState(() => description.trim().length > 0);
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

  const handleCancel = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    disarmCameraGuard();
  };

  const inputMatchesDraft = scanDraft?.date === date
    && scanDraft.mode === mode
    && (mode === 'description' ? scanDraft.description === description : scanDraft.imageBase64 === photo);
  const failed = inputMatchesDraft && scanDraft?.status === 'failed' && !!scanDraft.error;
  const interrupted = failed && scanDraft?.error === 'Upload interrupted. Try again.';
  const activeError = busy ? '' : (error || (failed ? scanDraft!.error! : ''));
  const failedTitle = mode === 'label' ? 'Could not read label'
    : mode === 'photo' ? 'Could not analyze photo'
    : 'Could not estimate meal';
  const submitLabel = busy ? (mode === 'label' ? 'Analyzing label…' : 'Analyzing meal…')
    : hasSavedReview ? 'Review saved analysis'
    : failed ? (interrupted ? 'Retry analysis' : 'Try again')
    : scanDraft?.status === 'submitted' ? 'Resume analysis'
    : mode === 'label' ? 'Analyze label' : 'Analyze meal';

  return <Form onSubmit={onSubmit} className="ai-logging-form">
    {pendingBarcode && <>
      <div className="editor-back-nav">
        <Button type="button" variant="tertiary" size="sm" className="subpage-back-button" onClick={onBackToBarcode}><ArrowLeft size={16} aria-hidden="true"/>Back to barcode</Button>
      </div>
      <div className="ai-barcode-context">
        <h3>Scan nutrition label</h3>
        <p>Barcode {pendingBarcode.code}</p>
      </div>
    </>}
    {!pendingBarcode && <h3>Analyze meal</h3>}
    {!pendingBarcode && (
      <SegmentedControl<AiMode>
        id="ai-log-mode"
        layout="equal"
        className="ai-mode-choice"
        label="How would you like to log?"
        value={mode}
        onChange={value => { if (!pending) onModeChange(value); }}
        options={[
          {value:'description', label:<><MessageSquareText size={18} aria-hidden="true"/><span>Describe</span></>, ariaLabel:'Describe meal', disabled:pending&&mode!=='description'},
          {value:'photo', label:<><Camera size={18} aria-hidden="true"/><span>Photo</span></>, ariaLabel:'Meal photo', disabled:pending&&mode!=='photo'},
          {value:'label', label:<><ScanText size={18} aria-hidden="true"/><span>Label</span></>, ariaLabel:'Nutrition label', disabled:pending&&mode!=='label'},
        ]}
      />
    )}

    {mode === 'description' && (
      <div className={busy ? 'ai-description-field is-analyzing' : 'ai-description-field'} aria-busy={busy || undefined}>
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
      </div>
    )}

    {mode !== 'description' && (
      <>
        <label htmlFor="ai-photo-input" className="file-input-label sr-only">
          <span>{mode === 'label' ? 'Photograph the nutrition label' : 'Photograph your food'}</span>
        </label>
        <input
          ref={fileInputRef}
          id="ai-photo-input"
          name="photo"
          type="file"
          accept="image/*"
          aria-label={mode === 'label' ? 'Photograph the nutrition label' : 'Photograph your food'}
          capture={isMobile ? 'environment' : undefined}
          disabled={pending}
          className="accessible-native-file"
          tabIndex={-1}
          onChange={handleFileChange}
        />

        {!photo ? (
          <AiPhotoPicker isMobile={isMobile} pending={pending} onCamera={triggerCamera} onGallery={triggerGallery} onFile={onPhotoFile} />
        ) : (
          <div className="ai-photo-card">
            <figure className={busy ? 'ai-photo-preview is-scanning' : 'ai-photo-preview'}>
              <div className="ai-photo-image-frame">
                <img
                  src={`data:image/jpeg;base64,${photo}`}
                  alt={mode === 'label' ? 'Selected nutrition label photo' : 'Selected meal photo'}
                />
                <ScanOverlay active={busy} label={mode === 'label' ? 'Reading label' : 'Scanning meal'} />
                {onClearPhoto && !busy && (
                  <Button
                    type="button"
                    variant="tertiary"
                    size="icon"
                    className="ai-photo-overlay-remove"
                    disabled={pending}
                    onClick={onClearPhoto}
                    aria-label="Remove photo"
                    title="Remove photo"
                  >
                    <X size={15} aria-hidden="true" />
                  </Button>
                )}
              </div>
              <div className="ai-photo-preview-bar">
                <div className="ai-photo-actions-row">
                  <div className="ai-photo-action-group">
                    {isMobile ? (
                      <>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="ai-photo-action-btn"
                          disabled={pending}
                          onClick={triggerCamera}
                        >
                          <Camera size={14} aria-hidden="true" />
                          <span>Retake</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="ai-photo-action-btn"
                          disabled={pending}
                          onClick={triggerGallery}
                        >
                          <Images size={14} aria-hidden="true" />
                          <span>Replace</span>
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="ai-photo-action-btn"
                        disabled={pending}
                        onClick={triggerGallery}
                      >
                        <UploadCloud size={14} aria-hidden="true" />
                        <span>Change photo</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </figure>
          </div>
        )}

        {detailsOpen ? (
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
        ) : (
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            className="ai-details-toggle"
            disabled={pending}
            onClick={() => setDetailsOpen(true)}
          >
            <Plus size={16} aria-hidden="true" />
            Add details
          </Button>
        )}
      </>
    )}

    {!storageError && !activeError && hasSavedReview && (
      <CardFeedback tone="success" title="Analysis ready" message="Your saved estimate is ready to review." />
    )}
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
    <div className="modal-actions">
      {preparingPhoto && (
        <p className="ai-form-hint" role="status">
          <LoaderCircle size={15} className="spin-icon" aria-hidden="true" />
          <span>Preparing photo…</span>
        </p>
      )}
      {!storageError && !activeError && !preparingPhoto && scanDraft?.status === 'submitted' && (
        <p className="ai-form-hint">
          <Clock size={15} aria-hidden="true" />
          <span>You can leave and return later.</span>
        </p>
      )}
      {onStartAnother && !storageError && scanDraft?.status === 'submitted' && (
        <Button type="button" variant="secondary" onClick={onStartAnother}>
          {mode === 'description' ? 'Describe another' : 'Scan another'}
        </Button>
      )}
      <Button variant="primary" disabled={actionPending || !!storageError} type="submit">
        {busy && <LoaderCircle size={18} className="spin-icon" aria-hidden="true" />}
        {submitLabel}
      </Button>
    </div>
  </Form>;
}
