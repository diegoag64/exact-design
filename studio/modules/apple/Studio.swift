// The Mac side of the studio's hatches: what `modules/web` does with the DOM, done with AppKit and WebKit.
// The Contract owns every value. This module reads the same `data-*` words, presses authored controls, and
// relays input between the canvas and its previews. Menus, popovers and their keyboards are AppKit's own.
#if os(macOS)
import AppKit
import WebKit

let exactModule: ExactModule.Type = Studio.self

final class Studio: ExactModule {
    private var root: ExactElement?
    private(set) var canvas: ExactElement?
    private var commands: [String: ExactElement] = [:]
    private var controls: [ObjectIdentifier: ExactElement] = [:]
    private var previews: [ObjectIdentifier: Preview] = [:]
    private var monitor: Any?
    private lazy var tips = Tooltips(studio: self)
    private lazy var fields = NumberFields(studio: self)
    private lazy var input = CanvasInput(studio: self)
    private let selects = Selects()
    private var engines: [String: WKWebView] = [:]

    override func element(_ element: ExactElement) {
        switch element.hatch {
        case .previewEngines:
            root = element
            if monitor == nil, let view = element.view { start(view) }
            for preview in previews.values { preview.detail() }
        case .canvas: canvas = element
        case .command: commands[element.id] = element
        case .control:
            guard let view = element.view else { return }
            controls[ObjectIdentifier(view)] = element
            tips.changed(element)
            // Exact adds a select's control once its node is in place.
            DispatchQueue.main.async { [weak self, weak view] in
                guard let self, let view else { return }
                self.selects.fill(view)
                // Dialogs and popovers are windows of their own.
                if let content = view.window?.contentView { self.tips.install(in: content) }
            }
        case .preview:
            let key = ObjectIdentifier(element)
            let preview = previews[key] ?? Preview(studio: self, element: element)
            previews[key] = preview
            preview.attach()
        default: break
        }
    }

    override func elementEnded(_ element: ExactElement) {
        switch element.hatch {
        case .previewEngines: stop()
        case .canvas: canvas = nil
        case .command: if commands[element.id] === element { commands[element.id] = nil }
        case .control:
            tips.ended(element)
            if let view = element.view, controls[ObjectIdentifier(view)] === element { controls[ObjectIdentifier(view)] = nil }
        case .preview: previews.removeValue(forKey: ObjectIdentifier(element))?.close()
        default: break
        }
    }

    override func destroy() { stop() }

    private func start(_ view: NSView) {
        let events: NSEvent.EventTypeMask = [.keyDown, .keyUp, .flagsChanged, .leftMouseDown, .leftMouseDragged, .leftMouseUp,
                                             .rightMouseDown, .otherMouseDown, .otherMouseDragged, .otherMouseUp, .scrollWheel, .magnify]
        monitor = NSEvent.addLocalMonitorForEvents(matching: events) { [weak self] event in
            guard let self, let window = event.window else { return event }
            self.tips.dismiss(for: event)
            if self.fields.handle(event) || window === self.root?.view?.window && self.input.handle(event) { return nil }
            return event
        }
    }

