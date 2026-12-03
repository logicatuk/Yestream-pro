import { tr, TvIcon } from '@iptvnator/tv/ui';
import type { TvModel } from './use-tv';

export function CatalogSearch({ tv }: { tv: TvModel }) {
    const route = tv.route;
    const kind = tr(route.kind === 'live' ? 'Channels' : route.kind === 'series' ? 'Series' : 'Movies');
    const playlist = tv.data.sources.find(source => source.id === tv.data.activeId);
    const label = [tr('Search') + ' ' + kind, playlist?.name].filter(Boolean).join(' · ');
    return (
        <label class="catalog-search-control">
            <TvIcon name="search" />
            <input type="search" data-focus="catalog-search" aria-label={label}
                value={route.query} placeholder={tr('Search') + ' ' + kind}
                onInput={event => tv.setRoute({ ...route, query: event.currentTarget.value, page: 0 })}
                onKeyDown={event => {
                    if (event.defaultPrevented || event.isComposing || event.currentTarget.readOnly) return;
                    if (event.key === 'Enter' || event.key === 'ArrowDown') {
                        event.preventDefault();
                        event.stopPropagation();
                        document.querySelector<HTMLElement>('.catalog-results [data-focus]')?.focus();
                    }
                }} />
        </label>
    );
}
