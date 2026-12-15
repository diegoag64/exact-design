import AppKit

// Keep the legacy Mac host's pixel signs, 40-point line wheel and pinch gain.
struct StageWheel {
  let dx: CGFloat
  let dy: CGFloat
  let zooming: Bool

  init(_ event: NSEvent) {
    if event.type == .magnify {
      dx = 0
      dy = -100 * event.magnification
      zooming = true
    } else {
      let unit: CGFloat = event.hasPreciseScrollingDeltas ? 1 : 40
      dx = -event.scrollingDeltaX * unit
      dy = -event.scrollingDeltaY * unit
      zooming = !event.modifierFlags.intersection([.command, .control]).isEmpty
    }
  }

  // A preview may have its own internal scroll view. Only a preview explicitly
  // marked as belonging to the canvas can override normal scroll ownership.
  @MainActor static func accepts(_ hit: NSView?) -> Bool {
    var node = hit
    var control = false
    while let view = node {
      switch view.accessibilityIdentifier() {
      case "canvas-preview": return true
      case "canvas", "canvas-stage": return !control
      default: break
      }
      if view is NSScrollView || view is NSControl { control = true }
      node = view.superview
    }
    return false
  }
}
