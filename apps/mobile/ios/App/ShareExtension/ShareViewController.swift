import UIKit
import UniformTypeIdentifiers

/// "Share → SplitEco" (epic mobile-apps, MB-6, design §6).
///
/// Saves the first shared image into the App Group folder the app's
/// NativeDevice plugin reads, then opens `spliteco://share` so the app shows its
/// scanner with it. If iOS will not open the app from here, the image waits
/// and the scanner opens the next time SplitEco comes to the front.
final class ShareViewController: UIViewController {
    private static let appGroup = "group.eco.marvel.spliteco"
    private static let maxBytes = 20 * 1024 * 1024

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        Task { await handOff() }
    }

    private func firstImageProvider() -> NSItemProvider? {
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        for item in items {
            for provider in item.attachments ?? [] where provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                return provider
            }
        }
        return nil
    }

    private func loadImage(_ provider: NSItemProvider) async -> (Data, String)? {
        await withCheckedContinuation { done in
            _ = provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                guard let data, data.count <= Self.maxBytes else { return done.resume(returning: nil) }
                let type = provider.registeredTypeIdentifiers
                    .compactMap { UTType($0) }
                    .first { $0.conforms(to: .image) }
                done.resume(returning: (data, type?.preferredMIMEType ?? "image/jpeg"))
            }
        }
    }

    private func handOff() async {
        if let provider = firstImageProvider(),
           let (data, mimeType) = await loadImage(provider),
           let folder = FileManager.default
               .containerURL(forSecurityApplicationGroupIdentifier: Self.appGroup)?
               .appendingPathComponent("SharedImage", isDirectory: true) {
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                try data.write(to: folder.appendingPathComponent("image"), options: .atomic)
                let meta = ["mimeType": mimeType, "name": provider.suggestedName ?? "shared"]
                try JSONSerialization.data(withJSONObject: meta).write(to: folder.appendingPathComponent("meta.json"), options: .atomic)
                openApp(URL(string: "spliteco://share")!)
            } catch {
                // Nothing saved: just close the sheet.
            }
        }
        extensionContext?.completeRequest(returningItems: nil)
    }

    /// Extensions have no UIApplication.shared; the app object is still in the responder chain.
    private func openApp(_ url: URL) {
        var responder: UIResponder? = self
        while let r = responder {
            if let app = r as? UIApplication {
                app.open(url, options: [:], completionHandler: nil)
                return
            }
            responder = r.next
        }
    }
}
