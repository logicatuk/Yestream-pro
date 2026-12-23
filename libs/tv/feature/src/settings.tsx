import { useRef } from 'preact/hooks';
import { tr } from '@iptvnator/tv/ui';
import { SettingsPreferences } from './settings-preferences';
import {
    settingsCategories,
    SettingsMemory,
    useSettingsNavigation,
} from './settings-navigation';
import type { TvModel } from './use-tv';
import { TvAccountDetails } from './account-details';
import {
    AboutSupportSettings,
    MaintenanceSettings,
    ParentalControlSettings,
} from './settings-extra';

export function Settings({
    tv,
}: {
    tv: TvModel;
}) {
    const memory = useRef<SettingsMemory>({
        category: settingsCategories[0][0],
        controls: {},
        scroll: {},
    }).current;
    const navigation = useSettingsNavigation(memory);
    return (
        <div
            class="settings-screen"
            ref={navigation.root}
            onFocusCapture={navigation.onFocus}
            onKeyDown={navigation.onKeyDown}
        >
            <div class="settings-workspace">
                <div
                    class="settings-categories"
                    role="tablist"
                    aria-label="Settings categories"
                    aria-orientation="vertical"
                >
                    {settingsCategories.map(([id, title, subtitle]) => (
                        <button
                            key={id}
                            id={`settings-tab-${id}`}
                            role="tab"
                            aria-selected={navigation.category === id}
                            aria-controls={`settings-panel-${id}`}
                            data-focus={`settings:${id}`}
                            onFocus={() => navigation.select(id)}
                            onClick={() => navigation.select(id)}
                        >
                            <span id={`settings-label-${id}`}>{tr(title)}</span>
                            <small>{tr(subtitle)}</small>
                        </button>
                    ))}
                </div>
                {settingsCategories.map(([id]) => (
                    <div
                        key={id}
                        id={`settings-panel-${id}`}
                        role="tabpanel"
                        aria-labelledby={`settings-label-${id}`}
                        data-settings-panel
                        tabIndex={-1}
                        data-focus={`settings-panel:${id}`}
                        hidden={navigation.category !== id}
                        onScroll={(event) => {
                            memory.scroll[id] = event.currentTarget.scrollTop;
                        }}
                    >
                        {id === 'account' ? (
                            <TvAccountDetails tv={tv} />
                        ) : id === 'appearance' ? (
                            <SettingsPreferences
                                tv={tv}
                                category="layout"
                            />
                        ) : id === 'epg' ? (
                            <SettingsPreferences
                                tv={tv}
                                category="epg"
                            />
                        ) : id === 'playback' ? (
                            <SettingsPreferences
                                tv={tv}
                                category="playback"
                            />
                        ) : id === 'parental' ? (
                            <ParentalControlSettings tv={tv} />
                        ) : id === 'maintenance' ? (
                            <MaintenanceSettings tv={tv} />
                        ) : id === 'about' ? (
                            <AboutSupportSettings />
                        ) : (
                            <>
                                <h2>{tr("Your remote")}</h2>
                                <p class="muted">{tr('Use the arrows to move, OK to select and Back to return.')}</p>
                                <p class="muted">{tr('Press OK to preview a channel. Press OK again for fullscreen.')}</p>
                                <p class="muted">{tr('In Live TV fullscreen: Up / Down switches channels, Left opens the channel list.')}</p>
                            </>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
