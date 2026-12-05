import {
    XtreamClient,
    xtreamCatalogTimestamp,
    resolveXtreamVodPlaybackSource,
} from '@iptvnator/portal/xtream/client';
import {
    Catalog,
    CatalogSort,
    sortCatalog,
    catalogTitleMatcher,
    Kind,
    Media,
    Source,
    ProviderClient,
    rows,
    text,
    artwork,
    identity,
    withSeriesContext,
} from '@iptvnator/tv/util';
import { resolveXtreamPortalExpiration } from '@iptvnator/shared/interfaces';
import type { XtreamVodDetails } from '@iptvnator/shared/interfaces';
import { ProviderTransport } from './transport';
interface CatalogRow {
    raw: Record<string, unknown>;
    title: string;
    category: string;
    addedAt?: number;
}
interface CatalogIndex {
    categories: Catalog['categories'];
    names: Map<string, string>;
    rows: CatalogRow[];
    sort?: CatalogSort;
    ordered: CatalogRow[];
    groups: Map<string, CatalogRow[]>;
}
export class XtreamProvider implements ProviderClient {
    readonly capabilities = {
        live: true,
        movies: true,
        series: true,
        epg: true,
    };
    playlistExpiresAt?: number;
    private client: XtreamClient;
    private catalogs = new Map<Kind, CatalogIndex>();
    constructor(
        private source: Source,
        transport: ProviderTransport
    ) {
        this.client = new XtreamClient(source, (params, signal) =>
            transport.request(source, 'xtream', params, signal)
        );
    }
    async connect(signal: AbortSignal) {
        await this.client.account(signal, account => {
            const seconds = resolveXtreamPortalExpiration(account);
            this.playlistExpiresAt = seconds && Number.isFinite(new Date(seconds * 1000).getTime()) ? seconds * 1000 : undefined;
            const expired = account.user_info?.status?.trim().toLowerCase() === 'expired'
                || (this.playlistExpiresAt !== undefined && this.playlistExpiresAt <= Date.now());
            if (expired) throw new Error('Playlist expired');
        });
        return this.source;
    }
    private media(
        raw: Record<string, unknown>,
        kind: Kind,
        categoryName?: string
    ): Media {
        const providerId = text(
            kind === 'series' ? raw.series_id : (raw.stream_id ?? raw.id)
        );
        return {
            id: identity(this.source, kind, providerId),
            sourceId: this.source.id,
            providerId,
            kind,
            title: text(raw.name ?? raw.title),
            addedAt: xtreamCatalogTimestamp(raw, kind === 'series'),
            poster: artwork(raw.stream_icon ?? raw.cover),
            category: text(raw.category_id),
            categoryName,
            backdrop: artwork(
                Array.isArray(raw.backdrop_path)
                    ? raw.backdrop_path[0]
                    : raw.backdrop_path
            ),
            description: text(raw.plot ?? raw.description),
            year: text(raw.year ?? raw.releaseDate),
            raw,
        };
    }
    async catalog(
        kind: Kind,
        category: string,
        page: number,
        query: string,
        signal: AbortSignal,
        sort: CatalogSort = 'recent'
    ): Promise<Catalog> {
        const type = kind === 'movie' ? 'vod' : kind;
        let index = this.catalogs.get(kind);
        if (!index) {
            const [streams, groups] = await Promise.all([
                this.client.request(kind === 'series' ? 'get_series' : `get_${type}_streams`, {}, signal),
                this.client.request(`get_${type}_categories`, {}, signal),
            ]);
            const categories = rows(groups).map(group => ({
                id: text(group.category_id), name: text(group.category_name),
            }));
            index = {
                categories,
                names: new Map(categories.map(group => [group.id, group.name])),
                rows: rows(streams).map(raw => ({
                    raw, title: text(raw.name ?? raw.title), category: text(raw.category_id),
                    addedAt: xtreamCatalogTimestamp(raw, kind === 'series'),
                })),
                ordered: [], groups: new Map(),
            };
            if (!signal.aborted) this.catalogs.set(kind, index);
        }
        const order = kind === 'live' ? 'provider' : sort;
        if (index.sort !== order) {
            index.ordered = sortCatalog(index.rows, order);
            index.groups.clear();
            for (const row of index.ordered) {
                const group = index.groups.get(row.category);
                if (group) group.push(row);
                else index.groups.set(row.category, [row]);
            }
            index.sort = order;
        }
        const group = category ? index.groups.get(category) ?? [] : index.ordered;
        const matches = catalogTitleMatcher(query);
        const result = query ? group.filter(row => matches(row.title)) : group;
        const names = index.names;
        return {
            items: result.slice(page * 60, (page + 1) * 60)
                .map(row => this.media(row.raw, kind, names.get(row.category))),
            total: result.length, page, categories: index.categories,
        };
    }
    async details(item: Media, signal: AbortSignal): Promise<Media> {
        if (item.kind === 'episode') return item;
        const result = (await this.client.request(
            item.kind === 'series' ? 'get_series_info' : 'get_vod_info',
            {
                [item.kind === 'series' ? 'series_id' : 'vod_id']:
                    item.providerId,
            },
            signal
        )) as Record<string, unknown>;
        const info = (result.info ?? {}) as Record<string, unknown>;
        return {
            ...item,
            raw: { ...item.raw, details: result },
            description: text(info.plot ?? info.description),
            year: text(info.releasedate ?? info.releaseDate),
            poster: artwork(info.movie_image ?? info.cover) ?? item.poster,
            backdrop: artwork(
                Array.isArray(info.backdrop_path)
                    ? info.backdrop_path[0]
                    : info.backdrop_path
            ),
        };
    }
    async episodes(item: Media, signal: AbortSignal): Promise<Media[]> {
        const detail = item.raw.details
            ? item
            : await this.details(item, signal);
        const data = detail.raw.details as {
            episodes?: Record<string, unknown>;
        };
        const result: Media[] = [];
        Object.keys(data.episodes ?? {}).forEach((season) =>
            rows(data.episodes?.[season]).forEach((r) => {
                const providerId = text(r.id);
                const info = (r.info ?? {}) as Record<string, unknown>;
                result.push(
                    withSeriesContext(
                        {
                            ...this.media(r, 'episode'),
                            id: identity(
                                this.source,
                                'episode',
                                `${item.providerId}:${season}:${providerId}`
                            ),
                            providerId,
                            parentId: item.id,
                            seriesTitle: item.title,
                            seriesYear: item.year,
                            poster: detail.poster || item.poster,
                            episodeStill: artwork(info.movie_image),
                            description: text(info.plot ?? info.description),
                            backdrop: detail.backdrop,
                            season: Number(r.season ?? season),
                            episode: Number(r.episode_num),
                            title: text(r.title) || `Episode ${r.episode_num}`,
                            raw: r,
                        },
                        detail
                    )
                );
            })
        );
        return result;
    }
    async epg(item: Media, signal: AbortSignal) {
        return (await this.client.epg(item.providerId, signal)).map((p) => ({
            title: p.title,
            description: p.description,
            start: Date.parse(p.start),
            end: Date.parse(p.stop),
        }));
    }
    async resolve(item: Media, signal: AbortSignal) {
        if (item.kind === 'live')
            return {
                url: this.client.stream(
                    'live',
                    item.providerId,
                    this.client.formats.includes('m3u8') ||
                        !this.client.formats.length
                        ? 'm3u8'
                        : this.client.formats[0]
                ),
            };
        if (item.kind === 'episode')
            return {
                url: this.client.stream(
                    'series',
                    item.providerId,
                    text(item.raw.container_extension)
                ),
            };
        let source =
            resolveXtreamVodPlaybackSource(
                item.raw.details as XtreamVodDetails
            ) ??
            resolveXtreamVodPlaybackSource({
                movie_data: item.raw,
            } as unknown as XtreamVodDetails);
        if (!source) {
            const detail = await this.details(item, signal);
            source = resolveXtreamVodPlaybackSource(
                detail.raw.details as XtreamVodDetails
            );
        }
        if (!source)
            throw new Error(
                'This movie has no complete stream ID and file extension or direct address.'
            );
        return {
            url:
                source.directSource ??
                this.client.stream(
                    'movie',
                    source.streamId,
                    source.containerExtension
                ),
        };
    }
    dispose() {
        this.catalogs.clear();
    }
}