    private func stop() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        tips.hide()
        for engine in engines.values { engine.removeFromSuperview() }
        engines = [:]
        root = nil
    }

    // MARK: What the Contract says

    var editing: Bool { root?.data[.canvasEditing] == "true" }
    var panning: Bool { commands["mac-select"]?.data[.tool] == "pan" }
    var planning: Bool { root?.data[.planView] == "on" }
    var settings: [String: Any] {
        let data = root?.data
        let screens = data?[.screenTheme] ?? ""
        return ["flat": data?[.previewBlur] == "off", "still": data?[.previewAnimations] == "off", "plan": planning,
                "planBoxes": data?[.planBoxes] == "on", "planText": data?[.planText] == "on",
                "scheme": ["light", "dark"].contains(screens) ? screens : ""]
    }

    func press(_ command: String) { commands[command]?.click() }

    // MARK: Finding things

    func control(id: String) -> ExactElement? { controls.values.first { $0.id == id } }
    func control(at view: NSView?) -> ExactElement? { control(at: view) { _ in true } }
    func control(at view: NSView?, where wanted: (ExactElement) -> Bool) -> ExactElement? {
        var next = view
        while let view = next {
            if let found = controls[ObjectIdentifier(view)], found.view === view, wanted(found) { return found }
            next = view.superview
        }
        return nil
    }
    func controls(in view: NSView) -> [ExactElement] { controls.values.filter { $0.view?.isDescendant(of: view) == true } }
    func hit(_ event: NSEvent) -> NSView? {
        guard let frame = event.window?.contentView?.superview else { return nil }
        return frame.hitTest(event.locationInWindow)
    }
    var frames: [Preview] { previews.values.filter { $0.web?.window != nil } }
    func preview(holding view: NSView?) -> Preview? {
        guard let view else { return nil }
        return frames.first { $0.web.map { view.isDescendant(of: $0) } == true }
    }
    /// The preview drawn at a window point, whether or not it takes the pointer.
    func preview(at point: NSPoint) -> Preview? { frames.first { $0.local(point)?.inside == true } }

    // MARK: The canvas camera

    /// Moves the camera as a wheel over the canvas does, in DOM wheel deltas.
    func pan(_ dx: CGFloat, _ dy: CGFloat) {
        guard let view = canvas?.view,
              let wheel = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: Int32((-dy).rounded()), wheel2: Int32((-dx).rounded()), wheel3: 0),
              let event = NSEvent(cgEvent: wheel) else { return }
        view.scrollWheel(with: event)
    }

    // MARK: The project's data runtime

    /// Previews ask one hidden page per project for their data, as on the web. It stands in the same wrapper origin
    /// as Exact's own previews, so WebKit gives them one shared worker, and it outlives any one preview.
    func engine(for source: URL, like web: WKWebView) {
        guard let scheme = source.scheme, let host = source.host, let port = source.port, let view = root?.view,
              ["127.0.0.1", "localhost", "[::1]", "::1"].contains(host),
              URLComponents(url: source, resolvingAgainstBaseURL: false)?.queryItems?.contains(where: { $0.name == "__ed_events" && $0.value == "project-v2" }) == true else { return }
        let origin = "\(scheme)://\(host):\(port)"
        guard engines[origin] == nil else { return }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = web.configuration.websiteDataStore
        let engine = WKWebView(frame: NSRect(x: 0, y: 0, width: 1, height: 1), configuration: configuration)
        engine.alphaValue = 0.01
        engine.setAccessibilityElement(false)
        view.addSubview(engine)
        root?.owns(view: engine, "the project's hidden data runtime")
        engines[origin] = engine
        engine.loadHTMLString("<!doctype html><iframe sandbox=\"allow-scripts allow-same-origin\" src=\"\(origin)/__exact_design/engine\"></iframe>", baseURL: URL(string: "http://exact.invalid/"))
    }
    /// Keeps a runtime only while a preview uses its origin.
    func settleEngines() {
        let used = Set(previews.values.compactMap(\.origin))
        for (origin, engine) in engines where !used.contains(origin) { engine.removeFromSuperview(); engines[origin] = nil }
    }
}

// MARK: - Previews

/// One live app preview on the canvas. Exact shows it in a wrapper page whose inner frame is the app; the app's
/// own studio client takes the same messages it takes from the browser studio.
final class Preview: NSObject, WKScriptMessageHandler {
    private unowned let studio: Studio
    let element: ExactElement
    private(set) weak var web: WKWebView?
    private(set) var origin: String?
    private var loading: NSKeyValueObservation?
    private var settle: Timer?
    private var low = false
    private var heard: CGFloat = 0
    /// What the preview reports of its measured region, in its own pixels.
    private(set) var region: NSRect?, copyBox: NSRect?, spec = ""

    init(studio: Studio, element: ExactElement) { self.studio = studio; self.element = element }

    private var zoom: CGFloat { CGFloat(Double(element.data[.cameraZoom] ?? "") ?? 1) }

