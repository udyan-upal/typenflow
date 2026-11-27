import Cocoa
import Carbon.HIToolbox

struct ArmedKeys {
    var tab: Bool = false
    var shiftTab: Bool = false
    var digits: Int = 0
    var arrows: Bool = false
    var enter: Bool = false
    var esc: Bool = false
    var trigger: Bool = false

    var hasActiveOverlay: Bool {
        tab || shiftTab || digits > 0 || arrows || enter || esc
    }

    mutating func disarmAll() {
        tab = false
        shiftTab = false
        digits = 0
        arrows = false
        enter = false
        esc = false
        // Note: trigger (Option+Tab) stays armed if requested
    }
}

final class EventTapManager {
    private var eventTap: CFMachPort?
    private var runLoopSource: CFRunLoopSource?
    private var armed = ArmedKeys()
    private var lastScrollEmitTime: TimeInterval = 0
    private let onTyping: () -> Void
    private let onMouse: () -> Void

    init(onTyping: @escaping () -> Void, onMouse: @escaping () -> Void) {
        self.onTyping = onTyping
        self.onMouse = onMouse
    }

    func updateState(
        tab: Bool?,
        shiftTab: Bool?,
        digits: Int?,
        arrows: Bool?,
        enter: Bool?,
        esc: Bool?,
        trigger: Bool?
    ) {
        if let tab { armed.tab = tab }
        if let shiftTab { armed.shiftTab = shiftTab }
        if let digits { armed.digits = max(0, min(5, digits)) }
        if let arrows { armed.arrows = arrows }
        if let enter { armed.enter = enter }
        if let esc { armed.esc = esc }
        if let trigger { armed.trigger = trigger }
    }

    func start() -> Bool {
        if eventTap != nil { return true }

        let mask: CGEventMask =
            (1 << CGEventType.keyDown.rawValue) |
            (1 << CGEventType.leftMouseDown.rawValue) |
            (1 << CGEventType.leftMouseUp.rawValue) |
            (1 << CGEventType.rightMouseUp.rawValue) |
            (1 << CGEventType.scrollWheel.rawValue)

        let refcon = Unmanaged.passUnretained(self).toOpaque()
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .defaultTap,
            eventsOfInterest: mask,
            callback: { _, type, event, refcon -> Unmanaged<CGEvent>? in
                guard let refcon else { return Unmanaged.passUnretained(event) }
                let manager = Unmanaged<EventTapManager>.fromOpaque(refcon).takeUnretainedValue()
                return manager.handleEvent(type: type, event: event)
            },
            userInfo: refcon
        ) else {
            JSONLEmitter.shared.log("CGEventTap failed to create (Accessibility permission likely not granted yet)")
            return false
        }

