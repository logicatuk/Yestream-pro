import { useRef } from 'preact/hooks';
import { tr } from '@iptvnator/tv/ui';
import { SettingsPreferences } from './settings-preferences';
import {
    settingsCategories,
    SettingsMemory,
    useSettingsNavigation,
} from './settings-navigation';
import type { TvModel } from './use-tv';
import { About, type TvBuildInfo } from './about';
import { TvAccountDetails } from './account-details';

export function Settings({
    tv,
    buildInfo,
    onOpenTransfer,
}: {
    tv: TvModel;
    buildInfo: TvBuildInfo;
    onOpenTransfer?: () => void;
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
            <div class="settings-toolbar">
                <p class="muted">{tr("Choose a category to adjust settings.")}</p>
            </div>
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
                            <TvAccountDetails tv={tv} onOpenTransfer={onOpenTransfer} />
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
                        ) : id === 'about' ? (
                            <About build={buildInfo} />
                        ) : (
                            <>
                                <h2>{tr("Your remote")}</h2>
                                <p class="muted">
                                    Arrows move focus. OK selects. Back returns
                                    to categories, then to your last title.
                                </p>
                                <p class="muted">
                                    Right or OK opens a category. Left returns
                                    to categories. Text fields keep Left / Right
                                    for the caret; Up / Down leaves the field.
                                    Select lists keep Up / Down for choices.
                                </p>
                                <p class="muted">
                                    Live: first OK starts preview; OK again
                                    opens fullscreen. Playback: Play / Pause,
                                    Rewind and Fast Forward are supported.
                                </p>
                                <p class="muted">
                                    Favorites and viewing progress stay on this
                                    TV. Native media compatibility must be
                                    checked on your device.
                                </p>
                            </>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
