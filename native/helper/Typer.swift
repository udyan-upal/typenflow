import Cocoa
import Carbon.HIToolbox

enum Typer {
    /// Magic userData tag ("TNFL") so our own CGEventTap ignores synthetic events.
    static let syntheticEventTag: Int64 = 0x544E464C

    static func insert(text: String, backspaces: Int) {
        guard let source = CGEventSource(stateID: .privateState) else { return }

        // 1. Send requested backspaces first
        if backspaces > 0 {
            for _ in 0..<backspaces {
                postKey(source: source, keyCode: CGKeyCode(kVK_Delete))
                usleep(2000)
            }
        }

        // 2. Replace newlines with spaces (v1 single-line completions)
        let sanitized = text
            .replacingOccurrences(of: "\r\n", with: " ")
            .replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "\r", with: " ")

        guard !sanitized.isEmpty else {
            JSONLEmitter.shared.send(InsertedMessage(len: 0))
            return
        }

        // 3. Send UTF-16 chunks (<= 16 code units per CGEvent)
        let utf16 = Array(sanitized.utf16)
        let chunkSize = 16
        var offset = 0

        while offset < utf16.count {
            let end = min(offset + chunkSize, utf16.count)
            var chunk = Array(utf16[offset..<end])

            if let down = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: true),
               let up = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: false) {
                down.flags = []
                up.flags = []
                down.setIntegerValueField(.eventSourceUserData, value: syntheticEventTag)
                up.setIntegerValueField(.eventSourceUserData, value: syntheticEventTag)

                down.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: &chunk)
                up.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: &chunk)

                down.post(tap: .cgSessionEventTap)
                up.post(tap: .cgSessionEventTap)
            }

            offset = end
            if offset < utf16.count {
                usleep(3000)
            }
        }

        JSONLEmitter.shared.send(InsertedMessage(len: sanitized.count))
    }

    private static func postKey(source: CGEventSource, keyCode: CGKeyCode) {
        if let down = CGEvent(keyboardEventSource: source, virtualKey: keyCode, keyDown: true),
           let up = CGEvent(keyboardEventSource: source, virtualKey: keyCode, keyDown: false) {
            down.flags = []
            up.flags = []
            down.setIntegerValueField(.eventSourceUserData, value: syntheticEventTag)
            up.setIntegerValueField(.eventSourceUserData, value: syntheticEventTag)
            down.post(tap: .cgSessionEventTap)
            up.post(tap: .cgSessionEventTap)
        }
    }
}
