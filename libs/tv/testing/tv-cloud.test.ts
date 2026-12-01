import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
    deriveTvHardwareIdentity,
    grantWebOsConsent,
    recoverTvDevice,
    registerTvSession,
    setTvOwnerLock,
    syncTvDevice,
} from '@iptvnator/tv/data-access';

function setupDom(ua: string) {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        url: 'https://yestream.local/',
    });
    Object.defineProperty(dom.window.navigator, 'userAgent', {
        value: ua,
        configurable: true,
    });
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const prevLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

    const storageMap = new Map<string, string>();
    const memoryStorage = {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, String(v)),
        removeItem: (k: string) => storageMap.delete(k),
        clear: () => storageMap.clear(),
    };

    Object.defineProperty(globalThis, 'window', { value: dom.window, configurable: true });
    Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
    Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true });

    return () => {
        if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
        else delete (globalThis as any).window;
        if (prevDocument) Object.defineProperty(globalThis, 'document', prevDocument);
        else delete (globalThis as any).document;
        if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
        if (prevLocalStorage) Object.defineProperty(globalThis, 'localStorage', prevLocalStorage);
        else delete (globalThis as any).localStorage;
    };
}

test('Samsung Tizen derives canonical v1 fingerprint from webapis.productinfo.getDuid()', async (t) => {
    const restore = setupDom('Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5)');
    t.after(restore);

    (globalThis as any).window.webapis = {
        productinfo: {
            getDuid: () => '  {ABC123456789} ',
        },
    };

    const identity = await deriveTvHardwareIdentity();
    assert.equal(identity.ok, true);
    assert.equal(identity.hwidStrength, 'strong');
    assert.match(identity.hardwareFingerprint!, /^v1:[a-f0-9]{64}$/);
});

test('LG webOS gates deviceid/getIDs behind user consent and derives v1 LGUDID hash after acceptance', async (t) => {
    const restore = setupDom('Mozilla/5.0 (Web0S; Linux/SmartTV) webOS/5.0');
    t.after(restore);

    let lunaCalls = 0;
    (globalThis as any).window.webOS = {
        service: {
            request: (_uri: string, opts: { onSuccess: (res: unknown) => void }) => {
                lunaCalls += 1;
                opts.onSuccess({
                    returnValue: true,
                    idList: [{ idType: 'LGUDID', idValue: 'lg-udid-99887766' }],
                });
            },
        },
    };

    const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
        Response.json({}, { status: 201 })
    );

    const beforeConsent = await registerTvSession();
    assert.equal(beforeConsent.bootView, 'consent');
    assert.equal(beforeConsent.playlistsLocked, true);
    assert.equal(lunaCalls, 0);
    assert.equal(fetchMock.mock.callCount(), 0);

    grantWebOsConsent();
    const afterConsent = await deriveTvHardwareIdentity();
    assert.equal(lunaCalls, 1);
    assert.equal(afterConsent.ok, true);
    assert.equal(afterConsent.hwidStrength, 'strong');
    assert.match(afterConsent.hardwareFingerprint!, /^v1:[a-f0-9]{64}$/);
});

test('Amazon Fire TV Vega sends hardwareFingerprint: null and hwidStrength: weak', async (t) => {
    const restore = setupDom('Mozilla/5.0 (Linux; Kepler)');
    t.after(restore);

    const meta = (globalThis as any).document.createElement('meta');
    meta.setAttribute('name', 'yestream-tv-runtime');
    meta.setAttribute('content', 'vega');
    (globalThis as any).document.head.appendChild(meta);

    let sentBody: any = null;
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
        sentBody = JSON.parse(String(init?.body));
        return Response.json(
            {
                deviceId: 'dev_vega',
                mac: 'A6:F8:50:37:95:20',
                key6: '029007',
                deviceKey: '029007',
                credential: 'devsec_vega',
                status: 'trial',
                plan: 'TRIAL',
                accessAllowed: true,
                remainingDays: 7,
            },
            { status: 201 }
        );
    });

    const state = await registerTvSession();
    assert.equal(sentBody.hardwareFingerprint, null);
    assert.equal(sentBody.hwidStrength, 'weak');
    assert.equal(sentBody.mac, undefined);
    assert.equal(state.bootView, 'home');
    assert.equal(state.registration?.mac, 'A6:F8:50:37:95:20');
});