    func attach() {
        guard let made = element.platform as? WKWebView else { return }
        if made !== web {
            close()
            web = made
            made.configuration.userContentController.add(Weak(self), name: "studio")
            loading = made.observe(\.isLoading, options: [.initial, .new]) { [weak self] web, _ in if !web.isLoading { self?.listen() } }
        }
        // Plan view and regions keep their lines at screen size, so they follow each zoom step. Others hear it at rest.
        if zoom != heard, studio.planning || region != nil { detail() }
        settle?.invalidate()
        settle = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: false) { [weak self] _ in self?.detail(resting: true) }
    }

    func close() {
        loading = nil
        settle?.invalidate()
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "studio")
        web = nil
        origin = nil
        studio.settleEngines()
    }

    /// Hears the app through the wrapper page, and each time the app loads again.
    private func listen() {
        web?.evaluateJavaScript("""
        (() => {
          const frame = document.getElementById('exact-frame'), tell = packet => webkit.messageHandlers.studio.postMessage(packet);
          if (!frame) return '';
          if (!window.__studio) {
            window.__studio = true;
            addEventListener('message', e => { if (e.source === frame.contentWindow && e.data?.kind === 'exact-design:canvas') tell(e.data); });
            frame.addEventListener('load', () => tell({op: 'loaded'}));
          }
          return frame.src;
        })()
        """) { [weak self] source, _ in
            guard let self, let web = self.web, let text = source as? String, let url = URL(string: text), let host = url.host, let port = url.port else { return }
            self.origin = "\(url.scheme ?? "http")://\(host):\(port)"
            self.studio.engine(for: url, like: web)
            self.detail(resting: true)
        }
    }

    func send(_ packet: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: packet), let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("document.getElementById('exact-frame')?.contentWindow?.postMessage(\(json), '*')")
    }

    /// The studio's settings for this preview. Below 15% zoom it drops blurs and looping animations, with a gap
    /// to 18% so the edge does not flicker.
    func detail(resting: Bool = false) {
        let zoom = zoom
        heard = zoom
        if resting { low = low ? zoom < 0.18 : zoom < 0.15 }
        var packet = studio.settings
        let flat = packet.removeValue(forKey: "flat") as? Bool ?? false
        packet["kind"] = "exact-design:preview-detail"
        packet["zoom"] = Double(zoom)
        packet["low"] = flat || low
        packet["paused"] = low
        send(packet)
    }

    /// A window point in the app's own pixels.
    func local(_ point: NSPoint) -> (x: CGFloat, y: CGFloat, inside: Bool)? {
        guard let web, web.window != nil, web.bounds.width > 0 else { return nil }
        let at = web.convert(point, from: nil)
        return (at.x, web.isFlipped ? at.y : web.bounds.height - at.y, web.bounds.contains(at))
    }
    /// A point in the app's own pixels, in the window.
    private func window(_ x: CGFloat, _ y: CGFloat) -> NSPoint {
        guard let web else { return .zero }
        return web.convert(NSPoint(x: x, y: web.isFlipped ? y : web.bounds.height - y), to: nil)
    }

    func measure(_ op: String, at point: NSPoint? = nil) {
        var packet: [String: Any] = ["kind": "exact-design:region", "op": op]
        if let point, let at = local(point) { packet["x"] = Double(at.x); packet["y"] = Double(at.y) }
        send(packet)
    }

    func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        measure("copied")
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // The app inside the wrapper can reach this handler too; only the wrapper speaks for it.
        guard message.frameInfo.isMainFrame, let packet = message.body as? [String: Any], let op = packet["op"] as? String else { return }
        func number(_ key: String) -> CGFloat? { (packet[key] as? NSNumber).map { CGFloat(truncating: $0) }.flatMap { $0.isFinite ? $0 : nil } }
        func box(_ key: String) -> NSRect? {
            guard let b = packet[key] as? [String: Any], let x = b["x"] as? Double, let y = b["y"] as? Double, let w = b["width"] as? Double, let h = b["height"] as? Double else { return nil }
            return NSRect(x: x, y: y, width: w, height: h)
        }
        switch op {
        case "loaded": region = nil; copyBox = nil; detail(resting: true)
        case "region":
            let fresh = region == nil
            region = box("region"); copyBox = box("copy"); spec = String((packet["text"] as? String ?? "").prefix(20000))
            if fresh, region != nil, heard != zoom { detail() }
        case "copy": if let text = packet["text"] as? String { copy(text) }
        case "plan": studio.press("mac-plan")
        case "plan-boxes", "plan-text": studio.press("mac-\(op)")
        case "fit": studio.press(packet["selection"] as? Bool == true ? "mac-fit-selection" : "mac-fit")
        case "tool": studio.press(packet["tool"] as? String == "Pan" ? "mac-pan" : "mac-select")
        case "escape": studio.press("mac-escape")
        case "space": studio.press(packet["down"] as? Bool == true ? "mac-pan" : "mac-select")
        case "wheel":
            // A middle drag inside the preview; the monitor takes its scrolling.
            if let dx = number("dx"), let dy = number("dy") { studio.pan(dx, dy) }
        case "reveal":
            guard studio.editing, let x = number("x"), let y = number("y"), let width = number("width"), let height = number("height"), width > 0, height > 0,
                  let canvas = studio.canvas?.view else { return }
            let a = canvas.convert(window(x, y), from: nil), b = canvas.convert(window(x + width, y + height), from: nil)
            let shown = canvas.visibleRect
            // The smallest move that shows the selection, with room around it.
            let gap = min(32, shown.width / 4, shown.height / 4)
            func axis(_ from: CGFloat, _ to: CGFloat, _ low: CGFloat, _ high: CGFloat) -> CGFloat {
                let start = min(from, to), end = max(from, to)
                if end - start > high - low { return start - low }
                return start < low ? start - low : end > high ? end - high : 0
            }
            let dx = axis(a.x, b.x, shown.minX + gap, shown.maxX - gap), dy = axis(a.y, b.y, shown.minY + gap, shown.maxY - gap)
            if abs(dx) >= 0.5 || abs(dy) >= 0.5 { studio.pan(dx, canvas.isFlipped ? dy : -dy) }
        default: break
        }
    }

    /// The content controller keeps its handlers; this keeps it from keeping the preview.
    private final class Weak: NSObject, WKScriptMessageHandler {
        weak var target: Preview?
        init(_ target: Preview) { self.target = target }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) { target?.userContentController(controller, didReceive: message) }
    }
}

