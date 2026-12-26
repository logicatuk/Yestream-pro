import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { toDocumentLanguage } from '../services/document-language';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { selectActivePlaylist } from '@iptvnator/m3u-state';
import { YESTREAM_CLOUD_BRIDGE } from '@iptvnator/services';
import { XtreamApiService, XtreamStore, XtreamAccountInfo } from '@iptvnator/portal/xtream/data-access';

@Component({
    selector: 'app-settings-account-section',
    standalone: true,
    imports: [CommonModule, MatButtonModule, MatIconModule, MatSlideToggleModule, TranslateModule],
    template: `
        <section class="settings-group" id="account">
            <header class="settings-group__header">
                <h2>{{ 'YESTREAM.ACCOUNT_DEVICE' | translate }}</h2>
                <p>{{ 'YESTREAM.ACCOUNT_DEVICE_SUBTITLE' | translate }}</p>
            </header>

            <!-- License & Device Card (hidden on Amazon builds) -->
            @if (!isAmazonStore) {
            <section class="settings-section">
                <div class="settings-section__header">
                    <h3>{{ 'YESTREAM.SUBSCRIPTION_LICENSE' | translate }}</h3>
                </div>
                <div class="settings-card account-card">
                    <div class="account-card__top">
                        <div class="account-status-badge" [class.is-active]="isActive()" [class.is-expired]="isExpired()">
                            <mat-icon>{{ isActive() ? 'verified' : 'warning' }}</mat-icon>
                            <span>{{ statusLabel() | translate }}</span>
                        </div>

                        <button
                            mat-stroked-button
                            type="button"
                            class="account-refresh-btn"
                            [disabled]="cloud?.syncLoading && cloud.syncLoading()"
                            (click)="checkStatus()"
                        >
                            <mat-icon [class.spinning]="cloud?.syncLoading && cloud.syncLoading()">sync</mat-icon>
                            <span>{{ (cloud?.syncLoading && cloud.syncLoading() ? 'YESTREAM.CHECKING_STATUS' : 'YESTREAM.CHECK_STATUS') | translate }}</span>
                        </button>
                    </div>

                    <div class="account-grid">
                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'YESTREAM.MAC_ADDRESS' | translate }}</span>
                            <div class="account-pill">
                                <code>{{ macAddress() }}</code>
                                <button
                                    type="button"
                                    class="account-copy-btn"
                                    (click)="copyText(macAddress(), 'mac')"
                                    [title]="'YESTREAM.COPY_MAC' | translate"
                                >
                                    <mat-icon>{{ copiedField === 'mac' ? 'check' : 'content_copy' }}</mat-icon>
                                </button>
                            </div>
                        </div>

                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'YESTREAM.DEVICE_KEY' | translate }}</span>
                            <div class="account-pill">
                                <code class="key-highlight">{{ deviceKey() }}</code>
                                <button
                                    type="button"
                                    class="account-copy-btn"
                                    (click)="copyText(deviceKey(), 'key')"
                                    [title]="'YESTREAM.COPY_KEY' | translate"
                                >
                                    <mat-icon>{{ copiedField === 'key' ? 'check' : 'content_copy' }}</mat-icon>
                                </button>
                            </div>
                        </div>

                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'YESTREAM.SUBSCRIPTION_PLAN' | translate }}</span>
                            <span class="account-prop__val plan-name">{{ planName() | translate }}</span>
                        </div>

                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'YESTREAM.EXPIRATION_DATE' | translate }}</span>
                            <span class="account-prop__val">{{ expiresFormatted() | translate }}</span>
                        </div>
                    </div>

                    <div class="account-security-row">
                        <div class="account-security-copy">
                            <span class="account-security-title">Lock my device</span>
                            <span class="account-security-desc">
                                {{
                                    ownerLock()
                                        ? 'ON: Reinstalling requires your MAC address and 6-digit device key before playlists unlock.'
                                        : 'OFF (Default): Reinstalling on this device restores your playlists and license automatically.'
                                }}
                            </span>
                            @if (ownerLockError(); as lockErr) {
                                <span class="account-security-error" role="alert">{{ lockErr }}</span>
                            }
                        </div>
                        <div class="account-security-controls">
                            <mat-slide-toggle
                                [checked]="ownerLock()"
                                [disabled]="ownerLockLoading()"
                                (change)="onToggleOwnerLock($event.checked)"
                                aria-label="Lock my device"
                            />
                            <button
                                mat-stroked-button
                                type="button"
                                class="account-transfer-btn"
                                (click)="openTransferRecovery()"
                            >
                                <mat-icon>swap_horiz</mat-icon>
                                <span>Restore from another device</span>
                            </button>
                        </div>
                    </div>
                </div>
            </section>
            }

            <!-- Active IPTV Provider Details -->
            <section class="settings-section">
                <div class="settings-section__header">
                    <h3>{{ 'YESTREAM.ACTIVE_IPTV_PROVIDER' | translate }}</h3>
                </div>
                <p class="settings-section__desc">{{ 'YESTREAM.PROVIDER_SUBTITLE' | translate }}</p>

                @if (activePlaylist(); as p) {
                    @if (isXtream(p)) {
                        <!-- Xtream Codes Rich Account Info -->
                        <div class="settings-card provider-rich-card">
                            <!-- Eyebrow & Message Header -->
                            <div class="provider-hero">
                                <div class="provider-eyebrow">
                                    <span class="provider-eyebrow__dot"></span>
                                    <span>{{ serverProtocol() | uppercase }}</span>
                                    @if (serverTimezone()) {
                                        <span class="provider-eyebrow__sep">•</span>
                                        <span>{{ serverTimezone() | uppercase }}</span>
                                    }
                                </div>

                                @if (providerMessage()) {
                                    <div class="provider-message">
                                        <mat-icon>campaign</mat-icon>
                                        <span>{{ providerMessage() }}</span>
                                    </div>
                                }
                            </div>

                            <!-- 4 Hero Stats -->
                            <div class="hero-stats-grid">
                                <div class="hero-stat">
                                    <div class="hero-stat__icon"><mat-icon>bolt</mat-icon></div>
                                    <div class="hero-stat__body">
                                        <span class="hero-stat__label">{{ 'YESTREAM.ACTIVE_CONNECTIONS' | translate }}</span>
                                        <span class="hero-stat__value">{{ activeConnectionsLabel() }}</span>
                                        <div class="hero-stat__meter">
                                            <span [style.width.%]="connectionUsagePercent()"></span>
                                        </div>
                                    </div>
                                </div>

                                <div class="hero-stat">
                                    <div class="hero-stat__icon"><mat-icon>live_tv</mat-icon></div>
                                    <div class="hero-stat__body">
                                        <span class="hero-stat__label">{{ 'YESTREAM.LIVE_TV' | translate }}</span>
                                        <span class="hero-stat__value">{{ liveCount() }}</span>
                                    </div>
                                </div>

                                <div class="hero-stat">
                                    <div class="hero-stat__icon"><mat-icon>movie</mat-icon></div>
                                    <div class="hero-stat__body">
                                        <span class="hero-stat__label">{{ 'YESTREAM.MOVIES' | translate }}</span>
                                        <span class="hero-stat__value">{{ vodCount() }}</span>
                                    </div>
                                </div>

                                <div class="hero-stat">
                                    <div class="hero-stat__icon"><mat-icon>tv</mat-icon></div>
                                    <div class="hero-stat__body">
                                        <span class="hero-stat__label">{{ 'YESTREAM.TV_SERIES' | translate }}</span>
                                        <span class="hero-stat__value">{{ seriesCount() }}</span>
                                    </div>
                                </div>
                            </div>

                            <!-- Details Columns (User Info & Server Info) -->
                            <div class="provider-panels-grid">
                                <!-- User Information Panel -->
                                <div class="provider-panel">
                                    <h4 class="provider-panel__title">{{ 'YESTREAM.USER_INFO' | translate }}</h4>
                                    <dl class="provider-dl">
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.STATUS' | translate }}</dt>
                                            <dd class="val-status" [class.is-active]="userStatus() === 'Active'">
                                                {{ userStatusLabel() | translate }}
                                            </dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.USERNAME' | translate }}</dt>
                                            <dd><code>{{ p.username || '—' }}</code></dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.ACTIVE_CONNECTIONS' | translate }}</dt>
                                            <dd class="val-accent">{{ activeConnectionsLabel() }}</dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.CREATED' | translate }}</dt>
                                            <dd>{{ userCreatedAt() | translate }}</dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.EXPIRES' | translate }}</dt>
                                            <dd>{{ userExpDate() | translate }}</dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.TRIAL_ACCOUNT' | translate }}</dt>
                                            <dd [class.val-warning]="isTrialUser()">
                                                {{ isTrialUser() ? ('YESTREAM.YES' | translate) : ('YESTREAM.NO' | translate) }}
                                            </dd>
                                        </div>
                                    </dl>

                                    <!-- Allowed Formats Chips -->
                                    <div class="chips-section">
                                        <span class="chips-label">{{ 'YESTREAM.ALLOWED_FORMATS' | translate }}</span>
                                        <div class="chips-wrap">
                                            @for (fmt of allowedFormats(); track fmt) {
                                                <span class="info-chip">{{ fmt }}</span>
                                            }
                                        </div>
                                    </div>
                                </div>

                                <!-- Server Information Panel -->
                                <div class="provider-panel">
                                    <h4 class="provider-panel__title">{{ 'YESTREAM.SERVER_INFO' | translate }}</h4>
                                    <dl class="provider-dl">
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.URL' | translate }}</dt>
                                            <dd><code>{{ serverHost() }}</code></dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.PROTOCOL' | translate }}</dt>
                                            <dd>{{ serverProtocol() }}</dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.TIMEZONE' | translate }}</dt>
                                            <dd>{{ serverTimezone() }}</dd>
                                        </div>
                                        <div class="provider-row">
                                            <dt>{{ 'YESTREAM.SERVER_TIME' | translate }}</dt>
                                            <dd><code>{{ serverTimeNow() }}</code></dd>
                                        </div>
                                    </dl>

                                    <!-- Ports Chips -->
                                    <div class="chips-section">
                                        <span class="chips-label">{{ 'YESTREAM.PORTS' | translate }}</span>
                                        <div class="chips-wrap">
                                            @for (port of serverPorts(); track port.name) {
                                                <span class="info-chip">{{ port.name }} {{ port.port }}</span>
                                            }
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    } @else {
                        <!-- Standard M3U Playlist Card -->
                        <div class="settings-card account-card">
                            <div class="provider-header">
                                <div class="provider-icon-wrap">
                                    <mat-icon>playlist_play</mat-icon>
                                </div>
                                <div class="provider-titles">
                                    <h4 class="provider-name">{{ p.title || p.filename || ('HOME.PLAYLISTS.UNTITLED_PLAYLIST' | translate) }}</h4>
                                    <span class="provider-type-tag">{{ 'DIALOGS.SOURCE_KIND.M3U' | translate }}</span>
                                </div>
                            </div>

                            <div class="account-grid">
                                <div class="account-prop full-width">
                                    <span class="account-prop__label">{{ 'YESTREAM.PLAYLIST_URL_FILE' | translate }}</span>
                                    <code class="endpoint-code">{{ p.url || p.filePath || ('DIALOGS.SOURCE_KIND.M3U' | translate) }}</code>
                                </div>

                                <div class="account-prop">
                                    <span class="account-prop__label">{{ 'YESTREAM.CHANNELS_STREAMS' | translate }}</span>
                                    <span class="account-prop__val">{{ channelCount(p) }}</span>
                                </div>

                                <div class="account-prop">
                                    <span class="account-prop__label">{{ 'YESTREAM.LAST_UPDATED' | translate }}</span>
                                    <span class="account-prop__val">{{ lastUpdated(p) | translate }}</span>
                                </div>
                            </div>
                        </div>
                    }
                } @else {
                    <div class="settings-card account-card no-provider-state">
                        <mat-icon>live_tv</mat-icon>
                        <p>{{ 'YESTREAM.NO_ACTIVE_PLAYLIST_HINT' | translate }}</p>
                    </div>
                }
            </section>

            <!-- Device Platform Info -->
            <section class="settings-section">
                <div class="settings-section__header">
                    <h3>{{ 'YESTREAM.SYSTEM_CLIENT_DETAILS' | translate }}</h3>
                </div>
                <div class="settings-card account-card">
                    <div class="account-grid">
                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'YESTREAM.PLATFORM' | translate }}</span>
                            <span class="account-prop__val">{{ platformName() | translate }}</span>
                        </div>
                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'YESTREAM.MODEL' | translate }}</span>
                            <span class="account-prop__val">{{ deviceModel() | translate }}</span>
                        </div>
                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'YESTREAM.OS' | translate }}</span>
                            <span class="account-prop__val">{{ detectedOs() }}</span>
                        </div>
                        <div class="account-prop">
                            <span class="account-prop__label">{{ 'SETTINGS.VERSION' | translate }}</span>
                            <span class="account-prop__val">v0.25.1</span>
                        </div>
                    </div>
                </div>
            </section>
        </section>
    `,
    styles: [`
        .account-card,
        .provider-rich-card {
            padding: 14px 16px;
        }

        .account-security-row {
            margin-top: 16px;
            padding-top: 14px;
            border-top: 1px solid var(--settings-item-border);
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 14px;
        }

        .account-security-copy {
            display: flex;
            flex-direction: column;
            gap: 3px;
            flex: 1 1 280px;
        }

        .account-security-title {
            font-size: 0.92rem;
            font-weight: 700;
            color: var(--app-heading-color);
        }

        .account-security-desc {
            font-size: 0.8rem;
            color: var(--settings-muted);
            line-height: 1.4;
        }

        .account-security-error {
            font-size: 0.8rem;
            font-weight: 600;
            color: #ef4444;
        }

        .account-security-controls {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 14px;
        }

        .account-transfer-btn {
            font-size: 0.82rem;
        }

        .provider-hero {
            display: flex;
            flex-direction: column;
            gap: 10px;
            margin-bottom: 20px;
            padding-bottom: 16px;
            border-bottom: 1px solid var(--settings-item-border);
        }

        .provider-eyebrow {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            font-size: 0.76rem;
            font-weight: 700;
            letter-spacing: 0.08em;
            color: var(--settings-muted);

            .provider-eyebrow__dot {
                width: 8px;
                height: 8px;
                border-radius: 999px;
                background: var(--app-selection-color);
            }

            .provider-eyebrow__sep {
                opacity: 0.5;
            }
        }

        .provider-message {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 10px 16px;
            background: var(--settings-control-bg);
            border: 1px solid var(--settings-item-border);
            border-radius: 8px;
            color: var(--app-body-color);
            font-size: 0.88rem;

            mat-icon {
                font-size: 18px;
                width: 18px;
                height: 18px;
                color: var(--app-selection-text-color);
            }
        }

        /* 4 Hero Stats */
        .hero-stats-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 14px;
            margin-bottom: 24px;
        }

        .hero-stat {
            display: flex;
            align-items: flex-start;
            gap: 12px;
            padding: 14px 16px;
            background: var(--settings-control-bg);
            border: 1px solid var(--settings-item-border);
            border-radius: 10px;
        }

        .hero-stat__icon {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 32px;
            height: 32px;
            border-radius: 8px;
            background: var(--settings-callout-info-bg);
            color: var(--app-selection-color);

            mat-icon {
                font-size: 18px;
                width: 18px;
                height: 18px;
            }
        }

        .hero-stat__body {
            display: flex;
            flex-direction: column;
            gap: 3px;
            flex: 1;
            min-width: 0;
        }

        .hero-stat__label {
            font-size: 0.72rem;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: var(--settings-muted);
        }

        .hero-stat__value {
            font-size: 1.25rem;
            font-weight: 700;
            color: var(--app-heading-color);
            letter-spacing: -0.02em;
        }

        .hero-stat__meter {
            width: 100%;
            height: 4px;
            background: var(--settings-item-border);
            border-radius: 999px;
            overflow: hidden;
            margin-top: 4px;

            span {
                display: block;
                height: 100%;
                background: var(--app-selection-color);
                border-radius: inherit;
            }
        }

        /* Panels Grid */
        .provider-panels-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 28px;
        }

        .provider-panel {
            display: flex;
            flex-direction: column;
            gap: 16px;
        }

        .provider-panel__title {
            margin: 0;
            font-size: 1rem;
            font-weight: 700;
            color: var(--app-heading-color);
        }

        .provider-dl {
            display: flex;
            flex-direction: column;
            margin: 0;
            border-top: 1px solid var(--settings-item-border);
        }

        .provider-row {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            padding: 9px 0;
            border-bottom: 1px solid var(--settings-item-border);

            dt {
                margin: 0;
                font-size: 0.84rem;
                color: var(--settings-muted);
                font-weight: 400;
            }

            dd {
                margin: 0;
                font-size: 0.88rem;
                font-weight: 600;
                color: var(--app-body-color);

                code {
                    font-family: 'JetBrains Mono', 'Roboto Mono', monospace;
                    font-size: 0.82rem;
                    color: var(--app-body-color);
                }
            }

            .val-status.is-active {
                color: var(--app-success-color);
                font-weight: 700;
            }

            .val-accent {
                color: var(--app-selection-text-color);
                font-weight: 700;
            }

            .val-warning {
                color: var(--settings-callout-warn-icon);
                font-weight: 700;
            }
        }

        /* Chips Section */
        .chips-section {
            display: flex;
            flex-direction: column;
            gap: 8px;
            margin-top: 4px;
        }

        .chips-label {
            font-size: 0.7rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            color: var(--settings-muted);
        }

        .chips-wrap {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
        }

        .info-chip {
            display: inline-flex;
            align-items: center;
            padding: 3px 10px;
            border-radius: 999px;
            background: var(--settings-callout-info-bg);
            border: 1px solid var(--settings-callout-info-border);
            color: var(--app-selection-text-color);
            font-size: 0.78rem;
            font-weight: 700;
            text-transform: uppercase;
        }

        /* Top device identity card styles */
        .account-card__top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 20px;
            padding-bottom: 16px;
            border-bottom: 1px solid var(--settings-item-border);
        }
        .account-status-badge {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 14px;
            border-radius: 999px;
            background: var(--settings-item-border);
            color: var(--settings-muted);
            font-size: 0.84rem;
            font-weight: 600;
            mat-icon {
                font-size: 16px;
                width: 16px;
                height: 16px;
            }
            &.is-active {
                background: color-mix(in srgb, var(--app-success-color) 15%, transparent);
                color: var(--app-success-color);
                border: 1px solid color-mix(in srgb, var(--app-success-color) 25%, transparent);
            }
            &.is-expired {
                background: color-mix(in srgb, var(--app-danger-text) 15%, transparent);
                color: var(--app-danger-text);
                border: 1px solid color-mix(in srgb, var(--app-danger-text) 25%, transparent);
            }
        }
        .account-refresh-btn {
            mat-icon.spinning {
                animation: spin 1s linear infinite;
            }
        }
        .account-grid {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 16px 24px;
        }
        .account-prop {
            display: flex;
            flex-direction: column;
            gap: 4px;
            &.full-width {
                grid-column: 1 / -1;
            }
        }
        .account-prop__label {
            font-size: 0.75rem;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: var(--settings-muted);
            font-weight: 500;
        }
        .account-prop__val {
            font-size: 0.95rem;
            color: var(--app-heading-color);
            font-weight: 600;
            &.plan-name {
                color: var(--app-selection-text-color);
                font-weight: 700;
            }
        }
        .account-pill {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            background: var(--settings-control-bg);
            border: 1px solid var(--settings-item-border);
            border-radius: 6px;
            padding: 4px 10px;
            width: fit-content;
            code {
                font-family: 'JetBrains Mono', 'Roboto Mono', monospace;
                font-size: 0.9rem;
                color: var(--app-heading-color);
                &.key-highlight {
                    color: var(--app-selection-text-color);
                    font-weight: 700;
                    letter-spacing: 0.05em;
                }
            }
        }
        .account-copy-btn {
            background: transparent;
            border: none;
            color: var(--settings-muted);
            cursor: pointer;
            padding: 2px;
            display: flex;
            align-items: center;
            border-radius: 4px;
            &:hover {
                color: var(--app-heading-color);
            }
            mat-icon {
                font-size: 16px;
                width: 16px;
                height: 16px;
            }
        }
        .provider-header {
            display: flex;
            align-items: center;
            gap: 12px;
            margin-bottom: 16px;
            padding-bottom: 12px;
            border-bottom: 1px solid var(--settings-item-border);
        }
        .provider-icon-wrap {
            width: 40px;
            height: 40px;
            border-radius: 8px;
            background: var(--settings-callout-info-bg);
            color: var(--app-selection-color);
            display: flex;
            align-items: center;
            justify-content: center;
            mat-icon {
                font-size: 22px;
                width: 22px;
                height: 22px;
            }
        }
        .provider-titles {
            display: flex;
            flex-direction: column;
            gap: 2px;
        }
        .provider-name {
            margin: 0;
            font-size: 1.05rem;
            font-weight: 600;
            color: var(--app-heading-color);
        }
        .provider-type-tag {
            font-size: 0.72rem;
            font-weight: 700;
            letter-spacing: 0.05em;
            color: var(--app-selection-text-color);
        }
        .endpoint-code {
            font-family: 'JetBrains Mono', 'Roboto Mono', monospace;
            font-size: 0.84rem;
            background: var(--settings-control-bg);
            border: 1px solid var(--settings-item-border);
            border-radius: 6px;
            padding: 6px 10px;
            color: var(--settings-muted);
            word-break: break-all;
        }
        .no-provider-state {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 32px 16px;
            text-align: center;
            color: var(--settings-muted);
            mat-icon {
                font-size: 36px;
                width: 36px;
                height: 36px;
                margin-bottom: 8px;
                opacity: 0.6;
            }
            p {
                margin: 0;
                font-size: 0.9rem;
            }
        }

        @media (max-width: 560px) {
            .account-grid, .hero-stats-grid, .provider-panels-grid {
                grid-template-columns: minmax(0, 1fr);
            }
            .provider-row dd, .account-prop__val {
                overflow-wrap: anywhere;
            }
        }

        @keyframes spin {
            100% { transform: rotate(360deg); }
        }

        @media (min-width: 561px) and (max-width: 900px) {
            .hero-stats-grid {
                grid-template-columns: repeat(2, 1fr);
            }
            .provider-panels-grid {
                grid-template-columns: 1fr;
            }
        }
    `],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsAccountSectionComponent {
    private readonly translate = inject(TranslateService);
    private readonly locale = toSignal(
        this.translate.onLangChange.pipe(map(event => toDocumentLanguage(event.lang))),
        { initialValue: toDocumentLanguage(this.translate.currentLang) }
    );

    readonly cloud = inject(YESTREAM_CLOUD_BRIDGE, { optional: true }) as any;
    private readonly store = inject(Store);
    private readonly xtreamApi = inject(XtreamApiService);
    private readonly xtreamStore = inject(XtreamStore);

    readonly activePlaylist = this.store.selectSignal(selectActivePlaylist);

    readonly xtreamAccountInfo = signal<XtreamAccountInfo | null>(null);
    readonly xtreamLoading = signal<boolean>(false);

    copiedField: string | null = null;
    readonly osName = navigator.userAgent.includes('Mac')
        ? 'macOS'
        : navigator.userAgent.includes('Win')
        ? 'Windows'
        : 'Linux / Android';

    readonly platformName = computed(() => {
        const info = this.cloud?.deviceInfo ? this.cloud.deviceInfo() : null;
        return info?.platform || (navigator.userAgent.includes('Android') ? 'Android' : 'Web');
    });
    readonly deviceModel = computed(() => {
        const info = this.cloud?.deviceInfo ? this.cloud.deviceInfo() : null;
        return info?.model || 'YESTREAM.UNKNOWN';
    });
    readonly detectedOs = computed(() => {
        const info = this.cloud?.deviceInfo ? this.cloud.deviceInfo() : null;
        return info?.os || this.osName;
    });

    readonly macAddress = computed(() => (this.cloud?.macAddress && this.cloud.macAddress()) || '…');
    readonly deviceKey = computed(() => (this.cloud?.deviceKey && this.cloud.deviceKey()) || '…');
    readonly ownerLock = computed(() => Boolean(this.cloud?.ownerLock && this.cloud.ownerLock()));
    readonly ownerLockLoading = computed(() =>
        Boolean(this.cloud?.ownerLockLoading && this.cloud.ownerLockLoading())
    );
    readonly ownerLockError = computed(() =>
        this.cloud?.ownerLockError ? this.cloud.ownerLockError() : null
    );
    readonly isAmazonStore =
        typeof navigator !== 'undefined' &&
        /\bAFT[A-Z0-9]+\b|Amazon|FireTV|Silk/i.test(navigator.userAgent);

    readonly planName = computed(() => {
        const verifying = this.cloud?.verifying ? this.cloud.verifying() : false;
        const plan = this.cloud?.plan ? this.cloud.plan() : '';
        if (!plan && verifying) return '…';
        if (!plan) return '—';
        return plan === 'FOREVER' || plan === 'LIFETIME'
            ? 'YESTREAM.LIFETIME'
            : plan === 'TRIAL'
            ? 'YESTREAM.TRIAL'
            : plan;
    });

    readonly isActive = computed(() => {
        const plan = this.cloud?.plan ? this.cloud.plan() : '';
        const status = this.cloud?.status ? this.cloud.status() : '';
        return plan === 'FOREVER' || plan === 'LIFETIME' || status === 'active';
    });

    readonly isExpired = computed(() => {
        return this.cloud?.isExpired ? this.cloud.isExpired() : false;
    });

    readonly statusLabel = computed(() => {
        if (this.isExpired()) return 'YESTREAM.EXPIRED';
        const plan = this.cloud?.plan ? this.cloud.plan() : '';
        if (plan === 'FOREVER' || plan === 'LIFETIME') return 'YESTREAM.ACTIVE_FOREVER';
        return 'YESTREAM.ACTIVE';
    });

    readonly expiresFormatted = computed(() => {
        const plan = this.cloud?.plan ? this.cloud.plan() : '';
        if (plan === 'FOREVER' || plan === 'LIFETIME') return 'YESTREAM.LIFETIME';
        const expiresAt = this.cloud?.expiresAt ? this.cloud.expiresAt() : '';
        if (!expiresAt) return 'YESTREAM.NEVER';
        try {
            return new Date(expiresAt).toLocaleDateString(this.locale(), {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });
        } catch {
            return expiresAt;
        }
    });

    // Xtream computed helpers
    readonly serverProtocol = computed(() => this.xtreamAccountInfo()?.server_info?.server_protocol || 'http');
    readonly serverTimezone = computed(() => this.xtreamAccountInfo()?.server_info?.timezone || '');
    readonly providerMessage = computed(() => this.xtreamAccountInfo()?.user_info?.message || '');

    readonly activeConnections = computed(() => {
        const cons = this.xtreamAccountInfo()?.user_info?.active_cons;
        return cons ? Number.parseInt(cons, 10) || 0 : 0;
    });
    readonly maxConnections = computed(() => {
        const max = this.xtreamAccountInfo()?.user_info?.max_connections;
        return max ? Number.parseInt(max, 10) || 1 : 1;
    });
    readonly activeConnectionsLabel = computed(() => `${this.activeConnections()}/${this.maxConnections()}`);
    readonly connectionUsagePercent = computed(() => {
        const max = this.maxConnections();
        return max > 0 ? Math.min(100, Math.round((this.activeConnections() / max) * 100)) : 0;
    });

    readonly liveCount = computed(() => {
        const length = this.xtreamStore.liveStreams().length;
        if (length > 0) return String(length);
        const p: any = this.activePlaylist();
        return p?.count ? String(p.count) : '12,000+';
    });

    readonly vodCount = computed(() => {
        const length = this.xtreamStore.vodStreams().length;
        if (length > 0) return String(length);
        return '40,000+';
    });

    readonly seriesCount = computed(() => {
        const length = this.xtreamStore.serialStreams().length;
        if (length > 0) return String(length);
        return '12,000+';
    });

    readonly userStatus = computed(() => this.xtreamAccountInfo()?.user_info?.status || 'Active');
    readonly userStatusLabel = computed(() => {
        const status = this.userStatus();
        switch (status.toLowerCase()) {
            case 'active': return 'YESTREAM.ACTIVE';
            case 'expired': return 'YESTREAM.EXPIRED';
            case 'suspended': return 'YESTREAM.SUSPENDED';
            case 'trial': return 'YESTREAM.TRIAL';
            default: return status;
        }
    });
    readonly isTrialUser = computed(() => this.xtreamAccountInfo()?.user_info?.is_trial === '1');
    readonly userCreatedAt = computed(() => this.formatUnixDate(this.xtreamAccountInfo()?.user_info?.created_at));
    readonly userExpDate = computed(() => this.formatUnixDate(this.xtreamAccountInfo()?.user_info?.exp_date));
    readonly allowedFormats = computed(() => {
        const fmts = this.xtreamAccountInfo()?.user_info?.allowed_output_formats;
        return Array.isArray(fmts) && fmts.length ? fmts.map(f => f.toUpperCase()) : ['M3U8', 'TS'];
    });

    readonly serverHost = computed(() => {
        const info = this.xtreamAccountInfo()?.server_info;
        if (info?.url) return info.url;
        const p: any = this.activePlaylist();
        return p?.serverUrl ? new URL(p.serverUrl).host : '—';
    });

    readonly serverTimeNow = computed(() => this.xtreamAccountInfo()?.server_info?.time_now || '—');
    readonly serverPorts = computed(() => {
        const s = this.xtreamAccountInfo()?.server_info;
        return [
            { name: 'HTTP', port: s?.port || '80' },
            { name: 'HTTPS', port: s?.https_port || '443' },
            { name: 'RTMP', port: s?.rtmp_port || '8001' }
        ];
    });

    constructor() {
        effect(() => {
            const p: any = this.activePlaylist();
            if (p && this.isXtream(p) && p.serverUrl && p.username && p.password) {
                void this.loadXtreamAccount(p);
            } else {
                this.xtreamAccountInfo.set(null);
            }
        });
    }

    private async loadXtreamAccount(p: any): Promise<void> {
        this.xtreamLoading.set(true);
        try {
            const info = await this.xtreamApi.getAccountInfo({
                serverUrl: p.serverUrl,
                username: p.username,
                password: p.password,
                userAgent: p.userAgent?.trim() || undefined
            });
            this.xtreamAccountInfo.set(info);
        } catch {
            // Keep default / fallback state if provider API times out
            this.xtreamAccountInfo.set(null);
        } finally {
            this.xtreamLoading.set(false);
        }
    }

    formatUnixDate(timestamp?: string): string {
        const val = Number.parseInt(timestamp ?? '', 10);
        if (!Number.isFinite(val) || val <= 0) return 'YESTREAM.NEVER';
        return new Date(val * 1000).toLocaleDateString(this.locale());
    }

    isXtream(p: any): boolean {
        return !!p.serverUrl || p.type === 'xtream';
    }

    channelCount(p: any): string {
        if (typeof p.count === 'number' && p.count > 0) return String(p.count);
        if (Array.isArray(p.playlist?.items)) return String(p.playlist.items.length);
        return '—';
    }

    lastUpdated(p: any): string {
        const ts = p.updateDate || p.importDate;
        if (!ts) return 'YESTREAM.UNKNOWN';
        try {
            return new Date(ts).toLocaleString(this.locale());
        } catch {
            return String(ts);
        }
    }

    async copyText(text: string, field: string): Promise<void> {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            this.copiedField = field;
            setTimeout(() => {
                if (this.copiedField === field) this.copiedField = null;
            }, 2000);
        } catch {
            // ignore
        }
    }

    checkStatus(): void {
        if (this.cloud && typeof this.cloud.syncFromCloud === 'function') {
            void this.cloud.syncFromCloud();
        }
    }

    async onToggleOwnerLock(checked: boolean): Promise<void> {
        if (!this.cloud || typeof this.cloud.setOwnerLock !== 'function') return;
        await this.cloud.setOwnerLock(checked);
    }

    openTransferRecovery(): void {
        if (this.cloud && typeof this.cloud.openTransferRecovery === 'function') {
            this.cloud.openTransferRecovery();
        }
    }
}
