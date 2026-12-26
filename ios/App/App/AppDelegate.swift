import UIKit
import WebKit
import Capacitor
import UserNotifications
import BackgroundTasks
import AVFoundation
import Photos
import Contacts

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
        }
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
        CAPPluginMethod(name: "setBrandingColors", returnType: CAPPluginReturnPromise)
    ]

    static let pendingShortcutDefaultsKey = "andrew_ios_pending_shortcut_v1"
    static let splashBgDefaultsKey = "andrew_ios_splash_bg_color_v1"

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
        if let color = IosNativeBridgePlugin.colorFromHex(splashHex) {
            UserDefaults.standard.set(splashHex, forKey: IosNativeBridgePlugin.splashBgDefaultsKey)
            UserDefaults.standard.synchronize()
            DispatchQueue.main.async {
                if let vc = self.bridge?.viewController {
                    vc.view.backgroundColor = color
                    vc.view.window?.backgroundColor = color
                }
                if let wv = self.bridge?.webView {
                    wv.backgroundColor = color
                    wv.scrollView.backgroundColor = color
                }
                call.resolve(["updated": true, "splashBgColor": splashHex])
            }
        } else {
            call.resolve(["updated": false])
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

        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let notifGranted = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
            DispatchQueue.main.async {
                call.resolve([
                    "camera": cameraStatus == .authorized,
                    "recordAudio": micStatus == .authorized,
                    "mediaPhotos": photoStatus == .authorized || photoStatus == .limited,
                    "contacts": contactsStatus == .authorized,
                    "notificationsGranted": notifGranted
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
            var items: [Any] = [image]
            if !caption.isEmpty {
                items.append(caption)
            }
            let activityVC = UIActivityViewController(activityItems: items, applicationActivities: nil)
            activityVC.completionWithItemsHandler = { _, completed, _, _ in
                call.resolve(["success": completed, "method": "ios_activity_sheet"])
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