// MARK: - Canvas input

/// Input the Contract's own handlers do not hear: scrolling over a preview being edited, a middle drag, Space to
/// pan, Alt distances, and the regions Shift-drag measures.
final class CanvasInput {
    private unowned let studio: Studio
    private var held = false, restore = false
    private var middle: NSPoint?
    private var measuring: Preview?
    private var last: Preview?
    private var pointer = NSPoint.zero
    init(studio: Studio) { self.studio = studio }

    private func typing(_ event: NSEvent) -> Bool { event.window?.firstResponder is NSText }
    private func overCanvas(_ hit: NSView?) -> Bool {
        guard let canvas = studio.canvas?.view, let hit, hit.isDescendant(of: canvas) else { return false }
        return studio.control(at: hit) == nil
    }

    /// Whether the event was the canvas's, so nothing else hears it.
    func handle(_ event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
        switch event.type {
        case .scrollWheel, .magnify:
            guard let preview = studio.preview(holding: studio.hit(event)), preview.element.isLive, let canvas = studio.canvas?.view else { return false }
            if event.type == .magnify { canvas.magnify(with: event) } else { canvas.scrollWheel(with: event) }
            return true
        case .rightMouseDown:
            guard studio.preview(holding: studio.hit(event)) != nil, let canvas = studio.canvas?.view else { return false }
            canvas.rightMouseDown(with: event)
            return true
        case .otherMouseDown:
            guard event.buttonNumber == 2, overCanvas(studio.hit(event)) else { return false }
            middle = event.locationInWindow
            NSCursor.closedHand.push()
            return true
        case .otherMouseDragged:
            guard let from = middle else { return false }
            let to = event.locationInWindow
            studio.pan(from.x - to.x, to.y - from.y)
            middle = to
            return true
        case .otherMouseUp:
            guard middle != nil else { return false }
            middle = nil
            NSCursor.pop()
            return true
        case .leftMouseDown: return press(event, flags)
        case .leftMouseDragged:
            guard let measuring else { return false }
            measuring.measure("move", at: event.locationInWindow)
            return true
        case .leftMouseUp:
            guard let preview = measuring else { return false }
            preview.measure("up", at: event.locationInWindow)
            measuring = nil
            return true
        case .flagsChanged:
            // Option held for 0.1 steps in a field is not a measuring gesture; a release always clears.
            let down = event.modifierFlags.contains(.option)
            if [58, 61].contains(event.keyCode), !down || !typing(event) {
                for preview in studio.frames { preview.send(["kind": "exact-design:alt", "down": down]) }
            }
            return false
        case .keyDown: return key(event, flags)
        case .keyUp:
            guard event.keyCode == 49, held else { return false }
            held = false
            if restore { studio.press("mac-select") }
            return true
        default: return false
        }
    }

    private func press(_ event: NSEvent, _ flags: NSEvent.ModifierFlags) -> Bool {
        let hit = studio.hit(event)
        // A preview being edited takes its own pointer.
        guard studio.preview(holding: hit) == nil, overCanvas(hit) else { return false }
        let preview = studio.preview(at: event.locationInWindow)
        if let preview { last = preview }
        if flags == .shift, !studio.panning, let preview {
            measuring = preview
            for other in studio.frames where other !== preview && other.region != nil { other.measure("clear") }
            preview.measure("down", at: event.locationInWindow)
            return true
        }
        // A plain press copies on Copy, and anywhere outside a region clears it.
        for other in studio.frames {
            guard let region = other.region else { continue }
            let at = other === preview ? other.local(event.locationInWindow).map { NSPoint(x: $0.x, y: $0.y) } : nil
            if let at, other.copyBox?.contains(at) == true { other.copy(other.spec); return true }
            if at.map(region.contains) != true { other.measure("clear") }
        }
        return false
    }

