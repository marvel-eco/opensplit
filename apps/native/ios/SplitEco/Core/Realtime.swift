import Foundation

/// The live channel (realtime-sync epic): any change by anyone you split with
/// arrives here and the app catches up. Same protocol as lib/realtime.ts.
final class Realtime {
    private let url: URL
    private let token: String
    private let changed: () -> Void
    private var task: Task<Void, Never>?
    private var lastSeq: Int?

    init(base: URL, token: String, changed: @escaping () -> Void) {
        var c = URLComponents(url: base.appending(path: "/v1/realtime"), resolvingAgainstBaseURL: false)!
        c.scheme = c.scheme == "http" ? "ws" : "wss"
        url = c.url!
        self.token = token
        self.changed = changed
    }

    private struct Message: Decodable { var type: String; var seq: Int? }

    func start() {
        guard task == nil else { return }
        task = Task { [weak self] in
            var attempt = 0
            while !Task.isCancelled {
                guard let self else { return }
                let opened = await self.listen()
                attempt = opened ? 0 : attempt + 1
                let wait = min(30, pow(2, Double(attempt))) * Double.random(in: 0.5...1)
                try? await Task.sleep(for: .seconds(wait))
            }
        }
    }
    func stop() { task?.cancel(); task = nil }

    /// One connection, until it drops. True when it got as far as a message.
    private func listen() async -> Bool {
        let ws = URLSession.shared.webSocketTask(with: url, protocols: ["spliteco", token])
        ws.resume()
        let beat = Task { while !Task.isCancelled { try? await Task.sleep(for: .seconds(25)); try? await ws.send(.string("ping")) } }
        defer { beat.cancel(); ws.cancel(with: .goingAway, reason: nil) }
        var opened = false
        while !Task.isCancelled {
            guard let m = try? await ws.receive() else { return opened }
            opened = true
            guard case .string(let s) = m, s != "pong", let msg = try? JSONDecoder().decode(Message.self, from: Data(s.utf8)) else { continue }
            let missed = msg.type == "hello" ? (lastSeq.map { (msg.seq ?? 0) > $0 } ?? false) : true
            if let seq = msg.seq { lastSeq = seq }
            if missed { changed() }
        }
        return opened
    }
}
