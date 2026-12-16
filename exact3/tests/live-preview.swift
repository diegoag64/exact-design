
let _ = NSApplication.shared
let origin = CommandLine.arguments[1]
let other = CommandLine.arguments[2]
let preview = LivePreview(frame: NSRect(x: 0, y: 0, width: 390, height: 300))
var ready = 0
preview.shown = { ready += 1 }

func waitFor(_ description: String, _ condition: () -> Bool) {
  let deadline = Date().addingTimeInterval(12)
  while !condition() {
    if Date() > deadline { fatalError("Timeout waiting for " + description) }
    RunLoop.main.run(until: Date().addingTimeInterval(0.02))
  }
}

for address in ["file:///tmp/x", "https://example.com/", "http://127.0.0.1:1/",
                origin.replacingOccurrences(of: "://", with: "://user@")] {
  preview.display(address, title: "Rejected")
  precondition(preview.browser == nil)
}
let source = origin + "/?__ed_frame=native-test"
preview.display(source, title: "Fixture")
waitFor("settled fixture") { ready == 1 }
let first = preview.browser!
precondition(first.title == "Settled")
// At 21% zoom AppKit rounds a 390 × 844 viewport to 82 × 178 points.
// The page still needs the exact device width for responsive breakpoints.
@MainActor func pixelRatio() -> Double {
  var ratio: Double?
  first.evaluateJavaScript("devicePixelRatio") { value, _ in ratio = value as? Double }
  waitFor("WebKit pixel ratio") { ratio != nil }
  return ratio!
}
let nativeRatio = pixelRatio()
@MainActor func checkViewport(_ size: NSSize, scale: CGFloat = 3) {
  preview.layoutSubtreeIfNeeded()
  precondition(preview.browser === first && first.pageZoom == scale)
  let rect = first.convert(first.bounds, to: preview)
  precondition(abs(rect.width - preview.bounds.width) < 0.01 && abs(rect.height - preview.bounds.height) < 0.01)
  precondition(pixelRatio() == nativeRatio * scale, "Unexpected WebKit backing resolution")
  var measured: String?
  first.evaluateJavaScript("innerWidth + 'x' + innerHeight") { value, _ in measured = value as? String }
  waitFor("WebKit viewport") { measured != nil }
  precondition(measured == "\(Int(size.width))x\(Int(size.height))", "Unexpected viewport \(measured ?? "missing")")
}
let phone = NSSize(width: 390, height: 844)
preview.setFrameSize(NSSize(width: 82, height: 178))
preview.display(source, title: "Zoomed", viewport: phone)
checkViewport(phone)
first.evaluateJavaScript("document.querySelector('button').click()")
waitFor("scripted button") { first.title == "Clicked" }
// A temporary 1688px viewport would clamp both scroll positions to 512.
@MainActor func checkScroll() {
  var offsets: [Int]?
  first.evaluateJavaScript("[window.scrollY, document.querySelector('main').scrollTop]") { value, _ in
    offsets = value as? [Int]
  }
  waitFor("document and nested scroll offsets") { offsets != nil }
  precondition(offsets == [1100, 1100], "Zoom changed scroll offsets: \(String(describing: offsets))")
}
preview.setFrameSize(phone)
checkViewport(phone)
first.evaluateJavaScript("""
  document.body.style.cssText = 'margin:0;height:2200px';
  document.body.insertAdjacentHTML('beforeend',
    '<main style="height:100vh;overflow:auto"><div style="height:2200px"></div></main>');
  window.scrollTo(0, 1100);
  document.querySelector('main').scrollTop = 1100;
  """)
checkScroll()
preview.setFrameSize(NSSize(width: 429, height: 928))
checkViewport(phone)
checkScroll()
preview.setFrameSize(phone)
checkViewport(phone)
checkScroll()
// A transient phone breakpoint can collapse a responsive panel even if
// the final viewport is correct. Track resize events as well as offsets.
first.evaluateJavaScript("""
  document.body.style.height = '300vh';
  document.querySelector('main div').style.height = '300vh';
  document.head.insertAdjacentHTML('beforeend',
    '<style>@media (max-width: 320px) { main { display:none } }</style>');
  window.scrollTo(0, 1100);
  document.querySelector('main').scrollTop = 1100;
  window.unexpectedWidths = [];
  addEventListener('resize', () => {
    if (innerWidth !== 390) unexpectedWidths.push(innerWidth);
  });
  """)
checkScroll()
for (width, height) in [(429, 928), (472, 1021), (585, 1266), (1170, 2532), (82, 178), (390, 844)] {
  preview.setFrameSize(NSSize(width: width, height: height))
  checkViewport(phone)
  checkScroll()
}
var widths: [Int]?
first.evaluateJavaScript("window.unexpectedWidths") { value, _ in widths = value as? [Int] }
waitFor("responsive widths") { widths != nil }
precondition(widths == [], "Canvas zoom changed CSS width: \(String(describing: widths))")
preview.display(source, title: "Full size")
checkViewport(preview.bounds.size, scale: 1)
for destination in [other + "/escape", "/redirect", "/file.bin"] {
  first.evaluateJavaScript("location.href = '\(destination)'")
  RunLoop.main.run(until: Date().addingTimeInterval(0.5))
  precondition(preview.browser === first && first.isDescendant(of: preview), destination)
  precondition(first.url?.absoluteString == source && first.title == "Clicked" && ready == 1)
}
precondition(!first.configuration.websiteDataStore.isPersistent)
preview.close()
preview.display(source, title: "Remounted")
waitFor("same-origin remount") { ready == 2 }
let remounted = preview.browser!
precondition(remounted !== first && remounted.title == "Settled")
precondition(!remounted.configuration.websiteDataStore.isPersistent)
preview.display(other + "/?__ed_frame=second", title: "Second")
waitFor("second bridge") { ready == 3 }
precondition(preview.browser !== remounted && remounted.navigationDelegate == nil)
precondition(preview.browser!.title == "Isolated")
preview.close()
precondition(preview.browser == nil && preview.subviews.isEmpty)
for path in ["/?__ed_state=missing", "/unavailable"] {
  preview.display(origin + path, title: "Error")
  waitFor("HTTP error " + path) { preview.browser == nil || ready != 3 }
  precondition(ready == 3 && (preview.subviews.first as? NSTextField)?.stringValue == "Preview unavailable")
}
preview.close()
print("PASS live WebKit readiness, input, zoom, blocked navigation, same-origin remount and HTTP failures")
