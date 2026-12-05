import { PlaylistStatus } from './playlist-status';
import { tr, TvDialog, restoreFocus } from '@iptvnator/tv/ui';
import { useState, useEffect } from 'preact/hooks';
import QRCode from 'qrcode';
import {
    removeSourceData,
    Source,
    Provider,
} from '@iptvnator/tv/util';
import {
    registerTvDevice,
    syncTvDevice,
    deleteTvCloudPlaylist,
    loadStoredTvRegistration,
    TvDeviceRegistration,
    type TvCloudPlaylist,
    type TvBootState,
    buildCustomerLoginUrl,
} from '@iptvnator/tv/data-access';
import { TvModel } from './use-tv';

async function mergeCloudPlaylists(tv: TvModel, playlists: TvCloudPlaylist[]) {
    let syncedCount = 0;
    let firstSyncedId = '';

    for (const cp of playlists) {
        const isXtream = cp.type === 'xtream' || (cp.url && cp.url.includes('get.php'));
        let serverUrl = '';
        let username = cp.username || '';
        let password = cp.password || '';

        if (isXtream) {
            if (cp.host) {
                serverUrl = cp.host.startsWith('http') ? cp.host : `http://${cp.host}`;
            } else if (cp.url) {
                try {
                    serverUrl = new URL(cp.url).origin;
                } catch {
                    serverUrl = cp.url;
                }
            }
            if (cp.url) {
                try {
                    const u = new URL(cp.url);
                    username = username || u.searchParams.get('username') || u.searchParams.get('user') || '';
                    password = password || u.searchParams.get('password') || u.searchParams.get('pass') || '';
                } catch {
                    // ignore
                }
            }
        } else {
            serverUrl = cp.url || '';
        }

        if (!serverUrl) continue;
        if (!/^https?:\/\//i.test(serverUrl)) {
            serverUrl = `http://${serverUrl}`;
        }

        const sourceId = cp.id || `cloud-${Date.now()}`;
        const newSource: Source = {
            id: sourceId,
            cloudPlaylistId: cp.id,
            name: cp.name || 'Cloud Playlist',
            provider: (isXtream ? 'xtream' : 'm3u') as Provider,
            url: serverUrl,
            ...(isXtream ? { username, password } : {}),
        };

        const existing = tv.data.sources.find((s) => s.id === cp.id || s.name === cp.name);
        if (existing) {
            await tv.update((d) => ({
                ...d,
                sources: d.sources.map((s) => s.id === existing.id ? { ...s, ...newSource, id: existing.id } : s),
                activeId: d.activeId || existing.id,
            }));
            if (!firstSyncedId) firstSyncedId = existing.id;
        } else {
            await tv.update((d) => ({
                ...d,
                sources: [...d.sources, newSource],
                activeId: d.activeId || newSource.id,
            }));
            if (!firstSyncedId) firstSyncedId = newSource.id;
        }
        syncedCount++;
    }

    if (firstSyncedId && !tv.data.activeId) {
        void tv.switchSource(firstSyncedId);
    }
    return syncedCount;
}

