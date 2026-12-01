import Foundation

@MainActor
public class CloudSyncService: ObservableObject {
    public static let shared = CloudSyncService()
    public static let endpoint = "https://yestream-405211835468.europe-west2.run.app"

    @Published public var registration: TvDeviceRegistration?
    @Published public var bootView: TvBootView = .loading
    @Published public var playlistsLocked: Bool = false
    @Published public var recoveryError: String? = nil
    @Published public var recoveryCooldown: Bool = false
    @Published public var isRecovering: Bool = false
    @Published public var identityError: String? = nil
    @Published public var conflictBanner: String? = nil
    @Published public var ownerLock: Bool = false
    @Published public var ownerLockLoading: Bool = false
    @Published public var ownerLockError: String? = nil
    @Published public var autoRestoreNotice: String? = nil
    @Published public var isTransferModalOpen: Bool = false
    @Published public var isSyncing: Bool = false
    @Published public var syncMessage: String = ""

    private let session = URLSession(configuration: .default)
    private var activeCredential: String?
    private var isRegistering: Bool = false

    public init() {
        loadStored()
    }

    private func loadStored() {
        let keychainCred = TvDeviceKeychain.readString(account: TvDeviceKeychain.credentialAccount).value
        let keychainMac = TvDeviceKeychain.readString(account: TvDeviceKeychain.macAccount).value
        let keychainKey6 = TvDeviceKeychain.readString(account: TvDeviceKeychain.key6Account).value

        if let data = UserDefaults.standard.data(forKey: "yestream_apple_tv_registration"),
           var reg = try? JSONDecoder().decode(TvDeviceRegistration.self, from: data) {
            if let keychainCred, !keychainCred.isEmpty {
                reg.credential = keychainCred
            }
            if let keychainMac, !keychainMac.isEmpty {
                reg.mac = keychainMac
            }
            if let keychainKey6, !keychainKey6.isEmpty {
                reg.key6 = keychainKey6
                reg.deviceKey = keychainKey6
            }
            self.activeCredential = reg.credential
            self.registration = reg
            self.ownerLock = reg.ownerLock ?? false
        } else if let keychainCred, !keychainCred.isEmpty {
            self.activeCredential = keychainCred
            self.registration = TvDeviceRegistration(
                mac: keychainMac ?? "",
                key6: keychainKey6,
                deviceKey: keychainKey6,
                credential: keychainCred
            )
        }
    }

    public func saveRegistration(_ reg: TvDeviceRegistration, persistCredential: Bool = true) {
        self.registration = reg
        if persistCredential, let cred = reg.credential, !cred.isEmpty {
            self.activeCredential = cred
            TvDeviceKeychain.writeString(cred, account: TvDeviceKeychain.credentialAccount)
            TvDeviceKeychain.writeString(reg.mac, account: TvDeviceKeychain.macAccount)
            TvDeviceKeychain.writeString(reg.key6 ?? reg.deviceKey, account: TvDeviceKeychain.key6Account)
        }
        // Keep only non-secret display snapshot in UserDefaults; strip legacy raw ID.
        var snapshot = reg
        snapshot.credential = nil
        if let data = try? JSONEncoder().encode(snapshot) {
            UserDefaults.standard.set(data, forKey: "yestream_apple_tv_registration")
        }
        UserDefaults.standard.removeObject(forKey: "yestream_raw_hardware_id")
    }

