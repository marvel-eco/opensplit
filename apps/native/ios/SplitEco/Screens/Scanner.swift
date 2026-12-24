import AVFoundation
import PhotosUI
import SwiftUI
import Vision

/// Point at a receipt: an outline finds it, holds, and the server reads it.
struct Scanner: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    /// The scan, and whether to split it by its items.
    var use: (Scan, Bool, Data) -> Void
    @State private var camera = Camera()
    @State private var photo: UIImage?
    @State private var scan: Scan?
    @State private var jpeg = Data()
    @State private var problem: String?
    @State private var item: PhotosPickerItem?
    /// A picture shared from another app that the server couldn't be asked about. Trying again reads the same one.
    @State private var again: UIImage?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let photo { Image(uiImage: photo).resizable().scaledToFit().padding(.top, 64).padding(.bottom, 270).transition(.opacity) } // Clear of the caption and buttons, which would be lost on white paper.
            else if camera.ready {
                Preview(session: camera.session).ignoresSafeArea()
                Outline(points: camera.corners).fill(Color.coinLight.opacity(0.12)).overlay(Outline(points: camera.corners).stroke(Color.coinLight, style: .init(lineWidth: 3.5, lineJoin: .round)))
                    .opacity(camera.found ? 1 : 0).animation(Motion.zoom, value: camera.corners).ignoresSafeArea()
            }
            VStack(spacing: 12) {
                HStack {
                    IconButton("Close", "xmark") { dismiss() }.font(.body.weight(.semibold)).foregroundStyle(.white).glassy(.circle)
                    Spacer()
                }
                Spacer()
                Text(caption).font(.headline).foregroundStyle(.white).multilineTextAlignment(.center).padding(.horizontal, 18).padding(.vertical, 11).background(.black.opacity(0.6), in: .capsule).contentTransition(.opacity).animation(Motion.fade, value: caption)
                if let scan {
                    if scan.receipt?.items.isEmpty == false { Button("Split by items") { use(scan, true, jpeg) }.buttonStyle(.main) }
                    Button(scan.receipt?.totalCents != nil ? "Just use the total" : "Use this") { use(scan, false, jpeg) }.buttonStyle(.quiet)
                    if scan.receipt != nil { Button("Split it later", action: later).buttonStyle(.quiet) }
                } else if problem != nil, photo != nil { Button("Try again") { withAnimation(Motion.fade) { photo = nil; problem = nil }; if let again { read(again) } else if camera.ready { camera.resume() } else { Task { await camera.start() } } }.buttonStyle(.main) }
                if scan == nil, photo == nil {
                    PhotosPicker(selection: $item, matching: .images) { Label("Choose a photo", systemImage: "photo") }.buttonStyle(.quiet)
                }
            }
            .padding(20)
        }
        .environment(\.colorScheme, .dark)
        .task { if store.shared == nil { await camera.start() } }
        .task(id: store.shared) {
            guard let d = store.shared else { return }
            store.shared = nil
            photo = nil; scan = nil
            if let i = UIImage(data: d) { again = i; read(i) } else { problem = "That picture couldn't be opened." }
        }
        .onDisappear { camera.stop() }
        .onChange(of: camera.found) { if camera.found { Haptics.tick() } }
        .onChange(of: camera.shot) { if let i = camera.shot { read(i) } }
        .onChange(of: item) { Task { if let d = try? await item?.loadTransferable(type: Data.self), let i = UIImage(data: d) { read(i) } } }
    }

    private var caption: String {
        if let problem { return problem }
        if let r = scan?.receipt { return "\(r.items.count) \(r.items.count == 1 ? "item" : "items")" + (r.totalCents.map { ", \($0.moneyShort(r.currency ?? Currency.preferred))" } ?? "") }
        if let scan { return scan.summary }
        if photo != nil { return "Reading the receipt" }
        if camera.denied { return "SplitEco can't use the camera. Choose a photo, or allow it in Settings." }
        return !camera.ready ? "Choose a photo of the receipt" : camera.found ? "Hold steady" : "Point at the receipt"
    }

    private func later() {
        guard let scan else { return }
        Task {
            do { try await store.keepBill(scan, photo: jpeg); Haptics.success(); dismiss(); store.say("Kept in Account, Bills") } catch { Haptics.error(); withAnimation(Motion.fade) { problem = (error as? APIError)?.message } }
        }
    }

    private func read(_ image: UIImage) {
        guard photo == nil else { return }
        withAnimation(Motion.fade) { photo = image; problem = nil }
        nonisolated struct Ask: Encodable, Sendable { var image: String; var mediaType = "image/jpeg" }
        nonisolated struct R: Decodable, Sendable { var scan: Scan }
        Task {
            let k = min(1, 1600 / max(image.size.width, image.size.height)), size = CGSize(width: image.size.width * k, height: image.size.height * k)
            let format = UIGraphicsImageRendererFormat(); format.scale = 1
            let small = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
            guard let jpeg = small.jpegData(compressionQuality: 0.7) else { return }
            self.jpeg = jpeg
            do {
                let r: R = try await store.api.send("POST", "/splits/scan", body: Ask(image: jpeg.base64EncodedString()))
                guard photo === image else { return } // Another picture was shared meanwhile.
                if r.scan.kind == "other" { again = nil; Haptics.error(); withAnimation(Motion.fade) { problem = "That doesn't look like a receipt." } }
                else { Haptics.success(); withAnimation(Motion.page) { scan = r.scan } }
            } catch { guard photo === image else { return }; Haptics.error(); withAnimation(Motion.fade) { problem = (error as? APIError)?.message ?? "The receipt couldn't be read." } }
        }
    }
}

