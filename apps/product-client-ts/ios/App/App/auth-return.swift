import Foundation

struct AuthReturn {
    let launch: URL
    private let callback: String
    private let web: String

    init?(raw: String, api: String, host: String, scheme: String, nonce: UUID) {
        let web = "https://\(host)/sso-callback"
        let callback = "\(scheme):///sso-callback/\(nonce.uuidString)"
        guard var url = URLComponents(string: raw),
              url.scheme == "https", let hostName = url.host,
              hostName + (url.port.map { ":\($0)" } ?? "") == api,
              url.user == nil, url.password == nil, url.fragment == nil,
              url.percentEncodedPath == "/api/auth/oauth/launch",
              var items = url.queryItems,
              let index = items.firstIndex(where: { $0.name == "callbackUrl" }),
              items[index].value == web,
              items.lastIndex(where: { $0.name == "callbackUrl" }) == index else { return nil }
        items[index].value = callback
        url.queryItems = items
        guard let launch = url.url else { return nil }
        self.launch = launch
        self.callback = callback
        self.web = web
    }

    func response(_ url: URL) -> String? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.fragment == nil, let query = parts.percentEncodedQuery, !query.isEmpty,
              url.absoluteString == callback + "?" + query else { return nil }
        return web + "?" + query
    }
}
