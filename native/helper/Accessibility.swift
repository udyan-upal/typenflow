import Cocoa
import ApplicationServices

final class AccessibilityMonitor {
    private let spelling: SpellingService
    private let screenContext: ScreenContextService
    private let transcript: TranscriptReader
    private let ownPid = getpid()
    private var seq = 0
    private var lastTrusted = AXIsProcessTrusted()
    private var observer: AXObserver?
    private var observedPid: pid_t = 0
    private var refreshTimer: DispatchWorkItem?
    private var permTimer: Timer?

    private static let chromiumBundleIds: Set<String> = [
        "com.google.Chrome",
        "com.google.Chrome.canary",
        "company.thebrowser.Browser",
        "company.thebrowser.dia",
        "com.brave.Browser",
        "com.microsoft.edgemac",
        "com.vivaldi.Vivaldi",
        "org.chromium.Chromium"
    ]

    private static let knownElectronBundleIds: Set<String> = [
        "com.tinyspeck.slackmacgap",
        "notion.id",
        "md.obsidian",
        "com.hnc.Discord",
        "com.microsoft.VSCode",
        "com.todesktop.230313mzl4w4u92",
        "com.linear",
        "com.figma.Desktop"
    ]

    init(spelling: SpellingService, screenContext: ScreenContextService, transcript: TranscriptReader) {
        self.spelling = spelling
        self.screenContext = screenContext
        self.transcript = transcript
    }

    func start() {
        NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let self,
                  let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else {
                return
            }
            self.handleAppActivated(app)
        }

        if let front = NSWorkspace.shared.frontmostApplication {
            handleAppActivated(front)
        }

