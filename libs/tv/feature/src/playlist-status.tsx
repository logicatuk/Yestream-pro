import { tr, tvLanguage } from '@iptvnator/tv/ui';
import type { Source } from '@iptvnator/tv/util';

export function PlaylistStatus({ source }: { source?: Source }) {
    if (!source) return null;
    const expiry = source.playlistExpiresAt;
    const remaining = expiry === undefined ? undefined : expiry - Date.now();
    const expired = source.playlistStatus === 'expired' || (remaining !== undefined && remaining <= 0);
    const soon = remaining !== undefined && remaining <= 7 * 86400000;
    const problem = source.playlistStatus === 'problem';
    const label = expired ? 'Playlist expired' : problem ? 'Playlist connection problem'
        : soon ? 'Expires soon' : expiry ? 'Expires on' : !source.playlistStatus ? 'Playlist status not checked' : 'Provider has not supplied an expiry date';
    const color = expired || problem ? '#ff9696' : soon ? '#ffc078' : expiry ? '#77dfa4' : undefined;
    return <span style={{ color }}>{tr(label)}{expiry ? ' · ' + new Date(expiry).toLocaleDateString(tvLanguage) : ''}
        {problem || expired ? ' · ' + tr('Contact your IPTV provider.') : ''}</span>;
}
