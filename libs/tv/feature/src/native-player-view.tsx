import { TvDialog, tr } from '@iptvnator/tv/ui';
import { useLayoutEffect, useRef, useState, useEffect } from 'preact/hooks';
import { restoreFocus } from '@iptvnator/tv/ui';
import type { RefObject } from 'preact';
import type { VodSequence } from './use-vod-sequence';
import { displayTitle, episodeCode, mediaTitle } from '@iptvnator/tv/util';
import type { TvModel } from './use-tv';
import type { useLiveOverlay } from './live-overlay';
import type { useSeriesDetails } from './use-series-details';
import { UpNextCard, useUpNext } from './up-next-card';
import type { usePlayerControls } from './player-controls';
import { searchSubtitles, downloadSubtitleVtt, OnlineSubtitle } from '@iptvnator/tv/data-access';

export function NativePlayerView({
    tv,
    video,
    controls,
    overlay,
    seriesDetails,
    back,
    openPlaylist,
    vod,
    previousChannel,
}: {
    tv: TvModel;
    video: RefObject<HTMLVideoElement>;
    controls: ReturnType<typeof usePlayerControls>;
    overlay: ReturnType<typeof useLiveOverlay>;
    seriesDetails: ReturnType<typeof useSeriesDetails>;
    back: () => void;
    openPlaylist: () => void;
    vod: VodSequence;
    previousChannel: { play: () => void; pending: boolean };
}) {
    const current = tv.playing;
    const element = video.current;

    // Online Subtitles State
    const [showSubtitles, setShowSubtitles] = useState(false);
    const [searchingSubs, setSearchingSubs] = useState(false);
    const [subtitlesList, setSubtitlesList] = useState<OnlineSubtitle[]>([]);
    const [activeSubId, setActiveSubId] = useState<string>('none');
    const [subOffset, setSubOffset] = useState<number>(0);
    const [downloadingSub, setDownloadingSub] = useState(false);

    const [subError, setSubError] = useState('');
    const [retrySearch, setRetrySearch] = useState(0);
    const selection = useRef(0);
    const injected = useRef<HTMLTrackElement | null>(null);
    const originalTimes = useRef(new WeakMap<TextTrackCue, [number, number]>());
    function removeOnlineTrack() {
        const track = injected.current;
        if (!track) return;
        track.track.mode = 'disabled';
        track.remove();
        URL.revokeObjectURL(track.src);
        injected.current = null;
    }
    useEffect(() => {
        setActiveSubId('none');
        setSubOffset(0);
        setShowSubtitles(false);
        setDownloadingSub(false);
        return () => {
            selection.current++;
            removeOnlineTrack();
        };
    }, [current?.id]);
    useEffect(() => {
        if (!tv.fullscreen) setShowSubtitles(false);
    }, [tv.fullscreen]);
    useEffect(() => {
        if (!showSubtitles || !current || current.kind === 'live') return;
        let active = true;
        setSearchingSubs(true);
        setSubError('');
        setSubtitlesList([]);
        const series = current.kind === 'episode';
        void searchSubtitles({
            filmName: displayTitle(mediaTitle(current)),
            tmdbId: series ? current.parentSeries?.metadata?.tmdbId : current.metadata?.tmdbId,
            type: series ? 'tv' : 'movie',
            season: current.season, episode: current.episode,
        }).then(subs => {
            if (active) setSubtitlesList(subs);
        }).catch(() => {
            if (active) setSubError('Subtitle search unavailable');
        }).finally(() => {
            if (active) setSearchingSubs(false);
        });
        return () => { active = false; };
    }, [showSubtitles, current, retrySearch]);

    function chooseTrack(id: string, chosen?: TextTrack) {
        if (!element) return;
        for (const track of Array.from(element.textTracks)) {
            if (track.kind === 'subtitles' || track.kind === 'captions')
                track.mode = track === chosen ? 'showing' : 'disabled';
        }
        setActiveSubId(id);
        setSubOffset(0);
    }
    const embedded = Array.from(element?.textTracks ?? []).filter(track =>
        track !== injected.current?.track && (track.kind === 'captions' || track.kind === 'subtitles'));
    async function selectOnline(sub: OnlineSubtitle) {
        if (!element) return;
        const request = ++selection.current;
        setDownloadingSub(true);
        setSubError('');
        const url = await downloadSubtitleVtt(sub.downloadUrl);
        if (selection.current !== request) {
            if (url) URL.revokeObjectURL(url);
            return;
        }
        setDownloadingSub(false);
        if (!url) { setSubError('Subtitle download failed'); return; }
        removeOnlineTrack();
        const track = document.createElement('track');
        track.kind = 'subtitles';
        track.srclang = sub.langCode;
        track.label = sub.language;
        track.src = url;
        track.onerror = () => {
            if (injected.current !== track) return;
            removeOnlineTrack();
            chooseTrack('none');
            setSubError('Subtitle download failed');
        };
        injected.current = track;
        element.appendChild(track);
        chooseTrack(sub.id, track.track);
    }
    function changeOffset(delta: number) {
        const cues = injected.current?.track.cues;
        if (!cues?.length) return;
        const offset = subOffset + delta;
        for (const cue of Array.from(cues)) {
            const times = originalTimes.current.get(cue) ?? [cue.startTime, cue.endTime];
            originalTimes.current.set(cue, times);
            cue.startTime = Math.max(0, times[0] + offset);
            cue.endTime = Math.max(0.001, times[1] + offset);
        }
        setSubOffset(offset);
    }
    const upNext = useUpNext(
        tv,
        video,
        vod,
        !!overlay.panel,
        controls.reveal,
        seriesDetails.busy
    );
    // Returning from fullscreen (Back -> preview) or entering fullscreen can trigger a
    // surface re-layout on Fire TV / Vega / WebKit that leaves a live <video> paused.
    useEffect(() => {
        const el = video.current;
        if (
            !tv.fullscreen &&
            tv.playing?.kind === 'live' &&
            el &&
            el.paused &&
            !el.ended &&
            el.readyState >= 2
        ) {
            void el.play().catch(() => undefined);
        }
    }, [tv.fullscreen, tv.playing?.id]);
    useLayoutEffect(() => {
        if (!element?.ended || !vod.next || !tv.fullscreen) return;
        let owns = true;
        restoreFocus('player-next', '', undefined, () => owns);
        return () => {
            owns = false;
        };
    }, [element?.ended, vod.next?.id, tv.fullscreen]);
    const sourceName =
        tv.data.sources.find((source) => source.id === current?.sourceId)
            ?.name ?? 'Source unavailable';
    const time = (seconds: number) =>
        Number.isFinite(seconds)
            ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
            : 'LIVE';
    // Same action as the Play/Pause button: an ended title starts over.
    const togglePlayback = () =>
        element?.ended && current && current.kind !== 'live'
            ? tv.startOver(current)
            : tv.player.current?.toggle();
    // The visible controls layer sits over the video and receives bare picture clicks.
    const clickPicture = (event: MouseEvent) => {
        if (
            !tv.fullscreen ||
            overlay.panel ||
            !(event.target as Element | null)?.matches?.(
                'video, .player-controls'
            )
        )
            return;
        togglePlayback();
    };
    return (
        <div
            class={`native-player ${tv.fullscreen ? 'fullscreen' : 'preview'}`}
            hidden={!current}
            onClick={clickPicture}
        >
            <video ref={video} playsInline preload="metadata" />
            {tv.fullscreen && upNext.card ? (
                <UpNextCard
                    card={upNext.card}
                    collapsed={upNext.collapsed}
                    play={upNext.play}
                />
            ) : null}
            {tv.fullscreen ? (
                <div
                    class={`player-controls ${controls.visible || showSubtitles || tv.error ? '' : 'dormant'}`}
                    hidden={!!overlay.panel}
                >
                    <div class="player-top">
                        <button data-focus="player-back" onClick={back}>{tr("← Back")}</button>
                        {current?.kind === 'live' ? (
                            <div class="actions">
                                {tv.previousChannel ? (
                                    <button
                                        data-focus="player-previous"
                                        disabled={previousChannel.pending}
                                        onClick={previousChannel.play}
                                    >{tr("Previous channel ·")}{' '}
                                        {tv.previousChannel.title}
                                    </button>
                                ) : null}
                                <button
                                    data-focus="player-channels"
                                    onClick={overlay.openChannels}
                                >{tr("Channels")}</button>
                                <button
                                    data-focus="player-grid"
                                    onClick={overlay.openGrid}
                                >{tr("TV Guide")}</button>
                                <button
                                    data-focus="player-guide"
                                    onClick={overlay.openGuide}
                                >{tr("Programme")}</button>
                            </div>
                        ) : null}
                        <span>
                            {current?.kind === 'live'
                                ? 'LIVE TELEVISION'
                                : 'NOW WATCHING'}
                        </span>
                    </div>
                    <div class="player-bottom">
                        <span class="eyebrow">
                            {current?.season
                                ? `SEASON ${current.season} · EPISODE ${current.episode}`
                                : 'IPTVNATOR TV'}
                        </span>
                        <h1>{current && mediaTitle(current)}</h1>
                        <p class="player-source-name">{sourceName}</p>
                        {current?.kind === 'episode' ? (
                            <p>{current.title}</p>
                        ) : null}
                        {element?.ended && current?.kind === 'episode' ? (
                            <p role="status">{tr("Episode finished.")}{' '}
                                {vod.next
                                    ? vod.activating
                                        ? 'Playing the next episode…'
                                        : 'Choose Next episode to continue.'
                                    : vod.busy
                                      ? 'Finding the next episode…'
                                      : vod.failed
                                        ? 'Next episode is unavailable.'
                                        : 'No next episode was supplied.'}
                            </p>
                        ) : null}
                        {current?.kind === 'episode' && vod.failed ? (
                            <button onClick={vod.retry}>{tr("Retry next episode")}</button>
                        ) : null}
                        <div class="actions">
                            {vod.next ? (
                                <button
                                    class={element?.ended ? 'primary' : ''}
                                    data-focus="player-next"
                                    disabled={vod.activating}
                                    onClick={() => void vod.playNext()}
                                >{tr("Next episode ·")}{episodeCode(vod.next)} →
                                </button>
                            ) : null}
                            <button
                                data-focus="player-toggle"
                                class="primary"
                                onClick={togglePlayback}
                            >
                                {element?.ended && current?.kind !== 'live'
                                    ? 'Watch again ▶'
                                    : element?.paused
                                      ? 'Play ▶'
                                      : 'Pause Ⅱ'}
                            </button>
                            {current?.kind === 'episode' ? (
                                <button
                                    data-focus="player-series-details"
                                    disabled={seriesDetails.busy}
                                    onClick={() =>
                                        void seriesDetails.open(current)
                                    }
                                >
                                    {seriesDetails.busy
                                        ? 'Finding series…'
                                        : 'Series details →'}
                                </button>
                            ) : null}
                            {current?.kind !== 'live' ? (
                                <>
                                    <button
                                        onClick={() =>
                                            tv.player.current?.seek(-10)
                                        }
                                    >
                                        −10 sec
                                    </button>
                                    <button
                                        onClick={() =>
                                            tv.player.current?.seek(10)
                                        }
                                    >
                                        +10 sec
                                    </button>
                                    <span>
                                        {time(element?.currentTime ?? 0)} /{' '}
                                        {time(element?.duration ?? 0)}
                                    </span>
                                    <button
                                        class={`tv-toggle ${activeSubId !== 'none' ? 'primary' : ''}`}
                                        data-focus="player-subtitles"
                                        onClick={() => setShowSubtitles((s) => !s)}
                                    >
                                        {tr('Subtitles')}{activeSubId !== 'none' ? ' ✓' : ''}
                                    </button>
                                </>
                            ) : null}
                            {current?.kind === 'live' ? (
                                <button
                                    data-focus="player-playlist"
                                    onClick={openPlaylist}
                                >{tr("Go to playlist")}</button>
                            ) : null}
                            <button
                                class="tv-toggle"
                                aria-pressed={tv.data.favorites.some(
                                    (item) => item.id === current?.id
                                )}
                                onClick={() => current && tv.favorite(current)}
                            >
                                {tv.data.favorites.some(
                                    (item) => item.id === current?.id
                                )
                                    ? '♥ Saved'
                                    : '♡ Save'}
                            </button>
                        </div>
                        {current?.kind !== 'live' ? (
                            <label class="seek">{tr("Playback position")}<input
                                    aria-label={tr("Playback position")}
                                    type="range"
                                    min="0"
                                    max={
                                        Number.isFinite(element?.duration)
                                            ? (element?.duration ?? 0)
                                            : 0
                                    }
                                    value={element?.currentTime ?? 0}
                                    onInput={(e) => {
                                        tv.player.current?.seekTo(
                                            Number(e.currentTarget.value)
                                        );
                                    }}
                                />
                            </label>
                        ) : null}
                        {tv.player.current?.restoringPosition ? (
                            <p role="status">{tr("Restoring saved position…")}</p>
                        ) : null}
                        {tv.error ? (
                            <div role="alert" class="error">
                                {tv.error}
                                {tv.errorRetry ? (
                                    <button onClick={tv.errorRetry}>
                                        {tv.errorRetryLabel}
                                    </button>
                                ) : null}
                                <button onClick={() => tv.setError('')}>{tr("Dismiss")}</button>
                            </div>
                        ) : null}
                    </div>
                </div>
            ) : null}

            {/* Subtitle Selection Drawer Overlay */}
            {showSubtitles && tv.fullscreen ? (
                <TvDialog title={tr('Subtitles & Captions')} className="caption-picker"
                    close={() => { controls.reveal(); setShowSubtitles(false); }}>
                    <div class="caption-options">
                        <button data-dialog-initial={activeSubId === 'none' || undefined}
                            aria-pressed={activeSubId === 'none'} onClick={() => {
                                selection.current++; setDownloadingSub(false); removeOnlineTrack(); chooseTrack('none');
                            }}>{tr('Off (No Subtitles)')}</button>
                        {embedded.map((track, index) => (
                            <button key={index} aria-pressed={track.mode === 'showing'}
                                onClick={() => {
                                    selection.current++; setDownloadingSub(false); removeOnlineTrack();
                                    chooseTrack('embedded-' + index, track);
                                }}>{track.label || track.language || tr('Subtitles')} </button>
                        ))}
                        {subtitlesList.map(sub => (
                            <button key={sub.id} aria-pressed={activeSubId === sub.id}
                                onClick={() => void selectOnline(sub)}>
                                <strong>{sub.language}</strong> {sub.releaseName}
                            </button>
                        ))}
                    </div>
                    {searchingSubs && <p role="status">{tr('Searching SubDL online database…')}</p>}
                    {downloadingSub && <p role="status">{tr('Downloading & syncing subtitle…')}</p>}
                    {subError && <p role="alert">{tr(subError)} {subError === 'Subtitle search unavailable' &&
                        <button onClick={() => setRetrySearch(value => value + 1)}>{tr('Try again')}</button>}</p>}
                    {!subError && !searchingSubs && !subtitlesList.length && <p>{tr('No online subtitles found for this title.')}</p>}
                    {injected.current && <div class="caption-timing">
                        <span>{tr('Sync Offset:')} {subOffset.toFixed(1)} s</span>
                        <button onClick={() => changeOffset(-0.5)}>−0.5 s</button>
                        <button onClick={() => changeOffset(0.5)}>+0.5 s</button>
                    </div>}
                </TvDialog>
            ) : null}
        </div>
    );
}
