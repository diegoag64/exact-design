import AppKit
import WebKit

// Each mounted document gets its own ephemeral browser. The existing bridge
// injects the inspector and handles commands. No native script handler is exposed.
@MainActor final class LivePreview: NSView, WKNavigationDelegate {
  private var source: String?
  private var port: Int?
  private(set) var browser: WKWebView?
  var shown: (() -> Void)?

  static func bridge(_ url: URL?) -> Int? {
    guard let url, url.scheme == "http", url.host == "127.0.0.1",
          url.user == nil, url.password == nil, let port = url.port,
          previewBridgePorts.contains(port) else { return nil }
    return port
  }

  func display(_ address: String, title: String, zoom: Double) {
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
      let web = WKWebView(frame: bounds, configuration: config)
      web.autoresizingMask = [.width, .height]
      web.navigationDelegate = self
      addSubview(web)
      browser = web
      web.load(URLRequest(url: url))
    }
    browser?.setAccessibilityLabel(title)
    if zoom > 0 && browser?.pageZoom != CGFloat(zoom) { browser?.pageZoom = zoom }
  }

  func close() {
    browser?.navigationDelegate = nil
    browser?.stopLoading()
    browser = nil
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
    let allowed = web === browser && response.isForMainFrame && response.canShowMIMEType &&
      port != nil && Self.bridge(response.response.url) == port
    decisionHandler(allowed ? .allow : .cancel)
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
    if web === browser && (error as NSError).code != NSURLErrorCancelled { failure("Preview unavailable") }
  }

  func webView(_ web: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    webView(web, didFailProvisionalNavigation: navigation, withError: error)
  }

  func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
    if web === browser { failure("Preview stopped") }
  }
}