export function Sources({ tv, pairingOnly = false, onSync }: { tv: TvModel; pairingOnly?: boolean; onSync?: (state: TvBootState) => void }) {
    const [registration, setRegistration] = useState<TvDeviceRegistration | null>(
        loadStoredTvRegistration()
    );
    const [qrDataUrl, setQrDataUrl] = useState<string>('');
    const [syncing, setSyncing] = useState<boolean>(false);
    const [syncMsg, setSyncMsg] = useState<string>('');

    const [removal, setRemoval] = useState<Source | null>(null);
    const [removing, setRemoving] = useState(false);
    const [removeError, setRemoveError] = useState(false);
    async function confirmRemoval() {
        if (!removal || removing) return;
        setRemoving(true);
        setRemoveError(false);
        try {
            const reg = registration || loadStoredTvRegistration();
            const cloudId = removal.cloudPlaylistId || reg?.playlists?.find(
                item => item.id === removal.id || item.localId === removal.id
            )?.id;
            if (cloudId) {
                const deleted = await deleteTvCloudPlaylist(reg, cloudId);
                if (!deleted) throw new Error('Playlist was not removed.');
            }
            await tv.update(data => removeSourceData(data, removal.id));
            setRemoval(null);
            restoreFocus('sync-playlists');
        } catch {
            setRemoveError(true);
        } finally {
            setRemoving(false);
        }
    }

    const [attempt, setAttempt] = useState(0);
    const [qrFailed, setQrFailed] = useState(false);
    // Initial registration & QR generation
    useEffect(() => {
        let mounted = true;
        setQrFailed(false);
        void registerTvDevice().then(async (reg) => {
            if (!mounted) return;
            if (!reg) { setQrFailed(true); return; }
            setRegistration(reg);
            if (reg.playlistsLocked || reg.requiresRecovery) {
                setQrDataUrl('');
                return;
            }
            const portalUrl =
                reg.portalLoginUrl ||
                buildCustomerLoginUrl(reg.mac, reg.key6 || reg.deviceKey);
            try {
                const qr = await QRCode.toDataURL(portalUrl, {
                    width: 512,
                    margin: 4,
                    errorCorrectionLevel: 'M',
                    color: { dark: '#0b1329', light: '#ffffff' },
                });
                if (mounted) setQrDataUrl(qr);
            } catch {
                if (mounted) setQrFailed(true);
            }
        }).catch(() => { if (mounted) setQrFailed(true); });
        return () => {
            mounted = false;
        };
    }, [attempt]);

    async function handleSyncCloud() {
        if (!registration || syncing || registration.playlistsLocked || registration.requiresRecovery) return;
        setSyncing(true);
        setSyncMsg('Syncing with Yestream Cloud…');
        try {
            const { registration: updated, playlists, bootView } = await syncTvDevice(registration);
            if (!bootView) { setSyncMsg(tr('Connection unavailable')); return; }
            setRegistration(updated);
            onSync?.({ registration: updated, bootView, playlistsLocked: !!updated.playlistsLocked });
            if (bootView !== 'home') return;
            if (playlists && playlists.length > 0) {
                const syncedCount = await mergeCloudPlaylists(tv, playlists);
                setSyncMsg(`Synced! ${syncedCount} playlist(s) connected and ready.`);
            } else {
                setSyncMsg('Device synced. No new cloud playlists.');
            }
        } catch (e: any) {
            setSyncMsg(`Sync error: ${e?.message || 'Check network connection'}`);
        } finally {
            setSyncing(false);
            setTimeout(() => setSyncMsg(''), 5000);
        }
    }

    const mac = registration?.mac || '—';
    const key = registration?.key6 || registration?.deviceKey || '—';
    const status = registration?.status || '';
    const plan = registration?.plan || '';

    return (
        <div class={pairingOnly ? "playlists-screen pairing-only" : "playlists-screen"}>
            {removal && <TvDialog title={tr('Remove playlist?')} close={() => { if (!removing) setRemoval(null); }}>
                <p>{removal.name}</p>
                <p>{tr('Remove this playlist from this TV and your synced playlists?')}</p>
                {removeError && <p role="alert">{tr('Playlist was not removed.')}</p>}
                <button disabled={removing} onClick={confirmRemoval}>{tr('Remove')}</button>
            </TvDialog>}
            {/* Split Screen Layout */}
            <div class="playlists-container">
                {/* LEFT PANE: Quick Connect Card */}
                {!pairingOnly && <div class="playlists-library">
                    <div class="playlists-list">
                        {tv.data.sources.length === 0 ? (
                            <div class="empty-playlists-box">
                                <div class="tv-empty-brand-badge" aria-hidden="true">
                                    <img
                                        src="yestream-bird-white.png"
                                        alt=""
                                        class="tv-empty-brand-logo"
                                    />
                                </div>
                                <p>{tr("No playlists connected yet.")}</p>
                                <p class="muted">{tr("Scan the QR code to add a playlist from your phone.")}</p>
                            </div>
                        ) : (
                            tv.data.sources.map((source) => {
                                const isActive = tv.data.activeId === source.id;
                                return (
                                    <div
                                        class={`playlist-card ${isActive ? 'active' : ''
                                            }`}
                                        key={source.id}
                                    >
                                        <div class="playlist-card-main">
                                            <div class="playlist-info">
                                                <div class="playlist-title-row">
                                                    {isActive ? (
                                                        <span class="active-indicator">{tr("Selected")}</span>
                                                    ) : null}
                                                    <span class="playlist-name">
                                                        {source.name}
                                                    </span>
                                                    <span class="provider-pill">
                                                        {source.provider.toUpperCase()}
                                                    </span>
                                                </div>
                                                <PlaylistStatus source={source} />
                                                <span class="playlist-url">
                                                    {source.url}
                                                </span>
                                            </div>

                                            <div class="playlist-actions">
                                                {!isActive ? (
                                                    <button
                                                        class="action-btn select-btn"
                                                        onClick={() => {
                                                            void tv.switchSource(
                                                                source.id
                                                            );
                                                        }}
                                                    >{tr("Select")}</button>
                                                ) : null}

                                                <button
                                                    class="action-btn remove-btn"
                                                    onClick={() => { setRemoveError(false); setRemoval(source); }}
                                                >{tr("Remove")}</button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>}

                <div class="playlists-connect">
                    <div class="quick-connect-card">
                        <div class="quick-connect-header">
                            <span class="quick-connect-badge">{tr("QUICK CONNECT")}</span>
                            {status && <span class={`status-pill ${status}`}>
                                ● {status.toUpperCase()} {plan}
                            </span>}
                        </div>

                        <div class="qr-wrapper">
                            {qrDataUrl ? (
                                <img
                                    src={qrDataUrl}
                                    alt="Pairing QR Code"
                                    class="qr-image"
                                />
                            ) : (
                                <div class="qr-placeholder">{registration?.playlistsLocked || registration?.requiresRecovery
                                    ? tr('Playlist access is locked') : qrFailed ? tr('Connection unavailable') : tr('Loading QR…')}</div>
                            )}
                        </div>

                        <p class="quick-connect-instructions">
                            {tr('Scan to manage your playlists.')}
                        </p>

                        <div class="credentials-box">
                            <div class="credential-row">
                                <span class="cred-label">{'MAC'}</span>
                                <span class="cred-val">{mac}</span>
                            </div>
                            <div class="credential-row">
                                <span class="cred-label">{tr("DEVICE KEY")}</span>
                                <span class="cred-val">
                                    {key}
                                </span>
                            </div>
                            <div class="credential-row">
                                <span class="cred-label">{tr("WEB PORTAL")}</span>
                                <span class="cred-val">
                                    https://yestream.ai.studio
                                </span>
                            </div>
                        </div>

                        <button
                            class="primary tv-page-action"
                            data-focus={pairingOnly ? "nav:home" : "sync-playlists"}
                            onClick={qrFailed ? () => setAttempt(attempt + 1) : handleSyncCloud}
                            disabled={syncing}
                        >
                            {qrFailed ? tr('Try again') : syncing ? 'Syncing Cloud…' : '↻ Sync Cloud Playlists'}
                        </button>
                        {syncMsg ? <p class="sync-status">{syncMsg}</p> : null}
                    </div>
                </div>

            </div>

        </div>
    );
}