        // Poll AX trust changes every 2s so onboarding updates live
        permTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            guard let self else { return }
            let trusted = AXIsProcessTrusted()
            if trusted != self.lastTrusted {
                self.lastTrusted = trusted
                JSONLEmitter.shared.send(PermMessage(trusted: trusted, screenTrusted: self.screenContext.hasPermission()))
                if trusted, let front = NSWorkspace.shared.frontmostApplication {
                    self.attachObserver(for: front.processIdentifier)
                    self.scheduleRefresh(delayMs: 50)
                }
            }
        }
    }

    func promptForPermission() {
        let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        let options = [key: true] as CFDictionary
        let trusted = AXIsProcessTrustedWithOptions(options)
        if trusted != lastTrusted {
            lastTrusted = trusted
            JSONLEmitter.shared.send(PermMessage(trusted: trusted, screenTrusted: screenContext.hasPermission()))
        }
    }

    func scheduleRefresh(delayMs: Int = 25) {
        refreshTimer?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.readContext()
        }
        refreshTimer = work
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(delayMs), execute: work)
    }

    private func handleAppActivated(_ app: NSRunningApplication) {
        let pid = app.processIdentifier
        if pid == ownPid { return }

        let bundleId = app.bundleIdentifier ?? ""
        let name = app.localizedName ?? ""
        JSONLEmitter.shared.send(AppMessage(bundleId: bundleId, name: name, pid: pid))
        JSONLEmitter.shared.send(SimpleEventMessage(t: "focus"))

        guard AXIsProcessTrusted() else { return }

        let appElement = AXUIElementCreateApplication(pid)
        if Self.chromiumBundleIds.contains(bundleId) {
            AXUIElementSetAttributeValue(appElement, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
        }
        if isElectronApp(app, bundleId: bundleId) {
            AXUIElementSetAttributeValue(appElement, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        }

        attachObserver(for: pid)
        scheduleRefresh(delayMs: 80)
    }

    private func isElectronApp(_ app: NSRunningApplication, bundleId: String) -> Bool {
        if Self.knownElectronBundleIds.contains(bundleId) { return true }
        guard let bundleURL = app.bundleURL else { return false }
        let electronFramework = bundleURL
            .appendingPathComponent("Contents/Frameworks/Electron Framework.framework")
        return FileManager.default.fileExists(atPath: electronFramework.path)
    }

    private func attachObserver(for pid: pid_t) {
        if observedPid == pid && observer != nil { return }
        detachObserver()

        var newObserver: AXObserver?
        let callback: AXObserverCallback = { _, _, notification, refcon in
            guard let refcon else { return }
            let monitor = Unmanaged<AccessibilityMonitor>.fromOpaque(refcon).takeUnretainedValue()
            let notifName = notification as String
            if notifName == kAXFocusedUIElementChangedNotification {
                JSONLEmitter.shared.send(SimpleEventMessage(t: "focus"))
                monitor.scheduleRefresh(delayMs: 40)
            } else {
                monitor.scheduleRefresh(delayMs: 25)
            }
        }

        guard AXObserverCreate(pid, callback, &newObserver) == .success, let obs = newObserver else {
            return
        }

        let appElement = AXUIElementCreateApplication(pid)
        let refcon = Unmanaged.passUnretained(self).toOpaque()
        let notifications = [
            kAXFocusedUIElementChangedNotification,
            kAXValueChangedNotification,
            kAXSelectedTextChangedNotification
        ]
        for notif in notifications {
            AXObserverAddNotification(obs, appElement, notif as CFString, refcon)
        }

        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(obs), .defaultMode)
        observer = obs
        observedPid = pid
    }

    private func detachObserver() {
        if let obs = observer {
            CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(obs), .defaultMode)
        }
        observer = nil
        observedPid = 0
    }

    func readContext() {
        guard AXIsProcessTrusted() else {
            JSONLEmitter.shared.send(NoContextMessage(reason: "nofocus"))
            return
        }

        guard let frontApp = NSWorkspace.shared.frontmostApplication else {
            JSONLEmitter.shared.send(NoContextMessage(reason: "nofocus"))
            return
        }

        if frontApp.processIdentifier == ownPid {
            JSONLEmitter.shared.send(NoContextMessage(reason: "self"))
            return
        }

        let bundleId = frontApp.bundleIdentifier ?? ""
        guard let element = getFocusedElement(pid: frontApp.processIdentifier) else {
            JSONLEmitter.shared.send(NoContextMessage(reason: "nofocus"))
            return
        }

        let role = copyStringAttr(element, kAXRoleAttribute) ?? ""
        let subrole = copyStringAttr(element, kAXSubroleAttribute) ?? ""
        let desc = copyStringAttr(element, kAXDescriptionAttribute)
            ?? copyStringAttr(element, kAXTitleAttribute)
            ?? copyStringAttr(element, kAXPlaceholderValueAttribute)
            ?? ""

        if role == "AXSecureTextField" || subrole == "AXSecureTextField" {
            JSONLEmitter.shared.send(NoContextMessage(reason: "secure"))
            return
        }

        guard let selRange = copyRangeAttr(element, kAXSelectedTextRangeAttribute) else {
            JSONLEmitter.shared.send(NoContextMessage(reason: "norange"))
            return
        }

        let caretLoc = max(0, selRange.location)
        let selLen = max(0, selRange.length)

        let totalChars = copyIntAttr(element, kAXNumberOfCharactersAttribute)
        let (before, after): (String, String)

        if let total = totalChars {
            let beforeStart = max(0, caretLoc - 4000)
            let beforeLen = max(0, caretLoc - beforeStart)
            let afterStart = min(total, caretLoc + selLen)
            let afterLen = min(1000, max(0, total - afterStart))

            let b = beforeLen > 0 ? (copyStringForRange(element, CFRange(location: beforeStart, length: beforeLen)) ?? "") : ""
            let a = afterLen > 0 ? (copyStringForRange(element, CFRange(location: afterStart, length: afterLen)) ?? "") : ""

            if beforeLen > 0 && b.isEmpty, let fullVal = copyStringAttr(element, kAXValueAttribute) {
                (before, after) = sliceValue(fullVal, caretLoc: caretLoc, selLen: selLen)
            } else {
                (before, after) = (b, a)
            }
        } else if let fullVal = copyStringAttr(element, kAXValueAttribute) {
            (before, after) = sliceValue(fullVal, caretLoc: caretLoc, selLen: selLen)
        } else {
            JSONLEmitter.shared.send(NoContextMessage(reason: "novalue"))
            return
        }

        // Ignore placeholder value when caret is at start
        var cleanBefore = before
        var cleanAfter = after
        if let placeholder = copyStringAttr(element, kAXPlaceholderValueAttribute),
           !placeholder.isEmpty,
           caretLoc == 0,
           (cleanBefore + cleanAfter) == placeholder {
            cleanBefore = ""
            cleanAfter = ""
        }

        let fieldRect = copyElementFrame(element)
        let linePrefixLen = cleanBefore.split(separator: "\n", omittingEmptySubsequences: false).last?.count ?? 0
        guard let (caretRect, caretExact) = resolveCaretRect(
            element: element,
            caretLoc: caretLoc,
            totalChars: totalChars,
            linePrefixLen: linePrefixLen,
            fieldRect: fieldRect
        ) else {
            JSONLEmitter.shared.send(NoContextMessage(reason: "nocaret"))
            return
        }

        let fontInfo = resolveFontInfo(element: element, caretLoc: caretLoc)
        let spellResult = spelling.analyze(before: cleanBefore)
        let windowTitle = getFocusedWindowTitle(pid: frontApp.processIdentifier)
        let elementId = Int(CFHash(element))
        screenContext.captureIfNeeded(
            pid: frontApp.processIdentifier,
            bundleId: bundleId,
            windowTitle: windowTitle,
            elementId: elementId
        )

        seq += 1
        let msg = ContextMessage(
            seq: seq,
            bundleId: bundleId,
            windowTitle: windowTitle,
            role: role,
            subrole: subrole,
            desc: desc,
            elementId: elementId,
            before: cleanBefore,
            after: cleanAfter,
            selLen: selLen,
            caret: caretRect,
            caretExact: caretExact,
            field: fieldRect,
            font: fontInfo,
            wordCompletions: spellResult.completions,
            typo: spellResult.typo
        )
        JSONLEmitter.shared.send(msg)

        transcript.readIfNeeded(
            pid: frontApp.processIdentifier,
            bundleId: bundleId,
            windowTitle: windowTitle,
            elementId: elementId,
            focused: element
        )
    }

    // MARK: - AX Helpers

    private func getFocusedWindowTitle(pid: pid_t) -> String {
        let appEl = AXUIElementCreateApplication(pid)
        var winVal: CFTypeRef?
        guard AXUIElementCopyAttributeValue(appEl, kAXFocusedWindowAttribute as CFString, &winVal) == .success,
              let win = winVal else {
            return ""
        }
        let winEl = win as! AXUIElement
        return copyStringAttr(winEl, kAXTitleAttribute) ?? ""
    }

    private func getFocusedElement(pid: pid_t) -> AXUIElement? {
        let systemWide = AXUIElementCreateSystemWide()
        var value: CFTypeRef?
        if AXUIElementCopyAttributeValue(systemWide, kAXFocusedUIElementAttribute as CFString, &value) == .success,
           let el = value {
            return (el as! AXUIElement)
        }
        let appEl = AXUIElementCreateApplication(pid)
        if AXUIElementCopyAttributeValue(appEl, kAXFocusedUIElementAttribute as CFString, &value) == .success,
           let el = value {
            return (el as! AXUIElement)
        }
        return nil
    }

    private func copyStringAttr(_ element: AXUIElement, _ attr: String) -> String? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attr as CFString, &value) == .success else {
            return nil
        }
        return value as? String
    }

    private func copyIntAttr(_ element: AXUIElement, _ attr: String) -> Int? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attr as CFString, &value) == .success else {
            return nil
        }
        return (value as? NSNumber)?.intValue
    }

    private func copyRangeAttr(_ element: AXUIElement, _ attr: String) -> CFRange? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attr as CFString, &value) == .success,
              let axVal = value,
              CFGetTypeID(axVal) == AXValueGetTypeID() else {
            return nil
        }
        var range = CFRange(location: 0, length: 0)
        if AXValueGetValue(axVal as! AXValue, .cfRange, &range) {
            return range
        }
        return nil
    }

    private func copyStringForRange(_ element: AXUIElement, _ range: CFRange) -> String? {
        var mutableRange = range
        guard let rangeVal = AXValueCreate(.cfRange, &mutableRange) else { return nil }
        var value: CFTypeRef?
        guard AXUIElementCopyParameterizedAttributeValue(
            element,
            kAXStringForRangeParameterizedAttribute as CFString,
            rangeVal,
            &value
        ) == .success else {
            return nil
        }
        return value as? String
    }

    private func copyBoundsForRange(_ element: AXUIElement, _ range: CFRange) -> CGRect? {
        var mutableRange = range
        guard let rangeVal = AXValueCreate(.cfRange, &mutableRange) else { return nil }
        var value: CFTypeRef?
        guard AXUIElementCopyParameterizedAttributeValue(
            element,
            kAXBoundsForRangeParameterizedAttribute as CFString,
            rangeVal,
            &value
        ) == .success,
              let axVal = value,
              CFGetTypeID(axVal) == AXValueGetTypeID() else {
            return nil
        }
        var rect = CGRect.zero
        if AXValueGetValue(axVal as! AXValue, .cgRect, &rect), rect.height > 0 {
            return rect
        }
        return nil
    }

    private func copyElementFrame(_ element: AXUIElement) -> RectPayload? {
        var posVal: CFTypeRef?
        var sizeVal: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXPositionAttribute as CFString, &posVal) == .success,
              AXUIElementCopyAttributeValue(element, kAXSizeAttribute as CFString, &sizeVal) == .success,
              let p = posVal, let s = sizeVal,
              CFGetTypeID(p) == AXValueGetTypeID(),
              CFGetTypeID(s) == AXValueGetTypeID() else {
            return nil
        }
        var point = CGPoint.zero
        var size = CGSize.zero
        guard AXValueGetValue(p as! AXValue, .cgPoint, &point),
              AXValueGetValue(s as! AXValue, .cgSize, &size) else {
            return nil
        }
        return RectPayload(x: Double(point.x), y: Double(point.y), w: Double(size.width), h: Double(size.height))
    }

    private func isPlausibleCaretX(_ x: Double, linePrefixLen: Int, fieldRect: RectPayload?) -> Bool {
        guard let field = fieldRect, field.w > 20 else { return true }
        // If the user has typed >= 2 chars on the current line, a caret stuck at the far-left edge
        // of the field indicates broken/unimplemented AXBoundsForRange (e.g. Chrome Omnibox).
        if linePrefixLen >= 2 && x < field.x + 12.0 {
            return false
        }
        return true
    }

    private func resolveCaretRect(
        element: AXUIElement,
        caretLoc: Int,
        totalChars: Int?,
        linePrefixLen: Int,
        fieldRect: RectPayload?
    ) -> (RectPayload, Bool)? {
        // 1. Char before caret -> right edge
        if caretLoc > 0, let prevRect = copyBoundsForRange(element, CFRange(location: caretLoc - 1, length: 1)) {
            let x = Double(prevRect.origin.x + prevRect.size.width)
            let rect = RectPayload(
                x: x,
                y: Double(prevRect.origin.y),
                w: 1.0,
                h: Double(prevRect.size.height)
            )
            let validWidth = prevRect.size.width > 0.5 && prevRect.size.width < 120.0
            let exact = validWidth && isPlausibleCaretX(x, linePrefixLen: linePrefixLen, fieldRect: fieldRect)
            return (rect, exact)
        }
        // 2. Zero-length range at caret
        if let zeroRect = copyBoundsForRange(element, CFRange(location: caretLoc, length: 0)) {
            let x = Double(zeroRect.origin.x)
            let rect = RectPayload(
                x: x,
                y: Double(zeroRect.origin.y),
                w: max(1.0, Double(zeroRect.size.width)),
                h: Double(zeroRect.size.height)
            )
            let exact = isPlausibleCaretX(x, linePrefixLen: linePrefixLen, fieldRect: fieldRect)
            return (rect, exact)
        }
        // 3. Char at caret -> left edge
        if let total = totalChars, caretLoc < total,
           let nextRect = copyBoundsForRange(element, CFRange(location: caretLoc, length: 1)) {
            let x = Double(nextRect.origin.x)
            let rect = RectPayload(
                x: x,
                y: Double(nextRect.origin.y),
                w: 1.0,
                h: Double(nextRect.size.height)
            )
            let validWidth = nextRect.size.width > 0.5 && nextRect.size.width < 120.0
            let exact = validWidth && isPlausibleCaretX(x, linePrefixLen: linePrefixLen, fieldRect: fieldRect)
            return (rect, exact)
        }
        // 4. Fallback to field frame (only exact when the line is actually empty)
        if let field = fieldRect {
            let rect = RectPayload(x: field.x + 6.0, y: field.y + 4.0, w: 1.0, h: min(22.0, max(14.0, field.h - 8.0)))
            return (rect, linePrefixLen == 0)
        }
        return nil
    }

    private func resolveFontInfo(element: AXUIElement, caretLoc: Int) -> FontPayload? {
        let loc = max(0, caretLoc - 1)
        var range = CFRange(location: loc, length: 1)
        guard let rangeVal = AXValueCreate(.cfRange, &range) else { return nil }
        var value: CFTypeRef?
        guard AXUIElementCopyParameterizedAttributeValue(
            element,
            kAXAttributedStringForRangeParameterizedAttribute as CFString,
            rangeVal,
            &value
        ) == .success,
              let attrStr = value as? NSAttributedString,
              attrStr.length > 0 else {
            return nil
        }

        let attrs = attrStr.attributes(at: 0, effectiveRange: nil)
        var fontSize: Double = 14.0
        var fontFamily = ""
        var colorRGB: [Double]? = nil

        if let fontDict = attrs[NSAttributedString.Key("AXFont")] as? [String: Any] {
            if let sz = fontDict["AXFontSize"] as? NSNumber {
                fontSize = sz.doubleValue
            }
            if let fam = fontDict["AXFontFamily"] as? String {
                fontFamily = fam
            } else if let name = fontDict["AXFontName"] as? String {
                fontFamily = name
            }
        } else if let nsFont = attrs[.font] as? NSFont {
            fontSize = Double(nsFont.pointSize)
            fontFamily = nsFont.familyName ?? nsFont.fontName
        }

        if let rawColor = attrs[NSAttributedString.Key("AXForegroundColor")],
           CFGetTypeID(rawColor as CFTypeRef) == CGColor.typeID {
            let cgColor = rawColor as! CGColor
            if let srgb = cgColor.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil),
               let comps = srgb.components, comps.count >= 3 {
                colorRGB = [Double(comps[0]), Double(comps[1]), Double(comps[2])]
            }
        }

        if fontFamily.isEmpty && colorRGB == nil {
            return nil
        }
        return FontPayload(size: fontSize, family: fontFamily, color: colorRGB)
    }

    private func sliceValue(_ value: String, caretLoc: Int, selLen: Int) -> (String, String) {
        let ns = value as NSString
        let total = ns.length
        let clampedLoc = min(max(0, caretLoc), total)
        let beforeStart = max(0, clampedLoc - 4000)
        let before = ns.substring(with: NSRange(location: beforeStart, length: clampedLoc - beforeStart))
        let afterStart = min(total, clampedLoc + selLen)
        let afterLen = min(1000, max(0, total - afterStart))
        let after = afterLen > 0 ? ns.substring(with: NSRange(location: afterStart, length: afterLen)) : ""
        return (before, after)
    }
}