    private func key(_ event: NSEvent, _ flags: NSEvent.ModifierFlags) -> Bool {
        // A preview with the keyboard relays its own keys.
        guard !typing(event), studio.preview(holding: event.window?.firstResponder as? NSView) == nil else { return false }
        if event.keyCode == 49, flags.isDisjoint(with: [.command, .control, .option]) {
            // A focused control keeps Space for its own press.
            if let focused = event.window?.firstResponder as? NSView, studio.control(at: focused) != nil { return false }
            if !held { held = true; restore = !studio.panning; if restore { studio.press("mac-pan") } }
            return true
        }
        // Option+A types å, so the physical key is matched.
        if event.keyCode == 0, flags == .option {
            let here = event.window.map { $0.mouseLocationOutsideOfEventStream } ?? .zero
            guard let preview = studio.preview(at: here) ?? last else { return false }
            last = preview
            if !event.isARepeat { preview.measure("all") }
            return true
        }
        // With Shift, the number keys type symbols, so the physical keys are matched.
        if flags == .shift, [18, 19].contains(event.keyCode) {
            studio.press(event.keyCode == 18 ? "mac-fit" : "mac-fit-selection")
            return true
        }
        if event.keyCode == 53, flags.isEmpty {
            let measured = studio.frames.filter { $0.region != nil }
            for preview in measured { preview.measure("clear") }
            if !measured.isEmpty { return true }
            // Escape closes a dialog or menu first; a sheet or popover has its own window.
            guard studio.editing, event.window?.attachedSheet == nil else { return false }
            studio.press("mac-escape")
            return true
        }
        return false
    }
}

// MARK: - Number fields

/// Arrow-key steps, drag-to-adjust prefixes and simple math in `data-nudge` fields, as `number-fields.js` gives the web.
final class NumberFields {
    private unowned let studio: Studio
    private var commits: [ObjectIdentifier: Timer] = [:]
    private var scrub: Scrub?
    init(studio: Studio) { self.studio = studio }

    private struct Scrub {
        let handle: ExactElement, spacing: Bool, value: Double, unit: String, from: NSPoint
        var field: ExactElement?, moved = false, text = ""
    }

