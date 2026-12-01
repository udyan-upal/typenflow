import Foundation

// MARK: - Helper -> Electron JSONL Messages

struct RectPayload: Encodable {
    let x: Double
    let y: Double
    let w: Double
    let h: Double
}

struct FontPayload: Encodable {
    let size: Double
    let family: String
    let color: [Double]?
}

struct TypoPayload: Encodable {
    let word: String
    let back: Int
    let len: Int
    let fix: String
    let trail: String
    let partial: Bool
}

struct ReadyMessage: Encodable {
    let t = "ready"
    let trusted: Bool
    let screenTrusted: Bool
    let macos: String
    let fm: String
}

struct PermMessage: Encodable {
    let t = "perm"
    let trusted: Bool
    let screenTrusted: Bool
}

struct ScreenContextMessage: Encodable {
    let t = "screen"
    let bundleId: String
    let windowTitle: String
    let text: String
}

struct TranscriptMessage: Encodable {
    let t = "transcript"
    let bundleId: String
    let windowTitle: String
    let elementId: Int
    let text: String
}

struct AppMessage: Encodable {
    let t = "app"
    let bundleId: String
    let name: String
    let pid: Int32
}

struct ContextMessage: Encodable {
    let t = "ctx"
    let seq: Int
    let bundleId: String
    let windowTitle: String
    let role: String
    let subrole: String
    let desc: String
    let elementId: Int
    let before: String
    let after: String
    let selLen: Int
    let caret: RectPayload
    let caretExact: Bool
    let field: RectPayload?
    let font: FontPayload?
    let wordCompletions: [String]
    let typo: TypoPayload?
}

struct NoContextMessage: Encodable {
    let t = "noctx"
    let reason: String
}

struct TypingMessage: Encodable {
    let t = "typing"
    let code: Int
    let cmd: Bool
}

struct KeyMessage: Encodable {
    let t = "key"
    let k: String
    let n: Int?
}

struct SimpleEventMessage: Encodable {
    let t: String
}

struct InsertedMessage: Encodable {
    let t = "inserted"
    let len: Int
}

struct FMDeltaMessage: Encodable {
    let t = "fm.delta"
    let id: String
    let text: String
}

struct FMDoneMessage: Encodable {
    let t = "fm.done"
    let id: String
}

struct FMErrorMessage: Encodable {
    let t = "fm.error"
    let id: String
    let msg: String
}

struct LogMessage: Encodable {
    let t = "log"
    let m: String
}

// MARK: - Electron -> Helper JSONL Commands

struct IncomingCommand: Decodable {
    let c: String
    // state
    let tab: Bool?
    let shiftTab: Bool?
    let digits: Int?
    let arrows: Bool?
    let enter: Bool?
    let esc: Bool?
    let trigger: Bool?
    // insert
    let text: String?
    let back: Int?
    // ignoreWords
    let words: [String]?
    // config
    let spell: Bool?
    let screen: Bool?
    let transcript: Bool?
    // fm.generate / fm.cancel
    let id: String?
    let instructions: String?
    let prompt: String?
    let maxTokens: Int?
    let temperature: Double?
}

// MARK: - Thread-Safe JSONL Emitter

final class JSONLEmitter: @unchecked Sendable {
    static let shared = JSONLEmitter()

    private let lock = NSLock()
    private let encoder: JSONEncoder = {
        let enc = JSONEncoder()
        enc.outputFormatting = []
        return enc
    }()

    func send<T: Encodable>(_ message: T) {
        lock.lock()
        defer { lock.unlock() }
        guard let data = try? encoder.encode(message) else { return }
        var output = data
        output.append(0x0A) // newline
        FileHandle.standardOutput.write(output)
    }

    func log(_ message: String) {
        send(LogMessage(m: message))
    }
}
