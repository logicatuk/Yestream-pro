import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { app, ipcMain, safeStorage } from 'electron';
import {
    computeV1Fingerprint,
    DerivedHardwareIdentity,
    YestreamPlatformKey,
} from '@iptvnator/shared/interfaces';

const execFileAsync = promisify(execFile);

export const YESTREAM_DEVICE_GET_IDENTITY_CHANNEL = 'YESTREAM_DEVICE_GET_IDENTITY';
export const YESTREAM_DEVICE_LOAD_CREDENTIAL_CHANNEL = 'YESTREAM_DEVICE_LOAD_CREDENTIAL';
export const YESTREAM_DEVICE_SAVE_CREDENTIAL_CHANNEL = 'YESTREAM_DEVICE_SAVE_CREDENTIAL';

export interface ElectronDeviceIdentityResult extends DerivedHardwareIdentity {
    ok: boolean;
    error?: string;
}

export interface ElectronStoredCredential {
    credential: string | null;
    mac: string | null;
    key6: string | null;
    encrypted: boolean;
}

interface PersistedCredentialRecord {
    encryptedCredential?: string;
    credentialFallback?: string;
    mac?: string;
    key6?: string;
}

const OS_READ_TIMEOUT_MS = 4000;

function nodeSha256Hex(message: string): string {
    return createHash('sha256').update(message, 'utf8').digest('hex');
}

function credentialFilePath(): string {
    return path.join(app.getPath('userData'), 'yestream-device-credential.json');
}

function hasStrongSafeStorage(): boolean {
    try {
        return (
            safeStorage.isEncryptionAvailable() &&
            (process.platform !== 'linux' ||
                safeStorage.getSelectedStorageBackend() !== 'basic_text')
        );
    } catch {
        return false;
    }
}

function parseWindowsRegValue(stdout: string, valueName: string): string | null {
    const regex = new RegExp(`^\\s*${valueName}\\s+REG_\\w+\\s+(.+)$`, 'im');
    const match = stdout.match(regex);
    return match?.[1]?.trim() || null;
}

async function readWindowsHardwareId(): Promise<string | null> {
    const regExe = path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'reg.exe'
    );
    try {
        const { stdout } = await execFileAsync(
            regExe,
            ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
            { timeout: OS_READ_TIMEOUT_MS, windowsHide: true }
        );
        const machineGuid = parseWindowsRegValue(stdout, 'MachineGuid');
        if (machineGuid) return machineGuid;
    } catch {
        // Fall through to HKCU backup only when HKLM read fails or is restricted.
    }

    try {
        const { stdout } = await execFileAsync(
            regExe,
            ['query', 'HKCU\\Software\\Yestream', '/v', 'HardwareId'],
            { timeout: OS_READ_TIMEOUT_MS, windowsHide: true }
        );
        const existing = parseWindowsRegValue(stdout, 'HardwareId');
        if (existing) return existing;
    } catch {
        // HKCU key does not exist yet; generate and persist outside %APPDATA%.
    }

    const generated = randomUUID();
    try {
        await execFileAsync(
            regExe,
            [
                'add',
                'HKCU\\Software\\Yestream',
                '/v',
                'HardwareId',
                '/t',
                'REG_SZ',
                '/d',
                generated,
                '/f',
            ],
            { timeout: OS_READ_TIMEOUT_MS, windowsHide: true }
        );
        return generated;
    } catch {
        return null;
    }
}

async function readMacOsHardwareId(): Promise<string | null> {
    const { stdout } = await execFileAsync(
        '/usr/sbin/ioreg',
        ['-rd1', '-c', 'IOPlatformExpertDevice'],
        { timeout: OS_READ_TIMEOUT_MS }
    );
    const match = stdout.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
    return match?.[1]?.trim() || null;
}

function readLinuxHardwareId(): string | null {
    const candidates = ['/etc/machine-id', '/var/lib/dbus/machine-id'];
    for (const file of candidates) {
        try {
            if (!existsSync(file)) continue;
            const value = readFileSync(file, 'utf8').trim();
            if (value.length > 0) return value;
        } catch {
            // Try next candidate.
        }
    }
    return null;
}

