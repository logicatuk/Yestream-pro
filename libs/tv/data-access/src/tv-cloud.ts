import {
    computeV1Fingerprint,
    DerivedHardwareIdentity,
    DeviceBootView,
    DeviceErrorResponse,
    DeviceRecoverRequest,
    DeviceRegisterRequest,
    DeviceRegisterResponse,
    formatMacAddressInput,
    isValidKey6,
    isValidMacAddress,
    normalizeMacInput,
    OwnerLockResponse,
    YestreamPlatformKey,
} from '@iptvnator/shared/interfaces/device-identity';

export const YESTREAM_CLOUD_ORIGIN = 'https://yestream-405211835468.europe-west2.run.app';
const YESTREAM_STORAGE_KEY = 'yestream_device_identity_v1';
const YESTREAM_LEGACY_RAW_ID_KEY = 'yestream_raw_hardware_id';
const YESTREAM_WEBOS_CONSENT_KEY = 'yestream_webos_consent_v1';
const TV_OS_ID_TIMEOUT_MS = 4000;

export type TvBootView = DeviceBootView | 'consent';

export interface TvCloudPlaylist {
    id: string;
    localId?: string | null;
    name: string;
    type: 'm3u' | 'xtream' | 'stalker';
    url?: string;
    host?: string;
    username?: string;
    password?: string;
    ownerType?: string;
    lockedByReseller?: boolean;
    version?: number;
}

export interface TvDeviceRegistration {
    deviceId?: string;
    mac: string;
    key6: string | null;
    deviceKey: string | null;
    credential?: string | null;
    status?: 'trial' | 'active' | 'expired' | 'suspended' | string;
    plan?: string;
    expiresAt?: string;
    serverTime?: string;
    accessAllowed?: boolean;
    remainingDays?: number | null;
    ownerLock?: boolean;
    recoveredAuto?: boolean;
    requiresRecovery?: boolean;
    playlistsLocked?: boolean;
    recoveryMessage?: string | null;
    portalLoginUrl?: string | null;
    recoveryPortalUrl?: string | null;
    activateUrl?: string | null;
    playlists?: TvCloudPlaylist[];
    configVersion?: number;
    platform?: string;
    model?: string;
    os?: string;
    trialDays?: number;
    v1Bound?: boolean;
}

export interface TvBootState {
    bootView: TvBootView;
    registration: TvDeviceRegistration | null;
    playlistsLocked: boolean;
    autoRestoreNotice?: string | null;
    errorMessage?: string | null;
    conflictBanner?: {
        message: string;
        recoveryPortalUrl?: string;
        activateUrl?: string;
    } | null;
}

