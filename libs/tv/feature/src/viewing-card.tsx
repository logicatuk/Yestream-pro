import { storedMediaPoster } from '@iptvnator/tv/data-access';
import { ResumeCard } from '@iptvnator/tv/ui';
import {
    watchState,
    type Media,
    type Progress,
} from '@iptvnator/tv/util';
import { navigationOrigin, type NavigationOrigin } from './use-route-history';
import type { TvModel } from './use-tv';
export function ViewingCard({
    tv,
    progress,
    actions,
    date,
    focusKey = progress.item.id,
}: {
    tv: TvModel;
    progress: Progress;
    actions: {
        play: (item: Media, origin?: NavigationOrigin) => void;
        open: (item: Media, origin?: NavigationOrigin) => void;
        leave: () => void;
    };
    date?: number;
    focusKey?: string;
}) {
    const { item } = progress;
    const source = tv.data.sources.find((s) => s.id === item.sourceId);
    const next =
        date === undefined &&
        item.kind === 'episode' &&
        watchState(progress) === 'unwatched';
    return (
            <ResumeCard
                progress={progress}
                date={date}
                next={next}
                focusKey={focusKey}
                poster={storedMediaPoster(item, source, [
                    ...tv.home,
                    ...tv.data.favorites,
                ])}
                open={() => {
                    actions.leave();
                    actions.play(item, navigationOrigin(focusKey));
                }}
            />
    );
}
