import SwiftUI

public struct DeviceVerifyingView: View {
    public init() {}

    public var body: some View {
        ZStack {
            Color(red: 0.04, green: 0.06, blue: 0.11).ignoresSafeArea()
            VStack(spacing: 24) {
                ProgressView()
                    .progressViewStyle(CircularProgressViewStyle(tint: .white))
                    .scaleEffect(1.6)
                Text("Verifying device license...")
                    .font(.system(size: 24, weight: .bold))
                    .foregroundColor(.white)
            }
        }
    }
}

public struct DeviceRecoveryView: View {
    @ObservedObject var cloud = CloudSyncService.shared
    var isManualTransfer: Bool = false
    var onCancel: (() -> Void)? = nil

    @State private var manualTransferOverride: Bool = false
    @State private var macInput: String = ""
    @State private var key6Input: String = ""

    public init(isManualTransfer: Bool = false, onCancel: (() -> Void)? = nil) {
        self.isManualTransfer = isManualTransfer
        self.onCancel = onCancel
    }

    private var isTransferMode: Bool {
        isManualTransfer || manualTransferOverride
    }

    private var isMacReadOnly: Bool {
        !isTransferMode && !(cloud.registration?.mac ?? "").isEmpty
    }

    private var qrUrl: String {
        cloud.registration?.recoveryPortalUrl
            ?? cloud.registration?.activateUrl
            ?? "https://yestream.ai.studio/"
    }

    public var body: some View {
        ZStack {
            Color(red: 0.04, green: 0.06, blue: 0.11).ignoresSafeArea()

            VStack(spacing: 26) {
                VStack(spacing: 8) {
                    Text(isTransferMode ? "Restore from Another Device" : "Device Recognized — Unlock Required")
                        .font(.system(size: 30, weight: .bold))
                        .foregroundColor(.white)

                    Text(
                        isTransferMode
                            ? "Enter the original MAC address and 6-digit device key to transfer playlists and subscription onto this Apple TV."
                            : (cloud.registration?.recoveryMessage ?? "This Apple TV is owner-locked. Enter your 6-digit device key or use the web portal to unlock private playlists.")
                    )
                        .font(.system(size: 16))
                        .foregroundColor(.white.opacity(0.75))
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: 960)
                }

                HStack(spacing: 48) {
                    VStack(spacing: 14) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 16)
                                .fill(Color.white)
                                .frame(width: 210, height: 210)
                            QRCodeView(urlString: qrUrl)
                                .frame(width: 186, height: 186)
                        }
                        Text("Scan to open Web Migrate / Portal")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundColor(.white.opacity(0.75))
                    }

                    Rectangle()
                        .fill(Color.white.opacity(0.12))
                        .frame(width: 1, height: 320)

                    VStack(alignment: .leading, spacing: 16) {
                        HStack(spacing: 10) {
                            Text((cloud.registration?.status ?? "recognized").uppercased())
                                .font(.system(size: 13, weight: .heavy, design: .monospaced))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4)
                                .background((cloud.registration?.status == "expired" ? Color.red : Color.blue).opacity(0.25))
                                .foregroundColor(cloud.registration?.status == "expired" ? .red : .cyan)
                                .cornerRadius(6)

                            if let plan = cloud.registration?.plan, !plan.isEmpty {
                                Text(plan)
                                    .font(.system(size: 13, weight: .bold))
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 4)
                                    .background(Color.white.opacity(0.1))
                                    .foregroundColor(.white)
                                    .cornerRadius(6)
                            }