nonisolated private struct Outline: Shape {
    var points: [CGPoint]
    var animatableData: AnimatablePair<AnimatablePair<CGPoint.AnimatableData, CGPoint.AnimatableData>, AnimatablePair<CGPoint.AnimatableData, CGPoint.AnimatableData>> {
        get { .init(.init(points[0].animatableData, points[1].animatableData), .init(points[2].animatableData, points[3].animatableData)) }
        set { points[0].animatableData = newValue.first.first; points[1].animatableData = newValue.first.second; points[2].animatableData = newValue.second.first; points[3].animatableData = newValue.second.second }
    }
    func path(in r: CGRect) -> Path { Path { $0.addLines(points.map { CGPoint(x: $0.x * r.width, y: $0.y * r.height) }); $0.closeSubpath() } }
}

private struct Preview: UIViewRepresentable {
    var session: AVCaptureSession
    final class V: UIView { override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self } }
    func makeUIView(context: Context) -> V { let v = V(); let l = v.layer as! AVCaptureVideoPreviewLayer; l.session = session; l.videoGravity = .resizeAspectFill; return v }
    func updateUIView(_ v: V, context: Context) {}
}

@Observable final class Camera {
    var ready = false
    var denied = false
    var found = false
    var corners = [CGPoint(x: 0.15, y: 0.18), CGPoint(x: 0.88, y: 0.23), CGPoint(x: 0.81, y: 0.71), CGPoint(x: 0.12, y: 0.66)]
    var shot: UIImage?
    @ObservationIgnored let session = AVCaptureSession()
    @ObservationIgnored private let frames = Frames()
    @ObservationIgnored private var since: Date?

    func start() async {
        guard let device = AVCaptureDevice.default(for: .video) else { return } // A simulator has none: choose a photo instead.
        guard await AVCaptureDevice.requestAccess(for: .video) else { denied = true; return }
        guard !ready, let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) else { return }
        session.sessionPreset = .high
        session.addInput(input)
        let out = AVCaptureVideoDataOutput()
        out.alwaysDiscardsLateVideoFrames = true
        frames.seen = { [weak self] quad, image in Task { @MainActor in self?.saw(quad, image) } }
        out.setSampleBufferDelegate(frames, queue: DispatchQueue(label: "scanner"))
        session.addOutput(out)
        out.connection(with: .video)?.videoRotationAngle = 90
        ready = true
        resume()
    }
    func resume() { shot = nil; since = nil; found = false; let s = session; if ready { Task.detached { s.startRunning() } } }
    func stop() { let s = session; Task.detached { s.stopRunning() } }

    private func saw(_ quad: [CGPoint]?, _ image: CGImage?) {
        guard shot == nil else { return }
        guard let quad else { found = false; since = nil; return }
        let moved = zip(quad, corners).map { hypot($0.x - $1.x, $0.y - $1.y) }.max() ?? 1
        corners = quad; found = true
        if moved > 0.03 || since == nil { since = .now }
        // Still for 0.8 s: take it.
        if let since, Date.now.timeIntervalSince(since) > 0.8, let image { shot = UIImage(cgImage: image); stop() }
    }
}

nonisolated private final class Frames: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    var seen: ((_ quad: [CGPoint]?, _ image: CGImage?) -> Void)?
    private let context = CIContext()
    private var last = Date.distantPast
    func captureOutput(_ o: AVCaptureOutput, didOutput b: CMSampleBuffer, from c: AVCaptureConnection) {
        guard Date.now.timeIntervalSince(last) > 0.1, let px = CMSampleBufferGetImageBuffer(b) else { return }
        last = .now
        let r = VNDetectDocumentSegmentationRequest()
        try? VNImageRequestHandler(cvPixelBuffer: px).perform([r])
        guard let q = r.results?.first, q.confidence > 0.8 else { seen?(nil, nil); return }
        let pts = [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft].map { CGPoint(x: $0.x, y: 1 - $0.y) }
        let ci = CIImage(cvPixelBuffer: px)
        seen?(pts, context.createCGImage(ci, from: ci.extent))
    }
}
