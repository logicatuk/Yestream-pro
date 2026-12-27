import { InjectionToken, Signal } from '@angular/core';
import { DeviceBootView, Playlist } from '@iptvnator/shared/interfaces';

export interface YestreamCloudBridge {
    pushPlaylistToCloud(playlist: Partial<Playlist>): Promise<void>;
    deletePlaylistFromCloud(playlistId: string): Promise<void>;
    syncFromCloud?(force?: boolean): Promise<any>;
    registerDevice?(): Promise<void>;
    retryHardwareIdentity?(): Promise<void>;
    recoverDevice?(mac: string, key6: string): Promise<boolean>;
    openTransferRecovery?(): void;
    closeTransferRecovery?(): void;
    dismissAutoRestoreNotice?(): void;
    dismissConflictBanner?(): void;
    setOwnerLock?(ownerLock: boolean): Promise<boolean>;
    syncLoading?: Signal<boolean>;
    verifying?: Signal<boolean>;
    bootView?: Signal<DeviceBootView>;
    playlistsLocked?: Signal<boolean>;
    requiresRecovery?: Signal<boolean>;
    transferModalOpen?: Signal<boolean>;
    ownerLock?: Signal<boolean>;
    ownerLockLoading?: Signal<boolean>;
    ownerLockError?: Signal<string | null>;
    autoRestoreNotice?: Signal<string | null>;
    macAddress?: Signal<string>;
    deviceKey?: Signal<string>;
    plan?: Signal<string>;
    status?: Signal<string>;
    expiresAt?: Signal<string>;
    remainingDays?: Signal<number | null>;
    portalLoginUrl?: Signal<string>;
    recoveryPortalUrl?: Signal<string>;
    activateUrl?: Signal<string>;
    recoveryMessage?: Signal<string | null>;
    recoveryError?: Signal<string | null>;
    recoveryCooldown?: Signal<boolean>;
    recoveryLoading?: Signal<boolean>;
    identityReadError?: Signal<string | null>;
    conflictBanner?: Signal<{
        message: string;
        recoveryPortalUrl?: string;
        activateUrl?: string;
    } | null>;
    isExpired?: Signal<boolean>;
}

export const YESTREAM_CLOUD_BRIDGE = new InjectionToken<YestreamCloudBridge>(
    'YESTREAM_CLOUD_BRIDGE'
);

export function isAmazonFireTvBuild(): boolean {
    if (
        typeof window !== 'undefined' &&
        (window as { __yestreamAmazon?: boolean }).__yestreamAmazon === true
    ) {
        return true;
    }
    return (
        typeof navigator !== 'undefined' &&
        /\bAFT[A-Z0-9]+\b|Amazon|FireTV|Silk/i.test(navigator.userAgent)
    );
}
