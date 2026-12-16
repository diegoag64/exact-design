import AppKit
import WebKit

// Each mounted document gets its own ephemeral browser. The existing bridge
// injects the inspector and handles commands. No native script handler is exposed.
@MainActor final class LivePreview: NSView, WKNavigationDelegate {
  private var viewport: NSSize?
  private var source: String?
  private var port: Int?
  private var pendingHost: URL?
  private var hasDocument = false
  private(set) var browser: WKWebView?
  var shown: (() -> Void)?

  static func bridge(_ url: URL?) -> Int? {
    guard let url, url.scheme == "http", url.host == "127.0.0.1",
          url.user == nil, url.password == nil, let port = url.port,
          previewBridgePorts.contains(port) else { return nil }
    return port
  }

  // Only the outer document follows the camera. A transform lets WebKit
  // paint at display resolution without resizing the project's CSS viewport.
  private func canvas(_ url: URL, size: NSSize) -> WKUserScript {
    let src = String(decoding: try! JSONEncoder().encode(url.absoluteString), as: UTF8.self)
    return WKUserScript(source: """
      const frame = document.createElement('iframe');
      frame.sandbox = 'allow-scripts allow-same-origin allow-forms';
      frame.style.cssText = 'display:block;border:0;transform-origin:top left';
      frame.src = \(src);
      function fit() {
        frame.style.transform = 'scale(' + innerWidth / frame.offsetWidth + ',' +
          innerHeight / frame.offsetHeight + ')';
      }
      function resizeDevice(width, height) {
        frame.style.width = width + 'px';
        frame.style.height = height + 'px';
        fit();
      }
      document.body.append(frame);
      addEventListener('resize', fit);
      resizeDevice(\(size.width), \(size.height));
      """, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient)
  }

  // WebKit paints whole points. Cover the last Retina pixel and clip
  // the excess at the right and bottom without shifting the page origin.
  private var browserFrame: NSRect {
    guard viewport != nil else { return bounds }
    let height = ceil(bounds.height)
    return NSRect(x: bounds.minX, y: bounds.maxY - height, width: ceil(bounds.width), height: height)
  }

  override func layout() {
    super.layout()
    if !bounds.isEmpty { browser?.frame = browserFrame }
  }

  private func resizeDevice() {
    guard let viewport else { return }
    browser?.callAsyncJavaScript("""
      resizeDevice(width, height);
      """, arguments: ["width": viewport.width, "height": viewport.height], in: nil, in: .defaultClient)
  }

  func display(_ address: String, title: String, viewport: NSSize? = nil) {
    let previous = self.viewport
    self.viewport = viewport
    if source != address || (previous == nil) != (viewport == nil) {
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
      if let viewport {
        // Canvas layers remain selectable while the window is inactive.
        // Suspension stops the inspector heartbeat and expires the frame.
        config.preferences.inactiveSchedulingPolicy = .throttle
        config.userContentController.addUserScript(canvas(url, size: viewport))
      }
      clipsToBounds = true
      let web = WKWebView(frame: browserFrame, configuration: config)
      web.navigationDelegate = self
      addSubview(web)
      browser = web
      if viewport != nil {
        pendingHost = URL(string: "/__exact_design/mac-canvas", relativeTo: url)?.absoluteURL
      }
      web.load(URLRequest(url: pendingHost ?? url))
    } else if previous != viewport {
      resizeDevice()
    }
    browser?.setAccessibilityLabel(title)
    needsLayout = true
  }

  func close() {
    browser?.navigationDelegate = nil
    browser?.stopLoading()
    browser?.removeFromSuperview()
    browser = nil
    pendingHost = nil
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
    guard web === browser, let target = action.targetFrame, !action.shouldPerformDownload,
          let port, Self.bridge(action.request.url) == port else {
      decisionHandler(.cancel)
      return
    }
    // Only the host may open the canvas frame. Subsequent project
    // navigations must reuse it, never replace the host or open a child.
    if viewport == nil {
      decisionHandler(target.isMainFrame ? .allow : .cancel)
    } else if target.isMainFrame {
      let initial = action.request.url == pendingHost
      pendingHost = nil
      decisionHandler(initial ? .allow : .cancel)
    } else {
      // The host can follow same-bridge redirects before the project
      // commits. WebKit has no target URL to identify that frame yet.
      let initial = action.sourceFrame.isMainFrame && !hasDocument
      let existing = Self.bridge(target.request.url) == port
      decisionHandler(initial || existing ? .allow : .cancel)
    }
  }

  func webView(_ web: WKWebView, decidePolicyFor response: WKNavigationResponse,
               decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
    guard web === browser, port != nil,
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
    if viewport == nil || !response.isForMainFrame { hasDocument = true }
    decisionHandler(.allow)
  }

  func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
    guard web === browser, port != nil, Self.bridge(web.url) == port else { return }
    guard hasDocument else { failure("Preview unavailable"); return }
    resizeDevice()
    // The bridge hides fixture documents until the first settled animation
    // frame. Observe the same marker even when a web editor owns the message port.
    web.callAsyncJavaScript("""
      const page = canvas ? frames[0].document : document;
      const hold = page.querySelector('[data-exact-design-hold]');
      if (hold) await new Promise(resolve => {
        const observer = new MutationObserver(() => {
          if (!hold.isConnected) { observer.disconnect(); resolve(); }
        });
        observer.observe(page, {childList: true, subtree: true});
      });
      return true;
      """, arguments: ["canvas": viewport != nil], in: nil, in: .defaultClient) { [weak self, weak web] result in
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