export function currentElectronPlatformKey(
    platform: NodeJS.Platform = process.platform
): YestreamPlatformKey | null {
    if (platform === 'win32') return 'win';
    if (platform === 'darwin') return 'macos';
    if (platform === 'linux') return 'linux';
    return null;
}

export async function deriveElectronHardwareIdentity(): Promise<ElectronDeviceIdentityResult> {
    const platformKey = currentElectronPlatformKey();
    if (!platformKey) {
        return {
            ok: false,
            hardwareFingerprint: null,
            hwidStrength: 'weak',
            error: `Unsupported desktop platform: ${process.platform}`,
        };
    }

    try {
        let rawOsId: string | null = null;
        if (platformKey === 'win') {
            rawOsId = await readWindowsHardwareId();
        } else if (platformKey === 'macos') {
            rawOsId = await readMacOsHardwareId();
        } else {
            rawOsId = readLinuxHardwareId();
        }

        const derived = await computeV1Fingerprint(
            platformKey,
            rawOsId,
            nodeSha256Hex
        );
        if (!derived.hardwareFingerprint) {
            return {
                ok: false,
                hardwareFingerprint: null,
                hwidStrength: 'weak',
                error: 'OS hardware identifier is missing or rejected by validation.',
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

export function loadElectronDeviceCredential(): ElectronStoredCredential {
    const file = credentialFilePath();
    if (!existsSync(file)) {
        return { credential: null, mac: null, key6: null, encrypted: hasStrongSafeStorage() };
    }
    try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as PersistedCredentialRecord;
        let credential: string | null = null;
        if (parsed.encryptedCredential && safeStorage.isEncryptionAvailable()) {
            try {
                credential = safeStorage.decryptString(
                    Buffer.from(parsed.encryptedCredential, 'base64')
                );
            } catch {
                credential = null;
            }
        } else if (parsed.credentialFallback) {
            credential = parsed.credentialFallback;
        }
        return {
            credential,
            mac: parsed.mac ?? null,
            key6: parsed.key6 ?? null,
            encrypted: Boolean(parsed.encryptedCredential),
        };
    } catch {
        return { credential: null, mac: null, key6: null, encrypted: hasStrongSafeStorage() };
    }
}

export function saveElectronDeviceCredential(input: {
    credential?: string | null;
    mac?: string | null;
    key6?: string | null;
}): ElectronStoredCredential {
    const current = loadElectronDeviceCredential();
    const credential =
        input.credential !== undefined ? input.credential : current.credential;
    const mac = input.mac !== undefined ? input.mac : current.mac;
    const key6 = input.key6 !== undefined ? input.key6 : current.key6;

    const record: PersistedCredentialRecord = {};
    if (mac) record.mac = mac;
    if (key6) record.key6 = key6;

    const useSafeStorage = hasStrongSafeStorage();
    if (credential) {
        if (useSafeStorage) {
            record.encryptedCredential = safeStorage
                .encryptString(credential)
                .toString('base64');
        } else {
            record.credentialFallback = credential;
        }
    }

    const file = credentialFilePath();
    const tmp = `${file}.${randomUUID()}.tmp`;
    try {
        writeFileSync(tmp, JSON.stringify(record), { mode: 0o600, flag: 'wx', flush: true });
        renameSync(tmp, file);
    } finally {
        try {
            if (existsSync(tmp)) unlinkSync(tmp);
        } catch {
            // ignore temp cleanup errors
        }
    }

    return {
        credential: credential ?? null,
        mac: mac ?? null,
        key6: key6 ?? null,
        encrypted: Boolean(record.encryptedCredential),
    };
}

let handlersRegistered = false;

export function registerElectronDeviceIdentityHandlers(): void {
    if (handlersRegistered) return;
    handlersRegistered = true;

    ipcMain.handle(YESTREAM_DEVICE_GET_IDENTITY_CHANNEL, () =>
        deriveElectronHardwareIdentity()
    );
    ipcMain.handle(YESTREAM_DEVICE_LOAD_CREDENTIAL_CHANNEL, () =>
        loadElectronDeviceCredential()
    );
    ipcMain.handle(
        YESTREAM_DEVICE_SAVE_CREDENTIAL_CHANNEL,
        (
            _event,
            payload: { credential?: string | null; mac?: string | null; key6?: string | null }
        ) => saveElectronDeviceCredential(payload ?? {})
    );
}
