import Cocoa
import ApplicationServices

func macOSVersionString() -> String {
    let v = ProcessInfo.processInfo.operatingSystemVersion
    return "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
}

func runSelfTest(testFM: Bool) {
    let appleModel = AppleModelService()
    let spelling = SpellingService()

    let fmStatus = appleModel.availabilityString()
    let trusted = AXIsProcessTrusted()
    let spellCheck = spelling.analyze(before: "I went to teh ")

    struct SelfTestReport: Encodable {
        let ok: Bool
        let macos: String
        let trusted: Bool
        let fm: String
        let spellTestTypoFix: String?
    }

    let report = SelfTestReport(
        ok: true,
        macos: macOSVersionString(),
        trusted: trusted,
        fm: fmStatus,
        spellTestTypoFix: spellCheck.typo?.fix
    )
    JSONLEmitter.shared.send(report)

    if testFM {
        let sem = DispatchSemaphore(value: 0)
        appleModel.generate(
            id: "selftest",
            instructions: "You are an autocomplete engine. Continue the user's text from the cursor. Output ONLY the continuation, no quotes, no explanation. Max 5 words.",
            prompt: "App: Notes\nText before cursor: Thanks for sending over the",
            maxTokens: 16,
            temperature: 0.2
        )
        // Wait up to 8s for FoundationModels response
        DispatchQueue.global().asyncAfter(deadline: .now() + 8.0) {
            sem.signal()
        }
        // Pump runloop briefly while waiting
        let deadline = Date().addingTimeInterval(6.0)
        while Date() < deadline {
            RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.1))
        }
    }
    exit(0)
}

// MARK: - Main Entry Point

let args = Set(CommandLine.arguments)
if args.contains("--selftest") {
    runSelfTest(testFM: args.contains("--test-fm"))
}

// Initialize NSApplication in accessory/prohibited mode so Cocoa & AX work cleanly
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let spelling = SpellingService()
let appleModel = AppleModelService()
let axMonitor = AccessibilityMonitor(spelling: spelling)
let eventTap = EventTapManager(
    onTyping: { axMonitor.scheduleRefresh(delayMs: 30) },
    onMouse: { axMonitor.scheduleRefresh(delayMs: 40) }
)

let trusted = AXIsProcessTrusted()
let fmStatus = appleModel.availabilityString()

axMonitor.start()
if trusted {
    _ = eventTap.start()
}

// Periodically ensure event tap starts once permission is granted
Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { _ in
    if AXIsProcessTrusted() {
        _ = eventTap.start()
    }
}

JSONLEmitter.shared.send(
    ReadyMessage(
        trusted: trusted,
        macos: macOSVersionString(),
        fm: fmStatus
    )
)

// Read newline-delimited JSON commands from stdin on a background queue
let stdinQueue = DispatchQueue(label: "dev.typenflow.helper.stdin")
stdinQueue.async {
    let decoder = JSONDecoder()
    while let line = readLine(strippingNewline: true) {
        if line.isEmpty { continue }
        guard let data = line.data(using: .utf8),
              let cmd = try? decoder.decode(IncomingCommand.self, from: data) else {
            JSONLEmitter.shared.log("Invalid command JSON")
            continue
        }

        DispatchQueue.main.async {
            switch cmd.c {
            case "state":
                eventTap.updateState(
                    tab: cmd.tab,
                    shiftTab: cmd.shiftTab,
                    digits: cmd.digits,
                    arrows: cmd.arrows,
                    enter: cmd.enter,
                    esc: cmd.esc,
                    trigger: cmd.trigger
                )
            case "insert":
                Typer.insert(text: cmd.text ?? "", backspaces: cmd.back ?? 0)
                axMonitor.scheduleRefresh(delayMs: 40)
            case "refresh":
                axMonitor.readContext()
            case "prompt":
                axMonitor.promptForPermission()
            case "ignoreWords":
                spelling.setIgnoredWords(cmd.words ?? [])
            case "config":
                if let spell = cmd.spell {
                    spelling.enabled = spell
                }
            case "fm.prewarm":
                appleModel.prewarm(instructions: cmd.instructions)
            case "fm.generate":
                let id = cmd.id ?? UUID().uuidString
                appleModel.generate(
                    id: id,
                    instructions: cmd.instructions ?? "Continue the user's text from the cursor. Output ONLY the continuation.",
                    prompt: cmd.prompt ?? "",
                    maxTokens: cmd.maxTokens ?? 16,
                    temperature: cmd.temperature ?? 0.2
                )
            case "fm.cancel":
                if let id = cmd.id {
                    appleModel.cancel(id: id)
                }
            case "quit":
                exit(0)
            default:
                JSONLEmitter.shared.log("Unknown command: \(cmd.c)")
            }
        }
    }
    // Stdin closed -> parent exited
    DispatchQueue.main.async {
        exit(0)
    }
}

app.run()
