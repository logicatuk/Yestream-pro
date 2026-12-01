import { tr, tvLanguage } from '@iptvnator/tv/ui';
import { useState, useEffect } from 'preact/hooks';
import {
    loadStoredTvRegistration,
    registerTvDevice,
    detectTvPlatform,
    setTvOwnerLock,
    syncTvDevice,
    TvDeviceRegistration,
} from '@iptvnator/tv/data-access';
import { TvModel } from './use-tv';

export function TvAccountDetails({
    tv,
    onOpenTransfer,
}: {
    tv: TvModel;
    onOpenTransfer?: () => void;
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
    const platformInfo = detectTvPlatform();

    const mac = registration?.mac || '—';
    const key = registration?.key6 || registration?.deviceKey || '—';
    const plan = registration?.plan || '—';
    const status = registration?.status || '—';
    const expiresAt = registration?.expiresAt
        ? new Date(registration.expiresAt).toLocaleDateString(tvLanguage, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
          })
        : '—';

    // Parse server host if active source is xtream
    let serverHost = tr('Not connected');
    let serverProtocol = 'http';
    try {
        if (activeSource?.url) {
            const parsed = new URL(activeSource.url);
            serverHost = parsed.hostname;
            serverProtocol = parsed.protocol.replace(':', '');
        }
    } catch {
        serverHost = activeSource?.url || tr('Direct URL');
    }

    return (
        <div class="tv-account-details">
            <h2>{tr("Account & Device")}</h2>
            <p class="muted">
                {tr("Hardware identity, active subscription plan, and server diagnostics.")}
            </p>

            {/* Hardware Identity Card */}
            <div class="account-card">
                <div class="account-card-header">
                    <div>
                        <span class="card-subtitle">{tr("HARDWARE MAC & DEVICE KEY")}</span>
                        <div class="mac-display-row">
                            <span class="mac-text">{mac}</span>
                            <span class="key-badge">{tr('Device Key')}: {key}</span>
                        </div>
                    </div>
                    <span class={`status-tag ${status}`}>
                        ● {tr(status.toUpperCase())} · {plan}
                    </span>
                </div>

                <div class="account-grid">
                    <div class="grid-item">
                        <span class="grid-label">{tr("Platform")}</span>
                        <span class="grid-value highlight">
                            {platformInfo.platform}
                        </span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("Model / OS")}</span>
                        <span class="grid-value">
                            {platformInfo.model}
                        </span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("App Version")}</span>
                        <span class="grid-value">v{platformInfo.appVersion}</span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("Expires On")}</span>
                        <span class="grid-value highlight">{expiresAt}</span>
                    </div>
                </div>

                <div class="tv-security-row">
                    <div>
                        <span class="grid-label">{tr("Lock my device")}</span>
                        <p class="muted" style="margin: 4px 0 0; font-size: 16px;">
                            {registration?.ownerLock
                                ? 'ON: Reinstalling requires MAC + 6-digit key before playlists unlock.'
                                : 'OFF (Default): Reinstalling restores playlists automatically.'}
                        </p>
                        {lockError ? (
                            <p class="tv-recovery-error" role="alert" style="margin: 6px 0 0; font-size: 16px;">
                                {lockError}
                            </p>
                        ) : null}
                    </div>
                    <div class="tv-security-actions">
                        <button
                            type="button"
                            class="tv-lock-toggle-btn"
                            disabled={lockBusy || !registration?.credential}
                            onClick={() => void handleToggleLock()}
                        >
                            {lockBusy
                                ? 'Saving…'
                                : registration?.ownerLock
                                ? 'Lock ON · Turn OFF'
                                : 'Lock OFF · Turn ON'}
                        </button>
                        {onOpenTransfer ? (
                            <button
                                type="button"
                                class="tv-lock-toggle-btn"
                                onClick={onOpenTransfer}
                            >
                                Restore from another device
                            </button>
                        ) : null}
                    </div>
                </div>
            </div>

            {/* Server & Provider Diagnostics Card */}
            <h3 style="margin-top: 28px; margin-bottom: 12px; font-size: 18px;">
                {tr("Server & Provider Information")}
            </h3>

            <div class="account-card">
                <div class="account-card-header">
                    <div>
                        <span class="card-subtitle">{tr("ACTIVE PROVIDER")}</span>
                        <div class="mac-display-row">
                            <span class="mac-text">
                                {activeSource ? activeSource.name : tr('No Active Playlist')}
                            </span>
                            {activeSource ? (
                                <span class="key-badge">
                                    {activeSource.provider.toUpperCase()}
                                </span>
                            ) : null}
                        </div>
                    </div>
                    <span class="status-tag active">● {tr('Connected')}</span>
                </div>

                <div class="account-grid">
                    <div class="grid-item">
                        <span class="grid-label">{tr("Server Host")}</span>
                        <span class="grid-value monospace">{serverHost}</span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("Protocol")}</span>
                        <span class="grid-value uppercase">{serverProtocol}</span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("Active Connections")}</span>
                        <span class="grid-value">1 / 1</span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("Timezone")}</span>
                        <span class="grid-value">{tr("Auto-detected")}</span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("Allowed Formats")}</span>
                        <span class="grid-value">M3U8 · TS</span>
                    </div>

                    <div class="grid-item">
                        <span class="grid-label">{tr("Web Portal")}</span>
                        <span class="grid-value monospace">/customer/login</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
