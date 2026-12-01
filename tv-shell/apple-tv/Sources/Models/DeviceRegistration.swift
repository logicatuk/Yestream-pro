import Foundation
import CryptoKit
import Security
import UIKit

public enum TvBootView: Equatable {
    case loading
    case home
    case recovery
    case expired
    case conflict
    case decommissioned
    case retry
}

public struct TvCloudPlaylist: Codable, Identifiable {
    public let id: String
    public let name: String
    public let type: String // "m3u" | "xtream" | "stalker"
    public let url: String?
    public let host: String?
    public let username: String?
    public let password: String?
}

public struct TvDeviceData: Codable {
    public let id: String?
    public let deviceId: String?
    public let mac: String?
    public let key6: String?
    public let deviceKey: String?
    public let status: String?
    public let plan: String?
    public let expiresAt: String?
    public let accessAllowed: Bool?
    public let remainingDays: Int?
    public let ownerLock: Bool?
    public let portalLoginUrl: String?
}

public struct TvEntitlementData: Codable {
    public let status: String?
    public let plan: String?
    public let expiresAt: String?
    public let accessAllowed: Bool?
    public let remainingDays: Int?
    public let offlineLeaseSignature: String?
}

public struct TvBrandingData: Codable {
    public let brandName: String?
    public let primaryColor: String?
    public let contactEmail: String?
}

public struct TvSyncResponse: Codable {
    public let serverTime: String?
    public let status: String?
    public let plan: String?
    public let expiresAt: String?
    public let accessAllowed: Bool?
    public let remainingDays: Int?
    public let ownerLock: Bool?
    public let portalLoginUrl: String?
    public let activateUrl: String?
    public let device: TvDeviceData?
    public let entitlement: TvEntitlementData?
    public let playlists: [TvCloudPlaylist]?
    public let branding: TvBrandingData?
}

public struct TvOwnerLockResponse: Codable {
    public let ownerLock: Bool
    public let updatedAt: String?
}

public struct TvDeviceErrorResponse: Codable {
    public let error: String?
    public let code: String?
    public let recoveryPortalUrl: String?
    public let activateUrl: String?
}

public struct TvDeviceRegistration: Codable {
    public var deviceId: String?
    public var mac: String
    public var key6: String?
    public var deviceKey: String?
    public var credential: String?
    public var status: String? // "trial" | "active" | "expired" | "suspended"
    public var plan: String?
    public var expiresAt: String?
    public var serverTime: String?
    public var accessAllowed: Bool?
    public var remainingDays: Int?
    public var ownerLock: Bool?
    public var recoveredAuto: Bool?
    public var requiresRecovery: Bool?
    public var playlistsLocked: Bool?
    public var recoveryMessage: String?
    public var portalLoginUrl: String?
    public var recoveryPortalUrl: String?
    public var activateUrl: String?
    public var matchRule: String?
    public var playlists: [TvCloudPlaylist]?
    public var v1Bound: Bool?

    public var isExpired: Bool {
        if requiresRecovery == true || status == "decommissioned" { return false }
        if let allowed = accessAllowed { return !allowed }
        let st = status ?? ""
        let pl = plan ?? ""
        if st == "expired" || st == "suspended" { return true }
        if pl == "FOREVER" || pl == "LIFETIME" { return false }
        if let exp = expiresAt, let stTime = serverTime,
           let expDate = ISO8601DateFormatter().date(from: exp),
           let nowDate = ISO8601DateFormatter().date(from: stTime) {
            return expDate <= nowDate
        }
        return false
    }
}

public enum TvDeviceKeychain {
    private static let service = "com.yestream.tv.device"
    public static let uuidAccount = "hardware_uuid"
    public static let credentialAccount = "credential"
    public static let macAccount = "mac"
    public static let key6Account = "key6"

