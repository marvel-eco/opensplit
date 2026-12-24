import Foundation

/// A picture shared into SplitEco from another app. The share sheet leaves it in
/// the App Group, and it waits there until the app is open and signed in.
nonisolated enum SharedPhoto {
    private static var folder: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Standing.group)?.appending(path: "SharedImage") }

    /// Keeps a copy of a file that is about to go away.
    static func leave(_ file: URL) throws {
        guard let folder else { throw CocoaError(.fileNoSuchFile) }
        try? FileManager.default.removeItem(at: folder)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try FileManager.default.copyItem(at: file, to: folder.appending(path: "image"))
        // A copy keeps the photo's own dates; this one is when it was shared.
        try FileManager.default.setAttributes([.modificationDate: Date.now], ofItemAtPath: folder.appending(path: "image").path)
    }
    /// The waiting picture, once. One left for more than a day is forgotten.
    static func take() -> Data? {
        guard let image = folder?.appending(path: "image"), let at = try? FileManager.default.attributesOfItem(atPath: image.path)[.modificationDate] as? Date else { return nil }
        defer { clear() }
        return at.timeIntervalSinceNow > -86_400 ? try? Data(contentsOf: image) : nil
    }
    static func clear() { if let folder { try? FileManager.default.removeItem(at: folder) } }
}
