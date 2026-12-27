import { Injectable, signal, computed, inject, Injector } from '@angular/core';
import { Store } from '@ngrx/store';
import { PlaylistActions } from '@iptvnator/m3u-state';
import {
    computeV1Fingerprint,
    DerivedHardwareIdentity,
    DeviceBootView,
    DeviceErrorResponse,
    DeviceRecoverRequest,
    DeviceRegisterRequest,
    DeviceRegisterResponse,
    isValidKey6,
    isValidMacAddress,
    normalizeMacInput,
    OwnerLockResponse,
    Playlist,
    XTREAM_CONTENT_TYPES,
    YestreamPlatformKey,
} from '@iptvnator/shared/interfaces';
import { normalizePlaylistUrl } from '@iptvnator/shared/m3u-utils';
import { PlaylistsService, DataService, isAmazonFireTvBuild } from '@iptvnator/services';
import { firstValueFrom } from 'rxjs';

export const YESTREAM_CLOUD_ORIGIN = 'https://yestream-405211835468.europe-west2.run.app';
const YESTREAM_STORAGE_KEY = 'yestream_device_identity_v1';
const YESTREAM_LEGACY_RAW_ID_KEY = 'yestream_raw_hardware_id';
const YESTREAM_ID_MAP_KEY = 'yestream_id_mapping_v1';
const NATIVE_BRIDGE_TIMEOUT_MS = 4000;

interface NativeIdentityRead extends DerivedHardwareIdentity {
    ok: boolean;
    error?: string;
}

interface StoredCredentialSnapshot {
    credential: string | null;
    mac: string | null;
    key6: string | null;
}

export interface YestreamCloudPlaylist {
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

export interface YestreamSyncResponse {
    serverTime: string;
    trialDays: number;
    configVersion: number;
    changed?: boolean;
    status?: string;
    plan?: string;
    expiresAt?: string;
    playlists: YestreamCloudPlaylist[];
}

@Injectable({
    providedIn: 'root'
})
export class YestreamCloudService {
    private readonly store = inject(Store);
    private readonly injector = inject(Injector);
    private get playlistsService(): PlaylistsService {
        return this.injector.get(PlaylistsService);
    }
    private get dataService(): DataService {
        return this.injector.get(DataService);
    }

    readonly registration = signal<DeviceRegisterResponse | null>(null);
    readonly loading = signal<boolean>(false);
    readonly verifying = signal<boolean>(false);
    readonly syncLoading = signal<boolean>(false);
    readonly error = signal<string | null>(null);
    readonly cloudPlaylists = signal<YestreamCloudPlaylist[]>([]);
    readonly configVersion = signal<number>(0);

    readonly bootView = signal<DeviceBootView>('loading');
    readonly playlistsLocked = signal<boolean>(false);
    readonly recoveryError = signal<string | null>(null);
    readonly recoveryCooldown = signal<boolean>(false);
    readonly recoveryLoading = signal<boolean>(false);
    readonly identityReadError = signal<string | null>(null);
    readonly ownerLock = signal<boolean>(false);
    readonly ownerLockLoading = signal<boolean>(false);
    readonly ownerLockError = signal<string | null>(null);
    readonly autoRestoreNotice = signal<string | null>(null);
    readonly transferModalOpen = signal<boolean>(false);
    readonly conflictBanner = signal<{
        message: string;
        recoveryPortalUrl?: string;
        activateUrl?: string;
    } | null>(null);

    private latestIdentity: DerivedHardwareIdentity = {
        hardwareFingerprint: null,
        hwidStrength: 'weak',
    };
    private activeCredential: string | null = null;
    private registerInFlight: Promise<void> | null = null;
    private autoRestoreNoticeTimer: ReturnType<typeof setTimeout> | null = null;

    readonly macAddress = computed(() => this.registration()?.mac ?? '');
    readonly deviceKey = computed(() => this.registration()?.key6 ?? this.registration()?.deviceKey ?? '');
    readonly plan = computed(() => this.registration()?.plan ?? '');
    readonly status = computed(() => this.registration()?.status ?? '');
    readonly expiresAt = computed(() => this.registration()?.expiresAt ?? '');
    readonly remainingDays = computed(() => this.registration()?.remainingDays ?? null);
    readonly portalLoginUrl = computed(() => this.registration()?.portalLoginUrl ?? '');
    readonly recoveryPortalUrl = computed(
        () => this.registration()?.recoveryPortalUrl || this.registration()?.portalLoginUrl || ''
    );
    readonly activateUrl = computed(() => this.registration()?.activateUrl ?? '');
    readonly recoveryMessage = computed(() => this.registration()?.recoveryMessage ?? null);
    readonly requiresRecovery = computed(
        () => Boolean(this.registration()?.requiresRecovery) || this.bootView() === 'recovery'
    );

    get isAmazonStore(): boolean {
        return isAmazonFireTvBuild();
    }

    readonly isExpired = computed(() => {
        if (this.isAmazonStore) return false;
        const reg = this.registration();
        if (!reg) return false;
        if (reg.requiresRecovery) return false;
        if (typeof reg.accessAllowed === 'boolean') {
            return !reg.accessAllowed;
        }
        if (reg.status === 'expired' || reg.status === 'suspended') return true;
        if (reg.plan === 'FOREVER' || reg.plan === 'LIFETIME') return false;
        if (reg.expiresAt && reg.serverTime) {
            return Date.parse(reg.expiresAt) <= Date.parse(reg.serverTime);
        }
        return false;
    });

    private idMap: Record<string, string> = {}; // localId -> cloudId

    constructor() {
        this.loadLegacyDisplayFallback();
        this.loadIdMap();
        if (typeof window !== 'undefined') {
            void this.registerDevice();
        }
    }

    private hasElectronBridge(): boolean {
        return typeof window !== 'undefined' && Boolean((window as any).electron?.yestreamGetHardwareIdentity);
    }

    private hasAndroidBridge(): boolean {
        return typeof window !== 'undefined' && typeof (window as any).TvShell?.postMessage === 'function';
    }

