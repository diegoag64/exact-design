import AppKit
import ExactAppModules

final class ReplyCheckModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [ReplyCheck.tag: ReplyCheck.factory { _, events in ReplyCheck(events: events) }]
  }
}

// Probe only. Inspect the actual mounted label, independent of the data flags.
private final class ReplyCheck: LocalReplyCheck_ReplyCheck {
  private let surface = NSView()
  private var check: Task<Void, Never>?
  override var view: NSView { surface }

  override init(events: ExactNativeEvents) {
    super.init(events: events)
    check = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .milliseconds(100))
        guard let self, !Task.isCancelled else { return }
        if let root = self.surface.window?.contentView, self.matches(root) {
          try? self.emitVerified("verified")
          return
        }
      }
    }
  }

  override func destroy() { check?.cancel() }

  private func matches(_ view: NSView) -> Bool {
    if let label = view as? NSTextField, !label.isHiddenOrHasHiddenAncestor,
       label.bounds.width > 0, label.bounds.height > 20,
       label.isSelectable, !label.isEditable, styled(label.attributedStringValue),
       let window = label.window {
      label.selectText(nil)
      let selected = (label.currentEditor()?.selectedRange.length ?? 0) > 0
      let during = styled(label.attributedStringValue)
      guard window.makeFirstResponder(nil) else { return false }
      return selected && during && styled(label.attributedStringValue)
    }
    return view.subviews.contains { matches($0) }
  }

  private func styled(_ value: NSAttributedString) -> Bool {
    guard value.string == "Updated style old\n\n• Changed Today" else { return false }
    func attribute(_ name: NSAttributedString.Key, _ word: String) -> Any? {
      let index = (value.string as NSString).range(of: word).location
      return value.attribute(name, at: index, effectiveRange: nil)
    }
    func traits(_ word: String) -> NSFontDescriptor.SymbolicTraits {
      (attribute(.font, word) as? NSFont)?.fontDescriptor.symbolicTraits ?? []
    }
    return traits("Updated").contains(.bold) && traits("style").contains(.italic)
      && traits("Today").contains(.monoSpace) && !traits("Changed").contains(.monoSpace)
      && (attribute(.strikethroughStyle, "old") as? Int) == NSUnderlineStyle.single.rawValue
  }
}
