import AppKit
import ExactAppModules

final class CanvasInputModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [CanvasInput.tag: CanvasInput.factory { _, events in CanvasInput(events: events) }]
  }
}

private final class CanvasInput: LocalCanvasInput_CanvasInput {
  private let surface = NSView()
  private var monitor: Any?
  override var view: NSView { surface }

  override init(events: ExactNativeEvents) {
    super.init(events: events)
    // The surface never takes clicks from canvas drags or embedded previews.
    monitor = NSEvent.addLocalMonitorForEvents(matching: [.scrollWheel, .magnify]) { [weak self] event in
      self?.handle(event) == true ? nil : event
    }
  }

  override func destroy() {
    if let monitor { NSEvent.removeMonitor(monitor) }
    monitor = nil
  }

  private func handle(_ event: NSEvent) -> Bool {
    guard let window = surface.window, event.window === window,
          !surface.isHiddenOrHasHiddenAncestor, let root = window.contentView else { return false }
    let point = surface.convert(event.locationInWindow, from: nil)
    guard surface.visibleRect.contains(point) else { return false }
    let location = root.superview?.convert(event.locationInWindow, from: nil) ?? event.locationInWindow
    guard StageWheel.accepts(root.hitTest(location), at: point, in: surface) else { return false }
    let wheel = StageWheel(event)
    do {
      try emitMoved(CanvasWheel(
        deltaX: wheel.dx, deltaY: wheel.dy, offsetX: point.x - surface.bounds.minX,
        offsetY: surface.bounds.maxY - point.y, zooming: wheel.zooming))
      return true
    } catch { return false }
  }
}