    static func parse(_ text: String) -> (value: Double, unit: String)? {
        let text = text.trimmingCharacters(in: .whitespaces)
        guard let match = text.range(of: #"^-?(\d+(\.\d+)?|\.\d+)"#, options: .regularExpression), let value = Double(text[match]) else { return nil }
        let unit = String(text[match.upperBound...])
        return unit.allSatisfy { $0.isASCII && $0.isLetter || $0 == "%" } ? (value, unit) : nil
    }
    static func format(_ value: Double, _ unit: String) -> String {
        let rounded = (value * 100).rounded() / 100
        return (rounded == rounded.rounded() ? String(Int(rounded)) : String(rounded)) + unit
    }
    /// `16*2`, `(24 - 8) / 2` or `12px + 4`, or nil. Units must agree.
    static func evaluate(_ text: String) -> String? {
        let source = text.trimmingCharacters(in: .whitespaces)
        guard source.count <= 64, source.drop(while: { $0 == "-" }).contains(where: { "-+*/()".contains($0) }) else { return nil }
        var tokens: [String] = [], unit = ""
        var rest = Substring(source)
        while let first = rest.first {
            if first.isWhitespace { rest = rest.dropFirst(); continue }
            if "-+*/()".contains(first) { tokens.append(String(first)); rest = rest.dropFirst(); continue }
            let digits = rest.prefix { $0.isNumber || $0 == "." }
            guard Double(digits) != nil else { return nil }
            rest = rest.dropFirst(digits.count)
            let letters = rest.prefix { $0.isASCII && $0.isLetter || $0 == "%" }
            rest = rest.dropFirst(letters.count)
            if !letters.isEmpty { if !unit.isEmpty, unit != letters { return nil }; unit = String(letters) }
            tokens.append(String(digits))
        }
        var at = 0
        func take() -> String? { defer { at += 1 }; return at < tokens.count ? tokens[at] : nil }
        func peek() -> String? { at < tokens.count ? tokens[at] : nil }
        func primary() -> Double? {
            guard let token = take() else { return nil }
            if token == "-" { return primary().map { -$0 } }
            if token == "(" { let n = sum(); return take() == ")" ? n : nil }
            return Double(token)
        }
        func product() -> Double? {
            guard var n = primary() else { return nil }
            while let op = peek(), op == "*" || op == "/" { at += 1; guard let m = primary() else { return nil }; n = op == "*" ? n * m : n / m }
            return n
        }
        func sum() -> Double? {
            guard var n = product() else { return nil }
            while let op = peek(), op == "+" || op == "-" { at += 1; guard let m = product() else { return nil }; n = op == "+" ? n + m : n - m }
            return n
        }
        guard let n = sum(), at == tokens.count, n.isFinite, abs(n) < 1e9 else { return nil }
        return format(n, unit)
    }
    private func step(_ flags: NSEvent.ModifierFlags) -> Double { flags.contains(.shift) ? 10 : flags.contains(.option) ? 0.1 : 1 }
    private func clamp(_ value: Double, _ field: ExactElement) -> Double { Double(field.data[.nudgeMin] ?? "").map { max($0, value) } ?? value }
    private func nudges(_ element: ExactElement) -> Bool { ["commit", "live"].contains(element.data[.nudge] ?? "") }

    /// The number field being typed in, and its editor.
    private func edited(_ window: NSWindow?) -> (field: ExactElement, editor: NSText)? {
        guard let editor = window?.firstResponder as? NSText, let owner = editor.delegate as? NSView,
              let field = studio.control(at: owner, where: nudges) else { return nil }
        return (field, editor)
    }
    private func write(_ text: String, _ editor: NSText) {
        guard editor.string != text, let view = editor as? NSTextView else { return }
        let all = NSRange(location: 0, length: (view.string as NSString).length)
        if view.shouldChangeText(in: all, replacementString: text) { view.replaceCharacters(in: all, with: text); view.didChangeText() }
    }
    /// Typing an expression and leaving the field applies its result.
    private func settle(_ window: NSWindow?) {
        if let (_, editor) = edited(window), let result = Self.evaluate(editor.string) { write(result, editor) }
    }
    private func commitLater(_ field: ExactElement, _ text: String) {
        let key = ObjectIdentifier(field)
        commits[key]?.invalidate()
        commits[key] = Timer.scheduledTimer(withTimeInterval: 0.45, repeats: false) { [weak self, weak field] _ in
            self?.commits[key] = nil
            guard let field, field.isLive else { return }
            field.input(text)
            // A commit disables the inspector until the draft updates; keep the caret in this field afterwards.
            self?.refocus(field, until: Date().addingTimeInterval(3))
        }
    }
    private func refocus(_ field: ExactElement, until end: Date) {
        Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { timer in
            guard field.isLive, Date() < end, let text = field.textField, let window = text.window else { return timer.invalidate() }
            if window.firstResponder is NSText { if text.currentEditor() == nil { timer.invalidate() }; return }
            if text.isEnabled { field.focus(); timer.invalidate() }
        }
    }

    func handle(_ event: NSEvent) -> Bool {
        switch event.type {
        case .keyDown:
            guard let (field, editor) = edited(event.window), event.modifierFlags.isDisjoint(with: [.command, .control]) else { return false }
            switch event.keyCode {
            case 125, 126:
                guard let now = Self.parse(editor.string) else { return false }
                let next = Self.format(clamp(now.value + (event.keyCode == 126 ? 1 : -1) * step(event.modifierFlags), field), now.unit)
                write(next, editor)
                if field.data[.nudge] == "commit" { commitLater(field, next) }
                return true
            case 36, 76, 48:
                settle(event.window)
                commits.removeValue(forKey: ObjectIdentifier(field))?.invalidate()
                return false
            default: return false
            }
        case .leftMouseDown:
            settle(event.window)
            begin(event)
            return false
        case .leftMouseDragged: return drag(event)
        case .leftMouseUp: return end(event)
        default: return false
        }
    }

    // Drag a field's prefix (X, W, a glyph) or a spacing label to change its value.
    private func begin(_ event: NSEvent) {
        scrub = nil
        guard let handle = studio.control(at: studio.hit(event), where: { $0.data[.scrub] != nil || $0.data[.scrubSpacing] != nil }), let view = handle.view else { return }
        let spacing = handle.data[.scrubSpacing] != nil
        let field = spacing ? nil : view.superview.flatMap { parent in studio.controls(in: parent).first { $0.data[.nudge] == "commit" } }
        if !spacing, field?.textField?.isEnabled != true { return }
        let text = spacing ? handle.data[.scrubSpacing] ?? "" : field?.textField?.stringValue ?? ""
        guard let start = Self.parse(text) else { return }
        scrub = Scrub(handle: handle, spacing: spacing, value: start.value, unit: start.unit, from: event.locationInWindow, field: field)
    }
    private func drag(_ event: NSEvent) -> Bool {
        guard var now = scrub else { return false }
        let dx = event.locationInWindow.x - now.from.x, dy = event.locationInWindow.y - now.from.y
        if !now.moved {
            guard hypot(dx, dy) >= 3 else { return true }
            now.moved = true
            NSCursor.resizeLeftRight.push()
            // A spacing label opens its canvas editor, and the drag drives that field.
            if now.spacing { now.handle.click() }
        }
        if now.spacing { now.field = studio.control(id: "spacing-value") }
        let delta = ((now.spacing ? dx + dy : dx) / 2).rounded() * step(event.modifierFlags)
        if let field = now.field {
            now.text = Self.format(clamp(now.value + delta, field), now.unit)
            if now.spacing { field.input(now.text) } else if let text = field.textField { text.stringValue = now.text }
        }
        scrub = now
        return true
    }
    private func end(_ event: NSEvent) -> Bool {
        guard let now = scrub else { return false }
        scrub = nil
        guard now.moved else { return false }
        NSCursor.pop()
        guard let field = now.field, !now.text.isEmpty else { return true }
        if !now.spacing { field.input(now.text); return true }
        // Enter applies the spacing editor's value.
        field.focus()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
            guard let window = event.window else { return }
            for type in [NSEvent.EventType.keyDown, .keyUp] {
                NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
                                 characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36).map { NSApp.postEvent($0, atStart: false) }
            }
        }
        return true
    }
}

