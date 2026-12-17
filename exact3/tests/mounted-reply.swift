// Only the test build includes this observer. Wait for the short reply to
// mount before the fixture grows it beyond the conversation viewport.
@MainActor private func observeReply(_ label: NSTextField) {
  let file = URL(fileURLWithPath: ProcessInfo.processInfo.environment["HOME"]!).appendingPathComponent("reply-position")
  Task { @MainActor [weak label] in
    for i in 0..<80 {
      try? await Task.sleep(for: .milliseconds(100))
      guard let label, label.window != nil, !label.isHiddenOrHasHiddenAncestor,
            let scroll = label.enclosingScrollView, let document = scroll.documentView else { continue }
      let clip = scroll.contentView.bounds
      guard clip.height > 0, !label.visibleRect.isEmpty else { continue }
      if !label.stringValue.contains("End of transcript") {
        try "mounted".write(to: file, atomically: true, encoding: .utf8)
        return
      }
      let end = document.frame.height - clip.height
      let followed = end > 200 && abs(clip.minY - end) <= 1 && label.visibleRect.maxY >= label.bounds.maxY - 1
      if !followed && i < 79 { continue }
      let result = "\(followed ? "bottom" : "stopped") at \(clip.minY) of \(end)"
      try result.write(to: file, atomically: true, encoding: .utf8)
      return
    }
  }
}