// Compact SHA-256 fallback for Smart TV environments (older webOS / Tizen without WebCrypto on file://)
function sha256Pure(ascii: string): string {
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    const lengthProperty = 'length';
    let i = 0;
    let j = 0;
    let result = '';
    const words: number[] = [];
    const asciiBitLength = ascii[lengthProperty] * 8;
    let hash: number[] = [];
    const k: number[] = [];
    let primeCounter = 0;
    const isComposite: Record<number, number> = {};

    for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
            for (let idx = 0; idx < 313; idx += candidate) {
                isComposite[idx] = candidate;
            }
            hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
            k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
        }
    }

    hash = hash.slice(0, 8);
    for (i = 0; i < ascii[lengthProperty]; i++) {
        const charCode = ascii.charCodeAt(i);
        words[i >> 2] |= (charCode & 0xff) << (24 - (i % 4) * 8);
    }
    words[asciiBitLength >> 5] |= 0x80 << (24 - (asciiBitLength % 32));
    words[(((asciiBitLength + 64) >> 9) << 4) + 15] = asciiBitLength;

    const w: number[] = [];
    for (i = 0; i < words[lengthProperty]; i += 16) {
        const oldHash = hash.slice(0);
        for (j = 0; j < 64; j++) {
            let s1: number;
            let ch: number;
            let temp1: number;
            let s0: number;
            let maj: number;
            let temp2: number;
            if (j < 16) {
                w[j] = words[i + j] | 0;
            } else {
                const s0t =
                    ((w[j - 15] >>> 7) | (w[j - 15] << 25)) ^
                    ((w[j - 15] >>> 18) | (w[j - 15] << 14)) ^
                    (w[j - 15] >>> 3);
                const s1t =
                    ((w[j - 2] >>> 17) | (w[j - 2] << 15)) ^
                    ((w[j - 2] >>> 19) | (w[j - 2] << 13)) ^
                    (w[j - 2] >>> 10);
                w[j] = (w[j - 16] + s0t + w[j - 7] + s1t) | 0;
            }
            s1 =
                ((hash[4] >>> 6) | (hash[4] << 26)) ^
                ((hash[4] >>> 11) | (hash[4] << 21)) ^
                ((hash[4] >>> 25) | (hash[4] << 7));
            ch = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
            temp1 = (hash[7] + s1 + ch + k[j] + w[j]) | 0;
            s0 =
                ((hash[0] >>> 2) | (hash[0] << 30)) ^
                ((hash[0] >>> 13) | (hash[0] << 19)) ^
                ((hash[0] >>> 22) | (hash[0] << 10));
            maj =
                (hash[0] & hash[1]) ^
                (hash[0] & hash[2]) ^
                (hash[1] & hash[2]);
            temp2 = (s0 + maj) | 0;

            hash[7] = hash[6];
            hash[6] = hash[5];
            hash[5] = hash[4];
            hash[4] = (hash[3] + temp1) | 0;
            hash[3] = hash[2];
            hash[2] = hash[1];
            hash[1] = hash[0];
            hash[0] = (temp1 + temp2) | 0;
        }
        for (j = 0; j < 8; j++) {
            hash[j] = (hash[j] + oldHash[j]) | 0;
        }
    }

    for (i = 0; i < 8; i++) {
        for (j = 3; j >= 0; j--) {
            const byte = (hash[i] >> (j * 8)) & 255;
            result += (byte < 16 ? '0' : '') + byte.toString(16);
        }
    }
    return result;
}

export async function hashSha256(message: string): Promise<string> {
    try {
        if (
            typeof crypto !== 'undefined' &&
            crypto.subtle &&
            typeof crypto.subtle.digest === 'function'
        ) {
            const msgBuffer = new TextEncoder().encode(message);
            const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            return hashArray
                .map((b) => b.toString(16).padStart(2, '0'))
                .join('');
        }
    } catch {
        // Fallback to pure JS
    }
    return sha256Pure(message);
}

export function detectTvPlatform(): {
    platform: string;
    model: string;
    os: string;
    appVersion: string;
    platformKey: YestreamPlatformKey | null;
} {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const appVersion = '0.25.7';
    const win = typeof window !== 'undefined' ? (window as any) : {};
    const hasVegaMeta =
        typeof document !== 'undefined' &&
        Boolean(
            document.querySelector('meta[name="yestream-tv-runtime"][content="vega"]')
        );

    // 1. Amazon Fire TV Vega (weak platform -> hardwareFingerprint: null)
    if (hasVegaMeta || /Kepler|VegaOS/i.test(ua) || typeof win.kepler !== 'undefined') {
        return {
            platform: 'Fire TV Vega',
            model: 'Amazon Fire TV Vega',
            os: 'Vega OS',
            appVersion,
            platformKey: null,
        };
    }

    // 2. LG webOS detection
    const isWebOS =
        /webOS|web0s|NetCast/i.test(ua) ||
        typeof win.webOS !== 'undefined' ||
        typeof win.PalmServiceBridge !== 'undefined';
    if (isWebOS) {
        const verMatch = ua.match(/web0s\/([0-9.]+)|webOS\/([0-9.]+)/i);
        const ver = verMatch ? verMatch[1] || verMatch[2] : '5.x+';
        return {
            platform: 'LG TV',
            model: `LG Smart TV (webOS ${ver})`,
            os: `webOS ${ver}`,
            appVersion,
            platformKey: 'webos',
        };
    }

    // 3. Samsung Tizen detection
    const isTizen =
        /Tizen/i.test(ua) ||
        typeof win.tizen !== 'undefined' ||
        typeof win.webapis !== 'undefined';
    if (isTizen) {
        const verMatch = ua.match(/Tizen[ /]([0-9.]+)/i);
        const ver = verMatch ? verMatch[1] : 'Tizen';
        return {
            platform: 'Samsung TV',
            model: `Samsung Smart TV (Tizen ${ver})`,
            os: `Tizen ${ver}`,
            appVersion,
            platformKey: 'tizen',
        };
    }

    // 4. Generic Browser / Non-native TV Web fallback (weak => null)
    return {
        platform: 'Web',
        model: 'Living Room TV Browser',
        os: 'Web',
        appVersion,
        platformKey: null,
    };
}