// MARK: - Select fields

/// A select on the web is a flat field the width of its box. Exact centres AppKit's bezelled pop-up in the box at the
/// pop-up's own width, each time it lays out, so this takes the bezel off and fills the box again.
final class Selects: NSObject {
    func fill(_ box: NSView) {
        guard let menu = box.subviews.lazy.compactMap({ $0 as? NSPopUpButton }).first else { return }
        if menu.isBordered {
            menu.isBordered = false
            menu.postsFrameChangedNotifications = true
            NotificationCenter.default.addObserver(self, selector: #selector(moved), name: NSView.frameDidChangeNotification, object: menu)
        }
        place(menu)
    }
    @objc private func moved(_ note: Notification) { if let menu = note.object as? NSPopUpButton { place(menu) } }
    private func place(_ menu: NSPopUpButton) {
        guard let box = menu.superview else { return }
        // A size field's mode (Fixed, Hug) is a narrow one beside the value.
        let narrow = box.bounds.width < 80, size: CGFloat = narrow ? 11 : 12
        if menu.font?.pointSize != size { menu.font = .systemFont(ofSize: size) }
        var frame = box.bounds
        if narrow { frame.origin.x -= 6; frame.size.width += 2 }
        if menu.frame != frame { menu.frame = frame }
    }
}

// MARK: - Tooltips

/// The Contract writes each control's tooltip as `data-tip`. "Name (shortcut) · detail · detail" shows as a name with
/// a shortcut chip, then one muted line per detail, as on the web.
final class Tooltips: NSObject {
    private unowned let studio: Studio
    private weak var target: ExactElement?
    private var timer: Timer?
    private var hiddenAt = Date.distantPast
    private lazy var panel: NSPanel = {
        let panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = true; panel.ignoresMouseEvents = true
        panel.level = .popUpMenu; panel.animationBehavior = .none; panel.isReleasedWhenClosed = false
        return panel
    }()
    private var shown: Bool { panel.parent != nil }
    init(studio: Studio) { self.studio = studio }

    func install(in view: NSView) {
        guard !view.trackingAreas.contains(where: { $0.owner === self }) else { return }
        view.addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
    }
    @objc(mouseEntered:) func mouseEntered(with event: NSEvent) { mouseMoved(with: event) }
    @objc(mouseExited:) func mouseExited(with event: NSEvent) { hide() }
    @objc(mouseMoved:) func mouseMoved(with event: NSEvent) {
        guard let found = studio.control(at: studio.hit(event), where: { $0.data[.tip]?.isEmpty == false }) else { return hide() }
        // Exact gives an icon button its label as AppKit's tooltip; this one says it and more.
        if found.view?.toolTip != nil { found.view?.toolTip = nil }
        guard found !== target else { return }
        timer?.invalidate()
        target = found
        // Moving between controls keeps tooltips warm, like native menus and toolbars.
        let warm = shown || Date().timeIntervalSince(hiddenAt) < 0.4
        timer = Timer.scheduledTimer(withTimeInterval: warm ? 0 : 0.45, repeats: false) { [weak self] _ in self?.show() }
    }
    func dismiss(for event: NSEvent) {
        if [.leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel, .magnify].contains(event.type) || event.type == .keyDown && event.keyCode == 53 { hide() }
    }
    func changed(_ element: ExactElement) { if element === target, shown { show() } }
    func ended(_ element: ExactElement) { if element === target { hide() } }
    func hide() {
        timer?.invalidate()
        target = nil
        guard shown else { return }
        panel.parent?.removeChildWindow(panel)
        panel.orderOut(nil)
        hiddenAt = Date()
    }