    public static func readString(account: String) -> (value: String?, status: OSStatus) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess,
              let data = result as? Data,
              let str = String(data: data, encoding: .utf8) else {
            return (nil, status)
        }
        return (str, status)
    }

    @discardableResult
    public static func writeString(_ value: String?, account: String) -> OSStatus {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        guard let value, !value.isEmpty, let data = value.data(using: .utf8) else {
            return SecItemDelete(query as CFDictionary)
        }
        let update: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var addQuery = query
            addQuery[kSecValueData as String] = data
            addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            return SecItemAdd(addQuery as CFDictionary, nil)
        }
        return status
    }

    public static func getOrCreateHardwareUuid() -> (rawOsId: String?, error: String?) {
        let existing = readString(account: uuidAccount)
        if let val = existing.value, !val.isEmpty {
            return (val, nil)
        }
        if existing.status != errSecItemNotFound && existing.status != errSecSuccess {
            return (nil, "Keychain read error (\(existing.status))")
        }
        let fresh = UUID().uuidString.lowercased()
        let writeStatus = writeString(fresh, account: uuidAccount)
        if writeStatus != errSecSuccess {
            return (nil, "Keychain write error (\(writeStatus))")
        }
        return (fresh, nil)
    }
}

public enum TvIdentityDerivation {
    private static let invalidLiterals: Set<String> = [
        "9774d56d682e549c",
        "unknown",
        "null",
        "none",
        "n/a",
        "undefined",
        "invalid",
    ]

    public static func normalizeRawOsId(_ raw: String?) -> String? {
        guard let raw else { return nil }
        var normalized = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if normalized.hasPrefix("{") { normalized.removeFirst() }
        if normalized.hasSuffix("}") { normalized.removeLast() }
        normalized = normalized.lowercased()
        guard normalized.count >= 4 else { return nil }
        if invalidLiterals.contains(normalized) { return nil }
        if normalized.range(of: "^0+([-:]0+)*$", options: .regularExpression) != nil {
            return nil
        }
        return normalized
    }

    public static func deriveV1TvosIdentity() -> (ok: Bool, hardwareFingerprint: String?, hwidStrength: String, error: String?) {
        let uuidRes = TvDeviceKeychain.getOrCreateHardwareUuid()
        guard let normalized = normalizeRawOsId(uuidRes.rawOsId) else {
            return (false, nil, "weak", uuidRes.error ?? "tvOS Keychain UUID unavailable")
        }
        let canonical = "yestream:v1:tvos:\(normalized)"
        let digest = SHA256.hash(data: Data(canonical.utf8))
        let hex = digest.map { String(format: "%02x", $0) }.joined()
        return (true, "v1:\(hex)", "strong", nil)
    }

    public static func normalizeMacInput(_ raw: String) -> String {
        let allowed = raw.uppercased().filter { ("0"..."9").contains($0) || ("A"..."F").contains($0) }
        if allowed.count == 12 {
            return stride(from: 0, to: 12, by: 2).map { offset in
                let start = allowed.index(allowed.startIndex, offsetBy: offset)
                let end = allowed.index(start, offsetBy: 2)
                return String(allowed[start..<end])
            }.joined(separator: ":")
        }
        return raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
    }

    public static func formatMacAddressInput(_ raw: String) -> String {
        let allowed = String(raw.uppercased().filter { ("0"..."9").contains($0) || ("A"..."F").contains($0) }.prefix(12))
        var groups: [String] = []
        var idx = allowed.startIndex
        while idx < allowed.endIndex {
            let nextIdx = allowed.index(idx, offsetBy: 2, limitedBy: allowed.endIndex) ?? allowed.endIndex
            groups.append(String(allowed[idx..<nextIdx]))
            idx = nextIdx
        }
        return groups.joined(separator: ":")
    }

    public static func isValidMacAddress(_ raw: String) -> Bool {
        let normalized = normalizeMacInput(raw)
        return normalized.range(of: "^([0-9A-F]{2}:){5}[0-9A-F]{2}$", options: .regularExpression) != nil
    }

    public static func sanitizeKey6Input(_ raw: String) -> String {
        String(raw.filter(\.isNumber).prefix(6))
    }

    public static func isValidKey6(_ raw: String) -> Bool {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.count == 6 && trimmed.allSatisfy(\.isNumber)
    }
}
