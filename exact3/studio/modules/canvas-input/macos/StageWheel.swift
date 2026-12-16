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

  private static func isDrawer(_ id: String?) -> Bool {
    id == "chat-drawer" || id == "native-drawer"
  }

  @MainActor static func accepts(_ hit: NSView?, at point: NSPoint, in surface: NSView) -> Bool {
    var node = hit
    var control = false
    var preview = false
    while let view = node {
      let id = view.accessibilityIdentifier()
      if isDrawer(id) { return false }
      // A canvas preview can contain its own scroll view.
      if id == "canvas-preview" { preview = true }
      if id == "canvas-stage" {
        // Noninteractive header gaps can hit the canvas behind the drawer.
        // Both drawers are direct children of the stage, above the canvas.
        return (preview || !control) && !view.subviews.contains { child in
          isDrawer(child.accessibilityIdentifier()) && !child.isHiddenOrHasHiddenAncestor
            && child.bounds.contains(child.convert(point, from: surface))
        }
      }
      if view is NSScrollView || view is NSControl { control = true }
      node = view.superview
    }
    // The standalone view probe has no enclosing stage.
    return preview
  }
}