    private func show() {
        guard let target, let view = target.view, let window = view.window, let text = target.data[.tip], !text.isEmpty else { return hide() }
        let content = Self.card(text)
        panel.setContentSize(content.frame.size)
        panel.contentView = content
        let at = window.convertToScreen(Self.drawn(view)), size = content.frame.size
        let room = (window.screen ?? NSScreen.main)?.visibleFrame ?? at
        // Below, or above where there is no room, as for the bottom toolbars.
        let limit = max(room.minY, window.frame.minY) + 8
        let below = at.minY - 6 - size.height
        let y = below >= limit ? below : at.maxY + 6
        let x = min(max(room.minX + 8, at.midX - size.width / 2), room.maxX - 8 - size.width)
        panel.setFrameOrigin(NSPoint(x: x.rounded(), y: y.rounded()))
        if panel.parent !== window { panel.parent?.removeChildWindow(panel); window.addChildWindow(panel, ordered: .above) }
    }

    /// Where a view is drawn in its window. AppKit's own conversion leaves out a `translate` on a box around it.
    private static func drawn(_ view: NSView) -> NSRect {
        guard let content = view.window?.contentView, let root = content.layer, let layer = view.layer else { return view.convert(view.bounds, to: nil) }
        return content.convert(content.convertFromLayer(layer.convert(layer.bounds, to: root)), to: nil)
    }

    private static func label(_ text: String, _ size: CGFloat, _ weight: NSFont.Weight, _ white: CGFloat) -> NSTextField {
        let label = NSTextField(wrappingLabelWithString: text)
        label.font = .systemFont(ofSize: size, weight: weight)
        label.textColor = NSColor(white: white, alpha: 1)
        label.isSelectable = false
        return label
    }
    private static func card(_ text: String) -> NSView {
        let lines = text.components(separatedBy: " · ")
        var name = lines[0], keys: String?
        if let match = name.range(of: #"\s*\(([⌘⇧⌥⌃]*[A-Z0-9]|Esc|Space|[⌘⇧⌥⌃]+.)\)$"#, options: .regularExpression) {
            keys = name[match].trimmingCharacters(in: CharacterSet(charactersIn: " ()"))
            name = String(name[..<match.lowerBound])
        }
        let head = NSStackView(views: [label(name, 12, .medium, 0.96)])
        head.spacing = 8
        if let keys {
            let key = label(keys, 11, .regular, 0.75), chip = NSView()
            chip.wantsLayer = true
            chip.layer?.backgroundColor = NSColor(white: 1, alpha: 0.1).cgColor
            chip.layer?.cornerRadius = 4
            key.translatesAutoresizingMaskIntoConstraints = false
            chip.addSubview(key)
            NSLayoutConstraint.activate([key.leadingAnchor.constraint(equalTo: chip.leadingAnchor, constant: 4), key.trailingAnchor.constraint(equalTo: chip.trailingAnchor, constant: -4),
                                         key.topAnchor.constraint(equalTo: chip.topAnchor), key.bottomAnchor.constraint(equalTo: chip.bottomAnchor)])
            head.addArrangedSubview(chip)
        }
        let stack = NSStackView(views: [head] + lines.dropFirst().map { label($0, 12, .regular, 0.65) })
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 2
        stack.edgeInsets = NSEdgeInsets(top: 6, left: 8, bottom: 6, right: 8)
        for case let line as NSTextField in stack.arrangedSubviews { line.preferredMaxLayoutWidth = 224 }
        NSLayoutConstraint.activate(stack.arrangedSubviews.map { stack.trailingAnchor.constraint(greaterThanOrEqualTo: $0.trailingAnchor, constant: 8) })
        (head.arrangedSubviews.first as? NSTextField)?.preferredMaxLayoutWidth = keys == nil ? 224 : 180
        stack.wantsLayer = true
        stack.appearance = NSAppearance(named: .darkAqua)
        stack.layer?.backgroundColor = NSColor(white: 0.118, alpha: 1).cgColor
        stack.layer?.cornerRadius = 5
        stack.layer?.borderWidth = 1
        stack.layer?.borderColor = NSColor(white: 1, alpha: 0.12).cgColor
        stack.frame.size = stack.fittingSize
        return stack
    }
}
#endif
