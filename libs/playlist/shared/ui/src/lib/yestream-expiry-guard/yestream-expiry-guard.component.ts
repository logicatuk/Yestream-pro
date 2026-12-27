import { Component, inject, computed, signal, effect, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { QRCodeComponent } from 'angularx-qrcode';
import { TranslateModule } from '@ngx-translate/core';
import { YESTREAM_CLOUD_BRIDGE, isAmazonFireTvBuild } from '@iptvnator/services';
import {
    deviceActivationQrUrl,
    publicActivationPortal,
    formatMacAddressInput,
    isValidKey6,
    isValidMacAddress,
    sanitizeKey6Input,
} from '@iptvnator/shared/interfaces';

@Component({
    selector: 'app-yestream-expiry-guard',
    standalone: true,
    imports: [CommonModule, FormsModule, MatButtonModule, MatIconModule, QRCodeComponent, TranslateModule],
    template: `
        @if (!isAmazonStore) {
        @if (autoRestoreNotice(); as restoreMsg) {
            <div class="restore-toast" role="status" aria-live="polite">
                <div class="restore-toast__left">
                    <mat-icon class="restore-toast__icon">check_circle</mat-icon>
                    <span>{{ restoreMsg }}</span>
                </div>
                <button
                    type="button"
                    class="restore-toast__dismiss"
                    (click)="dismissAutoRestoreNotice()"
                    aria-label="Dismiss"
                >
                    <mat-icon>close</mat-icon>
                </button>
            </div>
        }

        @if (conflictBanner(); as banner) {
            <div class="expiry-mini-banner" role="status">
                <div class="banner-left">
                    <span class="banner-warn">Device Notice:</span>
                    <span class="banner-hint">{{ banner.message }}</span>
                </div>
                <div class="banner-actions">
                    @if (banner.recoveryPortalUrl || banner.activateUrl) {
                        <a
                            class="banner-reopen-btn"
                            [href]="banner.recoveryPortalUrl || banner.activateUrl"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            Transfer License
                        </a>
                    }
                    <button type="button" class="banner-dismiss-btn" (click)="dismissConflictBanner()">
                        Dismiss
                    </button>
                </div>
            </div>
        }

        @if (showRecoveryDialog()) {
            <div class="tv-expiry-lockscreen" role="dialog" aria-modal="true" aria-label="Device Recovery Required">
                <div class="expiry-luxury-container">
                    <div class="expiry-brand-header">
                        <img [src]="logoSrc()" (error)="onLogoError()" alt="Yestream" class="expiry-brand-logo" width="52" height="52" />
                        <div class="expiry-brand-text">
                            <span class="brand-title">YESTREAM</span>
                            <span class="brand-subtitle">{{ 'YESTREAM.PRO_PLAYER' | translate }}</span>
                        </div>
                    </div>

                    <div class="expiry-alert-header">
                        <div class="expiry-alert-title">
                            <mat-icon class="gate-icon">{{ isManualTransferActive() ? 'swap_horiz' : 'lock_open' }}</mat-icon>
                            <h2>
                                {{ isManualTransferActive() ? 'Restore from Another Device' : 'Device Recognized — Unlock Required' }}
                            </h2>
                        </div>
                        <p class="expiry-alert-subtitle">
                            {{
                                isManualTransferActive()
                                    ? 'Enter the original MAC address and 6-digit device key to transfer playlists and subscription onto this device.'
                                    : (recoveryMessage() || 'This device is owner-locked. Enter your 6-digit device key or use the web portal to unlock private playlists.')
                            }}
                        </p>
                    </div>

                    <div class="expiry-card-split">
                        <div class="expiry-qr-col">
                            <div class="qr-white-card">
                                <qrcode
                                    [qrdata]="recoveryQrUrl()"
                                    [width]="176"
                                    [errorCorrectionLevel]="'M'"
                                    [margin]="1"
                                    [colorLight]="'#ffffff'"
                                    [colorDark]="'#04060b'"
                                ></qrcode>
                            </div>
                            <span class="qr-scan-hint">Scan to open Web Migrate / Portal</span>
                        </div>

                        <div class="expiry-divider"></div>

                        <div class="expiry-details-col">
                            @if (!isManualTransferActive()) {
                                <div class="cred-field-group">
                                    <span class="field-label">ORIGINAL DEVICE STATUS</span>
                                    <div class="status-summary-row">
                                        <span class="status-badge" [class.status-expired]="status() === 'expired'">
                                            {{ (status() || 'recognized') | uppercase }}
                                        </span>
                                        @if (plan()) {
                                            <span class="plan-chip">{{ plan() }}</span>
                                        }
                                        @if (remainingDays() !== null && plan() !== 'FOREVER' && plan() !== 'LIFETIME') {
                                            <span class="days-chip">{{ remainingDays() }} days left</span>
                                        } @else if (expiresAt()) {
                                            <span class="days-chip">Expires {{ expiresAt() | date:'mediumDate' }}</span>
                                        }
                                    </div>
                                </div>
                            }

                            <div class="cred-field-group">
                                <div class="field-label-row">
                                    <label class="field-label" for="recovery-mac-input">MAC ADDRESS</label>
                                    @if (isMacReadOnly()) {
                                        <button
                                            type="button"
                                            class="inline-link-btn"
                                            (click)="switchToManualTransfer()"
                                        >
                                            Restore from another device
                                        </button>
                                    } @else if (bootView() === 'recovery') {
                                        <button
                                            type="button"
                                            class="inline-link-btn"
                                            (click)="resetToRecognizedMac()"
                                        >
                                            Use recognized MAC
                                        </button>
                                    }
                                </div>
                                <input
                                    id="recovery-mac-input"
                                    type="text"
                                    class="recovery-input"
                                    [class.is-readonly]="isMacReadOnly()"
                                    [readonly]="isMacReadOnly()"
                                    [attr.aria-readonly]="isMacReadOnly()"
                                    [value]="recoveryMacInput"
                                    (input)="onMacInput($event)"
                                    maxlength="17"
                                    placeholder="AA:BB:CC:DD:EE:FF"
                                    autocomplete="off"
                                    spellcheck="false"
                                />
                            </div>

                            <div class="cred-field-group">
                                <label class="field-label" for="recovery-key-input">6-DIGIT DEVICE KEY</label>
                                <input
                                    id="recovery-key-input"
                                    type="text"
                                    inputmode="numeric"
                                    pattern="[0-9]*"
                                    maxlength="6"
                                    class="recovery-input key-input"
                                    [value]="recoveryKeyInput"
                                    (input)="onKeyInput($event)"
                                    placeholder="123456"
                                    autocomplete="off"
                                    (keyup.enter)="submitRecovery()"
                                />
                            </div>

                            <div class="recovery-links-row">
                                @if (recoveryPortalUrl()) {
                                    <a [href]="recoveryPortalUrl()" target="_blank" rel="noopener noreferrer" class="portal-url-text">
                                        <span>Manage / Migrate on Web</span>
                                        <mat-icon class="external-icon">open_in_new</mat-icon>
                                    </a>
                                }
                                @if (activateUrl() && (status() === 'expired' || isExpired())) {
                                    <a [href]="activateUrl()" target="_blank" rel="noopener noreferrer" class="portal-url-text">
                                        <span>Activate / Renew Plan</span>
                                        <mat-icon class="external-icon">open_in_new</mat-icon>
                                    </a>
                                }
                            </div>
                        </div>
                    </div>

                    @if (displayedRecoveryError(); as recErr) {
                        <p class="expiry-error-msg" role="alert">{{ recErr }}</p>
                    }

                    <div class="expiry-action-row">
                        <button
                            mat-flat-button
                            type="button"
                            class="expiry-btn primary-refresh"
                            [disabled]="recoveryLoading() || recoveryCooldown()"
                            (click)="submitRecovery()"
                        >
                            <mat-icon [class.spinning]="recoveryLoading()">{{ recoveryLoading() ? 'sync' : 'verified_user' }}</mat-icon>
                            <span>{{ recoveryLoading() ? 'Unlocking Device…' : 'Unlock & Restore Playlists' }}</span>
                        </button>
                        @if (canCancelTransfer()) {
                            <button
                                mat-stroked-button
                                type="button"
                                class="expiry-btn secondary-cancel"
                                [disabled]="recoveryLoading()"
                                (click)="cancelTransfer()"
                            >
                                <span>Cancel</span>
                            </button>
                        }
                    </div>
                </div>
            </div>
        } @else if (bootView() === 'retry') {
            <div class="tv-expiry-lockscreen" role="alertdialog" aria-modal="true" aria-label="Device Verification Interrupted">
                <div class="expiry-luxury-container">
                    <div class="expiry-brand-header">
                        <img [src]="logoSrc()" (error)="onLogoError()" alt="Yestream" class="expiry-brand-logo" width="52" height="52" />
                        <div class="expiry-brand-text">
                            <span class="brand-title">YESTREAM</span>
                            <span class="brand-subtitle">{{ 'YESTREAM.PRO_PLAYER' | translate }}</span>
                        </div>
                    </div>
                    <div class="expiry-alert-header">
                        <div class="expiry-alert-title">
                            <mat-icon class="gate-icon warn">warning_amber</mat-icon>
                            <h2>Device Verification Interrupted</h2>
                        </div>
                        <p class="expiry-alert-subtitle">
                            Could not read your device hardware identifier safely. To protect your existing license and playlists, startup paused before contacting the server.
                        </p>
                    </div>
                    <div class="expiry-action-row">
                        <button
                            mat-flat-button
                            type="button"
                            class="expiry-btn primary-refresh"
                            [disabled]="verifying()"
                            (click)="retryVerification()"
                        >
                            <mat-icon [class.spinning]="verifying()">refresh</mat-icon>
                            <span>{{ verifying() ? 'Verifying…' : 'Retry Device Verification' }}</span>
                        </button>
                        <button
                            mat-stroked-button
                            type="button"
                            class="expiry-btn secondary-playlists"
                            (click)="showDiagnostics.set(!showDiagnostics())"
                        >
                            <span>Support Info</span>
                        </button>
                    </div>
                    @if (showDiagnostics()) {
                        <p class="expiry-result-msg">
                            Diagnostic: {{ identityReadError() || 'Hardware ID read timeout/unavailable' }}
                        </p>
                    }
                </div>
            </div>
        } @else if (bootView() === 'conflict' || bootView() === 'decommissioned') {
            <div class="tv-expiry-lockscreen" role="alertdialog" aria-modal="true" aria-label="Device Access Restricted">
                <div class="expiry-luxury-container">
                    <div class="expiry-brand-header">
                        <img [src]="logoSrc()" (error)="onLogoError()" alt="Yestream" class="expiry-brand-logo" width="52" height="52" />
                        <div class="expiry-brand-text">
                            <span class="brand-title">YESTREAM</span>
                            <span class="brand-subtitle">{{ 'YESTREAM.PRO_PLAYER' | translate }}</span>
                        </div>
                    </div>
                    <div class="expiry-alert-header">
                        <div class="expiry-alert-title">
                            <mat-icon class="gate-icon warn">gpp_maybe</mat-icon>
                            <h2>
                                {{ bootView() === 'decommissioned' ? 'Device Decommissioned' : 'This Device Is Linked to Another Account' }}
                            </h2>
                        </div>
                        <p class="expiry-alert-subtitle">
                            {{
                                bootView() === 'decommissioned'
                                    ? 'This device has been decommissioned. Please contact support for assistance.'
                                    : 'This hardware identifier is already bound to another MAC address. Use Transfer License on the web portal or contact support.'
                            }}
                        </p>
                    </div>
                    @if (bootView() === 'conflict' && (recoveryPortalUrl() || activateUrl())) {
                        <div class="expiry-card-split">
                            <div class="expiry-qr-col">
                                <div class="qr-white-card">
                                    <qrcode
                                        [qrdata]="recoveryQrUrl()"
                                        [width]="176"
                                        [errorCorrectionLevel]="'M'"
                                        [margin]="1"
                                        [colorLight]="'#ffffff'"
                                        [colorDark]="'#04060b'"
                                    ></qrcode>
                                </div>
                                <span class="qr-scan-hint">Scan to Transfer License</span>
                            </div>
                            <div class="expiry-divider"></div>
                            <div class="expiry-details-col">
                                <div class="cred-field-group">
                                    <span class="field-label">TRANSFER / SUPPORT PORTAL</span>
                                    <a [href]="recoveryPortalUrl() || activateUrl()" target="_blank" rel="noopener noreferrer" class="portal-url-text">
                                        <span>Open Transfer License Portal</span>
                                        <mat-icon class="external-icon">open_in_new</mat-icon>
                                    </a>
                                </div>
                            </div>
                        </div>
                    }
                    <div class="expiry-action-row">
                        <button mat-flat-button type="button" class="expiry-btn primary-refresh" (click)="retryVerification()">
                            <mat-icon>sync</mat-icon>
                            <span>Re-check Device</span>
                        </button>
                    </div>
                </div>
            </div>
        } @else if (isExpired()) {
            <div class="tv-expiry-lockscreen" role="alertdialog" aria-modal="true" [attr.aria-label]="'YESTREAM.SUBSCRIPTION_EXPIRED' | translate">
                <div class="expiry-luxury-container">
                    <!-- 1. BRAND HEADER (Authentic origami bird logo + Yestream) -->
                    <div class="expiry-brand-header">
                        <img
                            [src]="logoSrc()"
                            (error)="onLogoError()"
                            alt="Yestream"
                            class="expiry-brand-logo"
                            width="52"
                            height="52"
                        />
                        <div class="expiry-brand-text">
                            <span class="brand-title">YESTREAM</span>
                            <span class="brand-subtitle">{{ 'YESTREAM.PRO_PLAYER' | translate }}</span>
                        </div>
                    </div>

                    <!-- 2. EXPIRED BANNER -->
                    <div class="expiry-alert-header">
                        <div class="expiry-alert-title">
                            <span class="hourglass-icon">⏳</span>
                            <h2>{{ 'YESTREAM.ACCESS_PERIOD_ENDED' | translate }}</h2>
                        </div>
                        <p class="expiry-alert-subtitle">
                            {{ 'YESTREAM.EXPIRY_MESSAGE' | translate }}
                        </p>
                    </div>

                    <!-- 3. ACTIVATION HERO CARD (Split Screen: QR Code + Credentials) -->
                    <div class="expiry-card-split">
                        <!-- Left: QR Code -->
                        <div class="expiry-qr-col">
                            <div class="qr-white-card">
                                <qrcode
                                    [qrdata]="qrCodeData()"
                                    [width]="176"
                                    [errorCorrectionLevel]="'M'"
                                    [margin]="1"
                                    [colorLight]="'#ffffff'"
                                    [colorDark]="'#04060b'"
                                ></qrcode>
                            </div>
                            <span class="qr-scan-hint">{{ 'YESTREAM.SCAN_TO_RENEW' | translate }}</span>
                        </div>

                        <div class="expiry-divider"></div>

                        <!-- Right: Hardware MAC + Activation Key + Portal URL -->
                        <div class="expiry-details-col">
                            <div class="cred-field-group">
                                <span class="field-label">{{ 'YESTREAM.MAC_ADDRESS' | translate }}</span>
                                <div class="field-value-pill mac-pill">
                                    <code>{{ mac() || '—' }}</code>
                                    @if (mac()) {
                                        <button
                                            type="button"
                                            class="copy-btn"
                                            (click)="copyText(mac(), 'mac')"
                                            [title]="'YESTREAM.COPY_MAC' | translate"
                                        >
                                            <mat-icon>{{ copiedField === 'mac' ? 'check' : 'content_copy' }}</mat-icon>
                                        </button>
                                    }
                                </div>
                            </div>

                            <div class="cred-field-group">
                                <span class="field-label">{{ 'YESTREAM.DEVICE_KEY' | translate }}</span>
                                <div class="field-value-pill key-pill">
                                    <code class="key-value">{{ key() || '—' }}</code>
                                    @if (key()) {
                                        <button
                                            type="button"
                                            class="copy-btn"
                                            (click)="copyText(key(), 'key')"
                                            [title]="'YESTREAM.COPY_KEY' | translate"
                                        >
                                            <mat-icon>{{ copiedField === 'key' ? 'check' : 'content_copy' }}</mat-icon>
                                        </button>
                                    }
                                </div>
                            </div>

                            <div class="cred-field-group">
                                <span class="field-label">{{ 'YESTREAM.WEB_PORTAL' | translate }}</span>
                                <a
                                    [href]="publicActivationPortal"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    class="portal-url-text"
                                >
                                    <span>{{ publicActivationPortal }}</span>
                                    <mat-icon class="external-icon">open_in_new</mat-icon>
                                </a>
                            </div>
                        </div>
                    </div>

                    <!-- 4. ACTION BUTTON: Refresh Status -->
                    <div class="expiry-action-row">
                        <button
                            mat-flat-button
                            type="button"
                            class="expiry-btn primary-refresh"
                            [disabled]="isLoading()"
                            (click)="checkAndUnlock()"
                        >
                            <mat-icon [class.spinning]="isLoading()">sync</mat-icon>
                            <span>{{ (isLoading() ? 'YESTREAM.CHECKING_STATUS' : 'YESTREAM.CHECK_STATUS_UNLOCK') | translate }}</span>
                        </button>
                    </div>

                    <!-- 5. FEEDBACK NOTICE -->
                    @if (checkNotice(); as notice) {
                        <p class="expiry-result-msg" role="status">
                            {{ notice | translate }}
                        </p>
                    }
                </div>
            </div>
        }
        }
    `,
    styles: [`
        :host {
            display: contents;
        }

        .tv-expiry-lockscreen {
            position: fixed;
            inset: 0;
            z-index: 10000;
            display: flex;
            align-items: center;
            justify-content: center;
            background: radial-gradient(ellipse at 50% 25%, #151c2e 0%, #07090e 85%);
            backdrop-filter: blur(24px);
            padding: 30px;
            animation: fadeIn 0.25s ease-out;
            overflow-y: auto;
            box-sizing: border-box;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        }

        .expiry-luxury-container {
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            max-width: 860px;
            width: 100%;
            margin: auto;
        }

        /* 1. BRAND HEADER */
        .expiry-brand-header {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 16px;
            margin-bottom: 24px;
        }

        .expiry-brand-logo {
            width: 52px;
            height: 52px;
            object-fit: contain;
            filter: drop-shadow(0 2px 10px rgba(56, 189, 248, 0.25));
        }

        .expiry-brand-text {
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            text-align: left;
        }

        .expiry-brand-text .brand-title {
            font-size: 32px;
            font-weight: 900;
            letter-spacing: 2.5px;
            color: #ffffff;
            line-height: 1;
        }

        .expiry-brand-text .brand-subtitle {
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 3px;
            color: #38bdf8;
            font-family: monospace;
            margin-top: 5px;
        }

        /* 2. ALERT BANNER */
        .expiry-alert-header {
            margin-bottom: 28px;
        }

        .expiry-alert-title {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
            margin-bottom: 8px;
        }

        .expiry-alert-title .hourglass-icon {
            font-size: 24px;
            line-height: 1;
        }

        .expiry-alert-title h2 {
            font-size: 26px;
            font-weight: 700;
            color: #ffffff;
            margin: 0;
            letter-spacing: -0.01em;
        }

        .expiry-alert-subtitle {
            font-size: 14px;
            color: rgba(255, 255, 255, 0.72);
            margin: 0;
            max-width: 660px;
            line-height: 1.5;
        }

        /* 3. HERO SPLIT CARD */
        .expiry-card-split {
            display: flex;
            align-items: center;
            background: #0f172a;
            border: 1.5px solid rgba(255, 255, 255, 0.12);
            border-radius: 20px;
            padding: 32px 48px;
            gap: 40px;
            box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65), 0 0 40px rgba(15, 23, 42, 0.8);
            margin-bottom: 32px;
            width: 100%;
            max-width: 780px;
            box-sizing: border-box;
        }

        .expiry-qr-col {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 12px;
            flex-shrink: 0;
        }

        .qr-white-card {
            background: #ffffff;
            border-radius: 16px;
            padding: 10px;
            width: 196px;
            height: 196px;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 10px 25px rgba(0, 0, 0, 0.45);
            box-sizing: border-box;
        }

        .qr-loading-box {
            color: #0f172a;
            font-size: 13px;
            font-weight: 600;
        }

        .qr-scan-hint {
            font-size: 12px;
            font-weight: 700;
            color: rgba(255, 255, 255, 0.75);
            letter-spacing: 0.02em;
        }

        .expiry-divider {
            width: 1px;
            height: 200px;
            background: rgba(255, 255, 255, 0.12);
            flex-shrink: 0;
        }

        .expiry-details-col {
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            text-align: left;
            gap: 16px;
            flex: 1;
            min-width: 0;
        }

        .cred-field-group {
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 6px;
            width: 100%;
        }

        .cred-field-group .field-label {
            font-size: 11px;
            font-weight: 700;
            font-family: monospace;
            color: rgba(255, 255, 255, 0.5);
            letter-spacing: 1px;
        }

        .field-value-pill {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 8px 16px;
            background: rgba(255, 255, 255, 0.07);
            border: 1px solid rgba(255, 255, 255, 0.12);
            border-radius: 8px;
            width: 100%;
            box-sizing: border-box;

            code {
                font-family: 'JetBrains Mono', 'Roboto Mono', monospace;
                font-size: 18px;
                font-weight: 700;
                letter-spacing: 1px;
                color: #ffffff;
            }

            .key-value {
                color: #38bdf8;
                letter-spacing: 2px;
            }
        }

        .copy-btn {
            background: transparent;
            border: none;
            color: rgba(255, 255, 255, 0.6);
            cursor: pointer;
            padding: 4px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            border-radius: 4px;
            transition: color 0.15s, background-color 0.15s;

            &:hover {
                color: #ffffff;
                background: rgba(255, 255, 255, 0.1);
            }

            mat-icon {
                font-size: 18px;
                width: 18px;
                height: 18px;
            }
        }

        .portal-url-text {
            font-size: 13px;
            font-weight: 600;
            color: rgba(255, 255, 255, 0.75);
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 4px;

            &:hover {
                color: #38bdf8;
                text-decoration: underline;
            }

            .external-icon {
                font-size: 14px;
                width: 14px;
                height: 14px;
            }
        }

        /* 4. ACTION BUTTONS */
        .expiry-action-row {
            display: flex;
            gap: 20px;
            align-items: center;
            justify-content: center;
            width: 100%;
        }

        .expiry-btn {
            height: 48px;
            padding: 0 28px;
            min-width: 190px;
            font-size: 15px;
            font-weight: 700;
            border-radius: 12px;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
            transition: all 0.18s ease;

            mat-icon {
                font-size: 19px;
                width: 19px;
                height: 19px;
            }
        }

        .expiry-btn.primary-refresh {
            background: #0284c7;
            color: #ffffff;
            border: none;
            box-shadow: 0 4px 14px rgba(2, 132, 199, 0.45);

            &:hover:not([disabled]) {
                background: #0369a1;
                transform: translateY(-1px);
                box-shadow: 0 6px 18px rgba(2, 132, 199, 0.55);
            }

            .spinning {
                animation: spin 1s linear infinite;
            }
        }

        .expiry-btn.secondary-playlists {
            background: rgba(255, 255, 255, 0.08);
            color: #ffffff;
            border: 1px solid rgba(255, 255, 255, 0.2);

            &:hover {
                background: rgba(255, 255, 255, 0.18);
                border-color: #38bdf8;
                color: #ffffff;
                transform: translateY(-1px);
            }
        }

        /* 5. RESULT MESSAGE */
        .expiry-result-msg {
            margin-top: 20px;
            font-size: 14px;
            font-weight: 600;
            color: #38bdf8;
            animation: fadeIn 0.2s ease;
        }

        /* MINI STICKY BANNER */
        .expiry-mini-banner {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            z-index: 9999;
            background: linear-gradient(90deg, #b91c1c 0%, #1e1b4b 100%);
            color: #ffffff;
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 10px 24px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
            font-size: 13px;
        }

        .banner-left {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .banner-warn {
            font-weight: 800;
            letter-spacing: 0.02em;
        }

        .banner-hint {
            color: rgba(255, 255, 255, 0.85);
        }

        .banner-actions {
            display: flex;
            align-items: center;
            gap: 10px;
        }

        .banner-reopen-btn {
            background: #ffffff;
            color: #0f172a;
            border: none;
            padding: 6px 14px;
            border-radius: 6px;
            font-weight: 700;
            font-size: 12px;
            text-decoration: none;
            cursor: pointer;
            transition: background-color 0.15s;

            &:hover {
                background: #e2e8f0;
            }
        }

        .banner-dismiss-btn {
            background: transparent;
            color: rgba(255, 255, 255, 0.85);
            border: 1px solid rgba(255, 255, 255, 0.35);
            padding: 5px 12px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
        }

        .gate-icon {
            font-size: 28px;
            width: 28px;
            height: 28px;
            color: #38bdf8;
        }

        .gate-icon.warn {
            color: #fbbf24;
        }

        .status-summary-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
        }

        .status-badge {
            padding: 4px 10px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 800;
            letter-spacing: 0.6px;
            background: rgba(56, 189, 248, 0.18);
            color: #38bdf8;
        }

        .status-badge.status-expired {
            background: rgba(239, 68, 68, 0.22);
            color: #fca5a5;
        }

        .plan-chip,
        .days-chip {
            padding: 4px 10px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 600;
            background: rgba(255, 255, 255, 0.08);
            color: rgba(255, 255, 255, 0.9);
        }

        .recovery-input {
            width: 100%;
            box-sizing: border-box;
            background: rgba(0, 0, 0, 0.45);
            border: 1px solid rgba(255, 255, 255, 0.18);
            border-radius: 8px;
            padding: 10px 14px;
            color: #ffffff;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 16px;
            font-weight: 700;
            letter-spacing: 1px;
            outline: none;
        }

        .recovery-input:focus {
            border-color: #38bdf8;
            box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.25);
        }

        .recovery-input.key-input {
            letter-spacing: 4px;
        }

        .recovery-input.is-readonly {
            opacity: 0.78;
            background: rgba(15, 23, 42, 0.72);
            cursor: default;
        }

        .field-label-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
        }

        .inline-link-btn {
            background: transparent;
            border: none;
            padding: 0;
            color: #38bdf8;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            text-decoration: underline;
        }

        .expiry-btn.secondary-cancel {
            color: rgba(255, 255, 255, 0.85);
            border-color: rgba(255, 255, 255, 0.28);
            min-width: 120px;
        }

        .restore-toast {
            position: fixed;
            bottom: 20px;
            right: 20px;
            z-index: 9998;
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 12px 16px;
            border-radius: 10px;
            background: rgba(15, 23, 42, 0.94);
            border: 1px solid rgba(52, 211, 153, 0.45);
            color: #ecfdf5;
            font-size: 13px;
            font-weight: 600;
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
            animation: fadeIn 0.2s ease;
        }

        .restore-toast__left {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .restore-toast__icon {
            color: #34d399;
            font-size: 20px;
            width: 20px;
            height: 20px;
        }

        .restore-toast__dismiss {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: transparent;
            border: none;
            color: rgba(255, 255, 255, 0.65);
            cursor: pointer;
            padding: 2px;

            mat-icon {
                font-size: 18px;
                width: 18px;
                height: 18px;
            }
        }

        .recovery-links-row {
            display: flex;
            flex-wrap: wrap;
            gap: 14px;
        }

        .expiry-error-msg {
            margin: 0 0 14px;
            font-size: 14px;
            font-weight: 600;
            color: #f87171;
        }

        @keyframes spin {
            100% { transform: rotate(360deg); }
        }

        @keyframes fadeIn {
            from { opacity: 0; transform: scale(0.98); }
            to { opacity: 1; transform: scale(1); }
        }

        @media (max-width: 640px) {
            .expiry-card-split {
                flex-direction: column;
                padding: 24px 20px;
                gap: 24px;
            }

            .expiry-divider {
                width: 100%;
                height: 1px;
            }

            .expiry-action-row {
                flex-direction: column;
            }

            .expiry-btn {
                width: 100%;
            }
        }
        @media (max-width: 640px), (max-height: 540px) {
            .tv-expiry-lockscreen { padding: 12px; }
            .expiry-brand-header { gap: 8px; margin-bottom: 8px; }
            .expiry-brand-logo { width: 32px; height: 32px; }
            .expiry-brand-text .brand-title { font-size: 21px; }
            .expiry-brand-text .brand-subtitle { font-size: 9px; margin-top: 2px; }
            .expiry-alert-header { margin-bottom: 10px; }
            .expiry-alert-title { margin-bottom: 4px; }
            .expiry-alert-title h2 { font-size: 20px; }
            .expiry-alert-subtitle { line-height: 1.35; }
            .expiry-card-split { padding: 12px; gap: 10px; margin-bottom: 10px; }
            .expiry-qr-col, .expiry-details-col { gap: 6px; }
            .qr-white-card {
                width: clamp(116px, 26vh, 148px);
                height: auto;
                aspect-ratio: 1;
                padding: 6px;
            }
            .qr-white-card qrcode { width: 100%; }
            .expiry-details-col { align-self: stretch; justify-content: center; }
            .cred-field-group { gap: 2px; }
            .field-value-pill { padding: 3px 8px; }
            .field-value-pill code { font-size: 15px; }
            .expiry-btn { height: 44px; }
            .expiry-result-msg { margin: 6px 0 0; }
        }
        @media (min-width: 520px) and (max-height: 540px) {
            .expiry-card-split { flex-direction: row; justify-content: center; }
            .expiry-divider { width: 1px; height: auto; align-self: stretch; }
            .expiry-details-col { flex: 0 1 380px; }
        }
    `],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class YestreamExpiryGuardComponent {
    private readonly router = inject(Router);
    readonly cloud = inject(YESTREAM_CLOUD_BRIDGE, { optional: true }) as any;

    get isAmazonStore(): boolean {
        return isAmazonFireTvBuild();
    }

    readonly bootView = computed(() => (this.cloud?.bootView ? this.cloud.bootView() : 'home'));
    readonly isExpired = computed(() => (this.cloud?.isExpired ? this.cloud.isExpired() : false));
    readonly verifying = computed(() => (this.cloud?.verifying ? this.cloud.verifying() : false));

    readonly mac = computed(() => (this.cloud?.macAddress ? this.cloud.macAddress() : ''));
    readonly key = computed(() => (this.cloud?.deviceKey ? this.cloud.deviceKey() : ''));
    readonly status = computed(() => (this.cloud?.status ? this.cloud.status() : ''));
    readonly plan = computed(() => (this.cloud?.plan ? this.cloud.plan() : ''));
    readonly expiresAt = computed(() => (this.cloud?.expiresAt ? this.cloud.expiresAt() : ''));
    readonly remainingDays = computed(() => (this.cloud?.remainingDays ? this.cloud.remainingDays() : null));

    readonly recoveryMessage = computed(() => (this.cloud?.recoveryMessage ? this.cloud.recoveryMessage() : null));
    readonly recoveryError = computed(() => (this.cloud?.recoveryError ? this.cloud.recoveryError() : null));
    readonly recoveryCooldown = computed(() => (this.cloud?.recoveryCooldown ? this.cloud.recoveryCooldown() : false));
    readonly recoveryLoading = computed(() => (this.cloud?.recoveryLoading ? this.cloud.recoveryLoading() : false));
    readonly recoveryPortalUrl = computed(() => (this.cloud?.recoveryPortalUrl ? this.cloud.recoveryPortalUrl() : ''));
    readonly activateUrl = computed(() => (this.cloud?.activateUrl ? this.cloud.activateUrl() : ''));
    readonly identityReadError = computed(() => (this.cloud?.identityReadError ? this.cloud.identityReadError() : null));
    readonly conflictBanner = computed(() => (this.cloud?.conflictBanner ? this.cloud.conflictBanner() : null));
    readonly autoRestoreNotice = computed(() =>
        this.cloud?.autoRestoreNotice ? this.cloud.autoRestoreNotice() : null
    );
    readonly transferModalOpen = computed(() =>
        Boolean(this.cloud?.transferModalOpen && this.cloud.transferModalOpen())
    );
    readonly showRecoveryDialog = computed(
        () => this.bootView() === 'recovery' || this.transferModalOpen()
    );
    readonly manualTransferOverride = signal(false);
    readonly isManualTransferActive = computed(
        () => this.transferModalOpen() || this.manualTransferOverride()
    );
    readonly isMacReadOnly = computed(
        () => this.bootView() === 'recovery' && !this.isManualTransferActive() && Boolean(this.mac())
    );
    readonly canCancelTransfer = computed(
        () => this.transferModalOpen() && this.bootView() !== 'recovery'
    );
    readonly validationError = signal<string | null>(null);
    readonly displayedRecoveryError = computed(() => this.validationError() || this.recoveryError());

    readonly portalUrl = 'https://yestream.ai.studio/';
    readonly publicActivationPortal = publicActivationPortal;
    readonly qrCodeData = computed(() => deviceActivationQrUrl(this.mac(), this.key()));
    readonly recoveryQrUrl = computed(() =>
        this.recoveryPortalUrl() || this.activateUrl() || this.portalUrl
    );
    readonly isLoading = computed(() => {
        return this.cloud?.syncLoading ? this.cloud.syncLoading() : false;
    });

    readonly checkNotice = signal<string | null>(null);
    readonly showDiagnostics = signal(false);
    readonly logoSrc = signal('assets/logo.png');
    copiedField: string | null = null;
    recoveryMacInput = '';
    recoveryKeyInput = '';

    constructor() {
        effect(() => {
            const currentMac = this.mac();
            if (currentMac && !this.isManualTransferActive()) {
                this.recoveryMacInput = formatMacAddressInput(currentMac);
            }
        });
    }

    onMacInput(event: Event): void {
        if (this.isMacReadOnly()) return;
        const input = event.target as HTMLInputElement;
        const formatted = formatMacAddressInput(input.value);
        this.recoveryMacInput = formatted;
        input.value = formatted;
        this.validationError.set(null);
    }

    onKeyInput(event: Event): void {
        const input = event.target as HTMLInputElement;
        const cleaned = sanitizeKey6Input(input.value);
        this.recoveryKeyInput = cleaned;
        input.value = cleaned;
        this.validationError.set(null);
    }

    switchToManualTransfer(): void {
        this.manualTransferOverride.set(true);
        this.recoveryMacInput = '';
        this.recoveryKeyInput = '';
        this.validationError.set(null);
    }

    resetToRecognizedMac(): void {
        this.manualTransferOverride.set(false);
        this.recoveryMacInput = formatMacAddressInput(this.mac());
        this.validationError.set(null);
    }

    cancelTransfer(): void {
        this.manualTransferOverride.set(false);
        this.validationError.set(null);
        this.cloud?.closeTransferRecovery?.();
    }

    dismissAutoRestoreNotice(): void {
        this.cloud?.dismissAutoRestoreNotice?.();
    }

    onLogoError(): void {
        if (this.logoSrc() === 'assets/logo.png') {
            this.logoSrc.set('logo.png');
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

    async submitRecovery(): Promise<void> {
        if (!this.cloud || typeof this.cloud.recoverDevice !== 'function') return;
        this.validationError.set(null);
        const macToUse = this.isMacReadOnly()
            ? this.mac()
            : formatMacAddressInput(this.recoveryMacInput);
        this.recoveryMacInput = macToUse;
        const keyToUse = sanitizeKey6Input(this.recoveryKeyInput);
        this.recoveryKeyInput = keyToUse;

        if (!isValidMacAddress(macToUse)) {
            this.validationError.set('Enter a valid MAC address (AA:BB:CC:DD:EE:FF).');
            return;
        }
        if (!isValidKey6(keyToUse)) {
            this.validationError.set('Enter the exact 6-digit numeric device key.');
            return;
        }

        const ok = await this.cloud.recoverDevice(macToUse, keyToUse);
        if (ok) {
            this.manualTransferOverride.set(false);
            this.recoveryKeyInput = '';
        }
    }

    async retryVerification(): Promise<void> {
        if (!this.cloud || typeof this.cloud.retryHardwareIdentity !== 'function') return;
        await this.cloud.retryHardwareIdentity();
    }

    dismissConflictBanner(): void {
        this.cloud?.dismissConflictBanner?.();
    }

    async checkAndUnlock(): Promise<void> {
        if (!this.cloud || typeof this.cloud.syncFromCloud !== 'function') return;
        this.checkNotice.set(null);

        await this.cloud.syncFromCloud();

        if (this.cloud.isExpired && !this.cloud.isExpired()) {
            this.checkNotice.set('YESTREAM.ACTIVATION_SUCCESS');
        } else {
            this.checkNotice.set('YESTREAM.ACTIVATION_STILL_EXPIRED');
        }
    }
}
