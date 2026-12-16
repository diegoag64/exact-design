// Run with the production StageWheel.swift, without launching a Studio session.
import AppKit

func wheel(_ unit: CGScrollEventUnit, _ flags: CGEventFlags) -> StageWheel {
  let raw = CGEvent(scrollWheelEvent2Source: nil, units: unit, wheelCount: 2,
                    wheel1: -3, wheel2: 2, wheel3: 0)!
  raw.flags = flags
  return StageWheel(NSEvent(cgEvent: raw)!)
}

let trackpad = wheel(.pixel, [])
precondition(trackpad.dx == -2 && trackpad.dy == 3 && !trackpad.zooming)
let mouse = wheel(.line, .maskCommand)
precondition(mouse.dx == -80 && mouse.dy == 120 && mouse.zooming)
precondition(wheel(.pixel, .maskControl).zooming)

let stage = NSView(frame: NSRect(x: 0, y: 0, width: 800, height: 600))
stage.setAccessibilityIdentifier("canvas-stage")
let canvas = NSView(frame: stage.bounds)
canvas.setAccessibilityIdentifier("canvas")
stage.addSubview(canvas)
let surface = NSView(frame: stage.bounds)
stage.addSubview(surface)
let scroll = NSScrollView()
canvas.addSubview(scroll)
let point = NSPoint(x: 600, y: 490)
precondition(StageWheel.accepts(canvas, at: point, in: surface))
precondition(!StageWheel.accepts(scroll.contentView, at: point, in: surface))
precondition(!StageWheel.accepts(NSView(), at: point, in: surface))

for id in ["chat-drawer", "native-drawer"] {
  let drawer = NSView(frame: NSRect(x: 450, y: 100, width: 320, height: 400))
  drawer.setAccessibilityIdentifier(id)
  stage.addSubview(drawer)
  let header = NSView(frame: NSRect(x: 0, y: 360, width: 320, height: 40))
  let transcript = NSScrollView(frame: NSRect(x: 0, y: 0, width: 320, height: 360))
  drawer.addSubview(header)
  drawer.addSubview(transcript)
  precondition(!StageWheel.accepts(header, at: point, in: surface))
  precondition(!StageWheel.accepts(transcript.contentView, at: NSPoint(x: 600, y: 300), in: surface))
  // The SDK can skip unpainted gaps during hit testing.
  precondition(!StageWheel.accepts(canvas, at: point, in: surface))
  precondition(StageWheel.accepts(canvas, at: NSPoint(x: 200, y: 490), in: surface))
  drawer.isHidden = true
  precondition(StageWheel.accepts(canvas, at: point, in: surface))
  drawer.removeFromSuperview()
}

canvas.setAccessibilityIdentifier("canvas-preview")
precondition(StageWheel.accepts(scroll.contentView, at: point, in: surface))
canvas.removeFromSuperview()
precondition(StageWheel.accepts(scroll.contentView, at: point, in: surface))
print("PASS AppKit wheel units, modifiers, drawer isolation and scroll ownership")
