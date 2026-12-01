import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { execFile } from 'node:child_process';

const mockUserData = mkdtempSync(path.join(tmpdir(), 'yestream-device-id-'));
const mockEncryptString = jest.fn((value: string) => Buffer.from(`enc:${value}`, 'utf8'));
const mockDecryptString = jest.fn((buf: Buffer) => {
    const str = buf.toString('utf8');
    if (!str.startsWith('enc:')) throw new Error('corrupt');
    return str.slice(4);
});
const mockIsEncryptionAvailable = jest.fn(() => true);
const mockGetSelectedStorageBackend = jest.fn(() => 'kwallet5');
const mockHandle = jest.fn();

jest.mock('electron', () => ({
    app: {
        getPath: jest.fn(() => mockUserData),
    },
    safeStorage: {
        isEncryptionAvailable: mockIsEncryptionAvailable,
        getSelectedStorageBackend: mockGetSelectedStorageBackend,
        encryptString: mockEncryptString,
        decryptString: mockDecryptString,
    },
    ipcMain: {
        handle: mockHandle,
    },
}));

jest.mock('node:child_process', () => ({
    execFile: jest.fn(),
}));

import {
    deriveElectronHardwareIdentity,
    loadElectronDeviceCredential,
    registerElectronDeviceIdentityHandlers,
    saveElectronDeviceCredential,
} from './device-identity.service';

describe('Electron device-identity service', () => {
    afterAll(() => {
        rmSync(mockUserData, { recursive: true, force: true });
    });

    beforeEach(() => {
        jest.clearAllMocks();
        mockIsEncryptionAvailable.mockReturnValue(true);
        mockGetSelectedStorageBackend.mockReturnValue('kwallet5');
    });

    it('derives v1 macOS IOPlatformUUID fingerprint cleanly on darwin', async () => {
        const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
        Object.defineProperty(process, 'platform', { value: 'darwin' });

        (execFile as unknown as jest.Mock).mockImplementation(
            (_cmd: string, _args: string[], _opts: unknown, cb: (err: null, res: { stdout: string }) => void) => {
                cb(null, {
                    stdout: '  "IOPlatformUUID" = "E4F9D0B2-1234-5678-9ABC-DEF012345678"\n',
                });
            }
        );

        try {
            const res = await deriveElectronHardwareIdentity();
            expect(res.ok).toBe(true);
            expect(res.hwidStrength).toBe('strong');
            expect(res.hardwareFingerprint).toMatch(/^v1:[a-f0-9]{64}$/);
        } finally {
            if (originalPlatform) Object.defineProperty(process, 'platform', originalPlatform);
        }
    });

    it('returns ok=false and weak/null when ioreg fails on darwin', async () => {
        const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
        Object.defineProperty(process, 'platform', { value: 'darwin' });

        (execFile as unknown as jest.Mock).mockImplementation(
            (_cmd: string, _args: string[], _opts: unknown, cb: (err: Error) => void) => {
                cb(new Error('ioreg timeout'));
            }
        );

        try {
            const res = await deriveElectronHardwareIdentity();
            expect(res.ok).toBe(false);
            expect(res.hwidStrength).toBe('weak');
            expect(res.hardwareFingerprint).toBeNull();
        } finally {
            if (originalPlatform) Object.defineProperty(process, 'platform', originalPlatform);
        }
    });

    it('encrypts and restores credential via Electron safeStorage', () => {
        const saved = saveElectronDeviceCredential({
            credential: 'devsec_abc123',
            mac: 'A6:F8:50:37:95:20',
            key6: '029007',
        });
        expect(saved.encrypted).toBe(true);
        expect(mockEncryptString).toHaveBeenCalledWith('devsec_abc123');

        const loaded = loadElectronDeviceCredential();
        expect(loaded).toEqual({
            credential: 'devsec_abc123',
            mac: 'A6:F8:50:37:95:20',
            key6: '029007',
            encrypted: true,
        });
    });

    it('registers the three device identity IPC channels once', () => {
        registerElectronDeviceIdentityHandlers();
        registerElectronDeviceIdentityHandlers();
        expect(mockHandle).toHaveBeenCalledTimes(3);
    });
});
