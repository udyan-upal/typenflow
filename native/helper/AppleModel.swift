import Foundation

#if canImport(FoundationModels)
import FoundationModels
#endif

final class AppleModelService: @unchecked Sendable {
    private let lock = NSLock()
    private var activeTasks: [String: Task<Void, Never>] = [:]
    private var requestCount = 0
    private var cachedInstructions: String?

    #if canImport(FoundationModels)
    private var sessionStorage: AnyObject?
    #endif

    func availabilityString() -> String {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available:
                return "available"
            case .unavailable(.appleIntelligenceNotEnabled):
                return "notEnabled"
            case .unavailable(.deviceNotEligible):
                return "notEligible"
            case .unavailable(.modelNotReady):
                return "notReady"
            @unknown default:
                return "notReady"
            }
        }
        #endif
        return "unsupportedOS"
    }

    func prewarm(instructions: String? = nil) {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            guard SystemLanguageModel.default.availability == .available else { return }
            let session = getOrCreateSession(instructions: instructions ?? cachedInstructions)
            session.prewarm()
        }
        #endif
    }

    func generate(id: String, instructions: String, prompt: String, maxTokens: Int, temperature: Double) {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            guard SystemLanguageModel.default.availability == .available else {
                JSONLEmitter.shared.send(FMErrorMessage(id: id, msg: "Apple Intelligence unavailable: \(availabilityString())"))
                return
            }

            cancel(id: id)

            let task = Task { [weak self] in
                guard let self else { return }
                do {
                    let session = self.getOrCreateSession(instructions: instructions)
                    let options = GenerationOptions(
                        temperature: temperature,
                        maximumResponseTokens: maxTokens
                    )
                    var emittedCount = 0
                    let stream = session.streamResponse(to: prompt, options: options)
                    for try await snapshot in stream {
                        if Task.isCancelled { return }
                        let full = snapshot.content
                        if full.count > emittedCount {
                            let startIdx = full.index(full.startIndex, offsetBy: emittedCount)
                            let delta = String(full[startIdx...])
                            emittedCount = full.count
                            if !delta.isEmpty {
                                JSONLEmitter.shared.send(FMDeltaMessage(id: id, text: delta))
                            }
                        }
                    }
                    if !Task.isCancelled {
                        JSONLEmitter.shared.send(FMDoneMessage(id: id))
                    }
                } catch {
                    if !Task.isCancelled {
                        JSONLEmitter.shared.send(FMErrorMessage(id: id, msg: error.localizedDescription))
                    }
                }
                self.removeTask(id: id)
            }

            lock.lock()
            activeTasks[id] = task
            lock.unlock()
            return
        }
        #endif
        JSONLEmitter.shared.send(FMErrorMessage(id: id, msg: "FoundationModels requires macOS 26+"))
    }

    func cancel(id: String) {
        lock.lock()
        let task = activeTasks.removeValue(forKey: id)
        lock.unlock()
        task?.cancel()
    }

    private func removeTask(id: String) {
        lock.lock()
        activeTasks.removeValue(forKey: id)
        lock.unlock()
    }

    #if canImport(FoundationModels)
    @available(macOS 26.0, *)
    private func getOrCreateSession(instructions: String?) -> LanguageModelSession {
        lock.lock()
        defer { lock.unlock() }

        let needsFresh = sessionStorage == nil
            || requestCount >= 8
            || (instructions != nil && instructions != cachedInstructions)

        if needsFresh {
            let resolvedInstructions = instructions ?? "You are an autocomplete engine. Continue the user's text from the cursor. Output ONLY the continuation."
            let session = LanguageModelSession(model: .default, instructions: resolvedInstructions)
            sessionStorage = session
            cachedInstructions = resolvedInstructions
            requestCount = 1
            return session
        }

        requestCount += 1
        return sessionStorage as! LanguageModelSession
    }
    #endif
}