export function hasWebOsConsent(): boolean {
    try {
        return localStorage.getItem(YESTREAM_WEBOS_CONSENT_KEY) === 'accepted';
    } catch {
        return false;
    }
}

export function grantWebOsConsent(): void {
    try {
        localStorage.setItem(YESTREAM_WEBOS_CONSENT_KEY, 'accepted');
    } catch {
        // ignore
    }
}

async function readTizenDuid(): Promise<string | null> {
    const win = typeof window !== 'undefined' ? (window as any) : {};
    if (
        typeof win.webapis === 'undefined' ||
        !win.webapis ||
        !win.webapis.productinfo ||
        typeof win.webapis.productinfo.getDuid !== 'function'
    ) {
        return null;
    }

    return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                resolve(null);
            }
        }, TV_OS_ID_TIMEOUT_MS);

        try {
            const duid = win.webapis.productinfo.getDuid();
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolve(typeof duid === 'string' ? duid : null);
            }
        } catch {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolve(null);
            }
        }
    });
}

async function readWebOsLgUdid(): Promise<string | null> {
    const win = typeof window !== 'undefined' ? (window as any) : {};

    // Primary: webOS.service.request if webOSTV.js is loaded
    if (win.webOS && win.webOS.service && typeof win.webOS.service.request === 'function') {
        return new Promise((resolve) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    resolve(null);
                }
            }, TV_OS_ID_TIMEOUT_MS);

            try {
                win.webOS.service.request('luna://com.webos.service.sm', {
                    method: 'deviceid/getIDs',
                    parameters: { idType: ['LGUDID'] },
                    onSuccess: (res: any) => {
                        if (settled) return;
                        settled = true;
                        clearTimeout(timer);
                        const list = Array.isArray(res && res.idList) ? res.idList : [];
                        const match = list.find((item: any) => item && item.idType === 'LGUDID');
                        resolve(match && typeof match.idValue === 'string' ? match.idValue : null);
                    },
                    onFailure: () => {
                        if (settled) return;
                        settled = true;
                        clearTimeout(timer);
                        resolve(null);
                    },
                });
            } catch {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(null);
                }
            }
        });
    }

    // Secondary: built-in PalmServiceBridge
    const Bridge = win.PalmServiceBridge;
    if (!Bridge) return null;

    return new Promise((resolve) => {
        const bridge = new Bridge();
        let settled = false;
        const finish = (value: string | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
                bridge.cancel();
            } catch {
                // ignore
            }
            resolve(value);
        };
        const timer = setTimeout(() => finish(null), TV_OS_ID_TIMEOUT_MS);
        bridge.onservicecallback = (text: string) => {
            try {
                const data = JSON.parse(text);
                const list = Array.isArray(data && data.idList) ? data.idList : [];
                const match = list.find((item: any) => item && item.idType === 'LGUDID');
                finish(match && typeof match.idValue === 'string' ? match.idValue : null);
            } catch {
                finish(null);
            }
        };
        try {
            bridge.call(
                'luna://com.webos.service.sm/deviceid/getIDs',
                JSON.stringify({ idType: ['LGUDID'] })
            );
        } catch {
            finish(null);
        }
    });
}