test('Existing TV account halts on retry screen when OS ID read fails, and recovers cleanly on requiresRecovery', async (t) => {
    const restore = setupDom('Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5)');
    t.after(restore);

    (globalThis as any).localStorage.setItem(
        'yestream_device_identity_v1',
        JSON.stringify({
            mac: 'AA:BB:CC:DD:EE:FF',
            credential: 'devsec_existing',
            key6: '112233',
        })
    );
    (globalThis as any).window.webapis = {
        productinfo: {
            getDuid: () => '',
        },
    };

    const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
        Response.json({}, { status: 200 })
    );

    const retryState = await registerTvSession();
    assert.equal(retryState.bootView, 'retry');
    assert.equal(retryState.playlistsLocked, true);
    assert.equal(fetchMock.mock.callCount(), 0);

    // Clear saved credential & provide working DUID -> reinstall requiresRecovery
    (globalThis as any).localStorage.clear();
    (globalThis as any).window.webapis = {
        productinfo: {
            getDuid: () => 'TIZEN_DUID_001122',
        },
    };

    t.mock.restoreAll();
    t.mock.method(globalThis, 'fetch', async (url: unknown) => {
        if (String(url).includes('/devices/recover')) {
            return Response.json(
                {
                    deviceId: 'dev_tizen',
                    mac: '11:22:33:44:55:66',
                    key6: '654321',
                    deviceKey: '654321',
                    credential: 'devsec_rotated',
                    status: 'active',
                    plan: 'FOREVER',
                    accessAllowed: true,
                },
                { status: 200 }
            );
        }
        return Response.json(
            {
                deviceId: 'dev_tizen',
                mac: '11:22:33:44:55:66',
                key6: null,
                deviceKey: null,
                credential: null,
                status: 'active',
                plan: 'FOREVER',
                accessAllowed: true,
                requiresRecovery: true,
                playlistsLocked: true,
            },
            { status: 200 }
        );
    });

    const reinstall = await registerTvSession();
    assert.equal(reinstall.bootView, 'recovery');
    assert.equal(reinstall.playlistsLocked, true);
    assert.equal(reinstall.registration?.mac, '11:22:33:44:55:66');

    const recovered = await recoverTvDevice('11:22:33:44:55:66', '654321');
    assert.equal(recovered.ok, true);
    assert.equal(recovered.state?.bootView, 'home');
    assert.equal(recovered.state?.playlistsLocked, false);
    assert.equal(recovered.state?.registration?.credential, 'devsec_rotated');
});

test('TV auto-restores seamlessly on recoveredAuto=true and updates ownerLock via PATCH endpoint', async (t) => {
    const restore = setupDom('Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5)');
    t.after(restore);

    (globalThis as any).window.webapis = {
        productinfo: {
            getDuid: () => 'TIZEN_DUID_AUTO_1',
        },
    };

    const calls: Array<{ url: string; method: string; body?: string; auth?: string }> = [];
    t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
        const u = String(url);
        const headers = (init?.headers as Record<string, string>) || {};
        calls.push({
            url: u,
            method: init?.method || 'GET',
            body: typeof init?.body === 'string' ? init.body : undefined,
            auth: headers.Authorization,
        });

        if (u.includes('/devices/register')) {
            return Response.json(
                {
                    deviceId: 'dev_tv_auto',
                    mac: 'AA:7D:24:FB:0C:F3',
                    key6: '654321',
                    deviceKey: '654321',
                    credential: 'devsec_auto_1',
                    status: 'active',
                    plan: 'YEAR_1',
                    accessAllowed: true,
                    remainingDays: 371,
                    recoveredAuto: true,
                    ownerLock: false,
                    requiresRecovery: false,
                    playlistsLocked: false,
                },
                { status: 200 }
            );
        }
        if (u.includes('/device/owner-lock')) {
            return Response.json(
                { ownerLock: true, updatedAt: '2026-12-01T03:00:00Z' },
                { status: 200 }
            );
        }
        if (u.includes('/device/sync')) {
            return Response.json(
                {
                    serverTime: '2026-12-01T03:00:01Z',
                    trialDays: 7,
                    configVersion: 2,
                    device: { ownerLock: false, status: 'active' },
                    playlists: [],
                },
                { status: 200 }
            );
        }
        return Response.json({}, { status: 404 });
    });

    const autoState = await registerTvSession();
    assert.equal(autoState.bootView, 'home');
    assert.equal(autoState.playlistsLocked, false);
    assert.equal(
        autoState.autoRestoreNotice,
        'Device recognized - your playlists were restored.'
    );
    assert.equal(autoState.registration?.ownerLock, false);

    const lockRes = await setTvOwnerLock(autoState.registration, true);
    assert.equal(lockRes.ok, true);
    assert.equal(lockRes.ownerLock, true);
    assert.equal(calls[1].method, 'PATCH');
    assert.equal(calls[1].auth, 'Bearer devsec_auto_1');
    assert.equal(calls[1].body, JSON.stringify({ ownerLock: true }));

    const syncRes = await syncTvDevice(lockRes.registration!);
    assert.equal(syncRes.registration.ownerLock, false);
});
