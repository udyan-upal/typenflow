import Cocoa
import ApplicationServices

func macOSVersionString() -> String {
    let v = ProcessInfo.processInfo.operatingSystemVersion
    return "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
}

func runSelfTest(testFM: Bool) {
    let appleModel = AppleModelService()
    let spelling = SpellingService()
    let screenContext = ScreenContextService()

    let fmStatus = appleModel.availabilityString()
    let trusted = AXIsProcessTrusted()
    let screenTrusted = screenContext.hasPermission()
    let spellCheck = spelling.analyze(before: "I went to teh ")

    // Offscreen NSTextView smoke test verifying AppKit text storage & layout manager
    let textView = NSTextView(frame: NSRect(x: 0, y: 0, width: 320, height: 80))
    textView.string = "Hello typenflow"
    textView.setSelectedRange(NSRange(location: textView.string.count, length: 0))
    let nsTextViewOk = (textView.string == "Hello typenflow" && textView.selectedRange().location == 15)

    struct SelfTestReport: Encodable {
        let ok: Bool
        let macos: String
        let trusted: Bool
        let screenTrusted: Bool
        let fm: String
        let spellTestTypoFix: String?
        let nsTextViewOk: Bool
    }

    let report = SelfTestReport(
        ok: nsTextViewOk,
        macos: macOSVersionString(),
        trusted: trusted,
        screenTrusted: screenTrusted,
        fm: fmStatus,
        spellTestTypoFix: spellCheck.typo?.fix,
        nsTextViewOk: nsTextViewOk
    )
    JSONLEmitter.shared.send(report)

    if testFM {
        appleModel.generate(
            id: "selftest",
            instructions: "You are an autocomplete engine. Continue the user's text from the cursor. Output ONLY the continuation, no quotes, no explanation. Max 5 words.",
            prompt: "App: Notes\nText before cursor: Thanks for sending over the",
            maxTokens: 16,
            temperature: 0.2
        )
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

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let spelling = SpellingService()
let appleModel = AppleModelService()
let screenContext = ScreenContextService()
let transcript = TranscriptReader()
let axMonitor = AccessibilityMonitor(
    spelling: spelling,
    screenContext: screenContext,
    transcript: transcript
)
let eventTap = EventTapManager(
    onTyping: { axMonitor.scheduleRefresh(delayMs: 30) },
    onMouse: { axMonitor.scheduleRefresh(delayMs: 40) }
)

let trusted = AXIsProcessTrusted()
let screenTrusted = screenContext.hasPermission()
let fmStatus = appleModel.availabilityString()

axMonitor.start()
if trusted {
    _ = eventTap.start()
}

var lastScreenTrusted = screenTrusted
Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { _ in
    let axNow = AXIsProcessTrusted()
    if axNow {
        _ = eventTap.start()
    }
    let scNow = screenContext.hasPermission()
    if scNow != lastScreenTrusted {
        lastScreenTrusted = scNow
        JSONLEmitter.shared.send(PermMessage(trusted: axNow, screenTrusted: scNow))
    }
}

JSONLEmitter.shared.send(
    ReadyMessage(
        trusted: trusted,
        screenTrusted: screenTrusted,
        macos: macOSVersionString(),
        fm: fmStatus
    )
)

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
            case "screen.prompt":
                let granted = screenContext.requestPermission()
                JSONLEmitter.shared.send(PermMessage(trusted: AXIsProcessTrusted(), screenTrusted: granted))
            case "ignoreWords":
                spelling.setIgnoredWords(cmd.words ?? [])
            case "config":
                if let spell = cmd.spell {
                    spelling.enabled = spell
                }
                if let screen = cmd.screen {
                    screenContext.enabled = screen
                }
                if let transcriptEnabled = cmd.transcript {
                    transcript.enabled = transcriptEnabled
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
    DispatchQueue.main.async {
        exit(0)
    }
}

app.run()
