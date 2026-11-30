import {
    Component,
    input,
    output,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import type { PlaylistType } from '../../add-playlist-menu/playlist-type';
import { SOURCE_TYPE_ICONS } from '@iptvnator/shared/interfaces';

export type EmptyStateType =
    'welcome-dashboard' | 'welcome-sources' | 'no-data';

interface FeatureCard {
    icon: string;
    titleKey: string;
    descKey: string;
    electronOnly?: boolean;
}

const FEATURE_CARDS: readonly FeatureCard[] = [
    {
        icon: 'live_tv',
        titleKey: 'HOME.PLAYLISTS.FEATURE_LIVE_TITLE',
        descKey: 'HOME.PLAYLISTS.FEATURE_LIVE_DESC',
    },
    {
        icon: 'movie',
        titleKey: 'HOME.PLAYLISTS.FEATURE_VOD_TITLE',
        descKey: 'HOME.PLAYLISTS.FEATURE_VOD_DESC',
    },
    {
        icon: 'event_note',
        titleKey: 'HOME.PLAYLISTS.FEATURE_EPG_TITLE',
        descKey: 'HOME.PLAYLISTS.FEATURE_EPG_DESC',
    },
    {
        icon: 'download_for_offline',
        titleKey: 'HOME.PLAYLISTS.FEATURE_OFFLINE_TITLE',
        descKey: 'HOME.PLAYLISTS.FEATURE_OFFLINE_DESC',
        electronOnly: true,
    },
];

import { YestreamQuickConnectComponent } from '../../yestream-quick-connect/yestream-quick-connect.component';

@Component({
    selector: 'app-empty-state',
    templateUrl: './empty-state.component.html',
    styleUrls: [
        './empty-state.component.scss',
        './empty-state.welcome-dashboard.scss',
        './empty-state.welcome-sources.scss',
        './empty-state.responsive.scss',
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MatButtonModule, MatIcon, TranslatePipe, YestreamQuickConnectComponent],
})
export class EmptyStateComponent {
    readonly type = input.required<EmptyStateType>();

    readonly icon = input<string>('inbox');
    readonly titleKey = input<string>('');
    readonly titleParams = input<Record<string, unknown>>();
    readonly descriptionKey = input<string>('');
    readonly primaryActionLabelKey = input<string | null>(null);
    readonly secondaryActionLabelKey = input<string | null>(null);

    readonly showElectronOnlyValueProps = input<boolean>(false);

    readonly addPlaylistClicked = output<PlaylistType | undefined>();
    readonly primaryActionClicked = output<void>();
    readonly secondaryActionClicked = output<void>();

    readonly featureCards = FEATURE_CARDS;
    readonly sourceIcon = SOURCE_TYPE_ICONS.stalker;
    readonly contentKeys = [
        'HOME.PLAYLISTS.CONTENT_LIVE',
        'HOME.PLAYLISTS.CONTENT_VOD',
        'HOME.PLAYLISTS.CONTENT_SERIES',
        'HOME.PLAYLISTS.CONTENT_EPG',
    ];

    onAddPlaylist(type?: PlaylistType): void {
        this.addPlaylistClicked.emit(type);
    }

    onPrimaryAction(): void {
        this.primaryActionClicked.emit();
    }

    onSecondaryAction(): void {
        this.secondaryActionClicked.emit();
    }

    isFeatureCardVisible(card: FeatureCard): boolean {
        return !card.electronOnly || this.showElectronOnlyValueProps();
    }
}
