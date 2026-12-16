import { of, throwError } from 'rxjs';
import type { Playlist } from '@iptvnator/shared/interfaces';
import { reconcileDemoPlaylist } from './demo-playlist';

describe('first-launch sample playlist', () => {
    let rows: Playlist[];
    const userList = {
        _id: 'user',
        title: 'Demo Playlist (Sample)',
    } as Playlist;
    const repository = {
        getAllPlaylists: () => of([...rows]),
        handlePlaylistParsing: async (
            _type: string,
            _raw: string,
            title: string
        ) => ({ title }) as Playlist,
        addPlaylist: (p: Playlist) => {
            rows.push(p);
            return of(p);
        },
        deletePlaylist: (id: string) => {
            rows = rows.filter((p) => p._id !== id);
            return of({ success: true });
        },
    };
    const run = () => reconcileDemoPlaylist(repository, localStorage);
    beforeEach(() => {
        rows = [];
        localStorage.clear();
    });

    it('saves one normal sample and remembers manual removal', async () => {
        expect(await run()).toBe(true);
        expect(await run()).toBe(false);
        expect(rows.map((p) => p.title)).toEqual(['Demo Playlist (Sample)']);
        rows = [];
        expect(await run()).toBe(false);
        expect(rows).toHaveLength(0);
    });
    it('removes only the seeded identity after a real playlist is saved', async () => {
        await run();
        rows[0].title = 'Renamed sample';
        rows.push(userList);
        expect(await run()).toBe(true);
        expect(rows).toEqual([userList]);
    });
    it('skips existing users even after they empty their library', async () => {
        rows.push(userList);
        expect(await run()).toBe(false);
        rows = [];
        expect(await run()).toBe(false);
    });
    it('leaves first launch eligible after a failed read or write', async () => {
        const failure = () =>
            throwError(() => new Error('storage unavailable'));
        for (const operation of ['getAllPlaylists', 'addPlaylist']) {
            await expect(
                reconcileDemoPlaylist(
                    { ...repository, [operation]: failure },
                    localStorage
                )
            ).rejects.toThrow();
            expect(localStorage.length).toBe(0);
        }
        expect(await run()).toBe(true);
    });
});
