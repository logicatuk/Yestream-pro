import { useEffect, useState } from 'preact/hooks';
import { tr } from '@iptvnator/tv/ui';
import { initialData } from '@iptvnator/tv/util';
import type { TvModel } from './use-tv';

export function ParentalControlSettings({ tv }: { tv: TvModel }) {
    const current = tv.data.parentalControl ?? { enabled: false, pin: '' };
    const [enabled, setEnabled] = useState(current.enabled);
    const [pin, setPin] = useState(current.pin);
    const [confirmPin, setConfirmPin] = useState(current.pin);
    const [message, setMessage] = useState('');
    const [isError, setIsError] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setEnabled(current.enabled);
        setPin(current.pin);
        setConfirmPin(current.pin);
    }, [current.enabled, current.pin]);

    const save = async (event: SubmitEvent) => {
        event.preventDefault();
        setMessage('');
        setIsError(false);
        const cleanPin = pin.trim();
        const cleanConfirm = confirmPin.trim();
        if (enabled) {
            if (!/^\d{4}$/.test(cleanPin)) {
                setIsError(true);
                setMessage(tr('PIN must be exactly 4 digits.'));
                return;
            }
            if (cleanPin !== cleanConfirm) {
                setIsError(true);
                setMessage(tr('PIN entries do not match.'));
                return;
            }
        }
        setSaving(true);
        try {
            await tv.update((data) => ({
                ...data,
                parentalControl: {
                    enabled,
                    pin: enabled ? cleanPin : '',
                },
            }));
            if (!enabled) {
                setPin('');
                setConfirmPin('');
            }
            setMessage(
                enabled
                    ? tr('Parental Control PIN saved.')
                    : tr('Parental Control disabled.')
            );
            tv.setError('');
        } catch {
            setIsError(true);
            setMessage(tr('Settings could not be saved.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <form class="source-form" onSubmit={(e) => void save(e)}>
            <h2>{tr('Parental Control')}</h2>
            <p class="muted">
                {tr('Protect restricted categories and channels with a 4-digit PIN.')}
            </p>
            <label class="check">
                <input
                    type="checkbox"
                    data-focus="settings:parental:enabled"
                    checked={enabled}
                    onChange={(e) => {
                        setEnabled(e.currentTarget.checked);
                        setMessage('');
                        setIsError(false);
                    }}
                />
                <span>{tr('Enable Parental Control PIN lock')}</span>
            </label>
            {enabled && (
                <>
                    <label>
                        {tr('4-digit PIN')}
                        <input
                            type="password"
                            inputMode="numeric"
                            maxLength={4}
                            placeholder="••••"
                            data-focus="settings:parental:pin"
                            value={pin}
                            onInput={(e) => {
                                setPin(
                                    e.currentTarget.value
                                        .replace(/\D/g, '')
                                        .slice(0, 4)
                                );
                                setMessage('');
                                setIsError(false);
                            }}
                        />
                    </label>
                    <label>
                        {tr('Confirm PIN')}
                        <input
                            type="password"
                            inputMode="numeric"
                            maxLength={4}
                            placeholder="••••"
                            data-focus="settings:parental:confirm"
                            value={confirmPin}
                            onInput={(e) => {
                                setConfirmPin(
                                    e.currentTarget.value
                                        .replace(/\D/g, '')
                                        .slice(0, 4)
                                );
                                setMessage('');
                                setIsError(false);
                            }}
                        />
                    </label>
                </>
            )}
            <button
                type="submit"
                data-focus="settings:parental:save"
                disabled={saving}
            >
                {saving ? tr('Saving…') : tr('Save PIN settings')}
            </button>
            {message && (
                <p
                    role="status"
                    class={isError ? 'error' : 'muted'}
                >
                    {message}
                </p>
            )}
        </form>
    );
}

type ConfirmAction = 'history' | 'favorites' | 'defaults' | null;

export function MaintenanceSettings({ tv }: { tv: TvModel }) {
    const [pending, setPending] = useState<ConfirmAction>(null);
    const [status, setStatus] = useState('');
    const [busy, setBusy] = useState(false);

    const runAction = async (action: Exclude<ConfirmAction, null>) => {
        if (pending !== action) {
            setPending(action);
            setStatus('');
            return;
        }
        setBusy(true);
        setPending(null);
        try {
            if (action === 'history') {
                await tv.update((data) => ({
                    ...data,
                    history: [],
                    positions: {},
                }));
                setStatus(tr('Watch history cleared.'));
            } else if (action === 'favorites') {
                await tv.update((data) => ({
                    ...data,
                    favorites: [],
                }));
                setStatus(tr('Favorites cleared.'));
            } else {
                const defaults = initialData();
                await tv.update((data) => ({
                    ...data,
                    catalogSort: defaults.catalogSort,
                    layout: defaults.layout,
                    epg: defaults.epg,
                    epgViewMode: defaults.epgViewMode,
                    seriesAutoplay: defaults.seriesAutoplay,
                    playerUpNextCard: defaults.playerUpNextCard,
                    parentalControl: undefined,
                }));
                setStatus(tr('Settings reset to defaults. Playlists kept.'));
            }
            tv.setError('');
        } catch {
            setStatus(tr('Action failed. Please try again.'));
        } finally {
            setBusy(false);
        }
    };

    const reloadCache = () => {
        setPending(null);
        tv.retryConnection();
        setStatus(tr('Reloading active playlist and guide…'));
    };

    return (
        <div class="source-form">
            <h2>{tr('Cache & Reset')}</h2>
            <p class="muted">
                {tr('Clear cached data, watch history, or reset preferences without deleting your playlists.')}
            </p>
            <div class="settings-maintenance-actions">
                <button
                    type="button"
                    data-focus="settings:maintenance:reload"
                    disabled={busy || tv.busy}
                    onClick={reloadCache}
                >
                    {tr('Refresh playlist & EPG cache')}
                </button>
                <button
                    type="button"
                    data-focus="settings:maintenance:history"
                    disabled={busy}
                    onClick={() => void runAction('history')}
                >
                    {pending === 'history'
                        ? tr('Press OK again to confirm clearing history')
                        : tr('Clear watch history')}
                </button>
                <button
                    type="button"
                    data-focus="settings:maintenance:favorites"
                    disabled={busy}
                    onClick={() => void runAction('favorites')}
                >
                    {pending === 'favorites'
                        ? tr('Press OK again to confirm clearing favorites')
                        : tr('Clear favorites')}
                </button>
                <button
                    type="button"
                    data-focus="settings:maintenance:defaults"
                    disabled={busy}
                    onClick={() => void runAction('defaults')}
                >
                    {pending === 'defaults'
                        ? tr('Press OK again to reset settings to default')
                        : tr('Reset settings to defaults')}
                </button>
            </div>
            {status && (
                <p role="status" class="muted">
                    {status}
                </p>
            )}
        </div>
    );
}

export function AboutSupportSettings() {
    const rows = [
        [tr('App name'), 'Yestream TV'],
        [tr('Support email'), 'support@yestream.net'],
        [tr('Website'), 'https://yestream.ai.studio/'],
        [tr('Privacy policy'), 'https://yestream.ai.studio/legal/privacy'],
        [tr('Terms / CGV'), 'https://yestream.ai.studio/legal/cgv'],
        [tr('DMCA'), 'https://yestream.ai.studio/legal/dmca'],
    ];
    return (
        <div class="source-form">
            <h2>{tr('About, Support & Legal')}</h2>
            <p class="muted">
                {tr('Yestream is a media player application only. It does not provide, host, or include any TV channels, playlists, or media content.')}
            </p>
            <dl>
                {rows.map(([label, value]) => (
                    <div class="about-row" key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
