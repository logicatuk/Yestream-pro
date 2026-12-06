import type { Media } from './index';

const aliases: Record<string, string> = {
    en: 'EN', eng: 'EN', english: 'EN', fr: 'FR', fra: 'FR', fre: 'FR', french: 'FR',
    français: 'FR', vf: 'FR', ar: 'AR', ara: 'AR', arabic: 'AR', العربية: 'AR',
    es: 'ES', spa: 'ES', spanish: 'ES', español: 'ES', de: 'DE', deu: 'DE', german: 'DE',
    it: 'IT', ita: 'IT', italian: 'IT', pt: 'PT', portuguese: 'PT', tr: 'TR', turkish: 'TR',
    nl: 'NL', dutch: 'NL', ru: 'RU', russian: 'RU', pl: 'PL', polish: 'PL',
    multi: 'MULTI',
};
function code(value: unknown) {
    if (typeof value !== 'string') return undefined;
    const token = value.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(aliases, token) ? aliases[token] : undefined;
}

/** Labels a provider edition; never infer audio from a show's original language. */
export function editionLanguage(item: Media) {
    if (item.kind !== 'movie' && item.kind !== 'series') return undefined;
    const explicit = code(item.raw?.audio_language) || code(item.raw?.['tvg-language']);
    if (explicit) return explicit;
    const title = item.title.trim();
    const marker = title.match(/^\[([^\]]+)\]|^([^\s:|★✪✦❖]+)\s*[★✪✦❖:|]|\[([^\]]+)\]$/);
    return code(marker?.[1] || marker?.[2] || marker?.[3]) ||
        code(item.categoryName?.trim().split(/[\s★✪✦❖⊛◉|:[\]_-]+/).filter(Boolean)[0]);
}
