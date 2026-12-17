import Cocoa
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler, URLSessionDownloadDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var pendingZipDest: URL?
    private var pendingNewVersion: String?
    private var downloadSession: URLSession?

    private let updateManifestURL = "https://raw.githubusercontent.com/minncuteei/may-tinh-so-lieu/main/version.json"

    private var appSupportWebDir: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        return base.appendingPathComponent("MayTinhSoLieu/web", isDirectory: true)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()
        syncBundledWebIfNeeded()

        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width: CGFloat = min(1040, screenFrame.width * 0.88)
        let height: CGFloat = min(700, screenFrame.height * 0.88)
        let rect = NSRect(
            x: screenFrame.midX - width / 2,
            y: screenFrame.midY - height / 2,
            width: width,
            height: height
        )

        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Máy Tính Số Liệu"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = true
        window.minSize = NSSize(width: 380, height: 480)
        window.isReleasedWhenClosed = false
        window.setFrameAutosaveName("MayTinhSoLieuWindowV3")

        let userContent = WKUserContentController()
        userContent.add(self, name: "appUpdater")

        let config = WKWebViewConfiguration()
        config.userContentController = userContent
        config.websiteDataStore = .default()
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        let indexURL = appSupportWebDir.appendingPathComponent("index.html")
        webView.loadFileURL(indexURL, allowingReadAccessTo: appSupportWebDir)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    // MARK: - Web Bundle Management

    private func readVersion(in dir: URL) -> String {
        let verFile = dir.appendingPathComponent("version.json")
        guard let data = try? Data(contentsOf: verFile),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let ver = json["version"] as? String else {
            return "0.0.0"
        }
        return ver
    }

    private func isVersion(_ remote: String, newerThan local: String) -> Bool {
        let rParts = remote.split(separator: ".").compactMap { Int($0) }
        let lParts = local.split(separator: ".").compactMap { Int($0) }
        let count = max(rParts.count, lParts.count)
        for i in 0..<count {
            let r = i < rParts.count ? rParts[i] : 0
            let l = i < lParts.count ? lParts[i] : 0
            if r != l { return r > l }
        }
        return false
    }

    private func syncBundledWebIfNeeded() {
        guard let bundledWeb = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true) else { return }
        let fm = FileManager.default
        let targetDir = appSupportWebDir

        if !fm.fileExists(atPath: targetDir.appendingPathComponent("index.html").path) {
            try? fm.createDirectory(at: targetDir.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? fm.copyItem(at: bundledWeb, to: targetDir)
            return
        }

        let bundledVer = readVersion(in: bundledWeb)
        let installedVer = readVersion(in: targetDir)
        if isVersion(bundledVer, newerThan: installedVer) {
            try? fm.removeItem(at: targetDir)
            try? fm.copyItem(at: bundledWeb, to: targetDir)
        }
    }

    // MARK: - WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "appUpdater",
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        if action == "startDrag" {
            DispatchQueue.main.async { [weak self] in
                if let event = NSApp.currentEvent {
                    self?.window?.performDrag(with: event)
                }
            }
        } else if action == "checkUpdate" {
            checkForUpdates()
        } else if action == "startUpdate", let zipUrl = body["zipUrl"] as? String, let newVer = body["version"] as? String {
            downloadAndApplyUpdate(zipUrlString: zipUrl, newVersion: newVer)
        }
    }

    private func sendToJS(_ fnName: String, payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let jsonStr = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.\(fnName) && window.\(fnName)(\(jsonStr));", completionHandler: nil)
        }
    }

    private func checkForUpdates() {
        let localVer = readVersion(in: appSupportWebDir)
        guard let url = URL(string: "\(updateManifestURL)?t=\(Int(Date().timeIntervalSince1970))") else { return }

        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 10)
        req.setValue("no-cache", forHTTPHeaderField: "Cache-Control")

        URLSession.shared.dataTask(with: req) { [weak self] data, _, error in
            guard let self = self else { return }
            if let error = error {
                self.sendToJS("__onUpdateCheckResult", payload: [
                    "ok": false,
                    "currentVersion": localVer,
                    "error": error.localizedDescription
                ])
                return
            }
            guard let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let remoteVer = json["version"] as? String else {
                self.sendToJS("__onUpdateCheckResult", payload: [
                    "ok": false,
                    "currentVersion": localVer,
                    "error": "Dữ liệu phiên bản không hợp lệ"
                ])
                return
            }

            let hasUpdate = self.isVersion(remoteVer, newerThan: localVer)
            self.sendToJS("__onUpdateCheckResult", payload: [
                "ok": true,
                "hasUpdate": hasUpdate,
                "currentVersion": localVer,
                "latestVersion": remoteVer,
                "notes": (json["notes"] as? String) ?? "",
                "zipUrl": (json["zip_url"] as? String) ?? ""
            ])
        }.resume()
    }

    private func downloadAndApplyUpdate(zipUrlString: String, newVersion: String) {
        guard let url = URL(string: "\(zipUrlString)?t=\(Int(Date().timeIntervalSince1970))") else {
            sendToJS("__onUpdateError", payload: ["message": "URL tải bản cập nhật không hợp lệ"])
            return
        }
        pendingNewVersion = newVersion
        let sessionConfig = URLSessionConfiguration.ephemeral
        downloadSession = URLSession(configuration: sessionConfig, delegate: self, delegateQueue: nil)
        sendToJS("__onUpdateProgress", payload: ["percent": 5, "status": "Đang kết nối máy chủ GitHub..."])
        downloadSession?.downloadTask(with: url).resume()
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        let pct: Int
        if totalBytesExpectedToWrite > 0 {
            pct = min(85, max(10, Int(Double(totalBytesWritten) / Double(totalBytesExpectedToWrite) * 80.0) + 5))
        } else {
            pct = 45
        }
        sendToJS("__onUpdateProgress", payload: ["percent": pct, "status": "Đang tải gói cập nhật (\(pct)%)..."])
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        sendToJS("__onUpdateProgress", payload: ["percent": 90, "status": "Đang giải nén và cài đặt..."])
        let fm = FileManager.default
        let tempExtract = fm.temporaryDirectory.appendingPathComponent("mtsl_update_\(UUID().uuidString)", isDirectory: true)

        do {
            try fm.createDirectory(at: tempExtract, withIntermediateDirectories: true)
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/unzip")
            proc.arguments = ["-o", "-q", location.path, "-d", tempExtract.path]
            try proc.run()
            proc.waitUntilExit()

            guard proc.terminationStatus == 0,
                  fm.fileExists(atPath: tempExtract.appendingPathComponent("index.html").path) else {
                throw NSError(domain: "Updater", code: 1, userInfo: [NSLocalizedDescriptionKey: "Giải nén gói cập nhật thất bại"])
            }

            let targetDir = appSupportWebDir
            let backupDir = targetDir.deletingLastPathComponent().appendingPathComponent("web_backup", isDirectory: true)
            try? fm.removeItem(at: backupDir)
            if fm.fileExists(atPath: targetDir.path) {
                try fm.moveItem(at: targetDir, to: backupDir)
            }
            try fm.moveItem(at: tempExtract, to: targetDir)
            try? fm.removeItem(at: backupDir)

            sendToJS("__onUpdateProgress", payload: ["percent": 100, "status": "Cập nhật hoàn tất! Đang mở lại..."])
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                guard let self = self else { return }
                let indexURL = self.appSupportWebDir.appendingPathComponent("index.html")
                self.webView.loadFileURL(indexURL, allowingReadAccessTo: self.appSupportWebDir)
            }
        } catch {
            sendToJS("__onUpdateError", payload: ["message": error.localizedDescription])
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error = error {
            sendToJS("__onUpdateError", payload: ["message": error.localizedDescription])
        }
    }

    // MARK: - Menu

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Thoát Máy Tính Số Liệu", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "Sửa")
        editMenu.addItem(withTitle: "Hoàn tác", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Làm lại", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cắt", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Sao chép", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Dán", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Chọn tất cả", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Cửa sổ")
        windowMenu.addItem(withTitle: "Thu nhỏ", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Đóng cửa sổ", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)

        NSApp.mainMenu = mainMenu
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
