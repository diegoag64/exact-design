import AppKit

// Mounted inside the last inset of the conversation. Watch the scroll view
// itself so literal replies, change cards and composer resizing count too.
final class TranscriptEndView: NSView {
  private var previousEnd: CGFloat = 0
  private var pending = false

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    let center = NotificationCenter.default
    center.removeObserver(self, name: NSView.frameDidChangeNotification, object: nil)
    guard window != nil, let scroll = enclosingScrollView, let document = scroll.documentView else { return }
    for view in [scroll.contentView, document] {
      view.postsFrameChangedNotifications = true
      center.addObserver(self, selector: #selector(resized), name: NSView.frameDidChangeNotification, object: view)
    }
    resized()
  }

  @objc func resized() {
    guard !pending else { return }
    pending = true
    // AppKit can resize both the clip and the document in one layout pass.
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.pending = false
      guard self.window != nil, !self.isHiddenOrHasHiddenAncestor,
            let scroll = self.enclosingScrollView, let document = scroll.documentView else { return }
      let clip = scroll.contentView
      let end = max(0, document.frame.height - clip.bounds.height)
      // Sample the offset now, including a scroll up or a send in this pass.
      if clip.bounds.minY >= self.previousEnd - 1 {
        clip.scroll(to: NSPoint(x: clip.bounds.minX, y: end))
        scroll.reflectScrolledClipView(clip)
      }
      self.previousEnd = end
    }
  }
}
