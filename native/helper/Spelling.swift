import Cocoa

final class SpellingService {
    var enabled: Bool = true
    private var ignoredWords: Set<String> = []
    private let checker = NSSpellChecker.shared

    init() {
        checker.automaticallyIdentifiesLanguages = true
    }

    func setIgnoredWords(_ words: [String]) {
        ignoredWords = Set(words.map { $0.lowercased() })
    }

    func analyze(before: String) -> (completions: [String], typo: TypoPayload?) {
        guard enabled, !before.isEmpty else {
            return ([], nil)
        }

        // Check partial word right before caret
        if let partialMatch = extractTrailingWord(before) {
            let word = partialMatch.word
            if word.count >= 2 && !isIgnored(word) {
                let nsWord = word as NSString
                let range = NSRange(location: 0, length: nsWord.length)
                let rawCompletions = checker.completions(
                    forPartialWordRange: range,
                    in: word,
                    language: nil,
                    inSpellDocumentWithTag: 0
                ) ?? []
                let completions = Array(rawCompletions.filter { $0.lowercased() != word.lowercased() }.prefix(5))

                // Check if partial word is already misspelled (only for >= 3 chars)
                var typo: TypoPayload? = nil
                if word.count >= 3 {
                    let misspelled = checker.checkSpelling(of: word, startingAt: 0)
                    if misspelled.location != NSNotFound && misspelled.length == nsWord.length {
                        let guesses = checker.guesses(forWordRange: misspelled, in: word, language: nil, inSpellDocumentWithTag: 0) ?? []
                        if let fix = guesses.first, fix.lowercased() != word.lowercased() {
                            typo = TypoPayload(
                                word: word,
                                back: word.count,
                                len: word.count,
                                fix: fix,
                                trail: "",
                                partial: true
                            )
                        }
                    }
                }
                return (completions, typo)
            }
            return ([], nil)
        }

        // Check just-finished word followed by a single space or punctuation
        if let finished = extractJustFinishedWord(before) {
            let word = finished.word
            if word.count >= 2 && !isIgnored(word) {
                let nsWord = word as NSString
                let misspelled = checker.checkSpelling(of: word, startingAt: 0)
                if misspelled.location != NSNotFound && misspelled.length == nsWord.length {
                    let guesses = checker.guesses(forWordRange: misspelled, in: word, language: nil, inSpellDocumentWithTag: 0) ?? []
                    if let fix = guesses.first, fix.lowercased() != word.lowercased() {
                        let typo = TypoPayload(
                            word: word,
                            back: word.count + finished.trail.count,
                            len: word.count,
                            fix: fix,
                            trail: finished.trail,
                            partial: false
                        )
                        return ([], typo)
                    }
                }
            }
        }

        return ([], nil)
    }

    private func isIgnored(_ word: String) -> Bool {
        if ignoredWords.contains(word.lowercased()) { return true }
        // Ignore words with digits or all-caps acronyms
        if word.rangeOfCharacter(from: .decimalDigits) != nil { return true }
        if word.count >= 2 && word == word.uppercased() && word != word.lowercased() { return true }
        return false
    }

    private func extractTrailingWord(_ text: String) -> (word: String, range: Range<String.Index>)? {
        guard let last = text.last, last.isLetter || last == "'" else { return nil }
        var start = text.endIndex
        while start > text.startIndex {
            let prev = text.index(before: start)
            let ch = text[prev]
            if ch.isLetter || ch == "'" || ch == "-" {
                start = prev
            } else {
                break
            }
        }
        let word = String(text[start..<text.endIndex])
        return word.isEmpty ? nil : (word, start..<text.endIndex)
    }

    private func extractJustFinishedWord(_ text: String) -> (word: String, trail: String)? {
        guard let last = text.last, last == " " || last == "," || last == "." || last == ";" || last == ":" else {
            return nil
        }
        let beforeTrail = text.dropLast()
        guard let match = extractTrailingWord(String(beforeTrail)) else { return nil }
        return (match.word, String(last))
    }
}