    public func registerDevice() async {
        guard !isRegistering else { return }
        isRegistering = true
        defer { isRegistering = false }

        identityError = nil
        let keychainCred = TvDeviceKeychain.readString(account: TvDeviceKeychain.credentialAccount).value
        let legacyData = UserDefaults.standard.data(forKey: "yestream_apple_tv_registration")
        let legacyReg = legacyData.flatMap { try? JSONDecoder().decode(TvDeviceRegistration.self, from: $0) }

        let credential = (keychainCred?.isEmpty == false ? keychainCred : nil)
            ?? (legacyReg?.credential?.isEmpty == false ? legacyReg?.credential : nil)
            ?? activeCredential
        let legacyMac: String? = (legacyReg != nil && legacyReg?.v1Bound != true && !(legacyReg?.mac.isEmpty ?? true))
            ? legacyReg?.mac
            : nil
        let hasExistingAccount = (credential != nil) || (legacyMac != nil)

        let idRes = TvIdentityDerivation.deriveV1TvosIdentity()
        if !idRes.ok && hasExistingAccount {
            self.identityError = idRes.error ?? "Unable to read Apple TV Keychain identity"
            self.playlistsLocked = true
            self.bootView = .retry
            return
        }

        let fp: String? = idRes.ok && idRes.hwidStrength == "strong" ? idRes.hardwareFingerprint : nil
        let hwidStrength = fp != nil ? "strong" : "weak"

        guard let url = URL(string: "\(Self.endpoint)/api/v1/devices/register") else { return }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        var payload: [String: Any] = [
            "hwidStrength": hwidStrength,
            "platform": "Apple TV",
            "model": "Apple TV 4K",
            "os": "tvOS",
            "appVersion": "v0.4.0"
        ]
        payload["hardwareFingerprint"] = fp ?? NSNull()
        if let credential { payload["credential"] = credential }
        if let legacyMac { payload["mac"] = legacyMac }

        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: payload)
            let (data, response) = try await session.data(for: request)
            guard let httpRes = response as? HTTPURLResponse else { return }

            if httpRes.statusCode == 403 {
                let err = try? JSONDecoder().decode(TvDeviceErrorResponse.self, from: data)
                self.identityError = err?.error ?? "This device has been decommissioned. Contact support."
                self.playlistsLocked = true
                self.bootView = .decommissioned
                return
            }

            if httpRes.statusCode == 409 {
                let err = try? JSONDecoder().decode(TvDeviceErrorResponse.self, from: data)
                if err?.code == "mac_already_claimed" {
                    self.playlistsLocked = true
                    self.registration = TvDeviceRegistration(
                        mac: legacyMac ?? self.registration?.mac ?? "",
                        key6: nil,
                        deviceKey: nil,
                        credential: nil,
                        requiresRecovery: true,
                        playlistsLocked: true,
                        recoveryMessage: err?.error,
                        recoveryPortalUrl: err?.recoveryPortalUrl,
                        activateUrl: err?.activateUrl
                    )
                    self.bootView = .recovery
                    return
                }

                if let credential, !credential.isEmpty, let existing = self.registration, !existing.mac.isEmpty {
                    self.conflictBanner = err?.error ?? "This Apple TV is linked to another account. Use Transfer License or contact support."
                    self.bootView = existing.isExpired ? .expired : .home
                } else {
                    self.identityError = err?.error ?? "This device is linked to another account. Use Transfer License / contact support."
                    self.playlistsLocked = true
                    self.registration = TvDeviceRegistration(
                        mac: legacyMac ?? "",
                        key6: nil,
                        deviceKey: nil,
                        credential: nil,
                        recoveryMessage: err?.error,
                        recoveryPortalUrl: err?.recoveryPortalUrl,
                        activateUrl: err?.activateUrl
                    )
                    self.bootView = .conflict
                }
                return
            }

            if httpRes.statusCode == 429 {
                let err = try? JSONDecoder().decode(TvDeviceErrorResponse.self, from: data)
                let msg = err?.error ?? "Too many restore attempts — wait 15 minutes before retrying."
                self.identityError = msg
                if let existing = self.registration, activeCredential != nil {
                    self.bootView = existing.isExpired ? .expired : .home
                } else {
                    self.bootView = .retry
                }
                return
            }

