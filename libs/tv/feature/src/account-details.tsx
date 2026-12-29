import { PlaylistStatus } from './playlist-status';
import { tr, tvLanguage } from '@iptvnator/tv/ui';
import { useState, useEffect } from 'preact/hooks';
import {
    loadStoredTvRegistration,
    registerTvDevice,
    setTvOwnerLock,
    syncTvDevice,
    TvDeviceRegistration,
} from '@iptvnator/tv/data-access';
import { TvModel } from './use-tv';

export function TvAccountDetails({
    tv,
}: {
    tv: TvModel;
}) {
    const [registration, setRegistration] = useState<TvDeviceRegistration | null>(
        loadStoredTvRegistration()
    );
    const [lockBusy, setLockBusy] = useState(false);
    const [lockError, setLockError] = useState('');

    useEffect(() => {
        let mounted = true;
        const stored = loadStoredTvRegistration();
        if (stored?.credential) {
            void syncTvDevice(stored).then((res) => {
                if (mounted && res.registration) setRegistration(res.registration);
            });
        } else {
            void registerTvDevice().then((reg) => {
                if (mounted) setRegistration(reg);
            });
        }
        return () => {
            mounted = false;
        };
    }, []);

    async function handleToggleLock() {
        if (!registration || lockBusy) return;
        setLockBusy(true);
        setLockError('');
        const res = await setTvOwnerLock(registration, !registration.ownerLock);
        setLockBusy(false);
        if (res.ok && res.registration) {
            setRegistration(res.registration);
        } else {
            setLockError(res.error || 'Could not update device lock.');
        }
    }

    const activeSource = tv.data.sources.find((s) => s.id === tv.data.activeId);
    const date = (value?: number | string | null) => {
        const parsed = value ? new Date(value) : null;
        return parsed && Number.isFinite(parsed.getTime()) ? parsed.toLocaleDateString(tvLanguage) : '—';
    };
    const isVega =
        typeof document !== 'undefined' &&
        Boolean(
            document.querySelector(
                'meta[name="yestream-tv-runtime"][content="vega"]'
            )
        );
    const rows = [
        ['MAC address', registration?.mac],
        ['Device key', registration?.key6 || registration?.deviceKey],
        ...(isVega
            ? []
            : [
                  ['Account state', tr(registration?.status?.toUpperCase() || '—')],
                  ['Account expiry', date(registration?.expiresAt)],
              ]),
        ['Playlist name', activeSource?.name],

    ];
    return (
        <section class="tv-account-details">
            <h2>{tr('Account & Device')}</h2>
            <dl class="account-summary">
                {rows.map(([label, value]) => <div key={label}><dt>{tr(label || '')}</dt><dd>{value || '—'}</dd></div>)}
                <div><dt>{tr('Playlist expiry')}</dt><dd><PlaylistStatus source={activeSource} /></dd></div>
            </dl>
            {!isVega && (
            <div class="tv-security-row">
                <div>
                    <strong>{tr('Lock my device')}</strong>
                    <p class="muted">{tr(registration?.ownerLock
                        ? 'ON: Reinstalling requires your MAC address and device key.'
                        : 'OFF (Default): Reinstalling restores playlists automatically.')}</p>
                </div>
                <button class="tv-lock-toggle-btn" disabled={lockBusy || !registration?.credential}
                    aria-pressed={!!registration?.ownerLock} onClick={() => void handleToggleLock()}>
                    {tr(lockBusy ? 'Saving…' : registration?.ownerLock ? 'Turn off' : 'Turn on')}
                </button>
                {lockError && <p role="alert">{tr(lockError)}</p>}
            </div>
            )}
        </section>
    );
}
