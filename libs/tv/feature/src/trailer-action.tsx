import { youtubeEmbedUrl } from '@iptvnator/shared/interfaces';
import type { Media } from '@iptvnator/tv/util';
import { currentTvPlatform, tr, TvDialog } from '@iptvnator/tv/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import QRCode from 'qrcode';

export function TrailerAction({ item }: { item: Media }) {
    const [open, setOpen] = useState(false);
    const details = item.raw.details as { info?: Record<string, unknown> } | undefined;
    const provider = [details?.info?.youtube_trailer, item.raw.youtube_trailer, item.raw.tmdb_trailer]
        .map(value => typeof value === 'string' ? youtubeEmbedUrl(value) : null).find(Boolean);
    const url = item.metadata?.trailerUrl || provider;
    if (!url) return null;
    return <>
        <button data-focus="detail-trailer" onClick={() => setOpen(true)}>{tr('Watch trailer')}</button>
        {open && <TrailerPlayer url={url} title={item.title} close={() => setOpen(false)} />}
    </>;
}

function openSamsungTrailer(id: string, failed: () => void) {
        try {
            const { ApplicationControl, ApplicationControlData, application } = (window as unknown as {
                tizen: {
                    ApplicationControl: new (operation: string, uri: string, mime: null, category: null, data: unknown[]) => unknown;
                    ApplicationControlData: new (key: string, values: string[]) => unknown;
                    application: { launchAppControl: (control: unknown, app: string, success: () => void, fail: () => void) => void };
                }
            }).tizen;
            const uri = 'https://www.youtube.com/watch?v=' + id;
            const payload = new ApplicationControlData('PAYLOAD', [JSON.stringify({ values: 'v=' + id })]);
            application.launchAppControl(new ApplicationControl('http://tizen.org/appcontrol/operation/view',
                uri, null, null, [payload]), '9Ur5IzDKqV.TizenYouTube', () => {}, failed);
        } catch { failed(); }
    }
interface TrailerControls {
    playVideo(): void;
    pauseVideo(): void;
    destroy(): void;
}
interface YoutubeApi {
    Player: new (element: HTMLElement, options: {
        events: {
            onReady(): void;
            onError(): void;
            onStateChange(event: { data: number }): void;
            onAutoplayBlocked(): void;
        };
    }) => TrailerControls;
}
const playerWindow = window as Window & { YT?: YoutubeApi; onYouTubeIframeAPIReady?: () => void };
let pendingApi: Promise<YoutubeApi> | undefined;
function loadPlayerApi(): Promise<YoutubeApi> {
    if (playerWindow.YT?.Player) return Promise.resolve(playerWindow.YT);
    if (pendingApi) return pendingApi;
    pendingApi = new Promise<YoutubeApi>((resolve, reject) => {
        const script = document.createElement('script');
        const previous = playerWindow.onYouTubeIframeAPIReady;
        const finish = () => {
            window.clearTimeout(timer);
            playerWindow.onYouTubeIframeAPIReady = previous;
            if (playerWindow.YT?.Player) resolve(playerWindow.YT);
            else {
                script.remove();
                reject(new Error('Trailer player unavailable'));
            }
        };
        const timer = window.setTimeout(finish, 10000);
        playerWindow.onYouTubeIframeAPIReady = () => { finish(); previous?.(); };
        script.onerror = finish;
        script.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(script);
    }).catch(error => { pendingApi = undefined; throw error; });
    return pendingApi;
}

function TrailerPlayer({ url, title, close }: { url: string; title: string; close: () => void }) {
    const host = useRef<HTMLDivElement>(null);
    const player = useRef<TrailerControls>();
    const [state, setState] = useState<'loading' | 'ready' | 'starting' | 'playing' | 'failed' | 'phone'>('loading');
    const [qr, setQr] = useState('');
    const id = url.split('/').pop() || '';
    const watch = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
    const embedded = state !== 'failed' && state !== 'phone';
    useEffect(() => {
        if (!embedded || !host.current) return;
        let active = true;
        const frame = document.createElement('iframe');
        frame.title = title;
        frame.tabIndex = -1;
        frame.allow = 'autoplay; encrypted-media';
        frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        const origin = /^https?:$/.test(location.protocol) ? '&origin=' + encodeURIComponent(location.origin) : '';
        frame.src = url + '?enablejsapi=1&playsinline=1' + origin;
        host.current.appendChild(frame);
        const fail = () => { if (active) setState('failed'); };
        frame.onerror = fail;
        loadPlayerApi().then(api => {
            if (!active) return;
            player.current = new api.Player(frame, { events: {
                onReady() {
                    if (!active) return;
                    setState('starting');
                    player.current?.playVideo();
                },
                onAutoplayBlocked() { if (active) setState('ready'); },
                onStateChange({ data }) {
                    if (!active) return;
                    if (data === 1) setState('playing');
                    if (data === 2 || data === 0) setState('ready');
                    if (data === 3) setState('starting');
                },
                onError: fail,
            } });
        }).catch(fail);
        return () => {
            active = false;
            player.current?.destroy();
            player.current = undefined;
            frame.remove();
        };
    }, [embedded, url, title]);
    useEffect(() => {
        if (state !== 'loading' && state !== 'starting') return;
        const timer = window.setTimeout(() => setState('failed'), 15000);
        return () => window.clearTimeout(timer);
    }, [state]);
    useEffect(() => {
        if (state !== 'phone') return;
        let active = true;
        QRCode.toDataURL(watch, { width: 280, margin: 4 })
            .then(image => { if (active) setQr(image); }).catch(() => {});
        return () => { active = false; };
    }, [state, watch]);
    function openExternal() {
        if (currentTvPlatform() === 'tizen') openSamsungTrailer(id, () => setState('phone'));
        else if (!window.open(watch, '_blank')) setState('phone');
    }
    return <TvDialog title={tr('Watch trailer')} close={close} className="trailer-dialog">
        {embedded && <div ref={host} />}
        {(state === 'loading' || state === 'starting') && <p role="status">{tr('Loading trailer…')}</p>}
        {state === 'ready' && <button onClick={() => { setState('starting'); player.current?.playVideo(); }}>{tr('Play')}</button>}
        {state === 'playing' && <button onClick={() => player.current?.pauseVideo()}>{tr('Pause')}</button>}
        {state === 'failed' && <>
            <p role="status">{tr('This trailer could not play inside Yestream.')}</p>
            <div class="actions"><button onClick={openExternal}>{tr('Open in YouTube')}</button>
                <button onClick={() => setState('phone')}>{tr('Watch on phone')}</button></div>
        </>}
        {state === 'phone' && <div><p>{tr('Watch on phone')}</p>{qr && <img src={qr} alt="" />}<p>{watch}</p></div>}
    </TvDialog>;
}
