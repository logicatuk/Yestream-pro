import { ChannelCard } from './channel-card';
import { displayTitle, editionLanguage, Media } from '@iptvnator/tv/util';
export * from './focus';
export function Poster({
    item,
    open,
    saved,
    sourceName,
    focusKey,
    ...attributes
}: {
    item: Media;
    open: (m: Media) => void;
    saved?: boolean;
    sourceName?: string;
    focusKey?: string;
    'data-virtual-index'?: number;
}) {
    if (item.kind === 'live')
        return (
            <ChannelCard
                item={item}
                open={open}
                sourceName={sourceName}
                focusKey={focusKey}
                {...attributes}
            />
        );
    const language = editionLanguage(item);
    const rating = Number(item.metadata?.rating ?? item.raw?.rating);
    return (
        <button
            {...attributes}
            class="poster-card"
            data-focus={focusKey ?? item.id}
            onClick={() => open(item)}
        >
            <span class="poster-art">
                {item.poster ? (
                    <img
                        src={item.poster}
                        loading="lazy"
                        alt=""
                        onError={(e) => {
                            e.currentTarget.style.display = 'none';
                        }}
                    />
                ) : null}
                {language && <span class="edition-badge">{language}</span>}
                {rating > 0 && rating <= 10 && <span class="poster-rating">★ {rating.toFixed(1)}</span>}
                <span class="poster-fallback">{displayTitle(item.title)}</span>

            </span>
            <strong>{displayTitle(item.title)}</strong>
            {(item.year || saved) && <span class="muted">{String(item.year || '').split('-')[0] || '♥'}</span>}
        </button>
    );
}
export function Empty({ children }: { children: preact.ComponentChildren }) {
    return <div class="empty">{children}</div>;
}
