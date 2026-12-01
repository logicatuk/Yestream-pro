import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { DataService, PlaylistsService } from '@iptvnator/services';
import { YestreamCloudService } from './yestream-cloud.service';

describe('YestreamCloudService v1 device identity & recovery', () => {
    let fetchMock: jest.Mock;
    let playlistsServiceMock: {
        getAllPlaylists: jest.Mock;
        addPlaylist: jest.Mock;
        updatePlaylist: jest.Mock;
        deletePlaylist: jest.Mock;
    };

    const V1_FP = 'v1:' + 'a'.repeat(64);
    const makeResponse = (body: unknown, status = 200) => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    });

    beforeEach(() => {
        localStorage.clear();
        delete (window as any).electron;
        delete (window as any).TvShell;
        delete (window as any).webkit;

        fetchMock = jest.fn();
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        playlistsServiceMock = {
            getAllPlaylists: jest.fn(() => of([])),
            addPlaylist: jest.fn(() => of({})),
            updatePlaylist: jest.fn(() => of({})),
            deletePlaylist: jest.fn(() => of({})),
        };
    });

    afterEach(() => {
        jest.restoreAllMocks();
        delete (window as any).electron;
    });

    function createService(): YestreamCloudService {
        TestBed.configureTestingModule({
            providers: [
                YestreamCloudService,
                provideMockStore(),
                { provide: PlaylistsService, useValue: playlistsServiceMock },
                { provide: DataService, useValue: {} },
            ],
        });
        return TestBed.inject(YestreamCloudService);
    }

    it('sends hardwareFingerprint: null and hwidStrength: weak on standard Web', async () => {
        fetchMock.mockResolvedValueOnce(
            makeResponse(
                {
                    deviceId: 'dev_web1',
                    mac: 'A6:F8:50:37:95:20',
                    key6: '029007',
                    deviceKey: '029007',
                    credential: 'devsec_web1',
                    status: 'trial',
                    plan: 'TRIAL',
                    accessAllowed: true,
                    remainingDays: 7,
                    requiresRecovery: false,
                    playlistsLocked: false,
                },
                201
            )
        );

        const svc = createService();
        await svc.registerDevice();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [, init] = fetchMock.mock.calls[0];
        const body = JSON.parse(init.body);
        expect(body.hardwareFingerprint).toBeNull();
        expect(body.hwidStrength).toBe('weak');
        expect(body.mac).toBeUndefined();
        expect(svc.macAddress()).toBe('A6:F8:50:37:95:20');
        expect(svc.bootView()).toBe('home');
        expect(localStorage.getItem('yestream_raw_hardware_id')).toBeNull();
    });

    it('blocks registration and sets bootView=retry when OS ID fails on existing Electron account', async () => {
        const loadMock = jest.fn().mockResolvedValue({
            credential: 'devsec_paid',
            mac: 'AA:BB:CC:DD:EE:FF',
            key6: '112233',
            encrypted: true,
        });
        const saveMock = jest.fn().mockResolvedValue({ ok: true });
        (window as any).electron = {
            yestreamGetHardwareIdentity: jest.fn().mockResolvedValue({
                ok: false,
                hardwareFingerprint: null,
                hwidStrength: 'weak',
                error: 'ioreg failed',
            }),
            yestreamLoadDeviceCredential: loadMock,
            yestreamSaveDeviceCredential: saveMock,
        };

        const svc = createService();
        await svc.registerDevice();

        expect(fetchMock).not.toHaveBeenCalled();
        expect(svc.bootView()).toBe('retry');
        expect(svc.playlistsLocked()).toBe(true);
        expect(svc.identityReadError()).toContain('ioreg failed');
    });

    it('handles reinstall requiresRecovery=true, keeps playlists locked, and unlocks on recoverDevice', async () => {
        const saveMock = jest.fn().mockResolvedValue({
            credential: 'devsec_rotated',
            mac: '11:22:33:44:55:66',
            key6: '654321',
            encrypted: true,
        });
        (window as any).electron = {
            yestreamGetHardwareIdentity: jest.fn().mockResolvedValue({
                ok: true,
                hardwareFingerprint: V1_FP,
                hwidStrength: 'strong',
            }),
            yestreamLoadDeviceCredential: jest.fn().mockResolvedValue({
                credential: null,
                mac: null,
                key6: null,
                encrypted: true,
            }),
            yestreamSaveDeviceCredential: saveMock,
        };

        fetchMock.mockResolvedValueOnce(
            makeResponse(
                {
                    deviceId: 'dev_reinstall',
                    mac: '11:22:33:44:55:66',
                    key6: null,
                    deviceKey: null,
                    credential: null,
                    status: 'active',
                    plan: 'YEAR_1',
                    accessAllowed: true,
                    remainingDays: 200,
                    requiresRecovery: true,
                    playlistsLocked: true,
                    recoveryPortalUrl: 'https://example.com/recover',
                    activateUrl: 'https://example.com/activate',
                },
                200
            )
        );

        const svc = createService();
        await svc.registerDevice();

        expect(svc.bootView()).toBe('recovery');
        expect(svc.playlistsLocked()).toBe(true);
        expect(svc.macAddress()).toBe('11:22:33:44:55:66');
        expect(svc.deviceKey()).toBe('');

        // Wrong key6 -> 401
        fetchMock.mockResolvedValueOnce(
            makeResponse({ error: 'Invalid MAC address or 6-digit device key' }, 401)
        );
        const failOk = await svc.recoverDevice('11:22:33:44:55:66', '999999');
        expect(failOk).toBe(false);
        expect(svc.recoveryError()).toBe('Invalid MAC address or 6-digit device key');

        // Correct key6 -> 200 + sync
        fetchMock.mockResolvedValueOnce(
            makeResponse(
                {
                    deviceId: 'dev_reinstall',
                    mac: '11:22:33:44:55:66',
                    key6: '654321',
                    deviceKey: '654321',
                    credential: 'devsec_rotated',
                    status: 'active',
                    plan: 'YEAR_1',
                    accessAllowed: true,
                    remainingDays: 200,
                    requiresRecovery: false,
                    playlistsLocked: false,
                },
                200
            )
        );
        fetchMock.mockResolvedValueOnce(
            makeResponse(
                {
                    serverTime: '2026-11-30T13:00:00Z',
                    trialDays: 7,
                    configVersion: 2,
                    status: 'active',
                    plan: 'YEAR_1',
                    accessAllowed: true,
                    playlists: [],
                },
                200
            )
        );

        const unlocked = await svc.recoverDevice('11:22:33:44:55:66', '654321');
        expect(unlocked).toBe(true);
        expect(svc.bootView()).toBe('home');
        expect(svc.playlistsLocked()).toBe(false);
        expect(saveMock).toHaveBeenCalledWith({
            credential: 'devsec_rotated',
            mac: '11:22:33:44:55:66',
            key6: '654321',
        });
    });

    it('migrates legacy localStorage credential + mac alongside v1 fingerprint (Rule 4)', async () => {
        localStorage.setItem(
            'yestream_device_identity_v1',
            JSON.stringify({
                mac: '22:33:44:55:66:77',
                credential: 'devsec_legacy',
                key6: '111222',
                hardwareFingerprint: 'old_random_fp',
            })
        );
        const saveMock = jest.fn().mockResolvedValue({ ok: true });
        (window as any).electron = {
            yestreamGetHardwareIdentity: jest.fn().mockResolvedValue({
                ok: true,
                hardwareFingerprint: V1_FP,
                hwidStrength: 'strong',
            }),
            yestreamLoadDeviceCredential: jest.fn().mockResolvedValue({
                credential: null,
                mac: null,
                key6: null,
                encrypted: true,
            }),
            yestreamSaveDeviceCredential: saveMock,
        };

        fetchMock
            .mockResolvedValueOnce(
                makeResponse(
                    {
                        deviceId: 'dev_legacy',
                        mac: '22:33:44:55:66:77',
                        key6: '111222',
                        deviceKey: '111222',
                        credential: 'devsec_legacy',
                        status: 'active',
                        plan: 'FOREVER',
                        accessAllowed: true,
                        matchRule: 'credential',
                    },
                    200
                )
            )
            .mockResolvedValueOnce(
                makeResponse({ playlists: [], configVersion: 1 }, 200)
            );

        const svc = createService();
        await svc.registerDevice();

        const [, init] = fetchMock.mock.calls[0];
        const body = JSON.parse(init.body);
        expect(body.credential).toBe('devsec_legacy');
        expect(body.mac).toBe('22:33:44:55:66:77');
        expect(body.hardwareFingerprint).toBe(V1_FP);
        expect(body.hwidStrength).toBe('strong');
        expect(saveMock).toHaveBeenCalled();

        // Credential and hardwareFingerprint must no longer remain in web localStorage on native platforms.
        const persistedWeb = JSON.parse(localStorage.getItem('yestream_device_identity_v1') || '{}');
        expect(persistedWeb.credential).toBeUndefined();
        expect(persistedWeb.hardwareFingerprint).toBeUndefined();
    });

    it('keeps active session intact and shows non-destructive notice on 409 hardware_fingerprint_conflict', async () => {
        (window as any).electron = {
            yestreamGetHardwareIdentity: jest.fn().mockResolvedValue({
                ok: true,
                hardwareFingerprint: V1_FP,
                hwidStrength: 'strong',
            }),
            yestreamLoadDeviceCredential: jest.fn().mockResolvedValue({
                credential: 'devsec_active',
                mac: '33:44:55:66:77:88',
                key6: '777888',
                encrypted: true,
            }),
            yestreamSaveDeviceCredential: jest.fn().mockResolvedValue({ ok: true }),
        };
        localStorage.setItem(
            'yestream_device_identity_v1',
            JSON.stringify({
                mac: '33:44:55:66:77:88',
                status: 'active',
                plan: 'YEAR_1',
                accessAllowed: true,
            })
        );

        fetchMock.mockResolvedValueOnce(
            makeResponse(
                {
                    code: 'hardware_fingerprint_conflict',
                    error: 'Fingerprint belongs to another account',
                    recoveryPortalUrl: 'https://example.com/transfer',
                },
                409
            )
        );

        const svc = createService();
        await svc.registerDevice();

        expect(fetchMock).toHaveBeenCalledTimes(1); // NEVER auto-retries with mutated fp
        expect(svc.bootView()).toBe('home');
        expect(svc.playlistsLocked()).toBe(false);
        expect(svc.conflictBanner()?.recoveryPortalUrl).toBe('https://example.com/transfer');
    });

    it('auto-restores seamlessly on recoveredAuto=true, rotates credential, syncs playlists, and sets notice', async () => {
        const saveMock = jest.fn().mockResolvedValue({ ok: true });
        (window as any).electron = {
            yestreamGetHardwareIdentity: jest.fn().mockResolvedValue({
                ok: true,
                hardwareFingerprint: V1_FP,
                hwidStrength: 'strong',
            }),
            yestreamLoadDeviceCredential: jest.fn().mockResolvedValue({
                credential: null,
                mac: null,
                key6: null,
                encrypted: true,
            }),
            yestreamSaveDeviceCredential: saveMock,
        };

        fetchMock
            .mockResolvedValueOnce(
                makeResponse(
                    {
                        deviceId: 'dev_auto',
                        mac: 'AA:7D:24:FB:0C:F3',
                        key6: '654321',
                        deviceKey: '654321',
                        credential: 'devsec_auto_rotated',
                        status: 'active',
                        plan: 'YEAR_1',
                        accessAllowed: true,
                        remainingDays: 371,
                        recoveredAuto: true,
                        requiresRecovery: false,
                        playlistsLocked: false,
                        ownerLock: false,
                    },
                    200
                )
            )
            .mockResolvedValueOnce(
                makeResponse(
                    {
                        serverTime: '2026-12-01T03:00:00Z',
                        trialDays: 7,
                        configVersion: 3,
                        status: 'active',
                        plan: 'YEAR_1',
                        accessAllowed: true,
                        ownerLock: true,
                        playlists: [],
                    },
                    200
                )
            );

        const svc = createService();
        await svc.registerDevice();

        expect(svc.bootView()).toBe('home');
        expect(svc.playlistsLocked()).toBe(false);
        expect(svc.autoRestoreNotice()).toBe(
            'Device recognized - your playlists were restored.'
        );
        expect(saveMock).toHaveBeenCalledWith({
            credential: 'devsec_auto_rotated',
            mac: 'AA:7D:24:FB:0C:F3',
            key6: '654321',
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(svc.ownerLock()).toBe(true);
    });

    it('toggles ownerLock via PATCH /api/v1/device/owner-lock and routes decommissioned to decommissioned view', async () => {
        (window as any).electron = {
            yestreamGetHardwareIdentity: jest.fn().mockResolvedValue({
                ok: true,
                hardwareFingerprint: V1_FP,
                hwidStrength: 'strong',
            }),
            yestreamLoadDeviceCredential: jest.fn().mockResolvedValue({
                credential: 'devsec_live',
                mac: '44:55:66:77:88:99',
                key6: '112233',
                encrypted: true,
            }),
            yestreamSaveDeviceCredential: jest.fn().mockResolvedValue({ ok: true }),
        };

        fetchMock
            .mockResolvedValueOnce(
                makeResponse(
                    {
                        deviceId: 'dev_lock',
                        mac: '44:55:66:77:88:99',
                        key6: '112233',
                        credential: 'devsec_live',
                        status: 'active',
                        plan: 'YEAR_1',
                        accessAllowed: true,
                        ownerLock: false,
                    },
                    200
                )
            )
            .mockResolvedValueOnce(
                makeResponse({ playlists: [], configVersion: 1 }, 200)
            )
            .mockResolvedValueOnce(
                makeResponse({ ownerLock: true, updatedAt: '2026-12-01T03:05:00Z' }, 200)
            );

        const svc = createService();
        await svc.registerDevice();

        const locked = await svc.setOwnerLock(true);
        expect(locked).toBe(true);
        expect(svc.ownerLock()).toBe(true);
        const [lockUrl, lockInit] = fetchMock.mock.calls[2];
        expect(lockUrl).toContain('/api/v1/device/owner-lock');
        expect(lockInit.method).toBe('PATCH');
        expect(lockInit.headers.Authorization).toBe('Bearer devsec_live');
        expect(JSON.parse(lockInit.body)).toEqual({ ownerLock: true });

        fetchMock.mockResolvedValueOnce(
            makeResponse({ error: 'Device decommissioned' }, 403)
        );
        await svc.registerDevice();
        expect(svc.bootView()).toBe('decommissioned');
        expect(svc.playlistsLocked()).toBe(true);
    });
});
