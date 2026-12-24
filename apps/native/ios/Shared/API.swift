import Foundation

nonisolated struct APIError: LocalizedError, Sendable {
    var code: String
    var message: String
    var status: Int
    var errorDescription: String? { message }
    static let offline = APIError(code: "offline", message: "You're offline. Check your connection and try again.", status: 0)
}

/// The edge API. One envelope in, one envelope out, as the web client speaks it.
actor API {
    nonisolated let base: URL
    private var token: String?
    private var org: String?
    /// Read-your-writes: the newest D1 bookmark goes back with every request.
    private var bookmark: String?
    private let session: URLSession

    init() {
        let configured = Bundle.main.object(forInfoDictionaryKey: "APIBaseURL") as? String ?? ""
        #if DEBUG
        let raw = ProcessInfo.processInfo.environment["API_BASE"] ?? configured
        #else
        let raw = configured
        #endif
        base = URL(string: raw) ?? URL(string: "https://opensplit-api-edge-prod.cookpool.workers.dev")!
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 20
        c.waitsForConnectivity = false
        session = URLSession(configuration: c)
    }

    func use(token: String?, org: String? = nil) {
        self.token = token
        self.org = org
        if token == nil { bookmark = nil }
    }
    func use(org: String) { self.org = org }

    private struct Envelope<T: Decodable>: Decodable { var data: T }
    private struct Failure: Decodable { struct E: Decodable { var code: String; var message: String }; var error: E }
    struct Empty: Codable, Sendable {}

    func get<T: Decodable & Sendable>(_ path: String, _ query: [String: String] = [:]) async throws -> T {
        try await send("GET", path, query, nil, key: nil)
    }
    func send<T: Decodable & Sendable, B: Encodable & Sendable>(_ method: String, _ path: String, body: B, key: String? = nil) async throws -> T {
        try await send(method, path, [:], JSONEncoder().encode(body), key: key ?? UUID().uuidString)
    }
    func delete(_ path: String, _ query: [String: String] = [:]) async throws {
        let _: Empty = try await send("DELETE", path, query, nil, key: UUID().uuidString)
    }

    private func send<T: Decodable & Sendable>(_ method: String, _ path: String, _ query: [String: String], _ body: Data?, key: String?) async throws -> T {
        // "/splits/…" paths belong to your own space.
        let full = path.hasPrefix("/splits") ? "/v1/organizations/\(org ?? "")\(path)" : path
        var parts = URLComponents(url: base.appending(path: full), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) } }
        var r = URLRequest(url: parts.url!)
        r.httpMethod = method
        r.httpBody = body
        if body != nil { r.setValue("application/json", forHTTPHeaderField: "content-type") }
        if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "authorization") }
        if let key { r.setValue(key, forHTTPHeaderField: "Idempotency-Key") }
        if let bookmark { r.setValue(bookmark, forHTTPHeaderField: "x-d1-bookmark") }

        let data: Data, response: URLResponse
        do { (data, response) = try await session.data(for: r) } catch let e as URLError {
            if e.code == .cancelled { throw CancellationError() }
            throw e.code == .timedOut ? APIError(code: "timeout", message: "That took too long. Try again.", status: 0) : .offline
        }
        let http = response as! HTTPURLResponse
        if let b = http.value(forHTTPHeaderField: "x-d1-bookmark"), b > (bookmark ?? "") { bookmark = b }
        guard (200..<300).contains(http.statusCode) else {
            let e = (try? JSONDecoder().decode(Failure.self, from: data))?.error
            throw APIError(code: e?.code ?? "http_\(http.statusCode)", message: e?.message ?? "Something went wrong. Try again.", status: http.statusCode)
        }
        if T.self == Empty.self { return Empty() as! T }
        return try JSONDecoder().decode(Envelope<T>.self, from: data).data
    }
}
