/**
 * Locked Yestream v1 device hardware fingerprint & registration/recovery contract.
 * Never change the v1 formula without introducing an explicit v2 migration path.
 */

export type HwidStrength = 'strong' | 'weak';

export type YestreamPlatformKey =
    | 'android'
    | 'roku'
    | 'tizen'
    | 'webos'
    | 'win'
    | 'macos'
    | 'linux'
    | 'ios'
    | 'tvos';

export type DeviceBootView =
    | 'loading'
    | 'home'
    | 'recovery'
    | 'expired'
    | 'conflict'
    | 'decommissioned'
    | 'retry';

export interface DerivedHardwareIdentity {
    hardwareFingerprint: string | null;
    hwidStrength: HwidStrength;
}

export interface DeviceRegisterRequest {
    credential?: string;
    mac?: string;
    hardwareFingerprint: string | null;
    hwidStrength: HwidStrength;
    platform: string;
    model: string;
    os?: string;
    appVersion?: string;
}

export interface DeviceRecoverRequest {
    mac: string;
    key6: string;
    hardwareFingerprint: string | null;
    hwidStrength?: HwidStrength;
    platform?: string;
    model?: string;
    os?: string;
    appVersion?: string;
}

export interface DeviceRegisterResponse {
    deviceId?: string;
    mac: string;
    key6: string | null;
    deviceKey: string | null;
    credential: string | null;
    trialDays?: number;
    trialEndsAt?: string;
    expiresAt?: string;
    status?: 'trial' | 'active' | 'expired' | 'suspended' | string;
    plan?: string;
    accessAllowed?: boolean;
    remainingDays?: number;
    configVersion?: number;
    portalLoginUrl?: string | null;
    recoveryPortalUrl?: string | null;
    activateUrl?: string | null;
    matchRule?: 'credential' | 'hardware_fingerprint' | 'new_device' | string;
    recovered?: boolean;
    recoveredAuto?: boolean;
    ownerLock?: boolean;
    requiresRecovery?: boolean;
    playlistsLocked?: boolean;
    recoveryMessage?: string | null;
    serverTime?: string;
}

export interface OwnerLockResponse {
    ownerLock: boolean;
    updatedAt?: string;
}

export interface DeviceErrorResponse {
    error?: string;
    code?: 'hardware_fingerprint_conflict' | 'mac_already_claimed' | string;
    recoveryPortalUrl?: string;
    activateUrl?: string;
}

const INVALID_LITERALS = new Set([
    '9774d56d682e549c',
    'unknown',
    'null',
    'none',
    'n/a',
    'undefined',
    'invalid',
]);

/** Reject null/empty, < 4 chars, known Android bug ID, all-zeros, and placeholder literals. */
export function normalizeRawOsId(rawOsId: string | null | undefined): string | null {
    if (typeof rawOsId !== 'string') {
        return null;
    }

    const normalized = rawOsId.trim().replace(/^\{|\}$/g, '').toLowerCase();
    if (normalized.length < 4) {
        return null;
    }
    if (INVALID_LITERALS.has(normalized)) {
        return null;
    }
    if (/^0+([-:]0+)*$/.test(normalized)) {
        return null;
    }

    return normalized;
}

/** Exact locked canonical input for v1 fingerprint derivation. */
export function buildCanonicalFingerprintInput(
    platformKey: YestreamPlatformKey,
    normalizedOsId: string
): string {
    return `yestream:v1:${platformKey}:${normalizedOsId}`;
}

const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function encodeUtf8Bytes(message: string): Uint8Array<ArrayBuffer> {
    if (typeof TextEncoder !== 'undefined') {
        return new Uint8Array(new TextEncoder().encode(message));
    }
    const utf8 = unescape(encodeURIComponent(message));
    const bytes = new Uint8Array(utf8.length);
    for (let i = 0; i < utf8.length; i += 1) {
        bytes[i] = utf8.charCodeAt(i);
    }
    return bytes;
}