    private hasIosBridge(): boolean {
        return (
            typeof window !== 'undefined' &&
            typeof (window as any).webkit?.messageHandlers?.YestreamDevice?.postMessage === 'function'
        );
    }

    private loadLegacyLocalRecord(): Record<string, any> | null {
        try {
            const raw = localStorage.getItem(YESTREAM_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
            return null;
        }
    }

    private loadLegacyDisplayFallback(): void {
        const legacy = this.loadLegacyLocalRecord();
        if (legacy?.mac) {
            this.registration.set({
                mac: legacy.mac,
                key6: legacy.key6 ?? null,
                deviceKey: legacy.deviceKey ?? legacy.key6 ?? null,
                credential: null,
                status: legacy.status,
                plan: legacy.plan,
                expiresAt: legacy.expiresAt,
                accessAllowed: legacy.accessAllowed,
                remainingDays: legacy.remainingDays,
                ownerLock: Boolean(legacy.ownerLock),
                portalLoginUrl: legacy.portalLoginUrl,
                activateUrl: legacy.activateUrl,
            });
            this.ownerLock.set(Boolean(legacy.ownerLock));
        }
    }

    private saveDisplayCache(
        reg: DeviceRegisterResponse,
        persistCredentialInWebStorage: boolean
    ): void {
        this.registration.set(reg);
        if (typeof reg.ownerLock === 'boolean') {
            this.ownerLock.set(reg.ownerLock);
        }
        try {
            // Never persist hardwareFingerprint or hwidStrength to storage.
            const safeSnapshot: Record<string, unknown> = {
                deviceId: reg.deviceId,
                mac: reg.mac,
                key6: reg.key6,
                deviceKey: reg.deviceKey,
                status: reg.status,
                plan: reg.plan,
                expiresAt: reg.expiresAt,
                remainingDays: reg.remainingDays,
                accessAllowed: reg.accessAllowed,
                ownerLock: Boolean(reg.ownerLock),
                portalLoginUrl: reg.portalLoginUrl,
                activateUrl: reg.activateUrl,
                serverTime: reg.serverTime,
            };
            if (persistCredentialInWebStorage && reg.credential) {
                safeSnapshot['credential'] = reg.credential;
            }
            localStorage.setItem(YESTREAM_STORAGE_KEY, JSON.stringify(safeSnapshot));
            localStorage.removeItem(YESTREAM_LEGACY_RAW_ID_KEY);
        } catch {
            // ignore
        }
    }

    private loadIdMap(): void {
        try {
            const raw = localStorage.getItem(YESTREAM_ID_MAP_KEY);
            if (raw) {
                this.idMap = JSON.parse(raw) || {};
            }
        } catch {
            this.idMap = {};
        }
    }

    private saveIdMap(): void {
        try {
            localStorage.setItem(YESTREAM_ID_MAP_KEY, JSON.stringify(this.idMap));
        } catch {
            // ignore
        }
    }

    private invokeAndroidBridge<T = any>(
        command: string,
        extraArgs: string[] = []
    ): Promise<T> {
        return new Promise((resolve, reject) => {
            const tvShell = (window as any).TvShell;
            if (!tvShell || typeof tvShell.postMessage !== 'function') {
                reject(new Error('Android TvShell bridge unavailable'));
                return;
            }
            const requestId = `and_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            let settled = false;
            const cleanup = () => {
                clearTimeout(timer);
                tvShell.removeEventListener?.('message', onMessage);
            };
            const onMessage = (event: MessageEvent) => {
                try {
                    const data =
                        typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
                    if (data?.type === 'yestreamDeviceReply' && data?.requestId === requestId) {
                        settled = true;
                        cleanup();
                        resolve(data as T);
                    }
                } catch {
                    // ignore unrelated bridge messages
                }
            };
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error(`Android bridge ${command} timed out`));
            }, NATIVE_BRIDGE_TIMEOUT_MS);

            tvShell.addEventListener?.('message', onMessage);
            tvShell.postMessage(JSON.stringify([command, requestId, ...extraArgs]));
        });
    }

    private invokeIosBridge<T = any>(
        action: string,
        payload?: Record<string, unknown>
    ): Promise<T> {
        return new Promise((resolve, reject) => {
            const handler = (window as any).webkit?.messageHandlers?.YestreamDevice;
            if (!handler || typeof handler.postMessage !== 'function') {
                reject(new Error('iOS YestreamDevice handler unavailable'));
                return;
            }
            const requestId = `ios_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const win = window as any;
            if (!win.__yestreamPendingIosCallbacks) {
                win.__yestreamPendingIosCallbacks = new Map<string, (data: any) => void>();
            }
            if (!win.__yestreamNativeDeviceReply) {
                win.__yestreamNativeDeviceReply = (data: any) => {
                    const cb = data?.requestId
                        ? win.__yestreamPendingIosCallbacks.get(data.requestId)
                        : null;
                    if (cb) {
                        cb(data);
                    }
                };
            }

            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                win.__yestreamPendingIosCallbacks.delete(requestId);
                reject(new Error(`iOS bridge ${action} timed out`));
            }, NATIVE_BRIDGE_TIMEOUT_MS);

            win.__yestreamPendingIosCallbacks.set(requestId, (data: any) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                win.__yestreamPendingIosCallbacks.delete(requestId);
                resolve(data as T);
            });

            handler.postMessage({ action, requestId, payload: payload ?? {} });
        });
    }

    private async readProtectedCredential(): Promise<StoredCredentialSnapshot> {
        if (this.hasElectronBridge()) {
            try {
                const res = await (window as any).electron.yestreamLoadDeviceCredential();
                return {
                    credential: res?.credential ?? null,
                    mac: res?.mac ?? null,
                    key6: res?.key6 ?? null,
                };
            } catch {
                return { credential: null, mac: null, key6: null };
            }
        }
        if (this.hasAndroidBridge()) {
            try {
                const res = await this.invokeAndroidBridge<StoredCredentialSnapshot>('loadDeviceCredential');
                return {
                    credential: res?.credential ?? null,
                    mac: res?.mac ?? null,
                    key6: res?.key6 ?? null,
                };
            } catch {
                return { credential: null, mac: null, key6: null };
            }
        }
        if (this.hasIosBridge()) {
            try {
                const res = await this.invokeIosBridge<StoredCredentialSnapshot>('loadDeviceCredential');
                return {
                    credential: res?.credential ?? null,
                    mac: res?.mac ?? null,
                    key6: res?.key6 ?? null,
                };
            } catch {
                return { credential: null, mac: null, key6: null };
            }
        }
        const legacy = this.loadLegacyLocalRecord();
        return {
            credential: legacy?.['credential'] ?? null,
            mac: legacy?.['mac'] ?? null,
            key6: legacy?.['key6'] ?? null,
        };
    }

    private async writeProtectedCredential(snapshot: {
        credential?: string | null;
        mac?: string | null;
        key6?: string | null;
    }): Promise<void> {
        if (snapshot.credential) {
            this.activeCredential = snapshot.credential;
        }
        if (this.hasElectronBridge()) {
            await (window as any).electron.yestreamSaveDeviceCredential(snapshot);
            return;
        }
        if (this.hasAndroidBridge()) {
            await this.invokeAndroidBridge('saveDeviceCredential', [JSON.stringify(snapshot)]);
            return;
        }
        if (this.hasIosBridge()) {
            await this.invokeIosBridge('saveDeviceCredential', snapshot);
        }
    }

    private async deriveOsIdentity(): Promise<NativeIdentityRead> {
        if (this.hasElectronBridge()) {
            try {
                const res = await (window as any).electron.yestreamGetHardwareIdentity();
                return {
                    ok: Boolean(res?.ok && res?.hardwareFingerprint),
                    hardwareFingerprint: res?.hardwareFingerprint ?? null,
                    hwidStrength: res?.hwidStrength === 'strong' && res?.hardwareFingerprint ? 'strong' : 'weak',
                    error: res?.error,
                };
            } catch (err) {
                return {
                    ok: false,
                    hardwareFingerprint: null,
                    hwidStrength: 'weak',
                    error: err instanceof Error ? err.message : String(err),
                };
            }
        }

        if (this.hasAndroidBridge()) {
            try {
                const res = await this.invokeAndroidBridge<{ rawOsId?: string | null }>('getHardwareId');
                const derived = await computeV1Fingerprint('android', res?.rawOsId ?? null);
                if (!derived.hardwareFingerprint) {
                    return {
                        ok: false,
                        hardwareFingerprint: null,
                        hwidStrength: 'weak',
                        error: 'ANDROID_ID unavailable or rejected',
                    };
                }
                return { ok: true, ...derived };
            } catch (err) {
                return {
                    ok: false,
                    hardwareFingerprint: null,
                    hwidStrength: 'weak',
                    error: err instanceof Error ? err.message : String(err),
                };
            }
        }

        if (this.hasIosBridge()) {
            try {
                const res = await this.invokeIosBridge<{ rawOsId?: string | null; error?: string }>('getHardwareId');
                const derived = await computeV1Fingerprint('ios', res?.rawOsId ?? null);
                if (!derived.hardwareFingerprint) {
                    return {
                        ok: false,
                        hardwareFingerprint: null,
                        hwidStrength: 'weak',
                        error: res?.error || 'iOS Keychain UUID unavailable',
                    };
                }
                return { ok: true, ...derived };
            } catch (err) {
                return {
                    ok: false,
                    hardwareFingerprint: null,
                    hwidStrength: 'weak',
                    error: err instanceof Error ? err.message : String(err),
                };
            }
        }

        // Standard Browser Web: always weak => null (never invent a browser fingerprint).
        return {
            ok: true,
            hardwareFingerprint: null,
            hwidStrength: 'weak',
        };
    }

    static detectDevicePlatform(): { platform: string; model: string; os: string; appVersion: string } {
        const appVersion = '0.25.1';
        if (typeof window === 'undefined') {
            return { platform: 'Web', model: 'Server', os: 'Linux', appVersion };
        }

        const ua = navigator.userAgent || '';
        const isTouch = (navigator.maxTouchPoints || 0) > 0;
        const isTvShell = !!((window as any).TvShell || (window as any).__tvShell || ua.includes('Yestream/'));
        const isElectron = !!((window as any).electron || (window as any).electronBridge || ua.includes('Electron'));
        const isTizen = !!((window as any).tizen || ua.includes('Tizen') || (ua.includes('SmartTV') && ua.includes('Samsung')));
        const isWebOS = !!((window as any).webOS || ua.includes('Web0S') || ua.includes('NetCast'));
        const isFireTv = ua.includes('AFT') || ua.includes('FireTV') || ua.includes('Silk');
        const isAndroid = ua.includes('Android');
        const isAndroidTv = (isTvShell && !isTouch) || ua.includes('Android TV') || ua.includes('GoogleTV') || ua.includes('BRAVIA') || ua.includes('SHIELD');

        // 1. Amazon Fire TV / Firestick
        if (isFireTv) {
            let model = 'Amazon Fire TV / Firestick';
            const aftMatch = ua.match(/AFT[A-Z0-9]+/i);
            if (aftMatch) model = `Amazon ${aftMatch[0]}`;
            return { platform: 'Fire TV', model, os: 'Fire OS', appVersion };
        }

        // 2. Android TV / Google TV
        if (isAndroidTv) {
            return { platform: 'Android TV', model: 'Android TV Device', os: 'Android TV', appVersion };
        }

        // 3. Samsung Tizen TV
        if (isTizen) {
            return { platform: 'Samsung TV', model: 'Samsung Smart TV (Tizen)', os: 'Tizen OS', appVersion };
        }

        // 4. LG webOS TV
        if (isWebOS) {
            return { platform: 'LG TV', model: 'LG Smart TV (webOS)', os: 'webOS', appVersion };
        }

        // 5. Android Phone / Tablet (Native APK or Mobile Browser)
        if (isAndroid) {
            let model = isTouch ? 'Android Mobile' : 'Android Device';
            const yestreamMatch = ua.match(/Yestream\/[^\s]+\s*\((Mobile|TV);\s*([^)]+)\)/);
            if (yestreamMatch && yestreamMatch[2]) {
                model = yestreamMatch[2].trim();
            } else {
                const match = ua.match(/Android[^;]+;\s*([^;)]+)[;)]/);
                if (match && match[1]) {
                    const raw = match[1].trim();
                    if (!raw.includes('Build/') && !raw.startsWith('wv')) {
                        model = raw.replace(/\s*Build\/.*$/, '');
                    }
                }
            }
            const platform = isTvShell ? 'Android' : 'Web (Android)';
            return { platform, model, os: 'Android', appVersion };
        }

        // 6. Apple iOS / iPadOS
        if (/iPhone|iPad|iPod/.test(ua)) {
            const isTablet = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && isTouch);
            return {
                platform: isTablet ? 'iPadOS' : 'iOS',
                model: isTablet ? 'Apple iPad' : 'Apple iPhone',
                os: isTablet ? 'iPadOS' : 'iOS',
                appVersion
            };
        }

        // 7. Desktop Electron App (macOS, Windows, Linux)
        if (isElectron) {
            if (ua.includes('Mac')) return { platform: 'macOS', model: 'Mac Desktop App', os: 'macOS', appVersion };
            if (ua.includes('Win')) return { platform: 'Windows', model: 'Windows Desktop App', os: 'Windows', appVersion };
            return { platform: 'Linux', model: 'Linux Desktop App', os: 'Linux', appVersion };
        }

        // 8. Standard Desktop Web Browser
        if (ua.includes('Mac')) return { platform: 'Web', model: 'Mac Browser Client', os: 'macOS', appVersion };
        if (ua.includes('Win')) return { platform: 'Web', model: 'Windows Browser Client', os: 'Windows', appVersion };
        if (ua.includes('Linux')) return { platform: 'Web', model: 'Linux Browser Client', os: 'Linux', appVersion };

        return { platform: 'Web', model: 'Browser Client', os: 'Unknown', appVersion };
    }

    readonly deviceInfo = computed(() => YestreamCloudService.detectDevicePlatform());

    async retryHardwareIdentity(): Promise<void> {
        await this.registerDevice();
    }

    dismissConflictBanner(): void {
        this.conflictBanner.set(null);
    }

    dismissAutoRestoreNotice(): void {
        if (this.autoRestoreNoticeTimer) {
            clearTimeout(this.autoRestoreNoticeTimer);
            this.autoRestoreNoticeTimer = null;
        }
        this.autoRestoreNotice.set(null);
    }

    private showAutoRestoreNotice(message: string): void {
        this.dismissAutoRestoreNotice();
        if (this.isAmazonStore) return;
        this.autoRestoreNotice.set(message);
        this.autoRestoreNoticeTimer = setTimeout(() => {
            this.autoRestoreNotice.set(null);
            this.autoRestoreNoticeTimer = null;
        }, 8000);
    }

    openTransferRecovery(): void {
        this.recoveryError.set(null);
        this.recoveryCooldown.set(false);
        this.transferModalOpen.set(true);
    }

    closeTransferRecovery(): void {
        this.recoveryError.set(null);
        this.transferModalOpen.set(false);
    }

    async setOwnerLock(ownerLock: boolean): Promise<boolean> {
        const credential = this.activeCredential || this.registration()?.credential;
        if (!credential) {
            this.ownerLockError.set('Device is not registered yet.');
            return false;
        }

        this.ownerLockLoading.set(true);
        this.ownerLockError.set(null);
        try {
            const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/device/owner-lock`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${credential}`,
                },
                body: JSON.stringify({ ownerLock }),
            });

            if (res.status === 401) {
                this.activeCredential = null;
                this.ownerLockError.set('Session expired. Re-verifying device...');
                await this.registerDevice();
                return false;
            }

            if (!res.ok) {
                const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
                this.ownerLockError.set(errData.error || `Failed to update lock (HTTP ${res.status})`);
                return false;
            }

            const data = (await res.json().catch(() => ({ ownerLock }))) as OwnerLockResponse;
            const confirmedLock = Boolean(data.ownerLock);
            this.ownerLock.set(confirmedLock);
            const current = this.registration();
            if (current) {
                this.saveDisplayCache(
                    { ...current, ownerLock: confirmedLock },
                    !this.isNativeStoragePlatform()
                );
            }
            return true;
        } catch (err) {
            this.ownerLockError.set(err instanceof Error ? err.message : String(err));
            return false;
        } finally {
            this.ownerLockLoading.set(false);
        }
    }

    async registerDevice(): Promise<void> {
        if (this.registerInFlight) {
            return this.registerInFlight;
        }
        this.registerInFlight = this.performRegisterDevice().finally(() => {
            this.registerInFlight = null;
        });
        return this.registerInFlight;
    }

    private isNativeStoragePlatform(): boolean {
        return this.hasElectronBridge() || this.hasAndroidBridge() || this.hasIosBridge();
    }

    private applyAuthoritativeStatusView(data: DeviceRegisterResponse): void {
        if (this.isAmazonStore) {
            this.bootView.set('home');
            this.playlistsLocked.set(false);
            return;
        }
        if (data.accessAllowed === false || data.status === 'expired' || data.status === 'suspended') {
            this.bootView.set('expired');
        } else {
            this.bootView.set('home');
        }
    }

    private async performRegisterDevice(): Promise<void> {
        this.loading.set(true);
        this.verifying.set(true);
        this.error.set(null);
        this.identityReadError.set(null);

        try {
            const secure = await this.readProtectedCredential();
            const legacy = this.loadLegacyLocalRecord();
            const credential = secure.credential || legacy?.['credential'] || undefined;
            const legacyMac = !secure.credential && legacy?.['mac'] ? String(legacy['mac']) : undefined;
            const hasExistingAccount = Boolean(credential || legacyMac || secure.mac);

            if (credential) {
                this.activeCredential = credential;
            }

            const osIdentity = await this.deriveOsIdentity();
            if (!osIdentity.ok && hasExistingAccount) {
                // Rule 2 safety gate: NEVER send null/random identity on an existing account.
                this.identityReadError.set(osIdentity.error || 'Unable to verify hardware identity');
                this.playlistsLocked.set(true);
                this.bootView.set('retry');
                return;
            }

            // Brand-new install fallback: strictly enforce weak => hardwareFingerprint: null.
            const effectiveIdentity: DerivedHardwareIdentity = osIdentity.ok
                ? {
                      hardwareFingerprint: osIdentity.hardwareFingerprint,
                      hwidStrength: osIdentity.hwidStrength,
                  }
                : { hardwareFingerprint: null, hwidStrength: 'weak' };

            this.latestIdentity = effectiveIdentity;

            const devInfo = YestreamCloudService.detectDevicePlatform();
            const payload: DeviceRegisterRequest = {
                hardwareFingerprint:
                    effectiveIdentity.hwidStrength === 'weak'
                        ? null
                        : effectiveIdentity.hardwareFingerprint,
                hwidStrength: effectiveIdentity.hwidStrength,
                platform: devInfo.platform,
                model: devInfo.model,
                os: devInfo.os,
                appVersion: devInfo.appVersion,
            };
            if (credential) payload.credential = credential;
            if (legacyMac) payload.mac = legacyMac;

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 12000);
            const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/devices/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: controller.signal,
            }).finally(() => clearTimeout(timeoutId));

            if (res.status === 403) {
                if (this.isAmazonStore) {
                    this.playlistsLocked.set(false);
                    this.bootView.set('home');
                    return;
                }
                const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
                this.error.set(errData.error || 'This device has been decommissioned. Contact support.');
                this.playlistsLocked.set(true);
                this.bootView.set('decommissioned');
                return;
            }

            if (res.status === 409) {
                if (this.isAmazonStore) {
                    this.playlistsLocked.set(false);
                    this.bootView.set('home');
                    return;
                }
                const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
                this.error.set(errData.error || 'Device identity conflict.');

                if (errData.code === 'mac_already_claimed') {
                    this.playlistsLocked.set(true);
                    if (legacyMac) {
                        this.registration.set({
                            ...(this.registration() || {}),
                            mac: legacyMac,
                            key6: null,
                            deviceKey: null,
                            credential: null,
                            requiresRecovery: true,
                            playlistsLocked: true,
                            recoveryPortalUrl: errData.recoveryPortalUrl ?? null,
                            activateUrl: errData.activateUrl ?? null,
                            recoveryMessage: errData.error ?? null,
                        });
                    }
                    this.bootView.set('recovery');
                    return;
                }

                // hardware_fingerprint_conflict: NEVER mutate or auto-retry with a different fingerprint.
                if (credential && this.registration()?.mac) {
                    this.conflictBanner.set({
                        message:
                            errData.error ||
                            'This device hardware is linked to another account. Use Transfer License or contact support.',
                        recoveryPortalUrl: errData.recoveryPortalUrl,
                        activateUrl: errData.activateUrl,
                    });
                    this.applyAuthoritativeStatusView(this.registration()!);
                } else {
                    this.playlistsLocked.set(true);
                    this.registration.set({
                        ...(this.registration() || {}),
                        mac: this.registration()?.mac || legacyMac || '',
                        key6: null,
                        deviceKey: null,
                        credential: null,
                        recoveryPortalUrl: errData.recoveryPortalUrl ?? null,
                        activateUrl: errData.activateUrl ?? null,
                        recoveryMessage: errData.error ?? null,
                    });
                    this.bootView.set('conflict');
                }
                return;
            }

            if (res.status === 429) {
                const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
                this.error.set(
                    errData.error || 'Too many restore attempts — wait 15 minutes before retrying.'
                );
                const current = this.registration();
                if (current && (this.activeCredential || current.credential)) {
                    this.applyAuthoritativeStatusView(current);
                }
                return;
            }

            if (!res.ok) {
                const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
                throw new Error(errData.error || `HTTP ${res.status}`);
            }

            const data = (await res.json()) as DeviceRegisterResponse;
            if (typeof data.ownerLock === 'boolean') {
                this.ownerLock.set(data.ownerLock);
            }

            if (data.status === 'decommissioned') {
                if (this.isAmazonStore) {
                    this.playlistsLocked.set(false);
                    this.bootView.set('home');
                    return;
                }
                this.activeCredential = null;
                this.error.set('This device has been decommissioned. Contact support.');
                this.playlistsLocked.set(true);
                this.bootView.set('decommissioned');
                return;
            }

            if (data.requiresRecovery || !data.credential) {
                if (this.isAmazonStore) {
                    this.playlistsLocked.set(false);
                    this.transferModalOpen.set(false);
                    this.bootView.set('home');
                    return;
                }
                // Owner lock ON (or legacy player build): require MAC + key6 before unlocking playlists.
                this.activeCredential = null;
                this.playlistsLocked.set(true);
                this.transferModalOpen.set(false);
                this.registration.set({
                    ...data,
                    credential: null,
                    key6: null,
                    deviceKey: null,
                    playlistsLocked: true,
                    requiresRecovery: true,
                });
                this.bootView.set('recovery');
                return;
            }

            // 200 or 201 with credential: persist securely and clear any legacy raw ID.
            await this.writeProtectedCredential({
                credential: data.credential,
                mac: data.mac,
                key6: data.key6 ?? data.deviceKey ?? null,
            });
            this.saveDisplayCache(data, !this.isNativeStoragePlatform());
            this.playlistsLocked.set(this.isAmazonStore ? false : Boolean(data.playlistsLocked));
            this.recoveryError.set(null);
            this.recoveryCooldown.set(false);
            this.transferModalOpen.set(false);
            this.applyAuthoritativeStatusView(data);

            if (data.recoveredAuto) {
                this.showAutoRestoreNotice('Device recognized - your playlists were restored.');
                await this.syncFromCloud();
            } else if (res.status === 200 && !data.playlistsLocked) {
                void this.syncFromCloud();
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            this.error.set(msg);
            // Temporary offline/network failure must preserve existing registration & never invent a trial.
            const current = this.registration();
            if (current && (this.activeCredential || current.credential)) {
                this.applyAuthoritativeStatusView(current);
            }
        } finally {
            this.loading.set(false);
            this.verifying.set(false);
        }
    }

    async recoverDevice(macInput: string, key6Input: string): Promise<boolean> {
        const cleanMac = normalizeMacInput(macInput);
        const cleanKey6 = key6Input.trim();
        this.recoveryError.set(null);
        this.recoveryCooldown.set(false);

        if (!isValidMacAddress(cleanMac) || !isValidKey6(cleanKey6)) {
            this.recoveryError.set(
                'Enter a valid MAC address (AA:BB:CC:DD:EE:FF) and 6-digit device key.'
            );
            return false;
        }

        this.recoveryLoading.set(true);
        try {
            const osIdentity =
                this.latestIdentity.hwidStrength === 'strong' && this.latestIdentity.hardwareFingerprint
                    ? this.latestIdentity
                    : await this.deriveOsIdentity();

            const devInfo = YestreamCloudService.detectDevicePlatform();
            const payload: DeviceRecoverRequest = {
                mac: cleanMac,
                key6: cleanKey6,
                hardwareFingerprint:
                    osIdentity.hwidStrength === 'weak' ? null : osIdentity.hardwareFingerprint,
                hwidStrength: osIdentity.hwidStrength,
                platform: devInfo.platform,
                model: devInfo.model,
                os: devInfo.os,
                appVersion: devInfo.appVersion,
            };

            const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/devices/recover`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });

            if (res.status === 401) {
                this.recoveryError.set('Invalid MAC address or 6-digit device key');
                return false;
            }
            if (res.status === 429) {
                this.recoveryCooldown.set(true);
                this.recoveryError.set('Too many attempts — wait 10 minutes before retrying');
                return false;
            }
            if (res.status === 409) {
                if (this.isAmazonStore) {
                    this.playlistsLocked.set(false);
                    this.bootView.set('home');
                    return true;
                }
                const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
                this.recoveryError.set(errData.error || 'This device is linked to another account.');
                this.bootView.set('conflict');
                return false;
            }
            if (!res.ok) {
                const errData = (await res.json().catch(() => ({}))) as DeviceErrorResponse;
                this.recoveryError.set(errData.error || `Recovery failed (HTTP ${res.status})`);
                return false;
            }

            const data = (await res.json()) as DeviceRegisterResponse;
            if (!data.credential) {
                this.recoveryError.set('Recovery response did not include a credential.');
                return false;
            }

            await this.writeProtectedCredential({
                credential: data.credential,
                mac: data.mac,
                key6: data.key6 ?? data.deviceKey ?? cleanKey6,
            });
            this.saveDisplayCache(data, !this.isNativeStoragePlatform());
            this.playlistsLocked.set(false);
            this.conflictBanner.set(null);
            this.transferModalOpen.set(false);
            if (typeof data.ownerLock === 'boolean') {
                this.ownerLock.set(data.ownerLock);
            }
            this.applyAuthoritativeStatusView(data);
            await this.syncFromCloud();
            return true;
        } catch (err) {
            this.recoveryError.set(err instanceof Error ? err.message : String(err));
            return false;
        } finally {
            this.recoveryLoading.set(false);
        }
    }

    /**
     * Manual reload triggered by user: pulls playlists from Cloud API and synchronizes.
     */
    async syncFromCloud(): Promise<void> {
        if (this.playlistsLocked() || this.bootView() === 'recovery' || this.bootView() === 'retry') {
            return;
        }
        let credential = this.activeCredential || this.registration()?.credential;
        if (!credential) {
            await this.registerDevice();
            credential = this.activeCredential || this.registration()?.credential;
        }
        if (!credential || this.playlistsLocked()) {
            this.syncLoading.set(false);
            return;
        }

        const reg = this.registration();
        this.syncLoading.set(true);
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);

            const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/device/sync`, {
                headers: {
                    Authorization: `Bearer ${credential}`,
                },
                signal: controller.signal,
            }).finally(() => clearTimeout(timeoutId));

            if (!res.ok) {
                if (res.status === 401) {
                    console.warn('[YestreamCloud] Credential rejected (401), re-registering...');
                    this.activeCredential = null;
                    await this.registerDevice();
                }
                return;
            }

            const data: YestreamSyncResponse & {
                accessAllowed?: boolean;
                remainingDays?: number;
                activateUrl?: string;
                ownerLock?: boolean;
                device?: Partial<DeviceRegisterResponse>;
                entitlement?: Partial<DeviceRegisterResponse>;
            } = await res.json();
            const nextStatus = data.entitlement?.status || data.device?.status || data.status || reg?.status;
            const nextPlan = data.entitlement?.plan || data.device?.plan || data.plan || reg?.plan;
            const nextExpiry = data.entitlement?.expiresAt || data.device?.expiresAt || data.expiresAt || reg?.expiresAt;
            const nextOwnerLock =
                typeof data.device?.ownerLock === 'boolean'
                    ? data.device.ownerLock
                    : typeof data.ownerLock === 'boolean'
                    ? data.ownerLock
                    : reg?.ownerLock;
            if (typeof nextOwnerLock === 'boolean') {
                this.ownerLock.set(nextOwnerLock);
            }
            const nextAccessAllowed =
                typeof data.entitlement?.accessAllowed === 'boolean'
                    ? data.entitlement.accessAllowed
                    : typeof data.accessAllowed === 'boolean'
                    ? data.accessAllowed
                    : reg?.accessAllowed;

            if (reg) {
                const updated: DeviceRegisterResponse = {
                    ...reg,
                    credential,
                    status: nextStatus,
                    plan: nextPlan,
                    expiresAt: nextExpiry,
                    accessAllowed: nextAccessAllowed,
                    ownerLock: nextOwnerLock,
                    remainingDays: data.entitlement?.remainingDays ?? data.remainingDays ?? reg.remainingDays,
                    activateUrl: data.activateUrl || reg.activateUrl,
                    serverTime: data.serverTime || reg.serverTime,
                };
                this.saveDisplayCache(updated, !this.isNativeStoragePlatform());
                this.applyAuthoritativeStatusView(updated);
            }

            this.configVersion.set(data.configVersion || 0);
            this.cloudPlaylists.set(data.playlists || []);

            await this.reconcileLocalPlaylists(data.playlists || []);
        } catch (e) {
            console.warn('[YestreamCloud] Sync failed:', e);
        } finally {
            this.syncLoading.set(false);
        }
    }

    private isReconciling = false;

    /**
     * Synchronize cloud playlists into local IndexedDB and NgRx store.
     */
    private async reconcileLocalPlaylists(cloudLists: YestreamCloudPlaylist[]): Promise<void> {
        if (this.isReconciling) return;
        this.isReconciling = true;

        try {
            const current: any[] = (await firstValueFrom(this.playlistsService.getAllPlaylists())) || [];

            for (const item of cloudLists) {
                const normalizedUrl = item.url ? normalizePlaylistUrl(item.url) : '';
                
                // Smart Xtream detection: either type is 'xtream', or URL matches standard Xtream get.php pattern
                const isXtreamPattern = normalizedUrl.includes('get.php') && 
                    (normalizedUrl.includes('username=') || normalizedUrl.includes('user=')) && 
                    (normalizedUrl.includes('password=') || normalizedUrl.includes('pass='));
                const isXtream = item.type === 'xtream' || isXtreamPattern;

                let serverUrl = '';
                let username = '';
                let password = '';
                if (isXtream) {
                    if (item.host) {
                        serverUrl = item.host.startsWith('http') ? item.host : `http://${item.host}`;
                    } else if (normalizedUrl) {
                        try {
                            serverUrl = new URL(normalizedUrl).origin;
                        } catch {
                            // ignore
                        }
                    }
                    if (normalizedUrl) {
                        try {
                            const u = new URL(normalizedUrl);
                            username = item.username || u.searchParams.get('username') || u.searchParams.get('user') || '';
                            password = item.password || u.searchParams.get('password') || u.searchParams.get('pass') || '';
                        } catch {
                            username = item.username || '';
                            password = item.password || '';
                        }
                    } else {
                        username = item.username || '';
                        password = item.password || '';
                    }
                }

                // Check if existing locally by ID, mapped ID, URL, or Xtream connection
                const localMappedId = Object.keys(this.idMap).find(k => this.idMap[k] === item.id);
                const exists = current.find(p =>
                    p._id === item.id ||
                    (localMappedId && p._id === localMappedId) ||
                    (item.url && p.url === item.url) ||
                    (serverUrl && p.serverUrl === serverUrl && username && p.username === username)
                );

                if (!exists) {
                    console.log(`[YestreamCloud] Importing playlist from cloud: ${item.name} (${item.id})`);
                    if (isXtream && serverUrl && username) {
                        const newPlaylist: any = {
                            _id: item.id,
                            title: item.name,
                            filename: item.name,
                            importDate: new Date().toISOString(),
                            updateDate: Date.now(),
                            type: 'xtream',
                            serverUrl,
                            username,
                            password,
                            xtreamContentTypes: [...XTREAM_CONTENT_TYPES], // ['movie', 'live', 'series']
                            autoRefresh: false,
                            ownerType: item.ownerType || 'reseller',
                            lockedByReseller: !!item.lockedByReseller,
                        };
                        this.idMap[item.id] = item.id;
                        this.saveIdMap();
                        await firstValueFrom(this.playlistsService.addPlaylist(newPlaylist));
                    } else {
                        // M3U Playlist: create instantly without blocking cloud sync on massive downloads
                        const newM3u: any = {
                            _id: item.id,
                            title: item.name,
                            filename: item.name,
                            url: normalizedUrl,
                            importDate: new Date().toISOString(),
                            updateDate: Date.now(),
                            type: 'm3u',
                            count: 0,
                            playlist: {
                                header: {},
                                items: []
                            },
                            autoRefresh: false,
                            ownerType: item.ownerType || 'reseller',
                            lockedByReseller: !!item.lockedByReseller,
                        };
                        this.idMap[item.id] = item.id;
                        this.saveIdMap();
                        await firstValueFrom(this.playlistsService.addPlaylist(newM3u));

                        // Non-blocking background channel fetch (timed out after 5s so sync is never delayed)
                        if (normalizedUrl) {
                            void Promise.race([
                                this.dataService.fetchPlaylistDefinition(normalizedUrl),
                                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))
                            ]).then((parsed: any) => {
                                if (parsed?.playlist?.items?.length) {
                                    void firstValueFrom(this.playlistsService.updatePlaylist(item.id, {
                                        ...newM3u,
                                        ...parsed,
                                        _id: item.id,
                                        title: item.name,
                                        filename: item.name
                                    }));
                                }
                            }).catch(() => {
                                // Channels will be fetched when user navigates to the playlist
                            });
                        }
                    }
                } else {
                    // Record ID mapping
                    this.idMap[exists._id] = item.id;
                    this.saveIdMap();

                    // Check if playlist was modified on cloud panel
                    const nameChanged = !!item.name && (item.name !== exists.title || item.name !== exists.filename);
                    const xtreamChanged = isXtream && (
                        (serverUrl && serverUrl !== exists.serverUrl) ||
                        (username && username !== exists.username) ||
                        (password && password !== exists.password)
                    );
                    const m3uUrlChanged = !isXtream && !!normalizedUrl && normalizedUrl !== exists.url;
                    const lockChanged = typeof item.lockedByReseller === 'boolean' && item.lockedByReseller !== exists.lockedByReseller;

                    if (nameChanged || xtreamChanged || m3uUrlChanged || lockChanged) {
                        console.log(`[YestreamCloud] Syncing cloud changes to local playlist: ${item.name} (${exists._id})`);
                        const updated: any = {
                            ...exists,
                            title: item.name || exists.title,
                            filename: item.name || exists.filename,
                            updateDate: Date.now(),
                            lockedByReseller: typeof item.lockedByReseller === 'boolean' ? item.lockedByReseller : exists.lockedByReseller,
                            ownerType: item.ownerType || exists.ownerType || 'reseller'
                        };
                        if (isXtream && serverUrl) {
                            updated.serverUrl = serverUrl;
                            updated.username = username;
                            updated.password = password;
                        } else if (!isXtream && normalizedUrl) {
                            updated.url = normalizedUrl;
                        }

                        await firstValueFrom(this.playlistsService.updatePlaylist(exists._id, updated));
                    }
                }
            }

            // Remove locally-imported cloud playlists if deleted on the panel
            const cloudIds = new Set(cloudLists.map(c => c.id));
            for (const p of current) {
                const cloudId = this.idMap[p._id] || (p._id?.startsWith('pl_') ? p._id : null);
                if (cloudId && !cloudIds.has(cloudId)) {
                    console.log(`[YestreamCloud] Removing playlist deleted on cloud panel: ${p.title} (${p._id})`);
                    delete this.idMap[p._id];
                    this.saveIdMap();
                    await firstValueFrom(this.playlistsService.deletePlaylist(p._id));
                    this.store.dispatch(PlaylistActions.playlistRemovalCommitted({ playlistId: p._id }));
                }
            }

            this.store.dispatch(PlaylistActions.loadPlaylists());
        } catch (err) {
            console.error('[YestreamCloud] Reconcile error:', err);
        } finally {
            this.isReconciling = false;
        }
    }

    /**
     * When user adds or edits a playlist inside the app, push it to cloud.
     */
    async pushPlaylistToCloud(playlist: Partial<Playlist>): Promise<void> {
        if (this.isReconciling || this.playlistsLocked()) {
            // Do not echo cloud reconciliation or push while playlists are locked
            return;
        }
        let credential = this.activeCredential || this.registration()?.credential;
        if (!credential) {
            await this.registerDevice();
            credential = this.activeCredential || this.registration()?.credential;
        }
        if (!credential || this.playlistsLocked()) {
            console.warn('[YestreamCloud] Device registration not ready for cloud push');
            return;
        }

        try {
            const isXtream = !!playlist.serverUrl || (playlist as any).type === 'xtream';
            const localId = playlist._id || `local_${Date.now()}`;
            let cloudId = this.idMap[localId] || (playlist._id?.startsWith('pl_') ? playlist._id : undefined);

            if (!cloudId) {
                const match = this.cloudPlaylists().find(c =>
                    c.localId === localId ||
                    (playlist.url && c.url === playlist.url) ||
                    (playlist.serverUrl && c.host && (c.host === playlist.serverUrl || `http://${c.host}` === playlist.serverUrl))
                );
                if (match) {
                    cloudId = match.id;
                    this.idMap[localId] = cloudId;
                    this.saveIdMap();
                }
            }

            // Don't push local files or raw text that have no remote URL
            if (!isXtream && (!playlist.url || !playlist.url.startsWith('http'))) {
                console.log('[YestreamCloud] Local-only playlist, skipping cloud push');
                return;
            }

            const payload: any = {
                localId,
                name: playlist.title || playlist.filename || 'Untitled Playlist',
                type: isXtream ? 'xtream' : 'm3u'
            };

            if (cloudId) {
                payload.id = cloudId;
            }

            if (isXtream) {
                payload.host = playlist.serverUrl;
                payload.username = playlist.username || '';
                payload.password = playlist.password || '';
                if (playlist.serverUrl && playlist.username && playlist.password) {
                    payload.url = `${playlist.serverUrl}/get.php?username=${encodeURIComponent(playlist.username)}&password=${encodeURIComponent(playlist.password)}&type=m3u_plus`;
                }
            } else {
                payload.url = normalizePlaylistUrl(playlist.url || '');
            }

            const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/device/playlists`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${credential}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                const data = await res.json();
                if (data?.playlist?.id) {
                    this.idMap[localId] = data.playlist.id;
                    this.saveIdMap();
                }
                console.log('[YestreamCloud] Playlist pushed to cloud successfully:', data);
            } else {
                console.warn('[YestreamCloud] Cloud push returned status:', res.status);
            }
        } catch (e) {
            console.warn('[YestreamCloud] Push playlist failed:', e);
        }
    }

    /**
     * When user deletes a playlist inside the app, delete it from cloud.
     */
    async deletePlaylistFromCloud(playlistId: string): Promise<void> {
        if (this.isReconciling || this.playlistsLocked()) {
            // Do not echo cloud reconciliation or delete while playlists are locked
            return;
        }
        let credential = this.activeCredential || this.registration()?.credential;
        if (!credential) {
            await this.registerDevice();
            credential = this.activeCredential || this.registration()?.credential;
        }
        if (!credential || this.playlistsLocked()) return;

        try {
            let targetId = this.idMap[playlistId] ||
                (playlistId.startsWith('pl_') ? playlistId : null) ||
                this.cloudPlaylists().find(p => p.id === playlistId || p.localId === playlistId)?.id;

            if (!targetId) {
                // Check if any cloud playlist matches by title or localId
                const cloudLists = this.cloudPlaylists();
                const match = cloudLists.find(c => 
                    c.id === playlistId ||
                    c.localId === playlistId ||
                    c.name === playlistId
                );
                if (match) {
                    targetId = match.id;
                }
            }

            if (!targetId) {
                console.log('[YestreamCloud] No cloud ID found for deletion:', playlistId);
                return;
            }

            const res = await fetch(`${YESTREAM_CLOUD_ORIGIN}/api/v1/device/playlists/${targetId}`, {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${credential}`
                }
            });

            if (res.ok) {
                delete this.idMap[playlistId];
                this.saveIdMap();
                console.log('[YestreamCloud] Playlist deleted on cloud:', targetId);
            }
        } catch (e) {
            console.warn('[YestreamCloud] Delete playlist from cloud failed:', e);
        }
    }
}
