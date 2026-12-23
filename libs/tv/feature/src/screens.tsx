import { PlaylistStatus } from './playlist-status';
import { tr, Empty, VirtualCollection, Poster, TvIcon } from '@iptvnator/tv/ui';
import type { TvModel } from './use-tv';
import { HomeStatus } from './home-status';
import { Sources } from './forms';

export function Home({ tv, guide, mac, deviceKey }: {
    mac?: string;
    deviceKey?: string | null;
    tv: TvModel;
    guide: () => void;
}) {
    const source = tv.data.sources.find(item => item.id === tv.data.activeId);
    return <section class="tv-launcher">
        <HomeStatus />
        <header class="launcher-brand"><img src="yestream-bird-white.png" alt="" /><h1>Yestream</h1></header>
        {tv.data.sources.length ? <>
            <p class="launcher-source">{tr('Current playlist')} · <strong>{source?.name ?? tr('Choose a playlist')}</strong></p>
            <p class="launcher-expiry"><PlaylistStatus source={source} /></p>
            <div class="launcher-tiles">
                {(['live', 'movies', 'series', 'guide'] as const).map((view, index) =>
                    <button key={view} data-focus={index === 0 ? 'nav:home' : 'home:' + view}
                        onClick={() => view === 'guide' ? guide() : tv.navigate(view)}>
                        <TvIcon name={view} /><strong>{tr(['Live TV', 'Movies', 'Series', 'TV Guide'][index])}</strong>
                    </button>)}
            </div>
            <div class="launcher-actions">
                <button data-focus="home:favorites" onClick={() => tv.navigate('favorites')}>{tr('Favorites')}</button>
                <button data-focus="home:reload" disabled={!source?.url || tv.busy}
                    onClick={tv.retryConnection}>{tr('Reload')}</button>
                <button data-focus="home:sources" onClick={() => tv.navigate('sources')}>{tr('Change playlist')}</button>
                <button data-focus="home:settings" onClick={() => tv.navigate('settings')}>{tr('Settings')}</button>
            </div>
            <footer class="launcher-device"><span>{tr('MAC address')} <strong>{mac || '—'}</strong></span><span>{tr('Device key')} <strong>{deviceKey || '—'}</strong></span></footer>
        </> : <Sources tv={tv} pairingOnly />}
    </section>;
}
export function CatalogScreen({ tv }: { tv: TvModel }) {
    const r = tv.route;
    const list = tv.catalog.items;
    return (
        <>
            <div class="catalog-browser">
            <section class="catalog-categories" aria-label={tr("Categories")}>
                <h2>{tr("Categories")}</h2>
                <div class="channels">
                    <VirtualCollection layout="channels"
                        items={[{ id: '', name: 'All categories' }, ...tv.catalog.categories]}
                        render={(category) => (
                            <button class="live-category" data-focus={`catalog-category:${category.id}`}
                                aria-pressed={r.category === category.id}
                                onClick={() => tv.setRoute({ ...r, category: category.id, page: 0 })}>
                                <strong>{category.id ? category.name : tr('All categories')}</strong>
                            </button>
                        )}
                    />
                </div>
            </section>
            <div class="catalog-results">
            {tv.catalogBusy && !list.length && (
                <div class="catalog-loading" role="status" aria-label={tr("Loading…")}>
                    <span class="catalog-spinner" aria-hidden="true" />
                </div>
            )}
            <VirtualCollection
                key={tv.catalogKey}
                layout={r.kind === 'live' ? 'stations' : 'posters'}
                items={list}
                more={tv.hasMore}
                busy={tv.catalogBusy}
                error={tv.catalogError}
                loadMore={tv.loadMore}
                restoreKey={tv.restoreKey}
                restoreScroll={tv.restoreScroll}
                render={(item) => <Poster item={item} open={tv.open} />}
            />
            {!tv.busy && !tv.catalogBusy && !list.length ? (
                <Empty>{tr("No titles in this category. Try another category or search.")}</Empty>
            ) : null}
            </div></div>
        </>
    );
}