            guard (200...299).contains(httpRes.statusCode) else {
                print("Register failed with status: \(httpRes.statusCode)")
                if let existing = self.registration, activeCredential != nil {
                    self.bootView = existing.isExpired ? .expired : .home
                } else {
                    self.bootView = .retry
                }
                return
            }

            var reg = try JSONDecoder().decode(TvDeviceRegistration.self, from: data)
            self.ownerLock = reg.ownerLock ?? false
            if reg.status == "decommissioned" {
                self.activeCredential = nil
                self.playlistsLocked = true
                self.bootView = .decommissioned
                return
            }

            if reg.requiresRecovery == true || (reg.credential ?? "").isEmpty {
                self.activeCredential = nil
                self.playlistsLocked = true
                reg.requiresRecovery = true
                reg.playlistsLocked = true
                self.registration = reg
                self.bootView = .recovery
                return
            }

            reg.v1Bound = true
            self.saveRegistration(reg, persistCredential: true)
            self.playlistsLocked = reg.playlistsLocked ?? false
            self.recoveryError = nil
            self.recoveryCooldown = false
            self.isTransferModalOpen = false
            self.bootView = reg.isExpired ? .expired : .home
            if reg.recoveredAuto == true {
                self.showAutoRestoreNotice("Device recognized - your playlists were restored.")
            }
            await self.syncDevice()
        } catch {
            print("Apple TV Cloud Register Error: \(error)")
            if let existing = self.registration, activeCredential != nil {
                self.bootView = existing.isExpired ? .expired : .home
            } else {
                self.identityError = error.localizedDescription
                self.bootView = .retry
            }
        }
    }

    public func recoverDevice(mac macInput: String, key6 key6Input: String) async -> Bool {
        let cleanMac = TvIdentityDerivation.formatMacAddressInput(macInput)
        let cleanKey6 = TvIdentityDerivation.sanitizeKey6Input(key6Input)
        recoveryError = nil
        recoveryCooldown = false

        guard TvIdentityDerivation.isValidMacAddress(cleanMac), TvIdentityDerivation.isValidKey6(cleanKey6) else {
            recoveryError = "Enter a valid MAC address (AA:BB:CC:DD:EE:FF) and 6-digit device key."
            return false
        }

        isRecovering = true
        defer { isRecovering = false }

        let idRes = TvIdentityDerivation.deriveV1TvosIdentity()
        let fp: String? = idRes.ok && idRes.hwidStrength == "strong" ? idRes.hardwareFingerprint : nil

        guard let url = URL(string: "\(Self.endpoint)/api/v1/devices/recover") else { return false }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        var payload: [String: Any] = [
            "mac": cleanMac,
            "key6": cleanKey6,
            "hwidStrength": fp != nil ? "strong" : "weak",
            "platform": "Apple TV",
            "model": "Apple TV 4K",
            "os": "tvOS",
            "appVersion": "v0.4.0"
        ]
        payload["hardwareFingerprint"] = fp ?? NSNull()

        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: payload)
            let (data, response) = try await session.data(for: request)
            guard let httpRes = response as? HTTPURLResponse else { return false }

            if httpRes.statusCode == 401 {
                recoveryError = "Invalid MAC address or 6-digit device key"
                return false
            }
            if httpRes.statusCode == 429 {
                recoveryCooldown = true
                recoveryError = "Too many attempts — wait 10 minutes before retrying"
                return false
            }
            if httpRes.statusCode == 409 {
                let err = try? JSONDecoder().decode(TvDeviceErrorResponse.self, from: data)
                recoveryError = err?.error ?? "This device is linked to another account."
                bootView = .conflict
                return false
            }
            guard (200...299).contains(httpRes.statusCode) else {
                let err = try? JSONDecoder().decode(TvDeviceErrorResponse.self, from: data)
                recoveryError = err?.error ?? "Recovery failed (HTTP \(httpRes.statusCode))"
                return false
            }

            var reg = try JSONDecoder().decode(TvDeviceRegistration.self, from: data)
            guard let cred = reg.credential, !cred.isEmpty else {
                recoveryError = "Recovery response missing credential."
                return false
            }

            reg.v1Bound = true
            self.ownerLock = reg.ownerLock ?? false
            self.saveRegistration(reg, persistCredential: true)
            self.playlistsLocked = false
            self.conflictBanner = nil
            self.isTransferModalOpen = false
            self.bootView = reg.isExpired ? .expired : .home
            await self.syncDevice()
            return true
        } catch {
            recoveryError = error.localizedDescription
            return false
        }
    }

    private func showAutoRestoreNotice(_ message: String) {
        self.autoRestoreNotice = message
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 8_000_000_000)
            if self?.autoRestoreNotice == message {
                self?.autoRestoreNotice = nil
            }
        }
    }

    @discardableResult
    public func setOwnerLock(_ locked: Bool) async -> Bool {
        guard let cred = activeCredential ?? registration?.credential, !cred.isEmpty else {
            ownerLockError = "Device is not registered yet."
            return false
        }
        guard let url = URL(string: "\(Self.endpoint)/api/v1/device/owner-lock") else { return false }
        ownerLockLoading = true
        ownerLockError = nil
        defer { ownerLockLoading = false }

        var request = URLRequest(url: url)
        request.httpMethod = "PATCH"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(cred)", forHTTPHeaderField: "Authorization")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["ownerLock": locked])

        do {
            let (data, response) = try await session.data(for: request)
            guard let httpRes = response as? HTTPURLResponse else { return false }
            if httpRes.statusCode == 401 {
                activeCredential = nil
                ownerLockError = "Session expired. Re-verifying device..."
                await registerDevice()
                return false
            }
            guard (200...299).contains(httpRes.statusCode) else {
                let err = try? JSONDecoder().decode(TvDeviceErrorResponse.self, from: data)
                ownerLockError = err?.error ?? "Failed to update lock (HTTP \(httpRes.statusCode))"
                return false
            }
            let decoded = (try? JSONDecoder().decode(TvOwnerLockResponse.self, from: data))
            let confirmed = decoded?.ownerLock ?? locked
            self.ownerLock = confirmed
            if var reg = self.registration {
                reg.ownerLock = confirmed
                self.saveRegistration(reg, persistCredential: false)
            }
            return true
        } catch {
            ownerLockError = error.localizedDescription
            return false
        }
    }

    public func syncDevice() async {
        if playlistsLocked || bootView == .recovery || bootView == .retry {
            return
        }
        if activeCredential == nil || (activeCredential ?? "").isEmpty {
            await registerDevice()
        }

        guard var reg = registration,
              let credential = activeCredential ?? reg.credential,
              !credential.isEmpty,
              !playlistsLocked else {
            self.syncMessage = "Device not registered."
            return
        }

        self.isSyncing = true
        self.syncMessage = "Syncing with Yestream Cloud…"

        guard let url = URL(string: "\(Self.endpoint)/api/v1/device/sync") else {
            self.isSyncing = false
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let devId = reg.deviceId {
            request.setValue(devId, forHTTPHeaderField: "x-device-id")
        }

        do {
            let (data, response) = try await session.data(for: request)
            if let httpRes = response as? HTTPURLResponse {
                if (200...299).contains(httpRes.statusCode) {
                    let syncResp = try JSONDecoder().decode(TvSyncResponse.self, from: data)

                    let newStatus = syncResp.entitlement?.status ?? syncResp.device?.status ?? syncResp.status ?? (reg.status ?? "trial")
                    let newPlan = syncResp.entitlement?.plan ?? syncResp.device?.plan ?? syncResp.plan ?? (reg.plan ?? "TRIAL")
                    let newExpiry = syncResp.entitlement?.expiresAt ?? syncResp.device?.expiresAt ?? syncResp.expiresAt ?? (reg.expiresAt ?? "")

                    reg.status = newStatus
                    reg.plan = newPlan
                    reg.expiresAt = newExpiry
                    if let allowed = syncResp.entitlement?.accessAllowed ?? syncResp.accessAllowed {
                        reg.accessAllowed = allowed
                    }
                    if let rem = syncResp.entitlement?.remainingDays ?? syncResp.remainingDays {
                        reg.remainingDays = rem
                    }
                    if let act = syncResp.activateUrl {
                        reg.activateUrl = act
                    }
                    if let st = syncResp.serverTime { reg.serverTime = st }
                    if let portal = syncResp.portalLoginUrl ?? syncResp.device?.portalLoginUrl {
                        reg.portalLoginUrl = portal
                    }
                    if let syncedLock = syncResp.device?.ownerLock ?? syncResp.ownerLock {
                        reg.ownerLock = syncedLock
                        self.ownerLock = syncedLock
                    }
                    reg.playlists = syncResp.playlists
                    reg.credential = credential
                    self.saveRegistration(reg, persistCredential: false)
                    self.bootView = reg.isExpired ? .expired : .home

                    // Reconcile and activate playlists
                    if let cloudLists = syncResp.playlists, !cloudLists.isEmpty {
                        var localPlaylists: [Playlist] = []
                        for cp in cloudLists {
                            let rawUrl = cp.url ?? cp.host ?? ""
                            let (u, pass) = XtreamService.extractCredentials(from: rawUrl, user: cp.username, pass: cp.password)
                            
                            // If credentials exist (either in URL or fields), treat as Xtream with clean host URL
                            let isXtream = !u.isEmpty || cp.type.lowercased() == "xtream"
                            let cleanUrl = isXtream ? XtreamService.normalizeServerUrl(rawUrl) : rawUrl
                            let type: PlaylistType = isXtream ? .xtream : .m3u

                            let p = Playlist(
                                id: cp.id,
                                name: cp.name.isEmpty ? (isXtream ? "Xtream Service" : "Cloud Playlist") : cp.name,
                                type: type,
                                url: cleanUrl,
                                username: isXtream ? (u.isEmpty ? nil : u) : nil,
                                password: isXtream ? (pass.isEmpty ? nil : pass) : nil
                            )
                            localPlaylists.append(p)
                        }

                        AppState.shared.playlists = localPlaylists
                        if AppState.shared.activePlaylistId == nil || !localPlaylists.contains(where: { $0.id == AppState.shared.activePlaylistId }) {
                            AppState.shared.activePlaylistId = localPlaylists.first?.id
                        }
                        AppState.shared.savePlaylists()

                        Task {
                            await AppState.shared.loadActivePlaylistCatalog(forceRefresh: false)
                        }

                        self.syncMessage = "Synced! \(localPlaylists.count) playlist(s) connected."
                    } else {
                        self.syncMessage = "Synced! Device is \(newStatus.uppercased()). No playlists in cloud."
                    }
                } else if httpRes.statusCode == 401 {
                    print("Bearer credential expired or rejected (401). Re-authenticating...")
                    self.activeCredential = nil
                    await self.registerDevice()
                } else {
                    self.syncMessage = "Sync returned error code: \(httpRes.statusCode)"
                }
            }
        } catch {
            print("Sync Error: \(error)")
            self.syncMessage = "Sync failed. Check internet connection."
        }

        self.isSyncing = false
        try? await Task.sleep(nanoseconds: 3_500_000_000)
        self.syncMessage = ""
    }

    public func deletePlaylistFromCloud(id: String) async {
        guard !playlistsLocked, let reg = registration, let credential = activeCredential ?? reg.credential, !credential.isEmpty else {
            return
        }
        guard let url = URL(string: "\(Self.endpoint)/api/v1/device/playlists/\(id)") else {
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization")
        if let devId = reg.deviceId {
            request.setValue(devId, forHTTPHeaderField: "x-device-id")
        }

        do {
            let (data, response) = try await session.data(for: request)
            if let httpRes = response as? HTTPURLResponse {
                print("[CloudSync] DELETE playlist \(id) status: \(httpRes.statusCode)")
                if !(200...299).contains(httpRes.statusCode) {
                    if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                       let err = json["error"] as? String {
                        print("[CloudSync] DELETE error body: \(err)")
                        self.syncMessage = "Cloud notice: \(err)"
                    } else if let errStr = String(data: data, encoding: .utf8) {
                        print("[CloudSync] DELETE error body: \(errStr)")
                        self.syncMessage = "Cloud delete failed: \(httpRes.statusCode)"
                    }
                    try? await Task.sleep(nanoseconds: 4_000_000_000)
                    self.syncMessage = ""
                }
            }
        } catch {
            print("[CloudSync] DELETE playlist error: \(error)")
        }
    }

    public func pushPlaylistToCloud(_ playlist: Playlist) async {
        guard !playlistsLocked, let reg = registration, let credential = activeCredential ?? reg.credential, !credential.isEmpty else {
            return
        }
        guard let url = URL(string: "\(Self.endpoint)/api/v1/device/playlists") else {
            return
        }

        var payload: [String: Any] = [
            "name": playlist.name,
            "type": playlist.type == .xtream ? "xtream" : "m3u"
        ]
        if playlist.id.starts(with: "pl_") {
            payload["id"] = playlist.id
        }
        if playlist.type == .xtream {
            payload["host"] = playlist.url
            payload["username"] = playlist.username ?? ""
            payload["password"] = playlist.password ?? ""
            if let u = playlist.username, let p = playlist.password {
                payload["url"] = "\(playlist.url)/get.php?username=\(u)&password=\(p)&type=m3u_plus"
            }
        } else {
            payload["url"] = playlist.url
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let devId = reg.deviceId {
            request.setValue(devId, forHTTPHeaderField: "x-device-id")
        }

        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: payload)
            let (_, response) = try await session.data(for: request)
            if let httpRes = response as? HTTPURLResponse {
                print("[CloudSync] POST playlist status: \(httpRes.statusCode)")
            }
        } catch {
            print("[CloudSync] Push playlist error: \(error)")
        }
    }

    public func updatePlaylistOnCloud(_ playlist: Playlist) async {
        guard !playlistsLocked, let reg = registration, let credential = activeCredential ?? reg.credential, !credential.isEmpty else {
            return
        }
        guard let url = URL(string: "\(Self.endpoint)/api/v1/device/playlists/\(playlist.id)") else {
            return
        }

        var payload: [String: Any] = [
            "name": playlist.name,
            "type": playlist.type == .xtream ? "xtream" : "m3u"
        ]
        if playlist.type == .xtream {
            payload["host"] = playlist.url
            payload["xtreamHost"] = playlist.url
            payload["username"] = playlist.username ?? ""
            payload["xtreamUser"] = playlist.username ?? ""
            payload["password"] = playlist.password ?? ""
            payload["xtreamPass"] = playlist.password ?? ""
            if let u = playlist.username, let p = playlist.password {
                payload["url"] = "\(playlist.url)/get.php?username=\(u)&password=\(p)&type=m3u_plus"
            }
        } else {
            payload["url"] = playlist.url
        }

        var request = URLRequest(url: url)
        request.httpMethod = "PATCH"
        request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let devId = reg.deviceId {
            request.setValue(devId, forHTTPHeaderField: "x-device-id")
        }

        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: payload)
            let (_, response) = try await session.data(for: request)
            if let httpRes = response as? HTTPURLResponse {
                print("[CloudSync] PATCH playlist status: \(httpRes.statusCode)")
            }
        } catch {
            print("[CloudSync] PATCH playlist error: \(error)")
        }
    }
}
