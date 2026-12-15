import AppKit
import ExactAppModules

final class StudioDataModule: ExactModule {
  override class var views: [String: ExactNativeFactory] {
    [StudioData.tag: StudioData.factory { _, events in StudioData(events: events) }]
  }
}

// Contract sends the JSON requests directly. This view only signals when
// the editor is ready and when a live resource should read its next snapshot.
private final class StudioData: LocalStudioData_StudioData {
  private let surface = NSView()
  private var listener: Task<Void, Never>?
  override var view: NSView { surface }

  override init(events: ExactNativeEvents) {
    super.init(events: events)
    listener = Task { [weak self] in
      let session = URLSession(configuration: .ephemeral)
      defer { session.invalidateAndCancel() }
      var request = URLRequest(url: studioChanges)
      request.setValue(studioSession, forHTTPHeaderField: "X-Studio-Session")
      do {
        let (bytes, response) = try await session.bytes(for: request)
        if (response as? HTTPURLResponse)?.statusCode == 200 {
          for try await channel in bytes.lines {
            guard !Task.isCancelled, let self else { return }
            if channel != "ping" { try self.emitChanged(channel) }
          }
        }
      } catch {}
      if !Task.isCancelled { try? self?.emitChanged("unavailable") }
    }
  }

  override func destroy() {
    listener?.cancel()
    listener = nil
  }
}
