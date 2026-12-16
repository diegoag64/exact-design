import AppKit
import ExactAppModules

final class ProjectPreviewModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [ProjectPreview.tag: ProjectPreview.factory { _, events in ProjectPreview(events: events) }]
  }
}

private final class ProjectPreview: LocalProjectPreview_ProjectPreview {
  private let preview = LivePreview()
  override var view: NSView { preview }

  override func update(_ props: Props) {
    let route = props.route
    preview.shown = { [weak self] in
      if !route.isEmpty { try? self?.emitShown(route) }
    }
    let size = NSSize(width: props.viewportWidth, height: props.viewportHeight)
    preview.display(props.previewUrl, title: props.frameTitle, viewport: size.width > 0 && size.height > 0 ? size : nil)
  }

  override func destroy() {
    preview.shown = nil
    preview.close()
  }
}
