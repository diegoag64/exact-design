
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
let phone = NSSize(width: 390, height: 844)
preview.display(source, title: "Fixture", viewport: phone)
waitFor("settled fixture") { ready == 1 }
let first = preview.browser!
// A mounted canvas must keep reporting its layers while the window is inactive.
// Leave WebKit idle longer than the bridge expiry without waking it with a script.
RunLoop.main.run(until: Date().addingTimeInterval(10))
print("check idle canvas")
fflush(stdout)


@MainActor func evaluate(_ script: String) -> Any {
  var result: Any?
  first.evaluateJavaScript(script) { value, error in
    precondition(error == nil, String(describing: error))
    result = value ?? NSNull()
  }
  waitFor("script result") { result != nil }
  return result!
}

@MainActor @discardableResult func project(_ script: String) -> Any {
  let literal = String(decoding: try! JSONEncoder().encode(script), as: UTF8.self)
  return evaluate("frames[0].eval(" + literal + ")")
}

@MainActor func checkViewport(_ size: NSSize) {
  preview.layoutSubtreeIfNeeded()
  precondition(preview.browser === first && first.pageZoom == 1)
  let width = ceil(preview.bounds.width), height = ceil(preview.bounds.height)
  precondition(first.frame.size == NSSize(width: width, height: height), "WebKit needs whole points")
  precondition(first.frame.minX == preview.bounds.minX && first.frame.maxY == preview.bounds.maxY)
  precondition(preview.clipsToBounds)
  waitFor("scaled canvas") {
    evaluate("""
      var rectForTest = document.querySelector('iframe').getBoundingClientRect();
      Math.abs(rectForTest.width - \(width)) < 0.1 && Math.abs(rectForTest.height - \(height)) < 0.1
      """) as? Bool == true
  }
  let measured = project("innerWidth + 'x' + innerHeight") as? String
  precondition(measured == "\(Int(size.width))x\(Int(size.height))", "Unexpected viewport \(measured ?? "missing")")
}
precondition(project("document.title") as? String == "Settled")
precondition(project("!window.navigation || !!navigation.currentEntry") as? Bool == true)
// Half-point edges land on physical pixels on Retina displays.
preview.setFrameSize(NSSize(width: 81.5, height: 177.5))
checkViewport(phone)
preview.setFrameSize(NSSize(width: 292.5, height: 633))
checkViewport(phone)
preview.setFrameSize(NSSize(width: 82, height: 178))
checkViewport(phone)
project("document.querySelector('button').click()")
precondition(project("document.title") as? String == "Clicked")
// A temporary 1688px viewport would clamp both scroll positions to 512.
@MainActor func checkScroll() {
  let offsets = project("[window.scrollY, document.querySelector('main').scrollTop]") as? [Int]
  precondition(offsets == [1100, 1100], "Zoom changed scroll offsets: \(String(describing: offsets))")
}
preview.setFrameSize(phone)
checkViewport(phone)
project("""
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
project("""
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
let widths = project("window.unexpectedWidths") as? [Int]
precondition(widths == [], "Canvas zoom changed CSS width: \(String(describing: widths))")
preview.display(source, title: "Tablet", viewport: NSSize(width: 768, height: 1024))
checkViewport(NSSize(width: 768, height: 1024))
project("const child = document.createElement('iframe'); child.src = '/nested'; document.body.append(child)")
let blocked = [other + "/escape", "/redirect", "/file.bin"]
for destination in blocked {
  project("location.href = '\(destination)'")
  RunLoop.main.run(until: Date().addingTimeInterval(0.5))
  precondition(preview.browser === first && first.isDescendant(of: preview), destination)
  precondition((project("location.href") as? String) == source && (project("document.title") as? String) == "Clicked" && ready == 1)
}
precondition(!first.configuration.websiteDataStore.isPersistent)
preview.close()
preview.display(source, title: "Remounted")
waitFor("same-origin remount") { ready == 2 }
let remounted = preview.browser!
precondition(remounted !== first && remounted.title == "Settled")
preview.setFrameSize(NSSize(width: 800.5, height: 600.5))
preview.layoutSubtreeIfNeeded()
precondition(remounted.frame == preview.bounds && remounted.pageZoom == 1)
precondition(!remounted.configuration.websiteDataStore.isPersistent)
for destination in blocked {
  remounted.evaluateJavaScript("location.href = '\(destination)'")
  RunLoop.main.run(until: Date().addingTimeInterval(0.5))
  precondition(preview.browser === remounted && remounted.superview === preview, destination)
  precondition(remounted.url?.absoluteString == source && remounted.title == "Settled" && ready == 2)
}
preview.display(other + "/?__ed_frame=second", title: "Second")
waitFor("second bridge") { ready == 3 }
precondition(preview.browser !== remounted && remounted.navigationDelegate == nil)
precondition(preview.browser!.title == "Isolated")
preview.close()
precondition(preview.browser == nil && preview.subviews.isEmpty)
for viewport in [phone, nil] {
  for path in ["/?__ed_state=missing", "/unavailable", "/redirect"] {
    preview.display(origin + path, title: "Error", viewport: viewport)
    waitFor("HTTP error " + path) { preview.browser == nil || ready != 3 }
    precondition(ready == 3 && (preview.subviews.first as? NSTextField)?.stringValue == "Preview unavailable")
  }
}
// The first frame request can redirect before WebKit commits a document.
preview.display(origin + "/activity?tab=recent&__ed_frame=activity", title: "Activity", viewport: phone)
waitFor("canvas redirect") { ready == 4 || preview.browser == nil }
precondition(ready == 4, "Same-bridge redirect failed")
var landed: String?
preview.browser!.evaluateJavaScript("frames[0].location.href") { value, _ in landed = value as? String }
waitFor("redirect destination") { landed != nil }
precondition(landed == origin + "/activity/?tab=recent")
preview.close()
print("PASS live WebKit readiness, input, zoom, redirects, blocked navigation, remount and HTTP failures")
