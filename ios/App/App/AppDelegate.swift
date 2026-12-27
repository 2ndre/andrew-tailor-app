import UIKit
import WebKit
import Capacitor
import UserNotifications
import BackgroundTasks
import AVFoundation
import Photos
import Contacts
import LocalAuthentication

@objc(AndrewBridgeViewController)
class AndrewBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        if let bridge = self.bridge, bridge.plugin(withName: "IosNativeBridge") == nil {
            bridge.registerPluginInstance(IosNativeBridgePlugin())
        }
        if let wv = self.webView {
            wv.allowsBackForwardNavigationGestures = false
            wv.scrollView.contentInsetAdjustmentBehavior = .never
            wv.isOpaque = false
            let savedHex = UserDefaults.standard.string(forKey: IosNativeBridgePlugin.splashBgDefaultsKey) ?? "#0f172a"
            let bgColor = IosNativeBridgePlugin.colorFromHex(savedHex) ?? UIColor(red: 15.0 / 255.0, green: 23.0 / 255.0, blue: 42.0 / 255.0, alpha: 1.0)
            wv.backgroundColor = bgColor
            wv.scrollView.backgroundColor = bgColor
            self.view.backgroundColor = bgColor
            self.setNeedsStatusBarAppearanceUpdate()
        }
    }

    override open var preferredStatusBarStyle: UIStatusBarStyle {
        let savedHex = UserDefaults.standard.string(forKey: IosNativeBridgePlugin.splashBgDefaultsKey) ?? "#0f172a"
        if IosNativeBridgePlugin.isLightHexColor(savedHex) {
            if #available(iOS 13.0, *) {
                return .darkContent
            }
            return .default
        }
        return .lightContent
    }
}