interface TvOsIdentityResult extends DerivedHardwareIdentity {
    ok: boolean;
    needsConsent?: boolean;
    error?: string;
}

export async function deriveTvHardwareIdentity(): Promise<TvOsIdentityResult> {
    const info = detectTvPlatform();
    if (!info.platformKey) {
        return {
            ok: true,
            hardwareFingerprint: null,
            hwidStrength: 'weak',
        };
    }

    if (info.platformKey === 'webos' && !hasWebOsConsent()) {
        return {
            ok: false,
            needsConsent: true,
            hardwareFingerprint: null,
            hwidStrength: 'weak',
            error: 'LG user agreement consent is required before reading device ID.',
        };
    }

    let rawOsId: string | null = null;
    if (info.platformKey === 'tizen') {
        rawOsId = await readTizenDuid();
    } else if (info.platformKey === 'webos') {
        rawOsId = await readWebOsLgUdid();
    }

    const derived = await computeV1Fingerprint(info.platformKey, rawOsId, hashSha256);
    if (!derived.hardwareFingerprint) {
        return {
            ok: false,
            hardwareFingerprint: null,
            hwidStrength: 'weak',
            error: 'TV hardware identifier could not be read.',
        };
    }

    return {
        ok: true,
        hardwareFingerprint: derived.hardwareFingerprint,
        hwidStrength: derived.hwidStrength,
    };
}

export function loadStoredTvRegistration(): TvDeviceRegistration | null {
    try {
        const raw = localStorage.getItem(YESTREAM_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.mac) return parsed;
        }
    } catch {
        // ignore
    }
    return null;
}

export function saveStoredTvRegistration(data: TvDeviceRegistration): void {
    try {
        // Never persist hardwareFingerprint or raw hardware ID in localStorage.
        const cleanSnapshot: TvDeviceRegistration = {
            deviceId: data.deviceId,
            mac: data.mac,
            key6: data.key6,
            deviceKey: data.deviceKey,
            credential: data.credential,
            status: data.status,
            plan: data.plan,
            expiresAt: data.expiresAt,
            serverTime: data.serverTime,
            accessAllowed: data.accessAllowed,
            remainingDays: data.remainingDays,
            portalLoginUrl: data.portalLoginUrl,
            recoveryPortalUrl: data.recoveryPortalUrl,
            activateUrl: data.activateUrl,
            configVersion: data.configVersion,
            platform: data.platform,
            model: data.model,
            os: data.os,
            trialDays: data.trialDays,
            v1Bound: data.v1Bound,
        };
        localStorage.setItem(YESTREAM_STORAGE_KEY, JSON.stringify(cleanSnapshot));
        localStorage.removeItem(YESTREAM_LEGACY_RAW_ID_KEY);
    } catch {
        // ignore
    }
}

export function buildCustomerLoginUrl(mac: string, key?: string | null): string {
    const keyParam = key ? `&key=${encodeURIComponent(key)}` : '';
    return `${YESTREAM_CLOUD_ORIGIN}/customer/login?mac=${encodeURIComponent(
        mac
    )}${keyParam}&redirect=/me/playlists`;
}

function resolveBootViewFromReg(reg: TvDeviceRegistration): TvBootView {
    if (reg.status === 'decommissioned') return 'decommissioned';
    if (reg.requiresRecovery) return 'recovery';
    if (isTvExpired(reg)) return 'expired';
    return 'home';
}

