import AppKit
import ExactAppModules

final class ReplyTextModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [
      ReplyText.tag: ReplyText.factory { _, events in ReplyText(events: events) },
      TranscriptEnd.tag: TranscriptEnd.factory { _, events in TranscriptEnd(events: events) },
    ]
  }
}

private final class TranscriptEnd: LocalReplyText_TranscriptEnd {
  private let marker = TranscriptEndView()
  override var view: NSView { marker }

  override func update(_ props: Props) {
    if props.active { marker.resized() }
  }
}

private final class ReplyText: LocalReplyText_ReplyText {
  private let label: ReplyLabel = {
    let label = ReplyLabel(wrappingLabelWithString: "")
    // Preserve runs when AppKit hands a read-only selection to its field editor.
    label.allowsEditingTextAttributes = true
    return label
  }()
  override var view: NSView { label }

  override func update(_ props: Props) {
    label.measured = { [weak self] size in self?.events.intrinsicSize(size) }
    label.display(props.runs, fallback: props.source)
  }
}

private struct Piece: Decodable {
  let text: String
  let weight: Int
  let scale: Double
  let italic, mono, strike: Bool
}

private final class ReplyLabel: NSTextField {
  var measured: ((CGSize) -> Void)?

  func display(_ json: String, fallback: String) {
    guard let pieces = try? JSONDecoder().decode([Piece].self, from: Data(json.utf8)), !pieces.isEmpty else {
      stringValue = fallback
      measure()
      return
    }
    let paragraph = NSMutableParagraphStyle()
    paragraph.lineBreakMode = .byWordWrapping
    paragraph.lineHeightMultiple = 1.25
    let result = NSMutableAttributedString()
    for piece in pieces {
      let size = 13 * piece.scale
      let weight: NSFont.Weight = piece.weight >= 700 ? .bold : piece.weight >= 600 ? .semibold : .regular
      var font = piece.mono ? NSFont.monospacedSystemFont(ofSize: size, weight: weight)
        : NSFont.systemFont(ofSize: size, weight: weight)
      if piece.italic { font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask) }
      var attributes: [NSAttributedString.Key: Any] = [
        .font: font, .foregroundColor: NSColor.labelColor, .paragraphStyle: paragraph,
      ]
      if piece.strike { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
      result.append(NSAttributedString(string: piece.text, attributes: attributes))
    }
    attributedStringValue = result
    measure()
  }

  override func setFrameSize(_ newSize: NSSize) {
    let width = frame.width
    super.setFrameSize(newSize)
    if width != newSize.width { measure() }
  }

  private func measure() {
    guard bounds.width > 0, let cell else { return }
    let size = cell.cellSize(forBounds: NSRect(x: 0, y: 0, width: bounds.width, height: .greatestFiniteMagnitude))
    measured?(CGSize(width: bounds.width, height: max(1, ceil(size.height))))
  }
}
