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

let canvas = NSView()
canvas.setAccessibilityIdentifier("canvas")
let scroll = NSScrollView()
canvas.addSubview(scroll)
precondition(StageWheel.accepts(canvas))
precondition(!StageWheel.accepts(scroll.contentView))
canvas.setAccessibilityIdentifier("canvas-preview")
precondition(StageWheel.accepts(scroll.contentView))
precondition(!StageWheel.accepts(NSView()))
print("PASS AppKit wheel units, modifiers and scroll ownership")
