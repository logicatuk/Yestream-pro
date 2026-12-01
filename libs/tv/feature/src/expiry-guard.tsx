import { tr, installRemote } from '@iptvnator/tv/ui';
import { useState, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import QRCode from 'qrcode';
import {
    TvBootState,
    TvDeviceRegistration,
    syncTvDevice,
    recoverTvDevice,
    grantWebOsConsent,
    registerTvSession,
    buildCustomerLoginUrl,
} from '@iptvnator/tv/data-access';
import {
    formatMacAddressInput,
    isValidKey6,
    isValidMacAddress,
    sanitizeKey6Input,
} from '@iptvnator/shared/interfaces/device-identity';

export function TvExpiryGuard({
    registration,
    onStatusRefreshed,
}: {
    registration: TvDeviceRegistration;
    onStatusRefreshed: (updated: TvDeviceRegistration) => void;
    onOpenSettings?: () => void;
}) {
    const [qrUrl, setQrUrl] = useState<string>('');
    const [checking, setChecking] = useState<boolean>(false);
    const [msg, setMsg] = useState<string>('');
    const refreshBtnRef = useRef<HTMLButtonElement>(null);

    const portalUrl =
        registration.activateUrl ||
        registration.portalLoginUrl ||
        buildCustomerLoginUrl(registration.mac, registration.key6 || registration.deviceKey);

    useLayoutEffect(() => {
        const focusRefresh = () => refreshBtnRef.current?.focus();
        focusRefresh();
        return installRemote(focusRefresh, () => false, () => undefined);
    }, []);

    useEffect(() => {
        let mounted = true;
        void QRCode.toDataURL(portalUrl, {
            width: 320,
            margin: 4,
            errorCorrectionLevel: 'M',
            color: { dark: '#04060b', light: '#ffffff' },
        }).then((qr) => {
            if (mounted) setQrUrl(qr);
        });
        return () => {
            mounted = false;
        };
    }, [portalUrl]);

    async function handleCheckStatus() {
        if (checking) return;
        setChecking(true);
        setMsg('Checking activation with Yestream Cloud…');
        try {
            const { registration: updated } = await syncTvDevice(registration);
            onStatusRefreshed(updated);
            if (updated.status === 'active' || updated.status === 'trial') {
                setMsg('Device active! Unlocking TV…');
            } else {
                setMsg('Subscription is still expired. Please complete renewal above.');
            }
        } catch {
            setMsg('Unable to reach server. Please check internet connection.');
        } finally {
            setChecking(false);
        }
    }

    return (
        <div class="tv-expiry-lockscreen" data-tv-modal role="alertdialog" aria-modal aria-label={tr('Subscription Expired')}>
            <div class="expiry-luxury-container">
                <div class="expiry-brand-header">
                    <img
                        src="assets/logo.png"
                        alt="Yestream"
                        class="expiry-brand-logo"
                        width="52"
                        height="52"
                        onError={(e) => {
                            const el = e.currentTarget as HTMLImageElement;
                            if (el.src.includes('assets/logo.png')) el.src = 'logo.png';
                            else if (el.src.includes('logo.png')) el.src = '/logo.png';
                        }}
                    />
                    <div class="expiry-brand-text">
                        <span class="brand-title">YESTREAM</span>
                        <span class="brand-subtitle">{tr('PRO IPTV PLAYER')}</span>
                    </div>
                </div>

                <div class="expiry-alert-header">
                    <div class="expiry-alert-title">
                        <span class="hourglass-icon">⏳</span>
                        <h2>{tr('Your trial period has expired.')}</h2>
                    </div>
                    <p class="expiry-alert-subtitle">
                        {tr('To continue enjoying Live TV, Movies, Series, and the EPG Timeline, please renew or activate your device.')}
                    </p>
                </div>

                <div class="expiry-card-split">
                    <div class="expiry-qr-col">
                        <div class="qr-white-card">
                            {qrUrl ? (
                                <img src={qrUrl} alt={tr('Renewal QR code')} class="expiry-qr-image" />
                            ) : (
                                <div class="qr-loading-box">{tr('Loading QR…')}</div>
                            )}
                        </div>
                        <span class="qr-scan-hint">{tr('Scan with phone to activate')}</span>
                    </div>

                    <div class="expiry-divider" />

                    <div class="expiry-details-col">
                        <div class="cred-field-group">
                            <span class="field-label">{tr('DEVICE MAC ADDRESS')}</span>
                            <div class="field-value-pill mac-pill">
                                {registration.mac || '—'}
                            </div>
                        </div>

                        <div class="cred-field-group">
                            <span class="field-label">{tr('DEVICE ACTIVATION KEY')}</span>
                            <div class="field-value-pill key-pill">
                                {registration.key6 || registration.deviceKey || '—'}
                            </div>
                        </div>

                        <div class="cred-field-group">
                            <span class="field-label">{tr('PORTAL URL')}</span>
                            <span class="portal-url-text">{portalUrl}</span>
                        </div>
                    </div>
                </div>

                <div class="expiry-action-row">
                    <button
                        ref={refreshBtnRef}
                        class="expiry-btn primary-refresh"
                        data-focus="expiry-refresh"
                        onClick={handleCheckStatus}
                        disabled={checking}
                    >
                        {tr(checking ? 'Checking…' : '↻ Refresh Status')}
                    </button>
                </div>

                {msg ? <p class="expiry-result-msg" role="status">{tr(msg)}</p> : null}
            </div>
        </div>
    );
}

export function TvDeviceGate({
    bootState,
    onStateChange,
    manualTransfer = false,
    onCancel,
}: {
    bootState: TvBootState;
    onStateChange: (next: TvBootState) => void;
    manualTransfer?: boolean;
    onCancel?: () => void;
}) {
    const primaryBtnRef = useRef<HTMLButtonElement>(null);
    const [manualTransferOverride, setManualTransferOverride] = useState(false);
    const [macInput, setMacInput] = useState(
        manualTransfer ? '' : formatMacAddressInput(bootState.registration?.mac || '')
    );
    const [key6Input, setKey6Input] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [cooldown, setCooldown] = useState(false);
    const [errorText, setErrorText] = useState(bootState.errorMessage || '');
    const [qrUrl, setQrUrl] = useState('');

    const isTransferMode = manualTransfer || manualTransferOverride;
    const isMacReadOnly =
        bootState.bootView === 'recovery' &&
        !isTransferMode &&
        Boolean(bootState.registration?.mac);

    useEffect(() => {
        if (!isTransferMode && bootState.registration?.mac) {
            setMacInput(formatMacAddressInput(bootState.registration.mac));
        }
        setErrorText(bootState.errorMessage || '');
    }, [bootState.registration?.mac, bootState.errorMessage, isTransferMode]);

    useLayoutEffect(() => {
        const focusPrimary = () => primaryBtnRef.current?.focus();
        focusPrimary();
        return installRemote(focusPrimary, () => false, () => undefined);
    }, [bootState.bootView]);

    const portalQrTarget =
        bootState.registration?.recoveryPortalUrl ||
        bootState.registration?.activateUrl ||
        bootState.registration?.portalLoginUrl ||
        '';

    useEffect(() => {
        if (!portalQrTarget) {
            setQrUrl('');
            return;
        }
        let mounted = true;
        void QRCode.toDataURL(portalQrTarget, {
            width: 320,
            margin: 4,
            errorCorrectionLevel: 'M',
            color: { dark: '#04060b', light: '#ffffff' },
        })
            .then((qr) => {
                if (mounted) setQrUrl(qr);
            })
            .catch(() => undefined);
        return () => {
            mounted = false;
        };
    }, [portalQrTarget]);

    if (bootState.bootView === 'expired' && bootState.registration) {
        return (
            <TvExpiryGuard
                registration={bootState.registration}
                onStatusRefreshed={(updated) =>
                    onStateChange({
                        bootView: updated.status === 'expired' || updated.accessAllowed === false ? 'expired' : 'home',
                        registration: updated,
                        playlistsLocked: false,
                    })
                }
            />
        );
    }

    async function handleRetry() {
        if (submitting) return;
        setSubmitting(true);
        const next = await registerTvSession();
        setSubmitting(false);
        onStateChange(next);
    }

    async function handleWebOsConsent() {
        if (submitting) return;
        setSubmitting(true);
        grantWebOsConsent();
        const next = await registerTvSession();
        setSubmitting(false);
        onStateChange(next);
    }

    async function handleRecover() {
        if (submitting || cooldown) return;
        const targetMac = isMacReadOnly
            ? bootState.registration?.mac || ''
            : formatMacAddressInput(macInput);
        const targetKey = sanitizeKey6Input(key6Input);
        setMacInput(targetMac);
        setKey6Input(targetKey);

        if (!isValidMacAddress(targetMac)) {
            setErrorText('Enter a valid MAC address (AA:BB:CC:DD:EE:FF).');
            return;
        }
        if (!isValidKey6(targetKey)) {
            setErrorText('Enter the exact 6-digit numeric device key.');
            return;
        }

        setSubmitting(true);
        setErrorText('');
        const res = await recoverTvDevice(targetMac, targetKey);
        setSubmitting(false);
        if (res.ok && res.state) {
            setManualTransferOverride(false);
            setKey6Input('');
            onStateChange(res.state);
            return;
        }
        if (res.cooldown) setCooldown(true);
        if (res.state) {
            onStateChange(res.state);
            return;
        }
        setErrorText(res.error || 'Recovery failed.');
    }

    function appendDigit(d: string) {
        if (key6Input.length >= 6) return;
        setKey6Input(key6Input + d);
    }

    const reg = bootState.registration;

    return (
        <div class="tv-expiry-lockscreen" data-tv-modal role="dialog" aria-modal aria-label="Device Verification">
            <div class="expiry-luxury-container">
                <div class="expiry-brand-header">
                    <img src="assets/logo.png" alt="Yestream" class="expiry-brand-logo" width="52" height="52" />
                    <div class="expiry-brand-text">
                        <span class="brand-title">YESTREAM</span>
                        <span class="brand-subtitle">{tr('PRO IPTV PLAYER')}</span>
                    </div>
                </div>

                {bootState.bootView === 'loading' ? (
                    <div class="expiry-alert-header">
                        <div class="expiry-alert-title">
                            <h2>Verifying device license…</h2>
                        </div>
                        <p class="expiry-alert-subtitle">Please wait while Yestream verifies your TV hardware identity.</p>
                    </div>
                ) : null}

                {bootState.bootView === 'consent' ? (
                    <>
                        <div class="expiry-alert-header">
                            <div class="expiry-alert-title">
                                <h2>LG Smart TV Device Verification</h2>
                            </div>
                            <p class="expiry-alert-subtitle">
                                Yestream uses your LG TV hardware identifier (LGUDID) solely to bind your license and protect your playlists across reinstalls. Accept to continue.
                            </p>
                        </div>
                        <div class="expiry-action-row">
                            <button
                                ref={primaryBtnRef}
                                class="expiry-btn primary-refresh"
                                disabled={submitting}
                                onClick={() => void handleWebOsConsent()}
                            >
                                {submitting ? 'Verifying…' : 'Accept & Continue'}
                            </button>
                        </div>
                    </>
                ) : null}

                {bootState.bootView === 'recovery' ? (
                    <>
                        <div class="expiry-alert-header">
                            <div class="expiry-alert-title">
                                <h2>
                                    {isTransferMode
                                        ? 'Restore from Another Device'
                                        : 'Device Recognized — Unlock Required'}
                                </h2>
                            </div>
                            <p class="expiry-alert-subtitle">
                                {isTransferMode
                                    ? 'Enter the original MAC address and 6-digit device key to transfer playlists and subscription onto this TV.'
                                    : reg?.recoveryMessage ||
                                      'This TV is owner-locked. Enter your 6-digit device key or use the web portal to unlock private playlists.'}
                            </p>
                        </div>

                        <div class="expiry-card-split">
                            <div class="expiry-qr-col">
                                <div class="qr-white-card">
                                    {qrUrl ? (
                                        <img src={qrUrl} alt="Web recovery QR" class="expiry-qr-image" />
                                    ) : (
                                        <div class="qr-loading-box">{tr('Loading QR…')}</div>
                                    )}
                                </div>
                                <span class="qr-scan-hint">Scan to open Web Migrate / Portal</span>
                            </div>

                            <div class="expiry-divider" />

                            <div class="expiry-details-col">
                                {!isTransferMode ? (
                                    <div class="cred-field-group">
                                        <span class="field-label">ORIGINAL STATUS</span>
                                        <div class="tv-status-chips">
                                            <span class={`tv-status-chip ${reg?.status || ''}`}>
                                                {(reg?.status || 'recognized').toUpperCase()}
                                            </span>
                                            {reg?.plan ? <span class="tv-status-chip">{reg.plan}</span> : null}
                                            {typeof reg?.remainingDays === 'number' &&
                                            reg.plan !== 'FOREVER' &&
                                            reg.plan !== 'LIFETIME' ? (
                                                <span class="tv-status-chip">{reg.remainingDays} days left</span>
                                            ) : null}
                                        </div>
                                    </div>
                                ) : null}

                                <div class="cred-field-group">
                                    <div class="tv-field-label-row">
                                        <span class="field-label">MAC ADDRESS</span>
                                        {isMacReadOnly ? (
                                            <button
                                                type="button"
                                                class="tv-inline-link"
                                                onClick={() => {
                                                    setManualTransferOverride(true);
                                                    setMacInput('');
                                                    setKey6Input('');
                                                    setErrorText('');
                                                }}
                                            >
                                                Restore from another device
                                            </button>
                                        ) : !manualTransfer && bootState.registration?.mac ? (
                                            <button
                                                type="button"
                                                class="tv-inline-link"
                                                onClick={() => {
                                                    setManualTransferOverride(false);
                                                    setMacInput(
                                                        formatMacAddressInput(bootState.registration?.mac || '')
                                                    );
                                                    setErrorText('');
                                                }}
                                            >
                                                Use recognized MAC
                                            </button>
                                        ) : null}
                                    </div>
                                    <input
                                        type="text"
                                        class={`tv-recovery-input ${isMacReadOnly ? 'is-readonly' : ''}`}
                                        readOnly={isMacReadOnly}
                                        value={macInput}
                                        maxLength={17}
                                        onInput={(e) => {
                                            if (isMacReadOnly) return;
                                            const formatted = formatMacAddressInput(
                                                (e.currentTarget as HTMLInputElement).value
                                            );
                                            setMacInput(formatted);
                                            (e.currentTarget as HTMLInputElement).value = formatted;
                                            setErrorText('');
                                        }}
                                        placeholder="AA:BB:CC:DD:EE:FF"
                                    />
                                </div>

                                <div class="cred-field-group">
                                    <span class="field-label">6-DIGIT DEVICE KEY</span>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        maxLength={6}
                                        class="tv-recovery-input tv-recovery-key"
                                        value={key6Input}
                                        onInput={(e) => {
                                            const clean = sanitizeKey6Input(
                                                (e.currentTarget as HTMLInputElement).value
                                            );
                                            setKey6Input(clean);
                                            (e.currentTarget as HTMLInputElement).value = clean;
                                            setErrorText('');
                                        }}
                                        placeholder="••••••"
                                    />
                                    <div class="tv-pin-pad">
                                        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((digit) => (
                                            <button
                                                type="button"
                                                class="tv-pin-btn"
                                                onClick={() => appendDigit(digit)}
                                            >
                                                {digit}
                                            </button>
                                        ))}
                                        <button
                                            type="button"
                                            class="tv-pin-btn tv-pin-clear"
                                            onClick={() => setKey6Input(key6Input.slice(0, -1))}
                                        >
                                            ⌫
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {errorText ? <p class="tv-recovery-error" role="alert">{errorText}</p> : null}

                        <div class="expiry-action-row">
                            <button
                                ref={primaryBtnRef}
                                class="expiry-btn primary-refresh"
                                disabled={submitting || cooldown}
                                onClick={() => void handleRecover()}
                            >
                                {submitting ? 'Unlocking…' : 'Unlock & Restore Playlists'}
                            </button>
                            {manualTransfer && onCancel ? (
                                <button
                                    type="button"
                                    class="expiry-btn secondary-cancel"
                                    disabled={submitting}
                                    onClick={onCancel}
                                >
                                    Cancel
                                </button>
                            ) : null}
                        </div>
                    </>
                ) : null}

                {bootState.bootView === 'retry' ? (
                    <>
                        <div class="expiry-alert-header">
                            <div class="expiry-alert-title">
                                <h2>Device Verification Interrupted</h2>
                            </div>
                            <p class="expiry-alert-subtitle">
                                {errorText || 'Could not read your TV hardware identifier. Retry verification before continuing.'}
                            </p>
                        </div>
                        <div class="expiry-action-row">
                            <button
                                ref={primaryBtnRef}
                                class="expiry-btn primary-refresh"
                                disabled={submitting}
                                onClick={() => void handleRetry()}
                            >
                                {submitting ? 'Verifying…' : 'Retry Verification'}
                            </button>
                        </div>
                    </>
                ) : null}

                {bootState.bootView === 'conflict' || bootState.bootView === 'decommissioned' ? (
                    <>
                        <div class="expiry-alert-header">
                            <div class="expiry-alert-title">
                                <h2>
                                    {bootState.bootView === 'decommissioned'
                                        ? 'Device Decommissioned'
                                        : 'This Device Is Linked to Another Account'}
                                </h2>
                            </div>
                            <p class="expiry-alert-subtitle">
                                {errorText ||
                                    (bootState.bootView === 'decommissioned'
                                        ? 'This device has been decommissioned. Contact support.'
                                        : 'Use Transfer License on the web portal or contact support.')}
                            </p>
                        </div>
                        {qrUrl ? (
                            <div class="expiry-card-split">
                                <div class="expiry-qr-col">
                                    <div class="qr-white-card">
                                        <img src={qrUrl} alt="Transfer License QR" class="expiry-qr-image" />
                                    </div>
                                    <span class="qr-scan-hint">Scan for Transfer License / Support</span>
                                </div>
                            </div>
                        ) : null}
                        <div class="expiry-action-row">
                            <button
                                ref={primaryBtnRef}
                                class="expiry-btn primary-refresh"
                                disabled={submitting}
                                onClick={() => void handleRetry()}
                            >
                                {submitting ? 'Checking…' : '↻ Re-check Device'}
                            </button>
                        </div>
                    </>
                ) : null}
            </div>
        </div>
    );
}
