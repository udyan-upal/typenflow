import Cocoa
import ApplicationServices

/// Reads the visible message text of the focused window from the AX tree.
///
/// Used only for chat/mail context (opt-in). Runs off the main thread with a hard node and
/// time budget so it can never stall a Chromium/Electron app, and keeps nothing on disk.
final class TranscriptReader: @unchecked Sendable {
    private let lock = NSLock()
    private var _enabled = false
    private var lastKey = ""
    private var lastEmittedAt: Date = .distantPast
    private var inFlight = false

    private let cooldown: TimeInterval = 30
    private let maxNodes = 200
    private let maxLines = 12
    private let maxChars = 1500
    private let timeBudget: TimeInterval = 0.04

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
                lastKey = ""
            }
            lock.unlock()
        }
    }

    /// Emits at most one transcript per (window, element) per 30 s.
    func readIfNeeded(
        pid: pid_t,
        bundleId: String,
        windowTitle: String,
        elementId: Int,
        focused: AXUIElement?
    ) {
        guard enabled else { return }

        let key = "\(bundleId)|\(windowTitle)|\(elementId)"
        let now = Date()
        lock.lock()
        if inFlight || (key == lastKey && now.timeIntervalSince(lastEmittedAt) < cooldown) {
            lock.unlock()
            return
        }
        lastKey = key
        lastEmittedAt = now
        inFlight = true
        lock.unlock()

        DispatchQueue.global(qos: .utility).async { [weak self] in
            guard let self else { return }
            defer { self.finish() }
            let text = self.collect(pid: pid, focused: focused)
            guard !text.isEmpty else { return }
            JSONLEmitter.shared.send(
                TranscriptMessage(
                    bundleId: bundleId,
                    windowTitle: windowTitle,
                    elementId: elementId,
                    text: text
                )
            )
        }
    }

    private func finish() {
        lock.lock()
        inFlight = false
        lock.unlock()
    }

    private func collect(pid: pid_t, focused: AXUIElement?) -> String {
        let appElement = AXUIElementCreateApplication(pid)
        var windowValue: CFTypeRef?
        guard AXUIElementCopyAttributeValue(
            appElement,
            kAXFocusedWindowAttribute as CFString,
            &windowValue
        ) == .success, let windowValue else {
            return ""
        }
        let window = windowValue as! AXUIElement

        let deadline = Date().addingTimeInterval(timeBudget)
        var lines: [String] = []
        var visited = 0
        var stack: [AXUIElement] = [window]

        while let element = stack.popLast() {
            visited += 1
            if visited > maxNodes || Date() > deadline { break }

            // Never include the composer itself: its text is already in STAGE.
            if let focused, CFEqual(element, focused) { continue }

            let role = copyString(element, kAXRoleAttribute) ?? ""
            if role == "AXStaticText" {
                let value = copyString(element, kAXValueAttribute)
                    ?? copyString(element, kAXTitleAttribute)
                    ?? ""
                let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
                if trimmed.count >= 2, trimmed != lines.last {
                    lines.append(trimmed)
                }
                continue
            }

            if let children = copyChildren(element) {
                // Reverse so the first child is visited first (reading order).
                for child in children.reversed() {
                    stack.append(child)
                }
            }
        }

        var joined = lines.suffix(maxLines).joined(separator: "\n")
        if joined.count > maxChars {
            joined = String(joined.suffix(maxChars))
            if let newline = joined.firstIndex(of: "\n") {
                joined = String(joined[joined.index(after: newline)...])
            }
        }
        return joined.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func copyString(_ element: AXUIElement, _ attribute: String) -> String? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success else {
            return nil
        }
        return value as? String
    }

    private func copyChildren(_ element: AXUIElement) -> [AXUIElement]? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value) == .success,
              let children = value as? [AXUIElement], !children.isEmpty else {
            return nil
        }
        return children
    }
}