/** Pure-JS SHA-256 fallback for runtimes without WebCrypto Secure Context (e.g. older Fire OS WebView). */
export function sha256HexSync(message: string): string {
    const bytes = encodeUtf8Bytes(message);
    const bitLen = bytes.length * 8;
    const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(totalLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;

    const view = new DataView(padded.buffer);
    view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(totalLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;

    const w = new Int32Array(64);
    for (let offset = 0; offset < totalLen; offset += 64) {
        for (let i = 0; i < 16; i += 1) {
            w[i] = view.getInt32(offset + i * 4, false);
        }
        for (let i = 16; i < 64; i += 1) {
            const s0 =
                ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
                ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
                (w[i - 15] >>> 3);
            const s1 =
                ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
                ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
                (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }

        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        let f = h5;
        let g = h6;
        let h = h7;

        for (let i = 0; i < 64; i += 1) {
            const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
            const ch = (e & f) ^ (~e & g);
            const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) | 0;
            const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) | 0;

            h = g;
            g = f;
            f = e;
            e = (d + temp1) | 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) | 0;
        }

        h0 = (h0 + a) | 0;
        h1 = (h1 + b) | 0;
        h2 = (h2 + c) | 0;
        h3 = (h3 + d) | 0;
        h4 = (h4 + e) | 0;
        h5 = (h5 + f) | 0;
        h6 = (h6 + g) | 0;
        h7 = (h7 + h) | 0;
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7]
        .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
        .join('');
}

async function defaultWebSha256Hex(message: string): Promise<string> {
    const webCrypto = typeof crypto !== 'undefined' ? crypto : undefined;
    if (
        webCrypto &&
        webCrypto.subtle &&
        typeof webCrypto.subtle.digest === 'function'
    ) {
        try {
            const bytes = encodeUtf8Bytes(message);
            const digest = await webCrypto.subtle.digest('SHA-256', bytes);
            return Array.from(new Uint8Array(digest))
                .map((b) => b.toString(16).padStart(2, '0'))
                .join('');
        } catch {
            // Fall back to pure-JS SHA-256 if SubtleCrypto rejects non-secure context.
        }
    }
    return sha256HexSync(message);
}

/**
 * Pure v1 fingerprint derivation.
 * Strictly enforces: weak => hardwareFingerprint === null.
 */
export async function computeV1Fingerprint(
    platformKey: YestreamPlatformKey | null,
    rawOsId: string | null | undefined,
    sha256HexFn: (input: string) => Promise<string> | string = defaultWebSha256Hex
): Promise<DerivedHardwareIdentity> {
    if (!platformKey) {
        return { hardwareFingerprint: null, hwidStrength: 'weak' };
    }

    const normalized = normalizeRawOsId(rawOsId);
    if (!normalized) {
        return { hardwareFingerprint: null, hwidStrength: 'weak' };
    }

    const canonicalInput = buildCanonicalFingerprintInput(platformKey, normalized);
    const hex = String(await sha256HexFn(canonicalInput)).trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(hex)) {
        throw new Error(`Expected 64-char lowercase hex SHA-256, got length ${hex.length}`);
    }

    return {
        hardwareFingerprint: `v1:${hex}`,
        hwidStrength: 'strong',
    };
}

/** Formats MAC input cleanly (`AA:BB:CC:DD:EE:FF`) when users enter 12 hex digits or colon-separated octets. */
export function normalizeMacInput(raw: string): string {
    const cleaned = raw.trim().toUpperCase().replace(/[^0-9A-F]/g, '');
    if (cleaned.length !== 12) {
        return raw.trim().toUpperCase();
    }
    return cleaned.match(/.{1,2}/g)?.join(':') ?? raw.trim().toUpperCase();
}

/** Auto-formats live typed MAC input to uppercase AA:BB:CC:DD:EE:FF (capped at 12 hex chars). */
export function formatMacAddressInput(raw: string): string {
    const cleaned = raw.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 12);
    return cleaned.match(/.{1,2}/g)?.join(':') ?? '';
}

/** Validates a complete 12-hex-digit MAC address (`AA:BB:CC:DD:EE:FF`). */
export function isValidMacAddress(raw: string): boolean {
    return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(normalizeMacInput(raw));
}

/** Sanitizes a 6-digit device key to digits only (max 6). */
export function sanitizeKey6Input(raw: string): string {
    return raw.replace(/\D/g, '').slice(0, 6);
}

/** Validates an exact 6-digit numeric device key. */
export function isValidKey6(raw: string): boolean {
    return /^\d{6}$/.test(raw.trim());
}

export const publicActivationPortal = 'https://yestream.ai.studio/activate';

export function deviceActivationQrUrl(mac?: string | null, key?: string | null): string {
    if (!mac || !key) return publicActivationPortal;
    return 'https://yestream-405211835468.europe-west2.run.app/customer/login?mac=' +
        encodeURIComponent(mac) + '&key=' + encodeURIComponent(key) + '&redirect=/me/activate';
}