@objc(IosNativeBridgePlugin)
public class IosNativeBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "IosNativeBridgePlugin"
    public let jsName = "IosNativeBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "printHTML", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveImageToGallery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumePendingShortcut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateDynamicShortcuts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkRuntimePermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestRuntimePermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPhoneContacts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadgeCount", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareImageToWhatsApp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareImagesToWhatsApp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openWhatsAppChat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBrandingColors", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setMainLauncherIcon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkBrandingPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveCloudCredentials", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStoredCloudCredentials", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearCloudCredentials", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getBiometricCapabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "verifyBiometric", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSecuritySettings", returnType: CAPPluginReturnPromise)
    ]

    static let pendingShortcutDefaultsKey = "andrew_ios_pending_shortcut_v1"
    static let splashBgDefaultsKey = "andrew_ios_splash_bg_color_v1"
    static let logoBgDefaultsKey = "andrew_ios_logo_bg_color_v1"
    static let logoMaskDefaultsKey = "andrew_ios_logo_mask_color_v1"
    static let cloudCredentialsDefaultsKey = "andrew_ios_cloud_credentials_v1"

    static func isLightHexColor(_ hex: String) -> Bool {
        var clean = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.hasPrefix("#") { clean.removeFirst() }
        guard clean.count == 6, let rgb = UInt64(clean, radix: 16) else { return false }
        let r = Double((rgb & 0xFF0000) >> 16)
        let g = Double((rgb & 0x00FF00) >> 8)
        let b = Double(rgb & 0x0000FF)
        return (0.299 * r + 0.587 * g + 0.114 * b) > 170.0
    }

    static func hexToRgbInt(_ hex: String) -> (Int, Int, Int)? {
        var clean = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.hasPrefix("#") { clean.removeFirst() }
        guard clean.count == 6, let rgb = UInt64(clean, radix: 16) else { return nil }
        return (Int((rgb & 0xFF0000) >> 16), Int((rgb & 0x00FF00) >> 8), Int(rgb & 0x0000FF))
    }

    static func colorDistanceSq(_ c1: (Int, Int, Int), _ c2: (Int, Int, Int)) -> Double {
        let dr = Double(c1.0 - c2.0)
        let dg = Double(c1.1 - c2.1)
        let db = Double(c1.2 - c2.2)
        return dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114
    }

    static func resolveBestIosAlternateIconName(logoBgColor: String, splashBgColor: String, logoMaskColor: String) -> String? {
        let cleanLogoBg = logoBgColor.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let cleanSplashBg = splashBgColor.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let rawMask = logoMaskColor.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        let maskPresets: [(String, String)] = [
            ("gold", "#fbbf24"), ("silver", "#cbd5e1"), ("rose_gold", "#fb7185"),
            ("emerald", "#10b981"), ("bronze", "#d97706"), ("royal_blue", "#3b82f6"),
            ("white", "#ffffff"), ("black", "#000000")
        ]
        var maskId = "gold"
        if maskPresets.contains(where: { $0.0 == rawMask }) {
            maskId = rawMask
        } else if let target = hexToRgbInt(rawMask) {
            var bestDist = Double.greatestFiniteMagnitude
            for (id, hex) in maskPresets {
                if let rep = hexToRgbInt(hex) {
                    let d = colorDistanceSq(target, rep)
                    if d < bestDist { bestDist = d; maskId = id }
                }
            }
        }

        let logoBgIsDefault = cleanLogoBg.isEmpty || cleanLogoBg == "transparent"
        let splashBgIsDefault = cleanSplashBg.isEmpty || cleanSplashBg == "#0f172a"
        if logoBgIsDefault && splashBgIsDefault && maskId == "gold" {
            return nil // Primary AppIcon
        }

        let tileBg = hexToRgbInt(cleanLogoBg) != nil
            ? cleanLogoBg
            : (hexToRgbInt(cleanSplashBg) != nil ? cleanSplashBg : "#0f172a")

        let maskMap: [String: String] = [
            "silver": "IconMaskSilver",
            "rose_gold": "IconMaskRoseGold",
            "emerald": "IconMaskEmerald",
            "bronze": "IconMaskBronze",
            "royal_blue": "IconMaskRoyalBlue",
            "white": "IconMaskWhite",
            "black": "IconMaskBlack"
        ]
        if maskId != "gold", let maskIcon = maskMap[maskId] {
            if logoBgIsDefault ||
               (maskId == "black" && tileBg == "#ffffff") ||
               (maskId != "black" && (tileBg == "#0f172a" || tileBg == "#020617" || tileBg == "#000000" || tileBg == "#1e293b")) {
                return maskIcon
            }
        }

        let bgPresets: [(String, String)] = [
            ("IconBgNavy", "#0f172a"), ("IconBgMidnight", "#020617"), ("IconBgBlack", "#000000"),
            ("IconBgSlate", "#1e293b"), ("IconBgIndigo", "#1e1b4b"), ("IconBgEmerald", "#062c21"),
            ("IconBgAmber", "#451a03"), ("IconBgStone", "#1c1917"), ("IconBgCream", "#fef3c7"),
            ("IconBgWhite", "#ffffff")
        ]
        if let exact = bgPresets.first(where: { $0.1 == tileBg }) {
            return exact.0
        }
        if let targetRgb = hexToRgbInt(tileBg) {
            var bestDist = Double.greatestFiniteMagnitude
            var bestName = "IconBgNavy"
            for (name, hex) in bgPresets {
                if let c = hexToRgbInt(hex) {
                    let d = colorDistanceSq(targetRgb, c)
                    if d < bestDist { bestDist = d; bestName = name }
                }
            }
            return bestName
        }
        return "IconBgNavy"
    }

    static func colorFromHex(_ hex: String) -> UIColor? {
        var clean = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.hasPrefix("#") {
            clean.removeFirst()
        }
        guard clean.count == 6, let rgb = UInt64(clean, radix: 16) else {
            return nil
        }
        let r = CGFloat((rgb & 0xFF0000) >> 16) / 255.0
        let g = CGFloat((rgb & 0x00FF00) >> 8) / 255.0
        let b = CGFloat(rgb & 0x0000FF) / 255.0
        return UIColor(red: r, green: g, blue: b, alpha: 1.0)
    }

    @objc func setBrandingColors(_ call: CAPPluginCall) {
        let splashHex = (call.getString("splashBgColor") ?? "#0f172a").trimmingCharacters(in: .whitespacesAndNewlines)
        let logoBgHex = (call.getString("logoBgColor") ?? UserDefaults.standard.string(forKey: IosNativeBridgePlugin.logoBgDefaultsKey) ?? "transparent").trimmingCharacters(in: .whitespacesAndNewlines)
        let logoMask = (call.getString("logoMaskColor") ?? UserDefaults.standard.string(forKey: IosNativeBridgePlugin.logoMaskDefaultsKey) ?? "gold").trimmingCharacters(in: .whitespacesAndNewlines)

        UserDefaults.standard.set(logoBgHex, forKey: IosNativeBridgePlugin.logoBgDefaultsKey)
        UserDefaults.standard.set(logoMask, forKey: IosNativeBridgePlugin.logoMaskDefaultsKey)

        if let color = IosNativeBridgePlugin.colorFromHex(splashHex) {
            UserDefaults.standard.set(splashHex, forKey: IosNativeBridgePlugin.splashBgDefaultsKey)
            UserDefaults.standard.synchronize()
            DispatchQueue.main.async {
                if let vc = self.bridge?.viewController {
                    vc.view.backgroundColor = color
                    vc.view.window?.backgroundColor = color
                    vc.setNeedsStatusBarAppearanceUpdate()
                }
                if let wv = self.bridge?.webView {
                    wv.backgroundColor = color
                    wv.scrollView.backgroundColor = color
                }
                call.resolve([
                    "updated": true,
                    "splashBgColor": splashHex,
                    "logoBgColor": logoBgHex,
                    "logoMaskColor": logoMask
                ])
            }
        } else {
            UserDefaults.standard.synchronize()
            call.resolve(["updated": false])
        }
    }

    @objc func setMainLauncherIcon(_ call: CAPPluginCall) {
        let logoBgColor = (call.getString("logoBgColor") ?? "transparent").trimmingCharacters(in: .whitespacesAndNewlines)
        let splashBgColor = (call.getString("splashBgColor") ?? "#0f172a").trimmingCharacters(in: .whitespacesAndNewlines)
        let logoMaskColor = (call.getString("logoMaskColor") ?? "gold").trimmingCharacters(in: .whitespacesAndNewlines)

        UserDefaults.standard.set(logoBgColor, forKey: IosNativeBridgePlugin.logoBgDefaultsKey)
        UserDefaults.standard.set(logoMaskColor, forKey: IosNativeBridgePlugin.logoMaskDefaultsKey)
        if let color = IosNativeBridgePlugin.colorFromHex(splashBgColor) {
            UserDefaults.standard.set(splashBgColor, forKey: IosNativeBridgePlugin.splashBgDefaultsKey)
            DispatchQueue.main.async {
                if let vc = self.bridge?.viewController {
                    vc.view.backgroundColor = color
                    vc.view.window?.backgroundColor = color
                    vc.setNeedsStatusBarAppearanceUpdate()
                }
                if let wv = self.bridge?.webView {
                    wv.backgroundColor = color
                    wv.scrollView.backgroundColor = color
                }
            }
        }
        UserDefaults.standard.synchronize()

        DispatchQueue.main.async {
            guard UIApplication.shared.supportsAlternateIcons else {
                call.resolve([
                    "supported": false,
                    "updated": false,
                    "splashBgColor": splashBgColor,
                    "error": "الجهاز أو إصدار iOS لا يدعم تغيير أيقونة التطبيق برمجياً."
                ])
                return
            }

            let targetName = IosNativeBridgePlugin.resolveBestIosAlternateIconName(
                logoBgColor: logoBgColor,
                splashBgColor: splashBgColor,
                logoMaskColor: logoMaskColor
            )
            let currentName = UIApplication.shared.alternateIconName

            if currentName == targetName {
                call.resolve([
                    "supported": true,
                    "updated": true,
                    "changed": false,
                    "alternateIconName": targetName ?? "AppIcon",
                    "currentIconName": currentName ?? "AppIcon",
                    "splashBgColor": splashBgColor
                ])
                return
            }

            UIApplication.shared.setAlternateIconName(targetName) { error in
                DispatchQueue.main.async {
                    if let error = error {
                        call.resolve([
                            "supported": true,
                            "updated": false,
                            "changed": false,
                            "alternateIconName": targetName ?? "AppIcon",
                            "currentIconName": UIApplication.shared.alternateIconName ?? "AppIcon",
                            "splashBgColor": splashBgColor,
                            "error": error.localizedDescription
                        ])
                    } else {
                        call.resolve([
                            "supported": true,
                            "updated": true,
                            "changed": true,
                            "alternateIconName": targetName ?? "AppIcon",
                            "currentIconName": UIApplication.shared.alternateIconName ?? "AppIcon",
                            "splashBgColor": splashBgColor
                        ])
                    }
                }
            }
        }
    }

    @objc func checkBrandingPermissions(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let splash = UserDefaults.standard.string(forKey: IosNativeBridgePlugin.splashBgDefaultsKey) ?? "#0f172a"
            let logoBg = UserDefaults.standard.string(forKey: IosNativeBridgePlugin.logoBgDefaultsKey) ?? "transparent"
            let logoMask = UserDefaults.standard.string(forKey: IosNativeBridgePlugin.logoMaskDefaultsKey) ?? "gold"
            call.resolve([
                "supportsAlternateIcons": UIApplication.shared.supportsAlternateIcons,
                "currentIconName": UIApplication.shared.alternateIconName ?? "AppIcon",
                "statusBarDynamic": true,
                "splashBgColor": splash,
                "logoBgColor": logoBg,
                "logoMaskColor": logoMask
            ])
        }
    }

    @objc func printHTML(_ call: CAPPluginCall) {
        let htmlContent = call.getString("html") ?? ""
        let title = (call.getString("title") ?? "أندرو - طباعة").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !htmlContent.isEmpty else {
            call.reject("Empty HTML content")
            return
        }

        DispatchQueue.main.async {
            let printController = UIPrintInteractionController.shared
            let printInfo = UIPrintInfo(dictionary: nil)
            printInfo.outputType = .general
            printInfo.jobName = title.isEmpty ? "AndrewPrintJob" : title
            printController.printInfo = printInfo

            let formatter = UIMarkupTextPrintFormatter(markupText: htmlContent)
            formatter.perPageContentInsets = UIEdgeInsets(top: 8, left: 8, bottom: 8, right: 8)
            printController.printFormatter = formatter

            let completion: UIPrintInteractionController.CompletionHandler = { _, completed, error in
                if let error = error {
                    call.reject(error.localizedDescription)
                } else {
                    call.resolve(["printed": completed])
                }
            }

            if UIDevice.current.userInterfaceIdiom == .pad, let rootView = self.bridge?.viewController?.view {
                let rect = CGRect(x: rootView.bounds.midX, y: rootView.bounds.midY, width: 1, height: 1)
                printController.present(from: rect, in: rootView, animated: true, completionHandler: completion)
            } else {
                printController.present(animated: true, completionHandler: completion)
            }
        }
    }

    @objc func saveImageToGallery(_ call: CAPPluginCall) {
        let rawBase64 = call.getString("imageBase64") ?? ""
        let cleanBase64: String
        if let commaIndex = rawBase64.firstIndex(of: ","), rawBase64.hasPrefix("data:image") {
            cleanBase64 = String(rawBase64[rawBase64.index(after: commaIndex)...])
        } else {
            cleanBase64 = rawBase64
        }

        guard let data = Data(base64Encoded: cleanBase64, options: .ignoreUnknownCharacters),
              let image = UIImage(data: data) else {
            call.resolve(["saved": false, "error": "Invalid image data"])
            return
        }

        let saveAction = {
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            }) { success, error in
                DispatchQueue.main.async {
                    if success {
                        call.resolve(["saved": true, "album": "الصور (Photos)"])
                    } else {
                        call.resolve([
                            "saved": false,
                            "error": error?.localizedDescription ?? "تعذر حفظ الصورة في معرض الصور"
                        ])
                    }
                }
            }
        }

        if #available(iOS 14, *) {
            PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
                if status == .authorized || status == .limited {
                    saveAction()
                } else {
                    DispatchQueue.main.async {
                        call.resolve(["saved": false, "permissionMissing": true])
                    }
                }
            }
        } else {
            PHPhotoLibrary.requestAuthorization { status in
                if status == .authorized {
                    saveAction()
                } else {
                    DispatchQueue.main.async {
                        call.resolve(["saved": false, "permissionMissing": true])
                    }
                }
            }
        }
    }

    @objc func consumePendingShortcut(_ call: CAPPluginCall) {
        let defaults = UserDefaults.standard
        guard let rawJson = defaults.string(forKey: IosNativeBridgePlugin.pendingShortcutDefaultsKey),
              let data = rawJson.data(using: .utf8),
              let dict = try? JSONSerialization.jsonObject(with: data, options: []) as? [String: Any] else {
            call.resolve(["hasShortcut": false])
            return
        }
        defaults.removeObject(forKey: IosNativeBridgePlugin.pendingShortcutDefaultsKey)
        defaults.synchronize()
        call.resolve([
            "hasShortcut": true,
            "payload": dict
        ])
    }

    @objc func updateDynamicShortcuts(_ call: CAPPluginCall) {
        let items = call.getArray("shortcuts")?.compactMap { $0 as? [String: Any] } ?? []
        var shortcutItems: [UIApplicationShortcutItem] = []

        for item in items.prefix(4) {
            guard let action = item["action"] as? String, !action.isEmpty else { continue }
            let shortLabel = (item["shortLabel"] as? String) ?? action
            let longLabel = (item["longLabel"] as? String) ?? ""
            let iconType: UIApplicationShortcutIcon.IconType
            switch action {
            case "new_order": iconType = .add
            case "barcode": iconType = .capturePhoto
            case "pos": iconType = .confirmation
            case "quick_expense": iconType = .compose
            case "quick_note": iconType = .bookmark
            case "deliveries_today": iconType = .taskCompleted
            case "calendar": iconType = .date
            case "employees": iconType = .contact
            case "expenses": iconType = .time
            case "stats": iconType = .favorite
            case "inventory": iconType = .home
            case "customers": iconType = .contact
            case "search": iconType = .search
            case "cloud_sync": iconType = .cloud
            case "open_order": iconType = .update
            default: iconType = .task
            }
            var userInfo: [String: NSSecureCoding] = ["action": action as NSString]
            if let code = item["code"] as? String, !code.isEmpty {
                userInfo["code"] = code as NSString
            }
            let sc = UIApplicationShortcutItem(
                type: action,
                localizedTitle: shortLabel,
                localizedSubtitle: longLabel.isEmpty ? nil : longLabel,
                icon: UIApplicationShortcutIcon(type: iconType),
                userInfo: userInfo
            )
            shortcutItems.append(sc)
        }

        DispatchQueue.main.async {
            if !shortcutItems.isEmpty {
                UIApplication.shared.shortcutItems = shortcutItems
            }
            call.resolve(["updated": shortcutItems.count, "success": true])
        }
    }

    @objc func checkRuntimePermissions(_ call: CAPPluginCall) {
        let cameraStatus = AVCaptureDevice.authorizationStatus(for: .video)
        let micStatus = AVCaptureDevice.authorizationStatus(for: .audio)
        let contactsStatus = CNContactStore.authorizationStatus(for: .contacts)
        let photoStatus: PHAuthorizationStatus
        if #available(iOS 14, *) {
            photoStatus = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        } else {
            photoStatus = PHPhotoLibrary.authorizationStatus()
        }

        let laContext = LAContext()
        var bioError: NSError?
        let bioAvailable = laContext.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &bioError)
        var bioTypeStr = "none"
        switch laContext.biometryType {
        case .faceID:
            bioTypeStr = "face"
        case .touchID:
            bioTypeStr = "fingerprint"
        default:
            if #available(iOS 17.0, *), laContext.biometryType == .opticID {
                bioTypeStr = "face"
            }
        }

        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let notifGranted = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
            DispatchQueue.main.async {
                call.resolve([
                    "camera": cameraStatus == .authorized,
                    "recordAudio": micStatus == .authorized,
                    "mediaPhotos": photoStatus == .authorized || photoStatus == .limited,
                    "contacts": contactsStatus == .authorized,
                    "notificationsGranted": notifGranted,
                    "biometricAvailable": bioAvailable,
                    "biometricType": bioTypeStr
                ])
            }
        }
    }

    @objc func requestRuntimePermission(_ call: CAPPluginCall) {
        let perm = call.getString("permission") ?? ""
        switch perm {
        case "camera":
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async { call.resolve(["granted": granted]) }
            }
        case "microphone":
            AVCaptureDevice.requestAccess(for: .audio) { granted in
                DispatchQueue.main.async { call.resolve(["granted": granted]) }
            }
        case "photos":
            if #available(iOS 14, *) {
                PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
                    let ok = status == .authorized || status == .limited
                    DispatchQueue.main.async { call.resolve(["granted": ok]) }
                }
            } else {
                PHPhotoLibrary.requestAuthorization { status in
                    DispatchQueue.main.async { call.resolve(["granted": status == .authorized]) }
                }
            }
        case "contacts":
            let store = CNContactStore()
            store.requestAccess(for: .contacts) { granted, _ in
                DispatchQueue.main.async { call.resolve(["granted": granted]) }
            }
        default:
            call.resolve(["granted": true])
        }
    }

    @objc func getPhoneContacts(_ call: CAPPluginCall) {
        let store = CNContactStore()
        let status = CNContactStore.authorizationStatus(for: .contacts)

        let fetchContacts = {
            DispatchQueue.global(qos: .userInitiated).async {
                var list: [[String: Any]] = []
                let keys: [CNKeyDescriptor] = [
                    CNContactIdentifierKey as CNKeyDescriptor,
                    CNContactGivenNameKey as CNKeyDescriptor,
                    CNContactFamilyNameKey as CNKeyDescriptor,
                    CNContactPhoneNumbersKey as CNKeyDescriptor
                ]
                let request = CNContactFetchRequest(keysToFetch: keys)
                do {
                    try store.enumerateContacts(with: request) { contact, stop in
                        if list.count >= 1000 {
                            stop.pointee = true
                            return
                        }
                        let fullName = [contact.givenName, contact.familyName]
                            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                            .filter { !$0.isEmpty }
                            .joined(separator: " ")
                        for phoneVal in contact.phoneNumbers {
                            let num = phoneVal.value.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
                            if num.isEmpty { continue }
                            list.append([
                                "id": "\(contact.identifier)_\(num)",
                                "name": fullName.isEmpty ? num : fullName,
                                "phone": num
                            ])
                            break
                        }
                    }
                    DispatchQueue.main.async {
                        call.resolve(["granted": true, "contacts": list])
                    }
                } catch {
                    DispatchQueue.main.async {
                        call.resolve(["granted": false, "contacts": [], "error": error.localizedDescription])
                    }
                }
            }
        }

        if status == .authorized {
            fetchContacts()
        } else if status == .notDetermined {
            store.requestAccess(for: .contacts) { granted, error in
                if granted {
                    fetchContacts()
                } else {
                    DispatchQueue.main.async {
                        call.resolve([
                            "granted": false,
                            "contacts": [],
                            "error": error?.localizedDescription ?? "تم رفض إذن جهات الاتصال"
                        ])
                    }
                }
            }
        } else {
            call.resolve(["granted": false, "contacts": [], "error": "يرجى تفعيل إذن جهات الاتصال من إعدادات الآيفون"])
        }
    }

    @objc func setBadgeCount(_ call: CAPPluginCall) {
        let count = max(0, call.getInt("count") ?? 0)
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(count) { _ in
                    call.resolve(["updated": true, "count": count])
                }
            } else {
                UIApplication.shared.applicationIconBadgeNumber = count
                call.resolve(["updated": true, "count": count])
            }
        }
    }

    @objc func shareImageToWhatsApp(_ call: CAPPluginCall) {
        let rawBase64 = call.getString("imageBase64") ?? ""
        let caption = call.getString("caption") ?? ""
        let cleanBase64: String
        if let commaIndex = rawBase64.firstIndex(of: ","), rawBase64.hasPrefix("data:image") {
            cleanBase64 = String(rawBase64[rawBase64.index(after: commaIndex)...])
        } else {
            cleanBase64 = rawBase64
        }

        guard let data = Data(base64Encoded: cleanBase64, options: .ignoreUnknownCharacters),
              let image = UIImage(data: data) else {
            call.resolve(["success": false, "error": "Invalid image data"])
            return
        }

        DispatchQueue.main.async {
            var captionCopied = false
            var items: [Any] = [image]
            if !caption.isEmpty {
                items.append(caption)
                UIPasteboard.general.string = caption
                captionCopied = true
            }
            let activityVC = UIActivityViewController(activityItems: items, applicationActivities: nil)
            activityVC.completionWithItemsHandler = { _, completed, _, _ in
                call.resolve([
                    "success": completed,
                    "cancelled": !completed,
                    "captionCopied": captionCopied,
                    "method": "ios_activity_sheet"
                ])
            }
            guard let vc = self.bridge?.viewController else {
                call.resolve(["success": false])
                return
            }
            if UIDevice.current.userInterfaceIdiom == .pad {
                activityVC.popoverPresentationController?.sourceView = vc.view
                activityVC.popoverPresentationController?.sourceRect = CGRect(
                    x: vc.view.bounds.midX,
                    y: vc.view.bounds.midY,
                    width: 1,
                    height: 1
                )
            }
            vc.present(activityVC, animated: true)
        }
    }

    @objc func shareImagesToWhatsApp(_ call: CAPPluginCall) {
        let rawList = call.getArray("imagesBase64", String.self) ?? []
        let caption = call.getString("caption") ?? ""

        var images: [UIImage] = []
        for rawBase64 in rawList {
            let cleanBase64: String
            if let commaIndex = rawBase64.firstIndex(of: ","), rawBase64.hasPrefix("data:image") {
                cleanBase64 = String(rawBase64[rawBase64.index(after: commaIndex)...])
            } else {
                cleanBase64 = rawBase64
            }
            if let data = Data(base64Encoded: cleanBase64, options: .ignoreUnknownCharacters),
               let image = UIImage(data: data) {
                images.append(image)
            }
        }

        guard !images.isEmpty else {
            call.resolve(["success": false, "error": "Invalid images data"])
            return
        }

        DispatchQueue.main.async {
            var captionCopied = false
            var items: [Any] = images
            if !caption.isEmpty {
                items.append(caption)
                UIPasteboard.general.string = caption
                captionCopied = true
            }
            let activityVC = UIActivityViewController(activityItems: items, applicationActivities: nil)
            activityVC.completionWithItemsHandler = { _, completed, _, _ in
                call.resolve([
                    "success": completed,
                    "cancelled": !completed,
                    "captionCopied": captionCopied,
                    "method": "ios_activity_sheet",
                    "count": images.count
                ])
            }
            guard let vc = self.bridge?.viewController else {
                call.resolve(["success": false])
                return
            }
            if UIDevice.current.userInterfaceIdiom == .pad {
                activityVC.popoverPresentationController?.sourceView = vc.view
                activityVC.popoverPresentationController?.sourceRect = CGRect(
                    x: vc.view.bounds.midX,
                    y: vc.view.bounds.midY,
                    width: 1,
                    height: 1
                )
            }
            vc.present(activityVC, animated: true)
        }
    }

    @objc func openWhatsAppChat(_ call: CAPPluginCall) {
        let rawPhone = call.getString("phone") ?? ""
        let text = call.getString("text") ?? ""

        // Normalize Arabic-Indic/Persian digits and keep digits only
        var digits = ""
        for scalar in rawPhone.unicodeScalars {
            let v = scalar.value
            if v >= 0x0660 && v <= 0x0669 {
                digits.append(String(v - 0x0660))
            } else if v >= 0x06F0 && v <= 0x06F9 {
                digits.append(String(v - 0x06F0))
            } else if v >= 0x30 && v <= 0x39 {
                digits.append(Character(scalar))
            }
        }
        if digits.hasPrefix("00") {
            digits = String(digits.dropFirst(2))
        }
        if digits.count == 11 && digits.hasPrefix("01") {
            digits = "2" + digits
        } else if digits.count == 10 && (
            digits.hasPrefix("10") ||
            digits.hasPrefix("11") ||
            digits.hasPrefix("12") ||
            digits.hasPrefix("15")
        ) {
            digits = "20" + digits
        }

        let allowedQuery = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
        var queryParts: [String] = []
        if !digits.isEmpty {
            queryParts.append("phone=\(digits)")
        }
        if !text.isEmpty {
            let encodedText = text.addingPercentEncoding(withAllowedCharacters: allowedQuery) ?? ""
            queryParts.append("text=\(encodedText)")
        }
        let query = queryParts.joined(separator: "&")

        let candidates: [(urlString: String, method: String)] = [
            (query.isEmpty ? "whatsapp://send" : "whatsapp://send?\(query)", "ios_whatsapp"),
            (query.isEmpty ? "whatsapp-smb://send" : "whatsapp-smb://send?\(query)", "ios_whatsapp_business"),
            (query.isEmpty ? "https://api.whatsapp.com/send" : "https://api.whatsapp.com/send?\(query)", "ios_api_fallback")
        ]

        DispatchQueue.main.async {
            for candidate in candidates {
                guard let url = URL(string: candidate.urlString) else { continue }
                if candidate.method == "ios_api_fallback" || UIApplication.shared.canOpenURL(url) {
                    UIApplication.shared.open(url, options: [:]) { success in
                        call.resolve(["opened": success, "method": candidate.method])
                    }
                    return
                }
            }
            call.resolve(["opened": false, "error": "Unable to open WhatsApp on iOS"])
        }
    }

    private func readCloudCredentialsDict() -> [String: Any] {
        guard let raw = UserDefaults.standard.string(forKey: IosNativeBridgePlugin.cloudCredentialsDefaultsKey),
              let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data, options: []),
              let dict = obj as? [String: Any] else {
            return [:]
        }
        return dict
    }

    private func pickNonEmpty(_ incoming: Any?, existing: Any?) -> String {
        if let str = incoming as? String {
            let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty { return trimmed }
        }
        if let str = existing as? String {
            let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty { return trimmed }
        }
        return ""
    }

    @objc func saveCloudCredentials(_ call: CAPPluginCall) {
        var merged = readCloudCredentialsDict()
        let clearAccess = call.getBool("clearAccessToken") ?? false
        let clearRefresh = call.getBool("clearRefreshToken") ?? false

        if clearAccess {
            merged["accessToken"] = ""
            merged["expiresAt"] = 0
        } else {
            let nextAccess = call.getString("accessToken") ?? ""
            let effectiveAccess = pickNonEmpty(nextAccess, existing: merged["accessToken"])
            merged["accessToken"] = effectiveAccess
            if !nextAccess.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                if let exp = call.getDouble("expiresAt") {
                    merged["expiresAt"] = exp
                } else if let expInt = call.getInt("expiresAt") {
                    merged["expiresAt"] = Double(expInt)
                }
            }
        }

        if clearRefresh {
            merged["refreshToken"] = ""
        } else {
            merged["refreshToken"] = pickNonEmpty(call.getString("refreshToken"), existing: merged["refreshToken"])
        }

        merged["clientId"] = pickNonEmpty(call.getString("clientId"), existing: merged["clientId"])
        merged["clientSecret"] = pickNonEmpty(call.getString("clientSecret"), existing: merged["clientSecret"])
        merged["redirectUri"] = pickNonEmpty(call.getString("redirectUri"), existing: merged["redirectUri"])
        merged["proxyUrl"] = pickNonEmpty(call.getString("proxyUrl"), existing: merged["proxyUrl"])
        merged["email"] = pickNonEmpty(call.getString("email"), existing: merged["email"])

        if let urls = call.getArray("serverUrls", String.self), !urls.isEmpty {
            merged["serverUrls"] = urls.filter { $0.hasPrefix("http") }
        }

        let hasRefresh = !(merged["refreshToken"] as? String ?? "").isEmpty
        let explicitPerm = call.getBool("permanentlyConnected") ?? false
        let prevPerm = merged["permanentlyConnected"] as? Bool ?? false
        merged["permanentlyConnected"] = explicitPerm || prevPerm || hasRefresh
        merged["updatedAt"] = Date().timeIntervalSince1970 * 1000.0

        if let jsonData = try? JSONSerialization.data(withJSONObject: merged, options: []),
           let jsonStr = String(data: jsonData, encoding: .utf8) {
            UserDefaults.standard.set(jsonStr, forKey: IosNativeBridgePlugin.cloudCredentialsDefaultsKey)
            UserDefaults.standard.synchronize()
            call.resolve(["saved": true])
        } else {
            call.resolve(["saved": false])
        }
    }

    @objc func getStoredCloudCredentials(_ call: CAPPluginCall) {
        let dict = readCloudCredentialsDict()
        if dict.isEmpty {
            call.resolve([
                "hasCredentials": false,
                "isConnected": false
            ])
            return
        }
        let accessToken = dict["accessToken"] as? String ?? ""
        let refreshToken = dict["refreshToken"] as? String ?? ""
        let email = dict["email"] as? String ?? ""
        let clientId = dict["clientId"] as? String ?? ""
        let perm = dict["permanentlyConnected"] as? Bool ?? false
        let hasTok = !accessToken.isEmpty || !refreshToken.isEmpty
        let hasCreds = hasTok || !email.isEmpty || !clientId.isEmpty || perm

        call.resolve([
            "hasCredentials": hasCreds,
            "isConnected": hasTok || perm,
            "permanentlyConnected": perm,
            "accessToken": accessToken,
            "refreshToken": refreshToken,
            "expiresAt": dict["expiresAt"] as? Double ?? 0,
            "clientId": clientId,
            "clientSecret": dict["clientSecret"] as? String ?? "",
            "redirectUri": dict["redirectUri"] as? String ?? "",
            "proxyUrl": dict["proxyUrl"] as? String ?? "",
            "serverUrls": dict["serverUrls"] as? [String] ?? [],
            "email": email
        ])
    }

    @objc func clearCloudCredentials(_ call: CAPPluginCall) {
        UserDefaults.standard.removeObject(forKey: IosNativeBridgePlugin.cloudCredentialsDefaultsKey)
        UserDefaults.standard.synchronize()
        call.resolve(["cleared": true])
    }

    @objc func getBiometricCapabilities(_ call: CAPPluginCall) {
        let context = LAContext()
        var bioError: NSError?
        let isAvailable = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &bioError)

        var deviceError: NSError?
        let deviceSecure = context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &deviceError)

        var hasFace = false
        var hasFingerprint = false
        var biometryName = "none"

        switch context.biometryType {
        case .faceID:
            hasFace = true
            biometryName = "faceID"
        case .touchID:
            hasFingerprint = true
            biometryName = "touchID"
        case .none:
            biometryName = "none"
        @unknown default:
            if #available(iOS 17.0, *), context.biometryType == .opticID {
                hasFace = true
                biometryName = "opticID"
            }
        }

        let errCode = bioError?.code ?? 0
        let notEnrolled = !isAvailable && errCode == LAError.biometryNotEnrolled.rawValue
        let lockout = !isAvailable && errCode == LAError.biometryLockout.rawValue
        let hardwareUnavailable = !isAvailable && !notEnrolled && !lockout

        call.resolve([
            "isAvailable": isAvailable,
            "hasFace": hasFace,
            "hasFingerprint": hasFingerprint,
            "biometryType": biometryName,
            "deviceSecure": deviceSecure,
            "notEnrolled": notEnrolled,
            "lockout": lockout,
            "hardwareUnavailable": hardwareUnavailable,
            "strongAvailable": isAvailable,
            "weakAvailable": isAvailable
        ])
    }

    @objc func verifyBiometric(_ call: CAPPluginCall) {
        let context = LAContext()
        let mode = call.getString("mode") ?? "both"
        let reason = call.getString("reason") ?? call.getString("description") ?? "يرجى تأكيد هويتك للمتابعة"
        let cancelTitle = call.getString("negativeButtonText") ?? "إلغاء"
        context.localizedCancelTitle = cancelTitle
        context.localizedFallbackTitle = ""

        var authError: NSError?
        let canEvaluate = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &authError)

        if !canEvaluate {
            let code = authError?.code ?? 0
            let notEnrolled = code == LAError.biometryNotEnrolled.rawValue
            let lockout = code == LAError.biometryLockout.rawValue
            let message: String
            if notEnrolled {
                message = "لم يتم تفعيل بصمة الوجه (Face ID) أو Touch ID في إعدادات الجهاز بعد."
            } else if lockout {
                message = "تم إيقاف البصمة مؤقتاً لكثرة المحاولات. استخدم رمز القفل (PIN)."
            } else {
                message = "المصادقة الحيوية غير متاحة حالياً على هذا الجهاز."
            }
            call.resolve([
                "success": false,
                "notEnrolled": notEnrolled,
                "lockout": lockout,
                "hardwareUnavailable": !notEnrolled && !lockout,
                "modeUsed": mode,
                "error": message
            ])
            return
        }

        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { success, evalError in
            DispatchQueue.main.async {
                if success {
                    call.resolve([
                        "success": true,
                        "modeUsed": mode,
                        "biometryType": context.biometryType == .faceID ? "faceID" : (context.biometryType == .touchID ? "touchID" : "biometric")
                    ])
                    return
                }

                let nsErr = evalError as NSError?
                let code = nsErr?.code ?? 0
                let cancelled =
                    code == LAError.userCancel.rawValue ||
                    code == LAError.systemCancel.rawValue ||
                    code == LAError.appCancel.rawValue ||
                    code == LAError.userFallback.rawValue
                let lockout = code == LAError.biometryLockout.rawValue
                let notEnrolled = code == LAError.biometryNotEnrolled.rawValue
                let message: String
                if cancelled {
                    message = "تم إلغاء التحقق الحيوي."
                } else if lockout {
                    message = "تم إيقاف البصمة مؤقتاً لكثرة المحاولات. استخدم رمز القفل (PIN)."
                } else if notEnrolled {
                    message = "لم يتم تسجيل بصمة الوجه (Face ID) أو Touch ID على الجهاز."
                } else {
                    message = "تعذر التحقق الحيوي. يرجى المحاولة مرة أخرى."
                }

                call.resolve([
                    "success": false,
                    "cancelled": cancelled,
                    "lockout": lockout,
                    "notEnrolled": notEnrolled,
                    "errorCode": code,
                    "modeUsed": mode,
                    "error": message
                ])
            }
        }
    }

    @objc func openSecuritySettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString), UIApplication.shared.canOpenURL(url) {
                UIApplication.shared.open(url, options: [:]) { ok in
                    call.resolve(["opened": ok])
                }
            } else {
                call.resolve(["opened": false])
            }
        }
    }
}

