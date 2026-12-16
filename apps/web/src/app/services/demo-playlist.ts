import { Injectable } from '@angular/core';
import { PlaylistsService } from '@iptvnator/services';
import type { Playlist } from '@iptvnator/shared/interfaces';
import { Subject, firstValueFrom, tap } from 'rxjs';

const demoId = 'yestream-demo-playlist-v1';
const flag = 'yestream_demo_playlist_seeded_v1';
const sample = `#EXTM3U
#EXTINF:-1 group-title="Blender Foundation · CC BY 3.0",Big Buck Bunny
https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8
#EXTINF:-1 group-title="Blender Foundation · CC BY 3.0",Tears of Steel
https://test-streams.mux.dev/tos_ismc/main.m3u8`;

// The store updates optimistically. Retire the demo only after a real
// import has been saved, including bulk imports.
@Injectable()
export class WebPlaylistsService extends PlaylistsService {
    readonly imported = new Subject<void>();

    override addPlaylist(playlist: Playlist) {
        return super.addPlaylist(playlist).pipe(
            tap(() => {
                if (playlist._id !== demoId) this.imported.next();
            })
        );
    }

    override addManyPlaylists(playlists: Playlist[]) {
        return super.addManyPlaylists(playlists).pipe(
            tap(() => {
                if (playlists.length) this.imported.next();
            })
        );
    }
}

export async function reconcileDemoPlaylist(
    playlists: Pick<
        PlaylistsService,
        | 'getAllPlaylists'
        | 'handlePlaylistParsing'
        | 'addPlaylist'
        | 'deletePlaylist'
    >,
    storage: Storage
): Promise<boolean> {
    const inventory = await firstValueFrom(playlists.getAllPlaylists());
    if (inventory.length) {
        storage.setItem(flag, 'true');
        if (
            inventory.some((p) => p._id === demoId) &&
            inventory.some((p) => p._id !== demoId)
        ) {
            await firstValueFrom(playlists.deletePlaylist(demoId));
            return true;
        }
        return false;
    }
    if (storage.getItem(flag) !== null) return false;

    const demo = await playlists.handlePlaylistParsing(
        'TEXT',
        sample,
        'Demo Playlist (Sample)'
    );
    await firstValueFrom(playlists.addPlaylist({ ...demo, _id: demoId }));
    storage.setItem(flag, 'true');
    return true;
}
