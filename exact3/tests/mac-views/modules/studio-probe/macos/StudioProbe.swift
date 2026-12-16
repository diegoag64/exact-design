import AppKit
import ExactAppModules
import WebKit

final class StudioProbeModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [
      PreviewPane.tag: PreviewPane.factory { _, events in PreviewPane(events: events) },
    ]
  }
}

private final class PreviewPane: LocalStudioProbe_PreviewPane {
  private let browser: WKWebView = {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.defaultWebpagePreferences.allowsContentJavaScript = false
    let view = WKWebView(frame: .zero, configuration: config)
    // An input makes click-through observable without a server or scripts.
    view.loadHTMLString("<label>Today <input style='width:240px'></label>", baseURL: nil)
    return view
  }()
  override var view: NSView { browser }

  override func update(_ props: Props) {
    browser.setAccessibilityLabel(props.title)
  }

  override func destroy() {
    browser.stopLoading()
  }
}
