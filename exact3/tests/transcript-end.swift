// Run with TranscriptEnd.swift against an offscreen AppKit conversation.
import AppKit

final class TranscriptDocument: NSView {
  override var isFlipped: Bool { true }
}

_ = NSApplication.shared
let size = NSRect(x: 0, y: 0, width: 300, height: 200)
let window = NSWindow(contentRect: size, styleMask: .borderless, backing: .buffered, defer: false)
let scroll = NSScrollView(frame: size)
window.contentView = scroll
let document = TranscriptDocument(frame: size)
scroll.documentView = document
let marker = TranscriptEndView()
document.addSubview(marker)

@MainActor func expectPosition(_ top: CGFloat) {
  RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.05))
  precondition(scroll.contentView.bounds.minY == top, "Expected \(top), got \(scroll.contentView.bounds.minY)")
}

document.setFrameSize(NSSize(width: 300, height: 450))
expectPosition(250)
document.setFrameSize(NSSize(width: 300, height: 500))
expectPosition(300)
// A reader can scroll up between the layout notification and its delivery.
document.setFrameSize(NSSize(width: 300, height: 550))
scroll.contentView.scroll(to: NSPoint(x: 0, y: 125))
expectPosition(125)
document.setFrameSize(NSSize(width: 300, height: 600))
expectPosition(125)
scroll.contentView.scroll(to: NSPoint(x: 0, y: 400))
document.setFrameSize(NSSize(width: 300, height: 675))
expectPosition(475)
window.setContentSize(NSSize(width: 300, height: 150))
expectPosition(525)
scroll.contentView.scroll(to: NSPoint(x: 0, y: 50))
window.setContentSize(NSSize(width: 300, height: 200))
expectPosition(50)
print("PASS native transcript follows growth, pauses and resumes")
