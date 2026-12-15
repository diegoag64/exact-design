import AppKit
import ExactAppModules
import WebKit

final class StudioProbeModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [
      GuideLayer.tag: GuideLayer.factory { _, events in GuideLayer(events: events) },
      PreviewPane.tag: PreviewPane.factory { _, events in PreviewPane(events: events) },
    ]
  }
}

private final class GuideLayer: LocalStudioProbe_GuideLayer {
  private let overlay = GuideView()
  override var view: NSView { overlay }

  override func update(_ props: Props) {
    overlay.position = props.panX + props.guide * props.magnification
    overlay.needsDisplay = true
  }
}

private final class GuideView: NSView {
  var position: CGFloat = 0
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
  override func draw(_ dirtyRect: NSRect) {
    NSColor(srgbRed: 228 / 255, green: 76 / 255, blue: 145 / 255, alpha: 1).setFill()
    NSRect(x: position, y: 0, width: 1, height: bounds.height).fill()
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
