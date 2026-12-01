import Cocoa
import CoreGraphics
import ScreenCaptureKit
import Vision

final class ScreenContextService: @unchecked Sendable {
    private static let blockedBundleIds: Set<String> = [
        "com.1password.1password",
        "com.agilebits.onepassword7",
        "com.bitwarden.desktop",
        "com.dashlane.Dashlane",
        "org.keepassxc.keepassxc",
        "com.apple.Passwords",
        "com.apple.keychainaccess",
    ]

    private let lock = NSLock()
    private var _enabled: Bool = false
    private var inFlight: Bool = false
    private var lastCapturedContextKey: String = ""
    private var lastCaptureAt: Date = .distantPast
    /// A link preview or attachment appears after focus, so the same window is re-read
    /// periodically instead of only once per focused element.
    private let refreshInterval: TimeInterval = 20.0
    private var windowCache: [String: (text: String, capturedAt: Date)] = [:]
    private let windowCacheTTL: TimeInterval = 30.0
    private let maxCacheEntries = 10

    var enabled: Bool {
        get {
            lock.lock()
            defer { lock.unlock() }
            return _enabled
        }
        set {
            lock.lock()
            _enabled = newValue
            if !newValue {
                lastCapturedContextKey = ""
                windowCache.removeAll()
            }
            lock.unlock()
        }
    }

    func hasPermission() -> Bool {
        return CGPreflightScreenCaptureAccess()
    }

    func requestPermission() -> Bool {
        return CGRequestScreenCaptureAccess()
    }

    /// Captures the active window at most ONCE per (bundleId, windowTitle, elementId) context.
    /// Screenshots live strictly in RAM during Vision OCR and are never written to disk.
    func captureIfNeeded(pid: pid_t, bundleId: String, windowTitle: String, elementId: Int) {
        guard !Self.blockedBundleIds.contains(bundleId) else { return }
        guard enabled, hasPermission() else { return }

        let contextKey = "\(bundleId)|\(windowTitle)|\(elementId)"
        let windowKey = "\(bundleId)|\(windowTitle)"
        let now = Date()

        lock.lock()
        // Same window/element: refresh slowly so a newly pasted link can be seen.
        if inFlight
            || (contextKey == lastCapturedContextKey
                && now.timeIntervalSince(lastCaptureAt) < refreshInterval) {
            lock.unlock()
            return
        }

        // If user briefly switched back to a window captured within the last 30s, reuse RAM cache
        if let cached = windowCache[windowKey], now.timeIntervalSince(cached.capturedAt) < windowCacheTTL {
            lastCapturedContextKey = contextKey
            lastCaptureAt = now
            let cachedText = cached.text
            lock.unlock()
            JSONLEmitter.shared.send(
                ScreenContextMessage(bundleId: bundleId, windowTitle: windowTitle, text: cachedText)
            )
            return
        }

        inFlight = true
        lastCapturedContextKey = contextKey
        lastCaptureAt = now
        lock.unlock()

        Task.detached(priority: .utility) { [weak self] in
            guard let self else { return }
            defer {
                self.markFinished()
            }

            guard let text = await self.captureAndRecognize(pid: pid, windowTitle: windowTitle),
                  !text.isEmpty else {
                return
            }

            self.storeCache(windowKey: windowKey, text: text)

            JSONLEmitter.shared.send(
                ScreenContextMessage(bundleId: bundleId, windowTitle: windowTitle, text: text)
            )
        }
    }

    private func markFinished() {
        lock.withLock {
            inFlight = false
        }
    }

    private func storeCache(windowKey: String, text: String) {
        lock.withLock {
            if windowCache.count >= maxCacheEntries,
               let oldest = windowCache.min(by: { $0.value.capturedAt < $1.value.capturedAt })?.key {
                windowCache.removeValue(forKey: oldest)
            }
            windowCache[windowKey] = (text: text, capturedAt: Date())
        }
    }

    private func captureAndRecognize(pid: pid_t, windowTitle: String) async -> String? {
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(
                true,
                onScreenWindowsOnly: true
            )

            let appWindows = content.windows.filter { win in
                win.owningApplication?.processID == pid &&
                win.frame.width >= 120 &&
                win.frame.height >= 80 &&
                win.isOnScreen
            }

            let target = appWindows.first(where: { !windowTitle.isEmpty && $0.title == windowTitle })
                ?? appWindows.max(by: { ($0.frame.width * $0.frame.height) < ($1.frame.width * $1.frame.height) })

            guard let window = target else { return nil }

            let filter = SCContentFilter(desktopIndependentWindow: window)
            let config = SCStreamConfiguration()
            // Cap capture resolution for fast Vision OCR and low memory
            let scale = min(1.0, 1280.0 / max(1.0, Double(window.frame.width)))
            config.width = max(160, Int(Double(window.frame.width) * scale))
            config.height = max(120, Int(Double(window.frame.height) * scale))
            config.showsCursor = false

            let image = try await SCScreenshotManager.captureImage(
                contentFilter: filter,
                configuration: config
            )

            // CGImage stays in RAM only for the duration of recognizeText and is released immediately
            return recognizeText(from: image)
        } catch {
            return nil
        }
    }

    private func recognizeText(from image: CGImage) -> String? {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .fast
        request.usesLanguageCorrection = false

        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return nil
        }

        guard let observations = request.results, !observations.isEmpty else {
            return nil
        }

        // Vision returns normalized bottom-left coordinates; sort top-to-bottom for natural reading order
        let sorted = observations.sorted { lhs, rhs in
            if abs(lhs.boundingBox.midY - rhs.boundingBox.midY) > 0.02 {
                return lhs.boundingBox.midY > rhs.boundingBox.midY
            }
            return lhs.boundingBox.minX < rhs.boundingBox.minX
        }

        var lines: [String] = []
        for obs in sorted {
            guard let candidate = obs.topCandidates(1).first?.string else { continue }
            let trimmed = candidate.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.count < 2 { continue }
            lines.append(trimmed)
            if lines.count >= 200 { break }
        }

        // The composer and the newest messages sit at the bottom of the window; the top is
        // mostly toolbar and sidebar chrome. Keep a little of both so a pasted link preview
        // near the caret survives the cap.
        var selected = lines
        if lines.count > 16 {
            selected = Array(lines.prefix(3)) + ["…"] + Array(lines.suffix(13))
        }

        var joined = selected.joined(separator: " ")
        if joined.count > 900 {
            joined = String(joined.prefix(300)) + " … " + String(joined.suffix(560))
        }
        return joined.isEmpty ? nil : joined
    }
}
