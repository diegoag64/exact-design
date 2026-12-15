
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
first.evaluateJavaScript("location.href = '\(other)/escape'")
RunLoop.main.run(until: Date().addingTimeInterval(0.4))
precondition(first.url?.absoluteString == source && ready == 1)
first.evaluateJavaScript("location.href = '/redirect'")
RunLoop.main.run(until: Date().addingTimeInterval(0.5))
precondition(first.url?.absoluteString == source && ready == 1)
preview.display(other + "/?__ed_frame=second", title: "Second", zoom: 1)
waitFor("second bridge") { ready == 2 }
precondition(preview.browser !== first && first.navigationDelegate == nil)
precondition(preview.browser!.title == "Isolated")
preview.close()
precondition(preview.browser == nil && preview.subviews.isEmpty)
print("PASS live WebKit readiness, input, zoom, navigation policy and remount")