@main
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        registerNotificationCategories()
        registerBackgroundTasks(application)

        if let shortcutItem = launchOptions?[.shortcutItem] as? UIApplicationShortcutItem {
            queueShortcutPayload(shortcutItem)
        }
        return true
    }

    func application(_ application: UIApplication, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        let payload = queueShortcutPayload(shortcutItem)
        DispatchQueue.main.async {
            if let vc = self.window?.rootViewController as? CAPBridgeViewController,
               let wv = vc.webView,
               let jsonData = try? JSONSerialization.data(withJSONObject: payload, options: []),
               let jsonStr = String(data: jsonData, encoding: .utf8) {
                wv.evaluateJavaScript("window.dispatchEvent(new CustomEvent('ios-shortcut-payload', { detail: \(jsonStr) }));", completionHandler: nil)
            }
        }
        completionHandler(true)
    }

    func applicationWillResignActive(_ application: UIApplication) {
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        scheduleBackgroundRefreshTask()
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        if let vc = self.window?.rootViewController as? CAPBridgeViewController,
           let bridge = vc.bridge,
           bridge.plugin(withName: "IosNativeBridge") == nil {
            bridge.registerPluginInstance(IosNativeBridgePlugin())
        }
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

    @discardableResult
    private func queueShortcutPayload(_ shortcutItem: UIApplicationShortcutItem) -> [String: Any] {
        let rawAction = (shortcutItem.userInfo?["action"] as? String) ?? shortcutItem.type
        let safeAction = rawAction.replacingOccurrences(of: "[^a-zA-Z0-9_-]", with: "", options: .regularExpression)
        let code = (shortcutItem.userInfo?["code"] as? String) ?? ""
        let payload: [String: Any] = [
            "action": safeAction,
            "code": code,
            "ts": Int(Date().timeIntervalSince1970 * 1000)
        ]
        if let jsonData = try? JSONSerialization.data(withJSONObject: payload, options: []),
           let jsonStr = String(data: jsonData, encoding: .utf8) {
            UserDefaults.standard.set(jsonStr, forKey: IosNativeBridgePlugin.pendingShortcutDefaultsKey)
            UserDefaults.standard.synchronize()
        }
        return payload
    }

    private func registerNotificationCategories() {
        let orderActions = [
            UNNotificationAction(identifier: "complete_order", title: "✓ تسليم", options: []),
            UNNotificationAction(identifier: "postpone_order", title: "↻ تأجيل يومين", options: [])
        ]
        let noteActions = [
            UNNotificationAction(identifier: "done_note", title: "✓ إنجاز", options: []),
            UNNotificationAction(identifier: "snooze_note", title: "⏱ تأجيل ساعة", options: [])
        ]
        let inventoryActions = [
            UNNotificationAction(identifier: "disable_item", title: "⊘ تعطيل الصنف", options: []),
            UNNotificationAction(identifier: "snooze_inventory", title: "⏱ تذكير لاحقاً", options: [])
        ]
        let testActions = [
            UNNotificationAction(identifier: "mark_read", title: "✓ تأكيد القراءة", options: []),
            UNNotificationAction(identifier: "snooze_test", title: "⏱ تذكير بعد دقيقة", options: [])
        ]

        let categories: Set<UNNotificationCategory> = [
            UNNotificationCategory(identifier: "ORDER_ACTIONS", actions: orderActions, intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "NOTE_ACTIONS", actions: noteActions, intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "INVENTORY_ACTIONS", actions: inventoryActions, intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "TEST_ACTIONS", actions: testActions, intentIdentifiers: [], options: [])
        ]
        UNUserNotificationCenter.current().setNotificationCategories(categories)
    }

    private func registerBackgroundTasks(_ application: UIApplication) {
        application.setMinimumBackgroundFetchInterval(UIApplication.backgroundFetchIntervalMinimum)
        if #available(iOS 13.0, *) {
            BGTaskScheduler.shared.register(forTaskWithIdentifier: "com.andrew.tailorapp.cloudsync", using: nil) { task in
                guard let refreshTask = task as? BGAppRefreshTask else {
                    task.setTaskCompleted(success: false)
                    return
                }
                refreshTask.expirationHandler = {
                    refreshTask.setTaskCompleted(success: false)
                }
                self.scheduleBackgroundRefreshTask()
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                    refreshTask.setTaskCompleted(success: true)
                }
            }
            BGTaskScheduler.shared.register(forTaskWithIdentifier: "com.andrew.tailorapp.notifications", using: nil) { task in
                guard let processingTask = task as? BGProcessingTask else {
                    task.setTaskCompleted(success: false)
                    return
                }
                processingTask.expirationHandler = {
                    processingTask.setTaskCompleted(success: false)
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
                    processingTask.setTaskCompleted(success: true)
                }
            }
        }
    }

    private func scheduleBackgroundRefreshTask() {
        if #available(iOS 13.0, *) {
            let request = BGAppRefreshTaskRequest(identifier: "com.andrew.tailorapp.cloudsync")
            request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
            try? BGTaskScheduler.shared.submit(request)
        }
    }
}
