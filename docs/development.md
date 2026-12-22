# Development reference

## Exact3 development

Exact3 is the only supported SDK. The root [package scripts](../package.json) use [the pinned revision](../exact3/sdk.mjs). Setup requires Bun 1.4.5, Node.js, Git and rustup. The browser suite uses Chrome on macOS and Playwright Chromium elsewhere.

```sh
bun run setup
bun run dev
```

Open [Studio with Ember](http://127.0.0.1:5273/?connect=http://127.0.0.1:5274&name=Ember&viewports=Core&show=Today,Welcome,Onboarding%20Goal) or [Ember alone](http://127.0.0.1:5274/). The helper listens on 5275. Set `DESIGN_PORT` to change the first of the three consecutive loopback ports. Workspace data is stored in the browser under this origin.

[Setup](../exact3/setup.ts) uses the SDK checkout in `EXACT_ROOT` when it is set. Otherwise it uses the machine's shared checkout of the [pinned revision](../exact3/sdk.mjs) at `~/.exact/sdk/<revision>`, or fetches that revision from the new `main` history into `.exact/exact3-sdk-<revision>` when there is none. The checkout must match the pin. To try an SDK branch, set `EXACT_ROOT` to its checkout and `EXACT_UNPINNED=1`. Setup then builds into `.exact/exact3-target-unpinned-<folder>`.

Rerun `bun run setup` and restart the launcher after a pin change or an edit to [the metadata reader](../exact3/metadata.rs). Setup builds the compiler, metadata reader and native TypeScript driver into `.exact/exact3-target-<revision>`. The first build for each pin takes longer because it generates fresh SDK tables and leaves earlier builds intact. The launcher checks the installed revision before running. Set `EXACT_TS_TOOLS_DIR` only if you have a matching driver, esbuild 0.28.2 and TypeScript 7.0.2.

- Edit the Slate contracts and Forma themes under [exact3/studio](../exact3/studio/app.contract) and [exact3/ember](../exact3/ember/app.contract). With the default command, **Apply writes to this Ember copy.** The launcher watches Contract, Forma, the manifest, TypeScript, web modules and artwork, including Ember’s assets. Reload Studio to see its changes. Restart the launcher after editing host code.
- The browser host shares the existing [Studio workspace service](../studio/studio-service.ts), [browser controls](../studio/modules/web/index.js) and icon assets. Ember owns its [Exact3 data sources](../exact3/ember/app.ts). It uses Exact3 compiler maps to associate rendered instances with source. Drafts are checked against file digests and the compiler checks the complete batch before Apply.
- `bun run build` publishes release sites for Studio and Ember under a new directory in `.exact/exact3-web`. It prints both paths. Use the launcher for live inspection and the helper.
- `bun run verify` runs the SDK's `exact check web` in both apps and exits nonzero if either fails. Identical diagnostics are grouped by message with distinct source locations.
- `bun run test:songs` launches a disposable [Songs app](../exact3/tests/songs/app.contract) and Studio on ports 5984–5986. It checks virtualized list samples, late artwork, adjacent frames, full scrolling, saved fixtures and simulated operations in Chrome. Run `EXACT3_WEBKIT=1 bun run test:songs` for WebKit. Set `DESIGN_PORT` to move the port range.
- `bun run test:projects` runs Forma Starter under `exact dev` on a random port and launches Studio with Hello on ports 5773–5775. It checks URL-only onboarding, draft isolation, Apply, rebuild, server shutdown and port reuse. It restarts Studio and Chrome with the same temporary profile to check offline projects, a renamed route and a fresh layout.
- `bun run test:exact3` checks Apply and theme proposals on a scratch app, then runs the existing Studio and Ember scenario files in isolated browser contexts on ports 5373–5375 and temporary fixture ports. Use `CASE='ember|onboarding'` to filter by app or title. Native, Expo and chat scenarios use local fixtures. Run `CASE='^ember|^connection' bun run test:exact3` for the Ember and connection checks. These include [a small data-only screen](../exact3/tests/ember-data.contract) built by the official web publisher and two-tab tests on standalone and Studio-connected Ember.

For web controls, check the clickable area as well as the visible icon. The Studio tree chevrons use 24px-wide buttons. Plan options shares the bottom toolbar’s 32px button width. On narrow phones the tools shrink together to a minimum of 24px. Keep the neighboring labels and toolbar buttons clear of those hit areas. The interaction and connection tests check which control receives input near each edge.

**Connect by URL.** In web Studio, paste the address printed by `exact dev` in **New project**. The [local process check](../exact3/dev-server.ts) matches the loopback listener to the current user, executable, working directory and Exact run directory via macOS `lsof` or Linux `/proc`. Studio builds an instrumented preview in memory with the pinned SDK, refreshes it when the dev generation changes and rechecks ownership before writes. Stopping the process or reusing its port invalidates the editing session. A proxy, remote URL or container without a visible local process cannot establish folder ownership. Use `--project` if the process is inaccessible.

The [launcher](../exact3/run.ts) publishes Studio and Ember with the SDK. It registers Ember by default. Run `bun run dev --project=../one --project=../two` to serve local Exact3 web projects instead. Each folder must contain `app.json` and `app.contract`. The first app uses port 5274 and additional apps use 5276 onward. Keep the order stable to reuse the same addresses. The launcher prints a setup link per app. Apps without declared routes get a Home screen at `/`. Other preview URLs cannot authorize source writes, even if the server claims to own a local folder. Builds use the same source maps, file digests and staged validation for inspector and chat edits.

The [Studio scenario runner](../exact3/tests/studio-probes.mjs) publishes a temporary copy with read-only data attributes for the values asserted in the test file. The SDK evaluates those expressions. Development and release builds omit these attributes.

The preview associates each rendered element with its compiler site. Keyed ancestor paths distinguish repeated instances. The SDK now preserves [inline calls](https://github.com/expo/exact3/issues/1235) and [shared component owners](https://github.com/expo/exact3/issues/1236). The source tooltip shows the declaring component and nearest call. Inline calls come from the compiler chain. Shared bodies use the mounted component-use index and the compiler's `component_uses` table. These hints never supply an edit address. Run `CASE='connection hourly chart|connection shared charts' bun run test:exact3` to check the source maps, selection and draft preview.

Run `CASE='interactions|studio data publication' bun run test:exact3` to check sheet isolation, browser history, the reset dialog, menu positioning and recovery after a forced reload.

Studio enables the SDK’s `web_shortcuts` policy in [app.json](../exact3/studio/app.json). Keep shortcuts on the Contract buttons. The [editor module](../exact3/studio-preview.js) uses the same declarations for unhandled non-Latin letters by physical key position and for Undo, Redo and Save when the toolbar hides them. The SDK’s `when_hidden` compares literal IDs, while routed buttons receive instance-specific suffixes.

Run `EXACT3_WEBKIT=1 CASE='^studio shortcuts$|^studio chat rendering$' bun run test:exact3` to check tools, workspace undo and redo, and saving across reload in Chromium and WebKit. The test simulates Russian keyboard events and checks the collapsed toolbar at 650px. The connected chat check also exercises Page Up and End in the conversation on both engines in discovery mode.

Studio's `Menu` style hides popovers in the prerender. The [editor stylesheet](../exact3/studio-preview.js) restores flex layout for open popovers. An unconditional flex layout overrides the browser's default hiding rule and puts closed menu items in the Tab sequence. The [Mac adapter](../exact3/mac-controls.ts) lays out menu contents with flex and lets AppKit handle opening and dismissal. It also presents Chat and Native preview as named groups because the Mac host rejects complementary landmarks.

Web Preview uses `showModal()`. On macOS the same Preview state mounts a full-window layer and makes the editor behind it inert. Escape and the close button both run `closePreview`.

Run `CASE='web input' bun run test:exact3` for keyboard navigation, sheet names and simulated touch in both Ember builds, plus touch selection in connected Studio. The check switches motion preferences in place and verifies the energy ring and card animate together. It also checks that Tab returns to the selected screen after exploring the tab strip and that keyboard focus outlines the whole food search field in dark mode.

Run `EXACT3_WEBKIT=1 CASE='^preview focus$' bun run test:exact3` to check the full-screen Studio dialog and keyboard navigation into and out of Ember. The test uses Option+Tab in macOS WebKit to include ordinary buttons. It checks the focus rings on Close and Search, then verifies both sheet openers and their routes after Escape. Add `--module-previews` to repeat it with the compatibility module. Contract owns whether Preview is mounted. The web module presents the shared dialog with `showModal()` so the browser keeps the editor inert. Check focus separately in the native Studio window.

To repeat these checks in Playwright WebKit as well as Chrome, run the following commands from the repository root.

```sh
sdk=$(node --input-type=module -e "import { sdk } from './exact3/sdk.mjs'; console.log(sdk)")
node "$sdk/node_modules/playwright-core/cli.js" install webkit
EXACT3_WEBKIT=1 CASE='web input|startup input|preview focus' bun run test:exact3
```

The [startup checks](../exact3/tests/startup.mjs) try keyboard focus and pointer input on both prerendered apps with scripts disabled. In Ember they delay IndexedDB on Today and on direct links to Add Food and Log Workout. Check that the controls stay inactive until the journal opens, the sheet title receives focus on direct loads, and an embedded sheet leaves focus in its host. In Studio they also pause service worker registration and the first document response, then verify that Add Screen works after the document arrives. A failed registration must leave a visible alert and an inactive editor. Safari, VoiceOver and physical touch devices still need separate verification.

### Studio data on Exact3

Studio declares 18 same-origin JSON sources in [app.contract](../exact3/studio/app.contract). The [web module](../exact3/studio/modules/web/index.js) waits for a [service worker](../exact3/studio-worker.js) before loading a project. Use a top-level browser tab on loopback with service workers and local storage enabled. Restart the launcher after changing the worker, source adapter or shared service.

Studio keeps its browser preferences in the SDK’s versioned `web_settings` slots in [app.json](../exact3/studio/app.json). Keep the app ID, version and slot names stable across builds. On the same origin, each slot imports the first valid value from the previous Studio publication (`1458b33ae464`) or the comparison host (`state:<name>`). The original keys stay intact. Run `CASE='^studio settings migration' bun run test:exact3` to check the upgrade and subsequent saves.

Studio keeps the editor visible under translucent setup panels. The editor has its own stacking context so canvas controls stay behind those panels. Route navigation keeps the covered editor inert.

Studio keeps its routes inert while the document has no project key. Menus and controls must not act on the temporary Untitled workspace, even when the service worker has started. The loading status and storage alert sit outside those routes so assistive technology can read them.

The worker forwards only `/_studio/` requests to the requesting tab. The [web adapter](../exact3/studio-data.js) and the Mac launcher use the same [editor session](../exact3/data-session.js) to restore argument order from Contract declarations and manage live subscriptions. Each tab owns its editor, undo stack, live subscriptions and edit sessions. The project list, workspaces, camera, timeline and drafts use the same storage keys as earlier Exact3 builds on that origin. Project discovery, preview, agent and Expo requests still use the local helper. A live event refreshes its Contract resource from the latest snapshot without starting a second stream.

Run `CASE='^studio data publication' bun run test:exact3` for the [published data screen](../exact3/tests/studio-data.contract). It exercises all 18 endpoints, including idle and error responses, with fixture replies for live previews, Expo setup and agent records. It checks that two preview updates use one subscription. It also tests a second tab, undo, redo, camera persistence and reload. The launcher supplies the adapter bundle and worker alongside the publisher output.

**Chat replies.** Rerun `bun run setup` after upgrading the SDK. Setup copies the Markdown reader from the pinned web publisher's Cargo output. The launcher serves it at `/studio-reader.wasm` and the [reply module](../exact3/studio/modules/web/reply.js) loads it on the first assistant reply. When upgrading, check the reader's binary format against `web/src/live_reader.rs` in the SDK.

The [built-in reader](https://github.com/expo/exact/blob/157af20c08833b8efd1b3dde1fe82d6dff16691c/web/DATA.md#preview-a-selected-markdown-document) supports gated data and client-routed pages. A keyed loop can wrap conditional Markdown and a plain button that passes one row field to an action. The [publication fixture](../exact3/tests/studio-data.contract) compares it with the Studio module on the same mixed transcript. The publisher still rejects the [full chat drawer](../exact3/studio/chat.contract) with `web.static-required`. The module shows literal text for links, images and replies over 16 KiB or 512 pieces. It also falls back to literal text if the reader fails.

**When to remove the web reply module.** Track these three capabilities in the pinned SDK.

- [expo/exact#5700](https://github.com/expo/exact/issues/5700) covers nested keyed lists for files and diff lines.
- [expo/exact#5707](https://github.com/expo/exact/issues/5707) covers buttons whose labels, disabled state and `aria-expanded` depend on local state.
- [expo/exact#5708](https://github.com/expo/exact/issues/5708) covers conditional buttons and plain text alongside Markdown so each transcript entry shows only its own controls.

After an SDK upgrade, try replacing `studio-reply reply=e.text` with `text e.text markup="markdown"` in the full drawer. Keep the module until `bun run build` publishes the full drawer with the built-in reader and the following checks pass.

1. Update the [macOS staging adapter](../exact3/mac-replies.ts) to match the new binding. It currently rewrites the exact `studio-reply` line. Preserve the native renderer until the separate macOS issue below is resolved.
2. Run `CASE='studio data publication|studio chat rendering|the chat changes' bun run test:exact3`. Check that only assistant replies render Markdown and that unsupported content stays literal.
3. Verify that messages, steps and change cards stay in order. Expand a diff and check its files and lines. Check **Show code**, **Hide code**, **Undo**, **Redo**, disabled controls and the timeline.

On macOS the [reply adapter](../exact3/mac-replies.ts) reads the same pinned Markdown pieces in the local data service. The native publisher drops inline styles from a read-only Markdown label ([expo/exact#4854](https://github.com/expo/exact/issues/4854)), so Studio sends the pieces to a wrapping [AppKit label](../exact3/reply-text/macos/ReplyText.swift). The label applies weight, scale, italic, monospace and strikethrough and reports its measured height to Contract. Only outgoing assistant rows carry styled content. Unsupported replies and a missing reader fall back to literal text. Stored transcripts stay unchanged.

**Browser controls.** Keep `studio-data` inside the editor's `main`. It [mounts the preview controls](../exact3/studio-preview.js) there and releases them when the module is destroyed. Only macOS uses the `preview-engines` hatch. The web publisher needs a single literal `:active` value across a control's class choices. Keep the neutral press in Contract and use `data-press-tone` with the existing selection state for selected colors. The launcher supplies those colors from the compiled Forma theme.

Studio uses Exact3’s clipboard adapter for **Copy Contract**. Studio declares only `clipboard.write` in [app.json](../exact3/studio/app.json). Tests replace the browser clipboard so the adapter runs without reading or changing your clipboard.

For a Studio context menu, put `data-context-menu="studio-menu"` on the same node as the Contract `contextmenu` action. Contract selects the subject and renders the actions. The [editor module](../exact3/studio-preview.js) waits for the right button to come up before opening the popover. Escape cancels a pending menu before the canvas handles the key. The menu flips left or up when space runs out and uses an 8px inset when neither side fits. Resizing the window or changing the available actions updates its position. The [shared menu controls](../studio/modules/web/menus.js) handle keyboard navigation and return focus to the source button or canvas. Leave text fields to the browser’s own editing menu. A future native host will need its own presentation.

The editor attaches passive wheel listeners to `#chat-drawer` and `#native-drawer`. Keep the transcript inside `#chat-scroll` with one content column that can grow beyond the viewport. The web module sets overflow on the transcript so route restoration cannot reset chat after a discovery reload. When either size changes, the editor keeps following unless the reader has scrolled more than one pixel above the previous bottom. This lets a scroll up or a send take effect even when a reply grows in the same frame. Sending a message scrolls to `#chat-end` and resumes following, including when the message queues. On Mac, [staging](../exact3/mac-replies.ts) turns the transcript into a native scroll view. A [marker inside the bottom inset](../exact3/reply-text/macos/TranscriptEnd.swift) watches the document and viewport sizes. Run `bun run test:exact3:macos` to check following, reading earlier messages and resuming at the bottom in AppKit.

Run `CASE='^studio data publication|^studio interactions|^studio chat rendering|^connection$' bun run test:exact3` to check copying, drawer scrolling, camera isolation, chat updates, theme switching, keyboard controls and shared Ember previews.

**Dynamic styles.** Contract computes layer dimensions in screen pixels, before canvas zoom. Pass the same screen width to the layer and its selection outline. Choose directional icon paths and keep pulse delays literal. The editor’s [web module](../exact3/studio-preview.js) handles percentage translations, progress transitions and the layer and swatch values supplied through declared data attributes. Browsers without typed CSS `attr()` use scoped CSS variables. The published data screen renders the real `ScreenLayer` and exercises both paths. The connection test checks that the canvas accepts input during the loading fade.

**Control states.** The pinned compiler puts `:hover` and `:focus-visible` in `table.looks`, which the macOS host cannot read. Studio keeps `:active` and `:disabled` in Contract. The [web module](../exact3/studio-preview.js) uses `data-look` and compiled Forma colors for hover and focus. Follow the [control conventions](studio-design-system.md#interaction-states) when adding a control. The Studio data publication test checks these styles in the browser.

**Canvas wheel input.** The [local view](../exact3/studio/modules/canvas-input/module.contract) sends stage-relative coordinates, deltas and zoom intent to the same Studio action on both hosts. Contract owns the camera and cancels animated pans. The [web provider](../exact3/studio/modules/canvas-input/web/index.mjs) listens on the stage so forwarded preview events and middle drags use the same path. The [Mac provider](../exact3/studio/modules/canvas-input/macos/CanvasInput.swift) monitors its own window while mounted. Keep the canvas and stage identifiers on their hit targets. A future native project preview should identify its container as `canvas-preview` only while the canvas owns scrolling. Drawers and full-screen previews must retain their own scroll events.

**Native view probe.** On a Mac with Xcode, run `bun run test:exact3:mac-views` after setup. It copies the [probe](../exact3/tests/mac-views/app.contract) to a temporary directory, tests AppKit wheel units, modifiers and scroll ownership, tests alignment and gap labels in a hostless session, inspects the three views, checks the Contract and builds a macOS app. Open the resulting app to check the [AppKit provider](../exact3/tests/mac-views/modules/studio-probe/macos/StudioProbe.swift). At the starting zoom, use **Move guide** to move the vertical line between 104 and 200 points. **Offset** moves the frame one unit off both targets and hides the lines. Press it again, then use **Gaps** to check both 80-unit dimensions. Move the guide again to measure from the opposite edges. Select **Align** to return to alignment mode. **Align** and **Gaps** use Studio’s segmented control styles. Hold down each button, release inside and outside it, and check the selected segment. Click the input through the line. Toggle the preview off and check that both segments are disabled, then turn it back on. The input should start empty on remount. Scroll over the preview and check the pan values. Pinch or hold Control or Command while scrolling to zoom around the pointer. Scroll outside the preview and check that the camera stays still. The guide test uses local HTML with scripts disabled.

For a live check, start `bun run dev` on the default ports and open Ember in Studio so its bridge is running. Click **Toggle live Ember** in the probe. Check that Loading changes to Loaded and that you can interact with Ember. Toggle it off and on to start a new session. The automated [WebKit test](../exact3/tests/live-preview.ts) uses two private loopback projects and the real inspection bridge. It checks fixture readiness, a button click, page zoom, inspector registration and fresh storage on a same-origin remount. It also checks that rejected redirects and downloads leave the current page mounted and that HTTP errors never signal readiness.

**Live native workspace.** After `bun run setup`, run `bun run dev:exact3:macos` with Bun 1.4.5 on a Mac with Xcode. Keep the terminal running. Each launch starts a private helper and data service, builds the editor with a fresh session token and opens it. Quit Studio to stop both services, agent processes, owned simulators and Expo sessions. Shutdown cancels queued captures and waits for any cloud simulator already starting so it can stop it. Leave the launcher running until cleanup completes. It waits for chat providers to exit and force-stops any that ignore termination for two seconds. Launch through the script each time, since a saved binary has an expired address and token.

Native projects, drafts and history live in `~/Library/Application Support/Exact Design/Exact3`, separate from browser storage. The launcher locks the workspace for one session at a time. No project server is needed for blank screens. For live previews, start the project separately. The Mac launcher reserves a private bridge for `http://127.0.0.1:5274` by default, so it can preview Ember while `bun run dev` serves the web editor. Discovery and canvas frames reuse the ports compiled into the signed app. Add another loopback origin at launch with `bun run dev:exact3:macos --preview-project=http://127.0.0.1:5174`. The Mac helper does not inherit web source registrations. Run `bun run mac --project=../one` for a local build with its own source maps. The first app uses port 5574 by default. Connect to the address printed at startup. Force-quitting the launcher can interrupt a write. Quitting also cancels queued messages, provider startup and background model discovery, waits for accepted Undo and Redo writes and records their final state in Timeline. If Expo cannot confirm a simulator’s status, Studio keeps its ID for cleanup and asks you to retry. Live native captures still need end-to-end validation.

Run `bun run test:exact3:macos` to exercise the full editor in the background. The test creates a temporary workspace, opens and closes Preview, adds a screen, changes the zoom and quits. After relaunch it checks the saved screen and zoom, then verifies that the layout popover renders both choices. Zooming out hides the size badge first, then the next frame’s title. Zooming back in restores both. After recovering the project, the test opens Chat in a disposable workspace and waits for a short scripted reply to appear. It then extends the reply by 100 items and checks that the final line is visible at the bottom of the native scroll view. The launcher and test keep separate compiler outputs in `.exact/mac-dev-<revision>` and `.exact/mac-test-<revision>`. Keep both private.

**Native Studio data.** Run `bun run test:exact3:mac-data` on a Mac with Xcode after setup. It checks session access, edits, undo, redo, live updates and reopening a saved workspace. Then it builds and launches a signed [probe](../exact3/tests/mac-data.contract) with Studio’s 18 source declarations in a temporary directory. The app adds a screen and waits for both a preview update and a [probe-only check](../exact3/tests/reply-check/macos/ReplyCheck.swift) of the mounted reply’s text and font attributes before saving the camera. The check selects the read-only reply and verifies that its styles survive selection and focus loss. The test verifies the saved file and closes the probe. Add `--interactive` to keep the window open and try Add screen, Undo and Redo. Check that **Updated** appears bold, *style* appears italic, old is struck through, `Today` appears as code, and the user’s asterisks and the assistant’s link syntax remain visible. Quit the app to stop the launcher.

The [Mac launcher](../exact3/mac-data.ts) binds a private loopback port and writes its address and a per-run token into the staged Contract and Swift module. Keep these development builds local. Launch through the script each time. The [native view](../exact3/studio-data/macos/StudioData.swift) opens the session and signals resource changes. Contract sends the JSON requests directly. Closing the control stream releases subscriptions. The probe uses its own workspace files and leaves browser storage and project sources alone. The probe uses a scripted transcript. It does not contact a chat provider or start a capture.

**Full macOS check and build.** After setup, run `bun run check:exact3:macos` for Studio itself. Add `--json` for source locations. The [Mac adapter](../exact3/mac-previews.ts) stages [Studio](../exact3/studio/app.contract) in a temporary directory with native views for the web iframes and data service. Diagnostics refer to that copy.

Run `bun run build:exact3:macos` on a Mac with Xcode to build a signed development app. The command prints the temporary path to `ExactDesign.app`. This step also bakes the vector catalog, which the check skips. Both commands use an inert data endpoint. The app can show the editor shell, but it cannot open or save a workspace. Use the live native workspace command above for editing.

**Spacing labels on Mac.** The pinned host reports `paint.border-current-colour` when it cannot resolve a computed border color and the box also has a computed foreground. Keep the fixed `ink.primary` fallback on the spacing button and its mirror. Their child text uses `spacingInk` so padding, margin and gap values keep their own colors. The web test “label every gap and show that they share one value” exercises editing, mirroring and cancellation.

**Motion on Mac.** The pinned host accepts only opacity keyframes. The [Mac adapter](../exact3/mac-keyframes.ts) keeps the opacity stops in frame and chat pulses and chat entrances. Spinners and the sliding progress bar pulse in place. The original bindings control timing, stagger and reduced motion. Web animations and the veil fades stay unchanged. To check the progress pulse, open the native view probe and look beside **Toggle live Ember** with the preview off. Relaunch with Reduce Motion enabled and check that the bar stays still.

**Pressed controls on Mac.** The pinned host rejects the `PressFeedback` table. The [Mac adapter](../exact3/mac-controls.ts) blanks only the known single-fill `:active` blocks in the staged app and shared control styles. Additional declarations need explicit handling. Web keeps the authored fills. AppKit tracks native button presses, but custom controls may have no visible highlight. Verify toolbar icons, tree rows, menus and segments in both themes before cutover. Retest without the adapter when upgrading the host.

**Canvas zoom on Mac.** The [Mac adapter](../exact3/mac-previews.ts) passes the unscaled device width and height to the preview. WebKit paints in whole points. At fractional canvas sizes, the preview rounds the WebKit view up to the next whole point and clips the excess at the right and bottom edges. A local host document scales a sandboxed frame with a CSS transform, keeping its device dimensions stable as the camera moves. This avoids a permanent 3× backing view and temporary responsive breakpoints during zoom. A device resize updates the frame in place. Onboarding and full-screen Preview pass zero dimensions to load the project directly and follow the window. `bun run test:exact3:mac-views` checks WebKit bounds, the transformed frame, CSS viewport and scroll positions through 300% zoom and back.

**Live Mac previews.** The [WebKit view](../exact3/project-preview/macos/LivePreview.swift) accepts only HTTP on 127.0.0.1 at a bridge port selected at build time. The check and probe use the default Ember bridge on 43962. Navigation stays on the starting bridge. The canvas host opens one project frame. Project-created frames, popups and downloads are denied. This policy covers document navigation, not all network requests made by project code. Use trusted local projects. Each mounted URL has a private, ephemeral data store. The bridge still injects its inspection client. The native view waits for the fixture hold marker to disappear before signaling readiness. Dynamic discovery, shared sessions across frames, canvas message forwarding and end-to-end editing still need native integration.

Before cutover, verify AppKit keyboard focus and hover feedback on the full editor. Mac tree actions stay visible so users can find them without hovering. The web module supplies vertical resizing for the inspector textarea and whole-command selection for sign-in instructions. Verify equivalent native editing and selection before cutover.

**Canvas layers on Mac.** The [Mac adapter](../exact3/mac-controls.ts) binds ScreenLayer text color, font size and corner radius directly to the layer model. Web Studio reads the corresponding data attributes in its preview module. Check the blank Home artboard in both appearances. Heading and card text should keep their colors and sizes, and the card and button should have rounded corners.

When testing macOS Studio, check native equivalents for the web module’s floating bar and label centering, swatch colors, and progress offsets and transitions. The macOS host does not run the web module.

**Drawing surfaces.** The Contract column labeled `Design canvas` receives pointer input. Keep its `studio-marks` child transparent to pointer events. Studio uses [the canvas module](../exact3/studio-marks.js) to draw frame labels, selections and snap guides with [Studio’s renderer](../studio/render.ts). The publisher supplies strings for module properties, so convert booleans and numbers before drawing. The module also redraws when its box, pixel density or fonts change. For Exact3 macOS, [staging](../exact3/mac-marks.ts) replaces that child with [Contract guides](../exact3/mac-guides.contract) during snapped frame drags. They use the first matching target on each axis from the same scene that drives the drag. The native probe shares this component and Studio’s theme.

Switching projects can update the surface in place. When the editor unmounts, the publisher calls the module’s `destroy` hook.

Run `CASE='^tabs$|^studio interactions$|^studio data publication$' bun run test:exact3` to check project-switch cleanup, panning in the editor and high-density rendering, resizing and cleanup in the published fixture.

### Published Studio previews

Run `bun run dev` to serve both apps through the official Exact3 web publisher. Studio uses release output. Ember uses the publisher’s development output because release pages omit the source sites needed for inspection. Open the connection link printed by the launcher.

The [development bridge](../exact3/published-preview.js) keeps Studio’s frame parameters separate from Ember’s route inputs. It combines compiler sites with the renderer’s keyed ancestor path to distinguish repeated rows and shared components. Live frames share unsaved form values through BroadcastChannel. The SDK discards queued module events when the view’s props change. Deliver each field after the previous dispatch microtask and suppress echoes until the entire update has landed. Each frame navigates independently. On source changes, the bridge reloads the current route with the original Studio frame parameters. Durable edits still go through IndexedDB. The launcher retains earlier publications for comparison. If compilation or publication fails, the last good site stays live. Read the diagnostic in the launcher terminal and fix the source to retry. Ember’s development endpoint `/__dev/status` reports `building`, `failed` or `ready`.

The Activity chart and shared card styles live in [cards.contract](../exact3/ember/cards.contract). Select an hourly bar to see its declaration and the caller in [app.contract](../exact3/ember/app.contract). Apply a chart gap change to edit only the declaration.

Before writing source, Inspector Apply, chat edits, Undo and Redo run both `exact check web app.contract --json` and `contract build app.contract --target web` on the same private copy of the complete batch, including additions, removals and Forma edits. The [web checker verifies TypeScript signatures](https://github.com/expo/exact3/issues/1729). The compiler also rejects an extra export left in `app.ts` after its last resource is removed. Studio parses every top-level Contract for metadata, including files outside the import graph, and rechecks the input digests before writing. Both source writes and `bun run verify` reject `web.ts-check-skipped`. Rerun `bun run setup` and restart Studio if the signature tools are missing.

**Type-only imports.** Studio checks local types before saving edits. For example, `import type { Query } from "./types"` reads `types.ts` without adding it to the browser bundle. Use a relative path to a `.ts` file. The [web publisher](https://github.com/expo/exact/pull/4676) does not resolve `./types.mjs` to `types.mts`.

Selection restoration waits for every changed file’s expected digest before starting the frame timeout. Run `CASE='^connection' bun run test:exact3` to exercise live reload, recovery and imported source selection. The scripted chat check renames a component in both files in one turn.

Run `CASE='^connection published' bun run test:exact3` to check Auto height at each list setting, the Before frame after navigation and multi-field edits across three viewports. Run `bun run test:exact3` to exercise the pair, including draft previews, shared charts and Ember scenarios. Test runs serve a private copy of Ember so Apply never edits the demo checkout.

Run `CASE='^connection apply$' bun run test:exact3` to exercise draft undo, Apply, live rebuild, selection restoration and Timeline persistence. The test runs last because it changes the private app. While the Exact3 publisher serves the old source digest, Studio allows up to two minutes for the new build. Once the expected digest arrives, the preview has 15 seconds to restore the selected element. A different source digest cancels restoration.

Run `CASE='^connection$|^studio interactions$|^studio chat rendering$|^studio data publication$' bun run test:exact3` to check onboarding, full-screen Preview, Plan view, canvas navigation, drawer scrolling, shared data and source selection.

Exact3 scopes element IDs inside repeated editors. Use the stable `data-testid` markers for the canvas stage, drawers and transcript. Keep the stage and frame selectors in [canvas navigation](../studio/modules/web/canvas-navigation.js) so preview events, Plan view, menu focus and paint rules target the same elements.

`bun run publish:exact3:studio` writes the SDK output, data adapter, service worker and reader to a fresh directory under `.exact/exact3-published`. Set `STUDIO_SITE` to choose a new output path. The build uses the pinned syntax adapter for source argument order and pressed colors. Serve at the origin root on loopback with the matching helper at `DESIGN_PORT + 2`. Use the launcher for local editing. This output depends on local services.

Studio uses [Exact3’s sandboxed iframes](https://github.com/expo/exact3/issues/1114) in onboarding, the canvas and full-screen Preview. `bun run dev` and `bun run test:exact3` discover projects by default. The previous `--discover-previews` flag still works. Connect a trusted local app from Projects or a setup link. New projects need a loopback HTTP origin, a readable Exact `/routes.json` and a free bridge port.

- Ember is included. To predeclare other projects, repeat `--preview-project=http://127.0.0.1:5174` with each app’s exact origin. Use separate ports and match the hostname exactly, including `localhost` versus `127.0.0.1`.
- To restrict development to a fixed list, run `bun run dev:exact3 --builtin-previews --preview-project=http://127.0.0.1:5174`. Builds, publications and web checks always use a fixed list by default. Discovery requires a running launcher.
- For remote and LAN apps, discovery shows a restart command in setup, the canvas and full-screen Preview. Run `bun run dev:exact3 --module-previews` on the same Studio port to reopen the workspace with the [compatibility module](../exact3/module-previews/frame.js). Use only trusted projects. The flag works for tests and publication too.

For a screen without a project route, enter a local app’s full address in **Preview URL**. Discovery registers its origin and preserves the screen path and query. If registration fails, check the app and its `/routes.json`, then reload. You can also predeclare a trusted origin with `--preview-project`. Resolve bridge port conflicts by changing the app port, or use `--module-previews` for direct URLs.

The development server keeps the approved bridges in memory until restart. Each tab reloads once when it first needs a bridge missing from its document policy. Studio resumes the prepared project and onboarding choices in that tab. Finish transient edits before switching projects. Reopening a saved local project after restart checks its connection again. Standalone builds still require an explicit list.

If the app is offline when onboarding opens, start it and click **Refresh screens**. Studio retries preview registration for that workspace. A setup link without a name keeps the default “Set up project” title.

After a restart, open the same Studio origin to resume the last workspace or use its saved `?project=` link. For a dynamic route like `/note/:id`, enter a concrete path such as `/note/7` in **Add screen**. If a trusted app has no route manifest, declare it at launch with `--preview-project=http://127.0.0.1:5174`, choose **Connect only**, then add its paths manually. Discovery alone requires a readable manifest.

Run `EXACT3_WEBKIT=1 CASE='^(runtime discovery|runtime recovery|reconnect|manual route|tabs|connection)$' bun run test:exact3` after installing Playwright WebKit. Chrome checks the Projects dialog and connected Ember. Both browsers check offline recovery, reopening saved workspaces, manual routes and switching from an older tab.

The [launcher](../exact3/builtin-previews.ts) declares Ember’s bridge and any additional project bridges in `web_previews.origins`. [Exact3](https://github.com/expo/exact3/blob/c12a4f45026f8617616326e7d8fbdb5ff4d00211/web/AUTHORING.md#preview-another-app) writes the CSP `frame-src` and SDK `data-preview-origins` lists directly. Only development discovery extends these lists in newly served documents after registering another project. Fixed publications use the publisher’s HTML unchanged. Use the same `DESIGN_PORT` and flags for publication and the running helper.

Both modes allow scripts, forms and same-origin storage on a separate origin. [Canvas navigation](../studio/modules/web/canvas-navigation.js) and [preview controls](../studio/modules/web/index.js) use the iframe inside the SDK's open shadow root. [State previews](../tools/preview-states.ts) check the parent window and editor origin before replying over the SDK's `exact-preview-connect` port. The compatibility module checks the active frame window and origin on each readiness message.

Run `bun run verify` and `bun run build` to verify publication. Pass the same project flags to both commands. Run `CASE='^(connection|tabs)$' bun run test:exact3 --builtin-previews` to check connected previews, switching in both directions and isolation across two tabs. The test launcher declares its own discovery fixture as the second project.

Mac Studio uses the [WebKit preview view](../exact3/project-preview/macos/LivePreview.swift). Track native behavior, the publisher’s early input warning and editing with published Ember in [the migration checklist](https://github.com/diegoag64/exact-design/issues/59).

### Ember data and publication

Standalone Ember and Studio previews use the [Ember storage view](../exact3/ember/modules/web/storage.js). Keep the same browser profile, scheme, host and port across publications. The standalone site and Studio previews normally use different origins, so they keep separate journals. The original SDK demo is unchanged.

**Upgrading an existing journal.** Close older Ember tabs before upgrading. The first launch on an origin with no IndexedDB journal checks the preview's `app:/data/ember.json` and the publisher's `exact:persist:v1:<digest>:journal` slots in local storage. If every copy is readable and they contain one distinct v1 journal, it imports automatically. On **Choose a journal**, compare the start date, profile, food and workout totals. If those match, Ember shows differences such as the water logged on a specific day. The build ID identifies the source and carries no date information. Select the copy to continue using. Ember keeps the old copies intact. Older builds still write to those copies and subsequent edits there do not sync into IndexedDB.

If a saved copy is damaged, Ember asks you to choose a readable copy even when only one remains. If none can be read, Ember leaves the journal unopened. Restore a valid copy or restore browser storage access, then select **Try again**. The same button reopens a journal after a failed refresh without reloading the page. Ember reads the stored rows again before enabling edits.

**Saving changes.** Contract queues each edit. [The data module](../exact3/ember/app.ts) calculates the result from the latest committed snapshot. IndexedDB stores food entries by ID and keeps their order, profile, water, workouts, movement and weight history in the journal header. A single transaction checks the revision and commits the header and changed rows. A conflict reruns the queued edit against the newer snapshot. Tabs signal commits over BroadcastChannel and reread on focus or page restore. A sheet closes on save only after the transaction completes.

An optional `entrySequence` in the journal header advances on each food addition and demo reset. Imported rows keep their original IDs. New entries and reset rows use distinct suffixes so a delayed removal can never target a replacement. A failed save displays its error on the originating screen.

The database is local to this browser. Clearing site data removes the journal. A different origin, device or profile cannot import it automatically. Wait for the updated totals or sheet dismissal before closing the page. Storage failures leave the last committed revision intact. Check browser storage access and available space before retrying.

Run `CASE='shared journal|storage migration|ember data publication' bun run test:exact3` to check two different published plans on the same origin, v1 imports, simultaneous writes, stale tabs, a 5,000-entry diary, transaction rollback, damaged copies and retry after storage failures. Set `EXACT3_WEBKIT=1` to repeat the migration and shared journal checks in Playwright WebKit.

### Keyboard focus in embedded Ember

In a sandboxed Playwright WebKit frame, the browser can reject the SDK’s history traversal after a sheet closes. While the sheet is open, Ember temporarily wraps the frame’s `navigation.traverseTo` to observe the SDK’s commit promise. Only a `SecurityError` on the return to that sheet’s parent can trigger recovery. If the dismissed sheet is still the current history entry, Ember replaces its address and state with the parent’s and restores focus if it fell to the body. This can leave adjacent entries with the same address in WebKit. Standalone Ember uses the SDK’s normal path.

The Chromium preview test delays a successful traversal by three animation frames, then checks that Forward reopens Add Food and Back restores the original button. A timeout cannot distinguish a pending traversal from a failed one.

### Standalone Ember on Exact3

After `bun run setup`, run `bun run publish:exact3:ember`. The launcher prints the fresh output directory under `.exact/exact3-published`. Serve that directory at the site root. The official Exact3 publisher produces the HTML for every route, live bindings and [Ember's web module](../exact3/ember/modules/web/index.js). It has no Studio editing bridge.

To test specific output, use a fresh directory for each publication.


```sh
export EMBER_SITE=".exact/ember-$(date +%s)"
bun run publish:exact3:ember
CASE='^published' bun run test:exact3
unset EMBER_SITE
```

Without `EMBER_SITE`, the full suite publishes to a temporary directory.

- Contract drives the ring values. [The web module](../exact3/ember/modules/web/ring.js) draws SVG arcs and [the stylesheet](../exact3/ember/modules/web/ember.css) supplies the web tabs, sheets, glass button and animation delays. Keep its module color variables in sync with [Forma](../exact3/ember/app.forma). A native host still needs an equivalent view.
- The [web module](../exact3/ember/modules/web/index.js) uses the published Forma paths as masks to match fractional icon sizes. Forced colors and browsers that block data images keep the inline SVG. The parent tab stays mounted and inert behind an open sheet so direct links show the same background as in-app navigation.
- Keep the checked radio button as each group's only Tab stop in Contract. If the selected date leaves the seven-day window at midnight, Tab reaches the first visible day without changing the diary date. The web module moves focus with arrow keys and presses the destination button. Run `CASE='radio navigation' bun run test:exact3` to check the rollover and all five groups in both the development and standalone builds.
- Reflow the Activity cards in place to preserve keyboard focus and avoid restarting animations. The publisher [preserves percentage heights in reused components](https://github.com/expo/exact3/issues/1198). A private test build renders two copies of `Hourly` to check all 48 bar identities.
- The SDK [resolves declared Forma icons through functions](https://github.com/expo/exact3/issues/1199). When adding a food kind, include its SVG name in `foodIcon`. The publisher needs a finite set of icon names and rejects a name built from an arbitrary string. Run `CASE='connection .*chart|ember interactions|published interactions|published Ember graphics' bun run test:exact3` after an upgrade to check selection, focus, live icons and bar sizes.
- Exact3 reports `early-control-interference` for repeated controls. It cannot replay presses before startup. Ember keeps the route and tab strip inert until the journal opens. The [Notes fixtures](https://github.com/expo/exact/blob/157af20c08833b8efd1b3dde1fe82d6dff16691c/web/DATA.md#offline-data-on-the-web) in `apps/notes/fixtures/local` and `apps/notes/release` both fail the web check with `web.input-invalid` for origin collections. Ember also needs aggregate reads. The app-owned IndexedDB view avoids the 65,536-character limit on persisted Contract state. Calculations still use a full in-memory JSON snapshot.

## Develop on Windows with WSL2

Use Ubuntu under WSL2. Install the Linux versions of Bun, Node.js, Git, rustup and the compiler toolchain in Ubuntu. Keep the checkout in the Linux filesystem and run the same setup and development commands there. Native Mac checks require macOS and Xcode.

## Commands

| Change | Checks |
| --- | --- |
| Shared model, service, storage or source adapter | `bun run test` |
| Studio or Ember behavior, previews and editing | `bun run test:ui` |
| UI, layout or publication | `bun run verify` and `bun run build` |
| Native Studio | `bun run check:exact3:macos` and `bun run test:exact3:macos` |
| Documentation | Check local links and commands, then run `git diff --check` |

The browser suite uses a disposable Ember copy and private ports. Keep live sessions running. Exercise Apply only on scratch sources. Report the checks run, failures and untested behavior. Attribute failures to earlier issues only with evidence.

The suffixed Exact3 scripts remain available for focused checks. `bun run test:ui` and `bun run test:exact3` run the same suite. Use `CASE='studio interactions' bun run test:ui` to select a scenario. The runner reads [Studio scenarios](../exact3/tests/studio.test.contract) and [Ember scenarios](../exact3/tests/ember.test.contract). Unit tests use the installed Exact3 compiler for source edits and export checks.

## Source layout

| Location | Responsibility |
| --- | --- |
| `exact3/studio/app.contract`, `exact3/studio-data.js` | Studio UI, actions and browser adapter |
| `studio/studio-service.ts` | Shared workspace operations and per-tab editor sessions |
| `studio/model.ts`, `studio/workspace.ts` | Document edits, Contract export, screens, and viewports |
| `studio/projects.ts` | Project list, per-project storage, and connection resolution |
| `studio/persistence.ts`, `studio/draft-storage.ts` | Workspace saves and per-project drafts |
| `tools/project-identity.ts` | App identity from the launcher’s registered folder |
| `studio/render.ts` | Canvas labels and selection handles |
| `exact3/studio/ui.contract`, `exact3/studio/app.forma` | Shared controls and theme tokens |
| `studio/modules/web/` | Browser input, focus, and preview runtime lifecycle |
| `exact3/mac-workspace.ts` | Native Studio launcher |
| `tools/discovery-server.ts`, `studio/discovery.ts` | Local route discovery |
| `tools/design-session.ts`, `tools/design-drafts.ts` | Inspection sessions, draft patches, and Apply |
| `tools/layout-source.ts`, `tools/source-properties.ts` | Source addresses and compiler-validated writes |
| `tools/inspector-fields.ts`, `tools/property-catalog.ts` | Property controls and writable defaults |
| `tools/design-preview-client.js`, `tools/preview-channel.ts` | Temporary preview edits and selection feedback |
| `tools/spacing-client.js`, `tools/spacing-geometry.js` | Spacing overlay geometry and Alt-hover distances |
| `tools/plan-client.js`, `tools/plan-geometry.js` | Plan view drawing and region measurements inside canvas previews |
| `studio/modules/web/plan-regions.js` | Region input, Alt+A, Escape and Copy relayed from the studio |
| `studio/modules/web/number-fields.js` | Number-field arrow keys, scrubbing and math |
| `tools/element-bridge.ts`, `tools/element-bridge-client.js` | Preview inspection and element navigation |
| `tools/event-stream.ts` | Shared connections |
| `exact3/studio/chat.contract`, `tools/agent-chat.ts` | Chat drawer, and the conversation, undo, timeline revert and stream behind it |
| `tools/agent-provider.ts`, `tools/agent-codex.ts`, `tools/agent-claude.ts` | The person's Codex and Claude programs |
| `tools/agent-tools.ts`, `tools/change-set.ts` | What the model can do, and compiled multi-file writes with undo |
| `tools/preview-states.ts` | Fixture-backed preview states and their browser adapter |
| `tools/app-states.ts` | Read an app's `preview-states.json` and shared test fixtures |
| `studio/test-data.ts` | Onboarding's Test data model: shared data and each state's changes |
| `studio/design-history.ts`, `studio/draft-review.ts` | Persistent timeline and draft review model |
| `exact3/ember/` | Interactive web demo and artwork |

## Native iOS previews

On Apple silicon with Xcode and an installed iOS Simulator runtime, run `bun run setup`. From the pinned SDK directory, install the Rust target with `rustup target add aarch64-apple-ios-sim`. Return to the repository root and run `bun run setup:ios` to build the pinned Apple linker. Repeat after changing pins.

Register a trusted app folder explicitly for iOS capture. Use the same path for the web project and native app.

```sh
EXACT_DESIGN_NATIVE_APPS="$PWD/../my-app" bun run dev --project=../my-app
```

The app needs an explicit `app.id`. Studio uses the SDK’s app-specific URL scheme by default. If the app declares a custom handler such as `{"protocol":"myapp","url":"/open?u=%s"}`, its landing route must handle `myapp://` as a reset and `myapp://detail` as navigation to `/detail`. The SDK's development host refuses protocol handlers, so Studio links a standalone simulator binary with the manifest ID. The helper checks rendered pixels for readiness. A stable image alone cannot prove route correctness. Compare the drawer to the simulator after a route change. The Mac helper requires a verified project folder.

Web Studio caches captures and linker products separately for each helper port and project folder. Mac Studio uses a separate cache that survives changes to its temporary helper port. The first capture after upgrading rebuilds the app. Expo account settings stay with the project.

Each launcher reserves its simulator until shutdown. When two launchers need the same device model, Studio reuses another available simulator or creates one. The per-device locks in `~/Library/Application Support/Exact Design/Simulator Locks` release when the process exits. The empty lock files stay in place. Refresh checks the simulator’s current appearance before capture.

Ember's storage and ring modules are web-only. A single `ember-storage` or `ember-ring` view requires an implementation under `modules/apple/*.swift`. The pinned development host rejects custom data sources. The standalone linker can run Ember’s TypeScript food search but rejects the full app’s backdrop filters. Device builds and Expo sessions require separate validation.

### Attribution

The native capture loop draws on ideas and techniques from [Expo Explore](https://github.com/expo/explore), by Expo and its contributors. We consulted revision [`1de4213`](https://github.com/expo/explore/tree/1de4213db59dba306a2f9c930d514e83594b4455), particularly:

- [Local Simulator helpers](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/local-simulator.ts): approve the app's link scheme once and switch appearance through `simctl`.
- [Root-link resets](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/route-reset.ts): keep the app running and return to its root before opening each route.
- [Route capture](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/route-capture.ts) and [readiness](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/readiness.ts): observe the accessibility tree to decide when a screen is ready to capture.

Exact Design implements these techniques with the Exact SDK and local Simulator tools. Explore is a design reference, not a runtime dependency. The Exact-specific readiness checks, pixel fallback, frame cache, and memory guards are implemented in this repository.

### Exact3 chat editing and undo

Run `bun run test:exact3:chat fixture` for a local Chromium check. It starts Studio and a disposable Ember copy on ports 5473–5475 (override with `DESIGN_PORT`). Only the model is scripted. The fixture asks Studio to rename the Water heading on Today and the Hourly component across files in one turn, then uses Undo and Redo in Chat. It checks multiline Markdown, literal fallback, keyboard focus on the diff, Page Down scrolling the diff without moving the conversation, and Before/After switching. A second turn changes Energy. Comparing the first answer must keep the Energy edit visible without writing either file. The check then undoes the second answer, clears chat, reloads Studio and reverts the first answer from Timeline. It checks both source and published preview throughout.

For a real turn, explicitly choose **one** of the following commands. Use a clean demo checkout. The selected program uses your signed-in account and plan. Its provider receives the prompt, route and theme context, and any source excerpts requested through Studio’s tools. The temporary folder protects your working files from edits. It does not redact the demo source.

```sh
bun run test:exact3:chat codex
bun run test:exact3:chat claude
```

The launcher offers only the requested provider, selects its first available model and limits the chat to the temporary Ember folder. It prints the model ID and each completed check. A missing sign-in or a reply without the requested edit cannot pass the check.