        eventTap = tap
        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        runLoopSource = source
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        return true
    }

    private func handleEvent(type: CGEventType, event: CGEvent) -> Unmanaged<CGEvent>? {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap = eventTap {
                CGEvent.tapEnable(tap: tap, enable: true)
            }
            return Unmanaged.passUnretained(event)
        }

        if type == .scrollWheel {
            let now = ProcessInfo.processInfo.systemUptime
            let hadOverlay = armed.hasActiveOverlay
            if hadOverlay {
                armed.disarmAll()
            }
            if hadOverlay || (now - lastScrollEmitTime) >= 0.15 {
                lastScrollEmitTime = now
                JSONLEmitter.shared.send(SimpleEventMessage(t: "scroll"))
            }
            return Unmanaged.passUnretained(event)
        }

        if type == .leftMouseDown {
            if armed.hasActiveOverlay {
                armed.disarmAll()
                JSONLEmitter.shared.send(SimpleEventMessage(t: "scroll"))
            }
            return Unmanaged.passUnretained(event)
        }

        if type == .leftMouseUp || type == .rightMouseUp {
            armed.disarmAll()
            JSONLEmitter.shared.send(SimpleEventMessage(t: "mouse"))
            onMouse()
            return Unmanaged.passUnretained(event)
        }

        guard type == .keyDown else {
            return Unmanaged.passUnretained(event)
        }

        // Ignore our own synthetic typing events
        if event.getIntegerValueField(.eventSourceUserData) == Typer.syntheticEventTag {
            return Unmanaged.passUnretained(event)
        }

        let keyCode = Int(event.getIntegerValueField(.keyboardEventKeycode))
        let flags = event.flags
        let hasCmd = flags.contains(.maskCommand)
        let hasCtrl = flags.contains(.maskControl)
        let hasOpt = flags.contains(.maskAlternate)
        let hasShift = flags.contains(.maskShift)

        // Option+Tab manual trigger
        if keyCode == kVK_Tab && hasOpt && !hasCmd && !hasCtrl && !hasShift && armed.trigger {
            JSONLEmitter.shared.send(KeyMessage(k: "trigger", n: nil))
            return nil
        }

        // Shift+Tab -> accept whole line
        if keyCode == kVK_Tab && hasShift && !hasCmd && !hasCtrl && !hasOpt && armed.shiftTab {
            armed.disarmAll()
            JSONLEmitter.shared.send(KeyMessage(k: "shifttab", n: nil))
            return nil
        }

        // Backtick (`) -> accept whole line (no Shift so ~ passes through)
        if keyCode == kVK_ANSI_Grave && !hasShift && !hasCmd && !hasCtrl && !hasOpt && armed.shiftTab {
            armed.disarmAll()
            JSONLEmitter.shared.send(KeyMessage(k: "grave", n: nil))
            return nil
        }

        // Tab -> accept next word
        if keyCode == kVK_Tab && !hasShift && !hasCmd && !hasCtrl && !hasOpt && armed.tab {
            JSONLEmitter.shared.send(KeyMessage(k: "tab", n: nil))
            return nil
        }

        // Escape -> dismiss suggestion (first Esc swallowed, disarms immediately)
        if keyCode == kVK_Escape && !hasCmd && !hasCtrl && !hasOpt && armed.esc {
            armed.disarmAll()
            JSONLEmitter.shared.send(KeyMessage(k: "esc", n: nil))
            return nil
        }

        // Arrow up/down (emoji picker)
        if armed.arrows && !hasCmd && !hasCtrl && !hasOpt {
            if keyCode == kVK_UpArrow {
                JSONLEmitter.shared.send(KeyMessage(k: "up", n: nil))
                return nil
            }
            if keyCode == kVK_DownArrow {
                JSONLEmitter.shared.send(KeyMessage(k: "down", n: nil))
                return nil
            }
        }

        // Enter (emoji picker)
        if armed.enter && !hasCmd && !hasCtrl && !hasOpt && (keyCode == kVK_Return || keyCode == kVK_ANSI_KeypadEnter) {
            armed.disarmAll()
            JSONLEmitter.shared.send(KeyMessage(k: "enter", n: nil))
            return nil
        }

        // Digit keys 1..5 (alternatives / emoji)
        if armed.digits > 0 && !hasCmd && !hasCtrl && !hasOpt && !hasShift {
            let digitMap: [Int: Int] = [
                kVK_ANSI_1: 1,
                kVK_ANSI_2: 2,
                kVK_ANSI_3: 3,
                kVK_ANSI_4: 4,
                kVK_ANSI_5: 5
            ]
            if let digit = digitMap[keyCode], digit <= armed.digits {
                armed.disarmAll()
                JSONLEmitter.shared.send(KeyMessage(k: "digit", n: digit))
                return nil
            }
        }

        // Any other key disarms everything immediately so normal typing is never swallowed
        armed.disarmAll()
        JSONLEmitter.shared.send(TypingMessage(code: keyCode, cmd: hasCmd))
        onTyping()
        return Unmanaged.passUnretained(event)
    }
}
