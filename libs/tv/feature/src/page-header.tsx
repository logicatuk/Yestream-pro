import { CatalogSearch } from './catalog-search';
import { CatalogOrder } from './catalog-order';
import { tr } from '@iptvnator/tv/ui';
import { TvSelect } from '@iptvnator/tv/ui';
import { TvModel } from './use-tv';
import { FavoriteSources, favoritesFor } from './favorites';
export function PageHeader({
    tv,
    cancelOpening,
}: {
    tv: TvModel;
    cancelOpening: () => void;
}) {
    const view = tv.route.view;
    const title = {
        movies: 'Movies',
        series: 'Series',
        favorites: 'Favorites',
        history: 'History',
        live: 'Live television',
        sources: 'Playlists',
        settings: 'Settings',
        home: '',
        detail: '',
        person: '',
    }[view];
    const count =
        view === 'favorites'
            ? favoritesFor(tv, tv.route.kind).length
            : ['movies', 'series', 'live'].includes(view)
              ? tv.catalog.total
              : undefined;
    return (
        <header class="page-header">
            {view === 'detail' || view === 'person' ? (
                <button
                    data-focus={
                        view === 'person' ? 'person-back' : 'detail-back'
                    }
                    onClick={tv.back}
                >{tr("← Back")}</button>
            ) : (
                <div class="page-heading">
                    {title ? <h1>{tr(title)}</h1> : null}
                    {count !== undefined && !(tv.catalogBusy && !count) ? (
                        <span class="catalog-count">
                            {count.toLocaleString()}{' '}
                            {tr(tv.route.query ? (count === 1 ? 'result' : 'results') : tv.route.kind === 'live' ? (count === 1 ? 'channel' : 'channels') : (count === 1 ? 'title' : 'titles'))}
                        </span>
                    ) : null}
                </div>
            )}
            {(view === 'movies' || view === 'series') && <>
                <CatalogSearch key={view} tv={tv} />
                {(tv.route.kind === 'movie' || tv.route.kind === 'series') && <CatalogOrder tv={tv} kind={tv.route.kind} />}
            </>}
            {view === 'home' || view === 'history' ? (
                <span class="home-scope">{tr("All playlists")}</span>
            ) : view === 'favorites' ? (
                <FavoriteSources tv={tv} cancel={cancelOpening} />
            ) : ['live', 'movies', 'series', 'detail', 'settings', 'sources'].includes(view) ? null : (
                <TvSelect
                    label={tr("Active playlist")}
                    focusKey="source-picker"
                    value={tv.data.activeId}
                    placeholder="No playlist connected"
                    options={tv.data.sources.map((s) => ({
                        value: s.id,
                        label: `${s.name} · ${s.provider.toUpperCase()}`,
                    }))}
                    onChange={(value) => {
                        void tv.switchSource(value);
                    }}
                />
            )}
        </header>
    );
}