export async function registerTvSession(): Promise<TvBootState> {
    const platformInfo = detectTvPlatform();
    const stored = loadStoredTvRegistration();
    const hasExistingAccount = Boolean((stored && stored.credential) || (stored && stored.mac));

    const osIdentity = await deriveTvHardwareIdentity();
    if (osIdentity.needsConsent) {
        return {
            bootView: 'consent',
            registration: stored,
            playlistsLocked: true,
            errorMessage: osIdentity.error || null,
        };
    }

    if (!osIdentity.ok && hasExistingAccount) {
        return {
            bootView: 'retry',
            registration: stored,
            playlistsLocked: true,
            errorMessage: osIdentity.error || 'Unable to verify TV hardware identity.',
        };
    }

    const effectiveIdentity: DerivedHardwareIdentity = osIdentity.ok
        ? {
              hardwareFingerprint: osIdentity.hardwareFingerprint,
              hwidStrength: osIdentity.hwidStrength,
          }
        : { hardwareFingerprint: null, hwidStrength: 'weak' };

    const legacyMac =
        stored && !stored.v1Bound && stored.mac ? stored.mac : undefined;

    const payload: DeviceRegisterRequest = {
        hardwareFingerprint:
            effectiveIdentity.hwidStrength === 'weak'
                ? null
                : effectiveIdentity.hardwareFingerprint,
        hwidStrength: effectiveIdentity.hwidStrength,
        platform: platformInfo.platform,
        model: platformInfo.model,
        os: platformInfo.os,
        appVersion: platformInfo.appVersion,
    };
    if (stored && stored.credential) {
        payload.credential = stored.credential;
    }
    if (legacyMac) {
        payload.mac = legacyMac;
    }

    try {
        const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/devices/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });

        if (res.status === 403) {
            const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
            return {
                bootView: 'decommissioned',
                registration: stored,
                playlistsLocked: true,
                errorMessage: errData.error || 'This device has been decommissioned. Contact support.',
            };
        }

        if (res.status === 409) {
            const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
            if (errData.code === 'mac_already_claimed') {
                return {
                    bootView: 'recovery',
                    registration: {
                        mac: (stored && stored.mac) || '',
                        key6: null,
                        deviceKey: null,
                        credential: null,
                        requiresRecovery: true,
                        playlistsLocked: true,
                        recoveryPortalUrl: errData.recoveryPortalUrl || null,
                        activateUrl: errData.activateUrl || null,
                        recoveryMessage: errData.error || null,
                    },
                    playlistsLocked: true,
                    errorMessage: errData.error || null,
                };
            }

            if (stored && stored.credential) {
                return {
                    bootView: resolveBootViewFromReg(stored),
                    registration: stored,
                    playlistsLocked: false,
                    conflictBanner: {
                        message:
                            errData.error ||
                            'This TV is linked to another account. Use Transfer License or contact support.',
                        recoveryPortalUrl: errData.recoveryPortalUrl,
                        activateUrl: errData.activateUrl,
                    },
                };
            }

            return {
                bootView: 'conflict',
                registration: {
                    mac: (stored && stored.mac) || '',
                    key6: null,
                    deviceKey: null,
                    credential: null,
                    recoveryPortalUrl: errData.recoveryPortalUrl || null,
                    activateUrl: errData.activateUrl || null,
                    recoveryMessage: errData.error || null,
                },
                playlistsLocked: true,
                errorMessage:
                    errData.error ||
                    'This device is linked to another account. Use Transfer License / contact support.',
            };
        }

        if (res.status === 429) {
            const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
            if (stored && stored.credential) {
                return {
                    bootView: resolveBootViewFromReg(stored),
                    registration: stored,
                    playlistsLocked: false,
                    errorMessage:
                        errData.error ||
                        'Too many restore attempts — wait 15 minutes before retrying.',
                };
            }
            return {
                bootView: 'retry',
                registration: stored,
                playlistsLocked: true,
                errorMessage:
                    errData.error ||
                    'Too many restore attempts — wait 15 minutes before retrying.',
            };
        }

        if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
            throw new Error(errData.error || `HTTP ${res.status}`);
        }

        const json = (await res.json()) as DeviceRegisterResponse;
        if (json.status === 'decommissioned') {
            return {
                bootView: 'decommissioned',
                registration: stored,
                playlistsLocked: true,
                errorMessage: 'This device has been decommissioned. Contact support.',
            };
        }

        if (json.requiresRecovery || !json.credential) {
            const recoveryReg: TvDeviceRegistration = {
                deviceId: json.deviceId,
                mac: json.mac,
                key6: null,
                deviceKey: null,
                credential: null,
                status: json.status,
                plan: json.plan,
                expiresAt: json.expiresAt || json.trialEndsAt || '',
                serverTime: json.serverTime,
                accessAllowed: json.accessAllowed,
                remainingDays: json.remainingDays ?? null,
                ownerLock: Boolean(json.ownerLock),
                requiresRecovery: true,
                playlistsLocked: true,
                recoveryMessage: json.recoveryMessage || null,
                portalLoginUrl: null,
                recoveryPortalUrl: json.recoveryPortalUrl || null,
                activateUrl: json.activateUrl || null,
                platform: platformInfo.platform,
                model: platformInfo.model,
                os: platformInfo.os,
            };
            return {
                bootView: 'recovery',
                registration: recoveryReg,
                playlistsLocked: true,
            };
        }

        const key = json.key6 || json.deviceKey || (stored && stored.key6) || null;
        const registration: TvDeviceRegistration = {
            deviceId: json.deviceId || (stored ? stored.deviceId : undefined),
            mac: json.mac,
            key6: key,
            deviceKey: key,
            credential: json.credential,
            status: json.status || 'trial',
            plan: json.plan || 'TRIAL',
            expiresAt: json.expiresAt || json.trialEndsAt || '',
            serverTime: json.serverTime || new Date().toISOString(),
            accessAllowed: json.accessAllowed,
            remainingDays: json.remainingDays ?? null,
            ownerLock: Boolean(json.ownerLock),
            recoveredAuto: Boolean(json.recoveredAuto),
            requiresRecovery: false,
            playlistsLocked: Boolean(json.playlistsLocked),
            portalLoginUrl:
                json.portalLoginUrl ||
                buildCustomerLoginUrl(json.mac, key),
            activateUrl: json.activateUrl || null,
            configVersion: json.configVersion || 1,
            platform: platformInfo.platform,
            model: platformInfo.model,
            os: platformInfo.os,
            trialDays: json.trialDays || 7,
            v1Bound: true,
        };
        saveStoredTvRegistration(registration);
        return {
            bootView: resolveBootViewFromReg(registration),
            registration,
            playlistsLocked: Boolean(registration.playlistsLocked),
            autoRestoreNotice: json.recoveredAuto
                ? 'Device recognized - your playlists were restored.'
                : null,
        };
    } catch (err) {
        if (stored && stored.credential) {
            return {
                bootView: resolveBootViewFromReg(stored),
                registration: stored,
                playlistsLocked: false,
                errorMessage: err instanceof Error ? err.message : String(err),
            };
        }
        return {
            bootView: 'retry',
            registration: stored,
            playlistsLocked: true,
            errorMessage: 'Unable to reach Yestream Cloud. Check your network and retry.',
        };
    }
}

