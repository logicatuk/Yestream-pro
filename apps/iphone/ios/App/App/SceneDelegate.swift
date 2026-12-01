import UIKit
import Capacitor
import Security
import WebKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = PlayerViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    private var requestedLaunchOrientation = false

    func sceneDidBecomeActive(_ scene: UIScene) {
        guard !requestedLaunchOrientation, UIDevice.current.userInterfaceIdiom == .phone,
              let windowScene = scene as? UIWindowScene else { return }
        requestedLaunchOrientation = true
        if #available(iOS 16.0, *) {
            windowScene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape))
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

private final class PlayerViewController: CAPBridgeViewController {
    private var yestreamScriptHandler: YestreamDeviceScriptHandler?

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        UIDevice.current.userInterfaceIdiom == .phone ? .landscape : .all
    }

    override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation {
        UIDevice.current.userInterfaceIdiom == .phone ? .landscapeRight : super.preferredInterfaceOrientationForPresentation
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView else { return }
        let handler = YestreamDeviceScriptHandler(webView: webView)
        yestreamScriptHandler = handler
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "YestreamDevice")
        webView.configuration.userContentController.add(handler, name: "YestreamDevice")
        // WebKit moves the web view into a separate window for element fullscreen.
        // Keep the controller's root in place throughout that transition.
        let container = UIView()
        container.backgroundColor = .systemBackground
        view = container
        container.addSubview(webView)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if let webView, webView.superview === view {
            webView.frame = view.safeAreaLayoutGuide.layoutFrame
        }
    }
}

private enum YestreamKeychain {
    static let service = "com.yestream.player.ios.device"
    static let uuidAccount = "hardware_uuid"
    static let credentialAccount = "credential"
    static let macAccount = "mac"
    static let key6Account = "key6"

    static func readString(account: String) -> (value: String?, status: OSStatus) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data,
              let str = String(data: data, encoding: .utf8) else {
            return (nil, status)
        }
        return (str, status)
    }

    @discardableResult
    static func writeString(_ value: String?, account: String) -> OSStatus {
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

    static func getOrCreateHardwareUuid() -> (rawOsId: String?, error: String?) {
        let existing = readString(account: uuidAccount)
        if let val = existing.value, !val.isEmpty {
            return (val, nil)
        }
        if existing.status != errSecItemNotFound && existing.status != errSecSuccess {
            return (nil, "Keychain read error: \(existing.status)")
        }
        let fresh = UUID().uuidString.lowercased()
        let writeStatus = writeString(fresh, account: uuidAccount)
        if writeStatus != errSecSuccess {
            return (nil, "Keychain write error: \(writeStatus)")
        }
        return (fresh, nil)
    }
}

private final class YestreamDeviceScriptHandler: NSObject, WKScriptMessageHandler {
    private weak var webView: WKWebView?

    init(webView: WKWebView) {
        self.webView = webView
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String,
              let requestId = body["requestId"] as? String else { return }

        var response: [String: Any] = [
            "type": "yestreamDeviceReply",
            "requestId": requestId,
        ]

        switch action {
        case "getHardwareId":
            let res = YestreamKeychain.getOrCreateHardwareUuid()
            response["rawOsId"] = res.rawOsId ?? NSNull()
            if let err = res.error { response["error"] = err }
        case "loadDeviceCredential":
            let cred = YestreamKeychain.readString(account: YestreamKeychain.credentialAccount).value
            let mac = YestreamKeychain.readString(account: YestreamKeychain.macAccount).value
            let key6 = YestreamKeychain.readString(account: YestreamKeychain.key6Account).value
            response["credential"] = cred ?? NSNull()
            response["mac"] = mac ?? NSNull()
            response["key6"] = key6 ?? NSNull()
            response["encrypted"] = true
        case "saveDeviceCredential":
            let payload = body["payload"] as? [String: Any] ?? [:]
            if payload.keys.contains("credential") {
                YestreamKeychain.writeString(payload["credential"] as? String, account: YestreamKeychain.credentialAccount)
            }
            if payload.keys.contains("mac") {
                YestreamKeychain.writeString(payload["mac"] as? String, account: YestreamKeychain.macAccount)
            }
            if payload.keys.contains("key6") {
                YestreamKeychain.writeString(payload["key6"] as? String, account: YestreamKeychain.key6Account)
            }
            response["ok"] = true
        default:
            response["error"] = "Unknown action"
        }

        guard let jsonData = try? JSONSerialization.data(withJSONObject: response),
              let jsonStr = String(data: jsonData, encoding: .utf8) else { return }

        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(
                "window.__yestreamNativeDeviceReply && window.__yestreamNativeDeviceReply(\(jsonStr));",
                completionHandler: nil
            )
        }
    }
}
