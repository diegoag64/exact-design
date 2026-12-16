import AppKit
import WebKit

// Each mounted document gets its own ephemeral browser. The existing bridge
// injects the inspector and handles commands. No native script handler is exposed.
@MainActor final class LivePreview: NSView, WKNavigationDelegate {
  private let surface = NSView()
  private var viewport: NSSize?
  private var source: String?
  private var port: Int?
  private var hasDocument = false
  private(set) var browser: WKWebView?
  var shown: (() -> Void)?

  static func bridge(_ url: URL?) -> Int? {
    guard let url, url.scheme == "http", url.host == "127.0.0.1",
          url.user == nil, url.password == nil, let port = url.port,
          previewBridgePorts.contains(port) else { return nil }
    return port
  }

  // AppKit shrinks the page below 100% to preserve text metrics. Above
  // 100%, WebKit needs a larger backing view to keep text sharp. Use the
  // device dimensions here because AppKit rounds the outer canvas frame.
  override func layout() {
    super.layout()
    guard let web = browser else { return }
    guard !bounds.isEmpty else { return }
    let size = viewport ?? bounds.size
    // Fractional page zoom can lose a CSS pixel at a breakpoint. Render
    // at the next whole scale and let AppKit handle the remaining reduction.
    let scale = max(1, ceil(max(bounds.width / size.width, bounds.height / size.height)))
    // Increase zoom before growing the backing view, decrease it after
    // shrinking. A temporarily larger CSS viewport clamps scroll offsets.
    if web.pageZoom < scale { web.pageZoom = scale }
    surface.frame = bounds
    let page = NSRect(x: 0, y: 0, width: size.width * scale, height: size.height * scale)
    surface.bounds = page
    web.frame = page
    if web.pageZoom > scale { web.pageZoom = scale }
  }

  func display(_ address: String, title: String, viewport: NSSize? = nil) {
    if source != address {
      close()
      source = address
      guard let url = URL(string: address), let bridge = Self.bridge(url) else {
        failure("Preview address is not approved")
        return
      }
      port = bridge
      let config = WKWebViewConfiguration()
      config.websiteDataStore = .nonPersistent()
      config.preferences.javaScriptCanOpenWindowsAutomatically = false
      let web = WKWebView(frame: NSRect(origin: .zero, size: viewport ?? bounds.size), configuration: config)
      web.navigationDelegate = self
      addSubview(surface)
      surface.addSubview(web)
      browser = web
      web.load(URLRequest(url: url))
    }
    browser?.setAccessibilityLabel(title)
    self.viewport = viewport
    needsLayout = true
  }

  func close() {
    browser?.navigationDelegate = nil
    browser?.stopLoading()
    browser?.removeFromSuperview()
    browser = nil
    hasDocument = false
    port = nil
    source = nil
    subviews = []
  }

  private func failure(_ reason: String) {
    // An unrelated Studio update must not restart a failed request.
    let failed = source
    close()
    source = failed
    let label = NSTextField(wrappingLabelWithString: reason)
    label.frame = bounds
    label.autoresizingMask = [.width, .height]
    addSubview(label)
  }

  func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction,
               decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
    let allowed = web === browser && action.targetFrame?.isMainFrame == true &&
      !action.shouldPerformDownload && port != nil && Self.bridge(action.request.url) == port
    decisionHandler(allowed ? .allow : .cancel)
  }

  func webView(_ web: WKWebView, decidePolicyFor response: WKNavigationResponse,
               decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
    guard web === browser, response.isForMainFrame, port != nil,
          Self.bridge(response.response.url) == port else {
      decisionHandler(.cancel)
      return
    }
    // A bridge error is a displayable document, but cannot signal readiness.
    guard let http = response.response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
          response.canShowMIMEType else {
      decisionHandler(.cancel)
      if !hasDocument { failure("Preview unavailable") }
      return
    }
    decisionHandler(.allow)
  }

  func webView(_ web: WKWebView, didCommit navigation: WKNavigation!) {
    if web === browser { hasDocument = true }
  }

  func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
    guard web === browser, port != nil, Self.bridge(web.url) == port else { return }
    // The bridge hides fixture documents until the first settled animation
    // frame. Observe the same marker even when a web editor owns the message port.
    web.callAsyncJavaScript("""
      const hold = document.querySelector('[data-exact-design-hold]');
      if (hold) await new Promise(resolve => {
        const observer = new MutationObserver(() => {
          if (!hold.isConnected) { observer.disconnect(); resolve(); }
        });
        observer.observe(document, {childList: true, subtree: true});
      });
      return true;
      """, arguments: [:], in: nil, in: .defaultClient) { [weak self, weak web] result in
        guard let self, let web, web === self.browser, case .success = result else { return }
        self.shown?()
      }
  }

  func webView(_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    guard web === browser else { return }
    let cause = error as NSError
    if cause.domain == NSURLErrorDomain && cause.code == NSURLErrorCancelled { return }
    // WebKit reports interrupted provisional loads after a policy cancellation.
    // Keep the committed page, but still report a blocked first load.
    if hasDocument && cause.domain == "WebKitErrorDomain" && cause.code == 102 { return }
    failure("Preview unavailable")
  }

  func webView(_ web: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    webView(web, didFailProvisionalNavigation: navigation, withError: error)
  }

  func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
    if web === browser { failure("Preview stopped") }
  }
}
