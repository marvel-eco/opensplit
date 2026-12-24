import UIKit
import UniformTypeIdentifiers

/// Share a picture of a receipt to SplitEco. It is left for the app, which opens
/// on it. If iOS won't open the app from here, the picture waits until you do.
final class ShareViewController: UIViewController {
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        let picture = items.flatMap { $0.attachments ?? [] }.first { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }
        guard let picture else { return done(false) }
        // As a file, so a large photo never has to fit in the share sheet's small memory. It goes when this returns.
        _ = picture.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { @Sendable [weak self] file, _ in
            let left = file.map { f in (try? SharedPhoto.leave(f)) != nil } ?? false
            Task { @MainActor in self?.done(left) }
        }
    }

    private func done(_ left: Bool) {
        guard left else {
            let alert = UIAlertController(title: "That picture couldn't be opened", message: "Save it to Photos, then choose it from the scanner in SplitEco.", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { [extensionContext] _ in extensionContext?.completeRequest(returningItems: nil) })
            present(alert, animated: true)
            return
        }
        // Extensions have no shared application, but it is up the responder chain.
        var next: UIResponder? = self
        while let r = next, !(r is UIApplication) { next = r.next }
        (next as? UIApplication)?.open(URL(string: "spliteco://share")!)
        extensionContext?.completeRequest(returningItems: nil)
    }
}