                            if let days = cloud.registration?.remainingDays,
                               cloud.registration?.plan != "FOREVER",
                               cloud.registration?.plan != "LIFETIME" {
                                Text("\(days) days left")
                                    .font(.system(size: 13, weight: .bold))
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 4)
                                    .background(Color.white.opacity(0.1))
                                    .foregroundColor(.white)
                                    .cornerRadius(6)
                            }
                        }

                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text("MAC ADDRESS")
                                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                                    .foregroundColor(.white.opacity(0.55))
                                Spacer()
                                if isMacReadOnly {
                                    Button("Restore from another device") {
                                        manualTransferOverride = true
                                        macInput = ""
                                        key6Input = ""
                                        cloud.recoveryError = nil
                                    }
                                    .font(.system(size: 13, weight: .semibold))
                                } else if !isManualTransfer, let existing = cloud.registration?.mac, !existing.isEmpty {
                                    Button("Use recognized MAC") {
                                        manualTransferOverride = false
                                        macInput = TvIdentityDerivation.formatMacAddressInput(existing)
                                        cloud.recoveryError = nil
                                    }
                                    .font(.system(size: 13, weight: .semibold))
                                }
                            }
                            .frame(width: 460)

                            if isMacReadOnly {
                                Text(macInput)
                                    .font(.system(size: 20, weight: .bold, design: .monospaced))
                                    .foregroundColor(.white.opacity(0.9))
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 12)
                                    .frame(width: 460, alignment: .leading)
                                    .background(Color.white.opacity(0.08))
                                    .cornerRadius(10)
                            } else {
                                TextField("AA:BB:CC:DD:EE:FF", text: $macInput)
                                    .frame(width: 460)
                                    .onChange(of: macInput) { newValue in
                                        let formatted = TvIdentityDerivation.formatMacAddressInput(newValue)
                                        if formatted != newValue { macInput = formatted }
                                    }
                            }
                        }

                        VStack(alignment: .leading, spacing: 6) {
                            Text("6-DIGIT DEVICE KEY")
                                .font(.system(size: 11, weight: .bold, design: .monospaced))
                                .foregroundColor(.white.opacity(0.55))
                            TextField("123456", text: $key6Input)
                                .keyboardType(.numberPad)
                                .frame(width: 460)
                                .onChange(of: key6Input) { newValue in
                                    let cleaned = TvIdentityDerivation.sanitizeKey6Input(newValue)
                                    if cleaned != newValue { key6Input = cleaned }
                                }
                        }

                        if let err = cloud.recoveryError {
                            Text(err)
                                .font(.system(size: 15, weight: .bold))
                                .foregroundColor(.red)
                        }

                        HStack(spacing: 16) {
                            Button(action: {
                                Task {
                                    _ = await cloud.recoverDevice(mac: macInput, key6: key6Input)
                                }
                            }) {
                                HStack(spacing: 10) {
                                    if cloud.isRecovering {
                                        ProgressView()
                                    }
                                    Text(cloud.isRecovering ? "Unlocking…" : "Unlock & Restore Playlists")
                                        .font(.system(size: 16, weight: .bold))
                                }
                                .frame(width: 340, height: 52)
                            }
                            .buttonStyle(.borderedProminent)
                            .disabled(cloud.isRecovering || cloud.recoveryCooldown)

                            if isManualTransfer, let onCancel {
                                Button("Cancel", action: onCancel)
                                    .buttonStyle(.bordered)
                                    .frame(height: 52)
                            }
                        }
                    }
                }
            }
            .padding(40)
        }
        .onAppear {
            if !isManualTransfer, macInput.isEmpty, let existing = cloud.registration?.mac {
                macInput = TvIdentityDerivation.formatMacAddressInput(existing)
            }
        }
    }
}

public struct DeviceRetryView: View {
    @ObservedObject var cloud = CloudSyncService.shared

    public init() {}

    public var body: some View {
        ZStack {
            Color(red: 0.04, green: 0.06, blue: 0.11).ignoresSafeArea()
            VStack(spacing: 24) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.system(size: 46))
                    .foregroundColor(.yellow)

                Text("Device Verification Interrupted")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundColor(.white)

                Text(cloud.identityError ?? "Could not safely verify your Apple TV hardware identity. Retry without modifying your saved account.")
                    .font(.system(size: 17))
                    .foregroundColor(.white.opacity(0.75))
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: 760)

                Button(action: {
                    Task { await cloud.registerDevice() }
                }) {
                    Text("Retry Verification")
                        .font(.system(size: 18, weight: .bold))
                        .frame(width: 280, height: 54)
                }
                .buttonStyle(.borderedProminent)
            }
            .padding(40)
        }
    }
}

public struct DeviceConflictView: View {
    @ObservedObject var cloud = CloudSyncService.shared
    public let isDecommissioned: Bool

    public init(isDecommissioned: Bool) {
        self.isDecommissioned = isDecommissioned
    }

    private var qrUrl: String {
        cloud.registration?.recoveryPortalUrl
            ?? cloud.registration?.activateUrl
            ?? "https://yestream.ai.studio/"
    }

    public var body: some View {
        ZStack {
            Color(red: 0.04, green: 0.06, blue: 0.11).ignoresSafeArea()
            VStack(spacing: 26) {
                Image(systemName: "lock.shield.fill")
                    .font(.system(size: 46))
                    .foregroundColor(.orange)

                Text(isDecommissioned ? "Device Decommissioned" : "This Device Is Linked to Another Account")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundColor(.white)

                Text(cloud.identityError ?? (isDecommissioned
                    ? "This device has been decommissioned. Contact support."
                    : "Use Transfer License on the web portal or contact support."))
                    .font(.system(size: 17))
                    .foregroundColor(.white.opacity(0.75))
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: 820)

                if !isDecommissioned {
                    VStack(spacing: 12) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 16)
                                .fill(Color.white)
                                .frame(width: 190, height: 190)
                            QRCodeView(urlString: qrUrl)
                                .frame(width: 168, height: 168)
                        }
                        Text("Scan to open Transfer License Portal")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundColor(.white.opacity(0.75))
                    }
                }

                Button(action: {
                    Task { await cloud.registerDevice() }
                }) {
                    Text("Re-check Device")
                        .font(.system(size: 17, weight: .bold))
                        .frame(width: 260, height: 52)
                }
                .buttonStyle(.borderedProminent)
            }
            .padding(40)
        }
    }
}
