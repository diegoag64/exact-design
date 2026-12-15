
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
  preview.display(address, title: "Rejected", zoom: 1)
  precondition(preview.browser == nil)
}
let source = origin + "/?__ed_frame=native-test"
preview.display(source, title: "Fixture", zoom: 1)
waitFor("settled fixture") { ready == 1 }
let first = preview.browser!
precondition(first.title == "Settled")
preview.display(source, title: "Zoomed", zoom: 0.5)
precondition(preview.browser === first && first.pageZoom == 0.5)
first.evaluateJavaScript("document.querySelector('button').click()")
waitFor("scripted button") { first.title == "Clicked" }
for destination in [other + "/escape", "/redirect", "/file.bin"] {
  first.evaluateJavaScript("location.href = '\(destination)'")
  RunLoop.main.run(until: Date().addingTimeInterval(0.5))
  precondition(preview.browser === first && first.superview === preview, destination)
  precondition(first.url?.absoluteString == source && first.title == "Clicked" && ready == 1)
}
precondition(!first.configuration.websiteDataStore.isPersistent)
preview.close()
preview.display(source, title: "Remounted", zoom: 1)
waitFor("same-origin remount") { ready == 2 }
let remounted = preview.browser!
precondition(remounted !== first && remounted.title == "Settled")
precondition(!remounted.configuration.websiteDataStore.isPersistent)
preview.display(other + "/?__ed_frame=second", title: "Second", zoom: 1)
waitFor("second bridge") { ready == 3 }
precondition(preview.browser !== remounted && remounted.navigationDelegate == nil)
precondition(preview.browser!.title == "Isolated")
preview.close()
precondition(preview.browser == nil && preview.subviews.isEmpty)
for path in ["/?__ed_state=missing", "/unavailable"] {
  preview.display(origin + path, title: "Error", zoom: 1)
  waitFor("HTTP error " + path) { preview.browser == nil || ready != 3 }
  precondition(ready == 3 && (preview.subviews.first as? NSTextField)?.stringValue == "Preview unavailable")
}
preview.close()
print("PASS live WebKit readiness, input, zoom, blocked navigation, same-origin remount and HTTP failures")