export async function recoverTvDevice(
    macInput: string,
    key6Input: string
): Promise<{
    ok: boolean;
    cooldown?: boolean;
    error?: string;
    state?: TvBootState;
}> {
    const cleanMac = formatMacAddressInput(macInput);
    const cleanKey6 = key6Input.trim();
    if (!isValidMacAddress(cleanMac) || !isValidKey6(cleanKey6)) {
        return {
            ok: false,
            error: 'Enter a valid MAC address (AA:BB:CC:DD:EE:FF) and 6-digit device key.',
        };
    }

    const platformInfo = detectTvPlatform();
    const osIdentity = await deriveTvHardwareIdentity();
    const fp = osIdentity.ok && osIdentity.hwidStrength === 'strong'
        ? osIdentity.hardwareFingerprint
        : null;

    const payload: DeviceRecoverRequest = {
        mac: cleanMac,
        key6: cleanKey6,
        hardwareFingerprint: fp,
        hwidStrength: fp ? 'strong' : 'weak',
        platform: platformInfo.platform,
        model: platformInfo.model,
        os: platformInfo.os,
        appVersion: platformInfo.appVersion,
    };

    try {
        const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/devices/recover`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });

        if (res.status === 401) {
            return { ok: false, error: 'Invalid MAC address or 6-digit device key' };
        }
        if (res.status === 429) {
            return {
                ok: false,
                cooldown: true,
                error: 'Too many attempts — wait 10 minutes before retrying',
            };
        }
        if (res.status === 409) {
            const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
            return {
                ok: false,
                error: errData.error || 'This device is linked to another account.',
                state: {
                    bootView: 'conflict',
                    registration: null,
                    playlistsLocked: true,
                    errorMessage: errData.error || null,
                },
            };
        }
        if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
            return { ok: false, error: errData.error || `Recovery failed (HTTP ${res.status})` };
        }

        const json = (await res.json()) as DeviceRegisterResponse;
        if (!json.credential) {
            return { ok: false, error: 'Recovery response missing credential.' };
        }

        const key = json.key6 || json.deviceKey || cleanKey6;
        const registration: TvDeviceRegistration = {
            deviceId: json.deviceId,
            mac: json.mac,
            key6: key,
            deviceKey: key,
            credential: json.credential,
            status: json.status || 'trial',
            plan: json.plan || 'TRIAL',
            expiresAt: json.expiresAt || json.trialEndsAt || '',
            serverTime: json.serverTime || new Date().toISOString(),
            accessAllowed: json.accessAllowed,
            remainingDays: json.remainingDays ?? null,
            ownerLock: Boolean(json.ownerLock),
            requiresRecovery: false,
            playlistsLocked: false,
            portalLoginUrl: json.portalLoginUrl || buildCustomerLoginUrl(json.mac, key),
            activateUrl: json.activateUrl || null,
            configVersion: json.configVersion || 1,
            platform: platformInfo.platform,
            model: platformInfo.model,
            os: platformInfo.os,
            v1Bound: true,
        };
        saveStoredTvRegistration(registration);
        return {
            ok: true,
            state: {
                bootView: resolveBootViewFromReg(registration),
                registration,
                playlistsLocked: false,
            },
        };
    } catch {
        return { ok: false, error: 'Network error while unlocking device.' };
    }
}

/** Backwards-compatible wrapper returning registration for existing callers. */
export async function registerTvDevice(): Promise<TvDeviceRegistration | null> {
    const state = await registerTvSession();
    return state.registration;
}

/**
 * Synchronizes with Yestream Cloud API (/api/v1/device/sync) using Bearer credential.
 */
export async function syncTvDevice(
    currentReg: TvDeviceRegistration
): Promise<{ registration: TvDeviceRegistration; playlists: TvCloudPlaylist[]; bootView?: TvBootView }> {
    const reg = currentReg;
    if (!reg || !reg.credential || reg.playlistsLocked || reg.requiresRecovery) {
        return { registration: reg, playlists: [], bootView: reg?.requiresRecovery ? 'recovery' : undefined };
    }

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/device/sync`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${reg.credential}`,
            },
            signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (res.ok) {
            const data = await res.json();
            const deviceData = data.device || {};
            const entitlementData = data.entitlement || {};

            const key = deviceData.key6 || deviceData.deviceKey || reg.key6;
            const updatedReg: TvDeviceRegistration = {
                ...reg,
                status: entitlementData.status || deviceData.status || data.status || reg.status,
                plan: entitlementData.plan || deviceData.plan || data.plan || reg.plan,
                expiresAt:
                    entitlementData.expiresAt ||
                    deviceData.expiresAt ||
                    data.expiresAt ||
                    reg.expiresAt,
                accessAllowed:
                    typeof entitlementData.accessAllowed === 'boolean'
                        ? entitlementData.accessAllowed
                        : typeof data.accessAllowed === 'boolean'
                        ? data.accessAllowed
                        : reg.accessAllowed,
                remainingDays:
                    entitlementData.remainingDays !== undefined
                        ? entitlementData.remainingDays
                        : data.remainingDays !== undefined
                        ? data.remainingDays
                        : reg.remainingDays,
                activateUrl: data.activateUrl || reg.activateUrl,
                serverTime: data.serverTime || new Date().toISOString(),
                configVersion: data.configVersion || reg.configVersion,
                ownerLock:
                    typeof deviceData.ownerLock === 'boolean'
                        ? deviceData.ownerLock
                        : typeof data.ownerLock === 'boolean'
                        ? data.ownerLock
                        : reg.ownerLock,
                key6: key,
                deviceKey: key,
                portalLoginUrl: deviceData.portalLoginUrl || buildCustomerLoginUrl(reg.mac, key),
            };

            saveStoredTvRegistration(updatedReg);
            return {
                registration: updatedReg,
                playlists: Array.isArray(data.playlists) ? data.playlists : [],
                bootView: resolveBootViewFromReg(updatedReg),
            };
        } else if (res.status === 401) {
            const refreshed = await registerTvSession();
            return {
                registration: refreshed.registration || reg,
                playlists: [],
                bootView: refreshed.bootView,
            };
        }
    } catch {
        // Network offline
    }

    return { registration: reg, playlists: [] };
}

/**
 * Updates the device Owner Lock setting (PATCH /api/v1/device/owner-lock) using Bearer credential.
 */
export async function setTvOwnerLock(
    currentReg: TvDeviceRegistration | null,
    ownerLock: boolean
): Promise<{
    ok: boolean;
    ownerLock?: boolean;
    registration?: TvDeviceRegistration;
    error?: string;
}> {
    if (!currentReg || !currentReg.credential) {
        return { ok: false, error: 'Device credential unavailable.' };
    }
    try {
        const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/device/owner-lock`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${currentReg.credential}`,
            },
            body: JSON.stringify({ ownerLock }),
        });

        if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
            return {
                ok: false,
                error: errData.error || `Failed to update lock (HTTP ${res.status})`,
            };
        }

        const data = (await res.json().catch(() => ({ ownerLock }))) as OwnerLockResponse;
        const confirmed = Boolean(data.ownerLock);
        const updated: TvDeviceRegistration = {
            ...currentReg,
            ownerLock: confirmed,
        };
        saveStoredTvRegistration(updated);
        return { ok: true, ownerLock: confirmed, registration: updated };
    } catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : 'Network error updating device lock.',
        };
    }
}

/**
 * Deletes a playlist from the Yestream Cloud backend (/api/v1/device/playlists/:id).
 */
export async function deleteTvCloudPlaylist(
    reg: TvDeviceRegistration | null,
    playlistId: string
): Promise<boolean> {
    if (!reg || !reg.credential || reg.playlistsLocked || reg.requiresRecovery) return false;
    try {
        const res = await fetch(
            `${YESTREAM_CLOUD_ORIGIN}/api/v1/device/playlists/${encodeURIComponent(playlistId)}`,
            {
                method: 'DELETE',
                headers: {
                    Authorization: `Bearer ${reg.credential}`,
                    ...(reg.deviceId ? { 'x-device-id': reg.deviceId } : {}),
                },
            }
        );
        return res.ok || res.status === 404;
    } catch {
        return false;
    }
}

export function isTvExpired(registration: TvDeviceRegistration | null): boolean {
    if (!registration) return false;
    if (registration.requiresRecovery) return false;
    if (typeof registration.accessAllowed === 'boolean') {
        return !registration.accessAllowed;
    }
    if (registration.status === 'expired' || registration.status === 'suspended') {
        return true;
    }
    if (registration.plan === 'FOREVER' || registration.plan === 'LIFETIME') {
        return false;
    }
    if (registration.expiresAt && registration.serverTime) {
        const expiry = Date.parse(registration.expiresAt);
        const now = Date.parse(registration.serverTime);
        if (!isNaN(expiry) && !isNaN(now) && expiry <= now) {
            return true;
        }
    }
    return false;
}
