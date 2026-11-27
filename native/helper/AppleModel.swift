import Foundation

#if canImport(FoundationModels)
import FoundationModels
#endif

final class AppleModelService: @unchecked Sendable {
    private let lock = NSLock()
    private var activeTasks: [String: Task<Void, Never>] = [:]
    private var cachedInstructions: String?

    #if canImport(FoundationModels)
    /// Prewarmed clean standby session so every completion starts with an empty
    /// transcript (no stale echoes from previous requests) without paying cold-start cost.
    private var standbySession: AnyObject?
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
            let resolved = instructions ?? cachedInstructions ?? defaultInstructions
            let session = LanguageModelSession(model: .default, instructions: resolved)
            session.prewarm()
            lock.lock()
            standbySession = session
            cachedInstructions = resolved
            lock.unlock()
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
                    let session = self.takeCleanSession(instructions: instructions)
                    // Immediately prewarm a fresh standby session for the next keystroke pause
                    self.replenishStandby(instructions: instructions)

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

    private let defaultInstructions =
        "You are an inline autocomplete engine. Continue the user text directly from the cursor. Output ONLY the continuation."

    #if canImport(FoundationModels)
    @available(macOS 26.0, *)
    private func takeCleanSession(instructions: String) -> LanguageModelSession {
        lock.lock()
        defer { lock.unlock() }

        if let standby = standbySession as? LanguageModelSession,
           cachedInstructions == instructions {
            standbySession = nil
            return standby
        }

        cachedInstructions = instructions
        return LanguageModelSession(model: .default, instructions: instructions)
    }

    @available(macOS 26.0, *)
    private func replenishStandby(instructions: String) {
        let next = LanguageModelSession(model: .default, instructions: instructions)
        next.prewarm()
        lock.lock()
        standbySession = next
        cachedInstructions = instructions
        lock.unlock()
    }
    #endif
}
