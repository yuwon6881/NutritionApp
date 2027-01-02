import {useEffect, useState} from 'react';
import {Dumbbell, CheckCircle2, Clock, Unlink} from 'lucide-react';
import {api, ApiError} from '../lib/api';
import type {NutritionStore} from '../useNutritionStore';
import {Button} from './ui/Button';
import {Modal} from './ui/Modal';
import {CardFeedback} from './ui/CardFeedback';
import {FormError} from './ui/FormError';
import {DataFlow} from './DataFlow';
import {SkeletonRegion,SkeletonSettingRows} from './ui/Skeleton';
import {forgetConnectionReturn, rememberConnectionReturn} from '../lib/settingsSections';
import {activeTheme} from '../lib/theme';

type Grant = {
  peer: string;
  status: 'active' | 'revoked' | 'reconnect_required';
  connectionState: 'connected' | 'temporary_unavailable' | 'upgrade_required' | 'reconnect_required' | 'disconnected';
  syncWarning: string | null;
  scopes: string[];
  grantedAt: string | null;
  revokedAt: string | null;
};

export function ConnectedApps({store}: {store?: NutritionStore}) {
  const [grant, setGrant] = useState<Grant>();
  const [busy, setBusy] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [error, setError] = useState('');
  const [disconnectError, setDisconnectError] = useState('');
  const [bannerNotice, setBannerNotice] = useState<{type: 'success' | 'error'; message: string} | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = async () => {
    setLoaded(false);
    setError('');
    try {
      const rows = await api<Grant[]>('/integrations/connected');
      setGrant(rows.find(row => row.peer === 'workout'));
    } catch (ex) {
      setError(ex instanceof ApiError ? ex.message : 'Connected app status is unavailable.');
    } finally {
      setLoaded(true);
    }
  };

  useEffect(() => {
    void load();
    forgetConnectionReturn();
    const url = new URL(window.location.href);
    const canceled = url.searchParams.get('central_error') === 'access_denied'
      || url.searchParams.get('error') === 'access_denied';
    const changedElsewhere = url.searchParams.get('central_error') === 'connection_changed';
    if (canceled || changedElsewhere) {
      setBannerNotice({
        type: 'error',
        message: changedElsewhere
          ? 'The Workout connection changed in another tab. Check its status and reconnect if needed.'
          : 'Workout connection was canceled.',
      });
      url.searchParams.delete('central_error');
      url.searchParams.delete('error');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, []);

  const connect = () => {
    setBusy(true);
    setError('');
    // The backend performs the authorization-code exchange and stores the durable consent
    // reference. Access tokens remain server-side and short-lived.
    rememberConnectionReturn();
    window.location.href = `/api/auth/central/connect?theme=${activeTheme()}`;
  };

  const openDisconnect = () => {
    setDisconnectError('');
    setDisconnectOpen(true);
  };

  const handleConfirmDisconnect = async () => {
    setDisconnecting(true);
    setDisconnectError('');
    try {
      await api<void>('/integrations/connected/workout', undefined, 'DELETE');
      setGrant(undefined);
      setDisconnectOpen(false);
      setBannerNotice({
        type: 'success',
        message: 'Workout disconnected. Ephemeral workout summary data has been cleared.',
      });
      if (store) {
        await store.refresh();
      }
    } catch (ex) {
      setDisconnectError(ex instanceof ApiError ? ex.message : 'Workout could not be disconnected. Try again.');
    } finally {
      setDisconnecting(false);
    }
  };

  const formatDay = (iso: string | null) => {
    if (!iso) return 'Never';
    try {
      const d = new Date(iso);
      return d.toLocaleDateString(undefined, {dateStyle: 'medium'});
    } catch {
      return iso;
    }
  };

  const connectionState = grant?.connectionState ?? 'disconnected';
  const isConnected = connectionState === 'connected' || connectionState === 'temporary_unavailable';
  const needsReconnect = connectionState === 'upgrade_required' || connectionState === 'reconnect_required';

  const statusLabel = !loaded
    ? 'Checking…'
    : isConnected
      ? connectionState === 'connected' ? 'Connected' : 'Connected · sync delayed'
      : needsReconnect ? 'Reconnect required' : 'Not connected';
  const statusTone = !loaded ? 'neutral' : connectionState === 'connected' ? 'success' : isConnected || needsReconnect ? 'warning' : 'neutral';

  return (
    <article className="panel integration-card connected-apps-panel" aria-labelledby="connected-workout-title">
      <header className="integration-card-header">
        <span className="integration-logo" data-connected={statusTone==='success'||undefined} aria-hidden="true"><Dumbbell size={20} /></span>
        <div className="integration-card-title">
          <div className="integration-title-line">
            <h3 id="connected-workout-title">Workout</h3>
            {!error&&<span className={`status-badge ${statusTone}`} role="status">
              {isConnected&&<CheckCircle2 size={14} aria-hidden="true"/>}
              <span>{statusLabel}</span>
            </span>}
          </div>
          <DataFlow reads="Training sessions"/>
        </div>
      </header>

      {bannerNotice && (
        <CardFeedback
          tone={bannerNotice.type}
          title={bannerNotice.type === 'success' ? 'Workout updated' : 'Workout connection'}
          message={bannerNotice.message}
        />
      )}

      {error && (
        <CardFeedback
          title="Connected apps unavailable"
          message={error}
          action={{label: 'Retry', onClick: () => void load()}}
        />
      )}

      {!loaded && !error && (
        <SkeletonRegion label="Loading connected app status…">
          <SkeletonSettingRows count={1}/>
        </SkeletonRegion>
      )}

      {loaded && !error && !isConnected && (
        <div className="integration-state disconnected">
          <div className="connected-app-row">
            {needsReconnect ? (
              <p className="description">
                {connectionState === 'upgrade_required'
                  ? 'Reconnect once to upgrade this older Workout connection to permanent consent.'
                  : 'Workout access has ended. Reconnect to restore training summaries.'}
              </p>
            ) : <span className="connected-app-status-empty" aria-hidden="true" />}
            <div className="actions">
              {grant && connectionState !== 'disconnected' && (
                <Button variant="destructive" onClick={openDisconnect} disabled={busy}>
                  <Unlink size={15} aria-hidden="true" />
                  <span>Disconnect</span>
                </Button>
              )}
              <Button variant="primary" disabled={busy} onClick={connect}>
                {busy ? 'Opening Fitness Account…' : connectionState === 'upgrade_required' ? 'Upgrade connection' : needsReconnect ? 'Reconnect Workout' : 'Connect Workout'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {loaded && !error && isConnected && grant && (
        <div className="integration-state connected">
          {grant.syncWarning && (
            <CardFeedback
              tone="warning"
              title="Workout sync delayed"
              message={grant.syncWarning}
            />
          )}

          <div className="integration-footer">
            {grant.grantedAt&&<dl className="integration-meta">
              <div>
                <dt><Clock size={14} aria-hidden="true" /><span>Connected since</span></dt>
                <dd><time dateTime={grant.grantedAt}>{formatDay(grant.grantedAt)}</time></dd>
              </div>
            </dl>}

            <div className="actions">
              <Button variant="tertiary" onClick={openDisconnect} disabled={busy}>
                <Unlink size={15} aria-hidden="true" />
                <span>Disconnect</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Disconnect confirmation modal */}
      <Modal
        open={disconnectOpen}
        onClose={() => setDisconnectOpen(false)}
        preventDismiss={disconnecting}
        title="Disconnect Workout?"
        mark={<Unlink size={21}/>}
        description="Workout training summaries stop and are cleared here."
        width="sm"
      >
        <div className="disconnect-dialog">
          <FormError title="Still connected" message={disconnectError}/>
          <div className="modal-actions">
            <Button variant="tertiary" onClick={() => setDisconnectOpen(false)} disabled={disconnecting}>
              Keep connected
            </Button>
            <Button variant="destructive" onClick={() => void handleConfirmDisconnect()} disabled={disconnecting}>
              {disconnecting ? 'Disconnecting…' : 'Disconnect'}
            </Button>
          </div>
        </div>
      </Modal>
    </article>
  );
}
