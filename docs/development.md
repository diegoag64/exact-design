# Development reference

Both setup commands fetch pinned commits from [expo/exact](https://github.com/expo/exact). Neither requires a sibling checkout. Run `bun run setup` for Exact 2 and `bun run setup:exact3` for the migration. The two versions use separate SDK directories, build outputs and browser origins.

The root [package.json](../package.json) defines the development commands. [tools/setup.mjs](../tools/setup.mjs) pins Exact 2 from the `exact2-release` history in `.exact-sdk` and builds the Contract compiler that validates source writes. Existing installations at merge `2c054acfd` are also accepted because their Git tree matches upstream `6ccf4752c`. Setup leaves other revisions untouched and stops if the pin differs. Runtime adapters depend on that pin. The current SDK uses Rust 1.100.1 and Forma theme files (`app.forma`, starting with `forma <name>`). Apps connected for source editing must expose the `forma/1` protocol. Older Tamber apps need an SDK update and theme migration before reconnecting.

Before migrating an existing app, stop its Tamber server. If the app has `.exact/tamber.journal`, resolve the unfinished write and its temporary files before renaming theme files, then remove the journal. Remove the stale `.exact/tamber.lock` after stopping the server. Forma refuses to start while either file exists; these ignored files can remain in the studio and Ember folders after updating the checkout.

## Exact3 web migration

Run the two web apps side by side with the existing studio. Use Bun 1.4.5, Node.js, rustup and Git. The test runner uses Chrome on macOS and Playwright Chromium elsewhere. Set `CHROME_CHANNEL` to select an installed channel.

```sh
bun run setup:exact3
bun run dev:exact3
```

Open [Studio with Ember](http://127.0.0.1:5273/?connect=http://127.0.0.1:5274&name=Ember&viewports=Core&show=Today,Welcome,Onboarding%20Goal) or [Ember alone](http://127.0.0.1:5274/). The helper listens on 5275. Set `DESIGN_PORT` to change the first of the three consecutive loopback ports. Workspace data is stored in the browser under this origin. Existing workspaces on 5173 stay separate.

[Setup](../exact3/setup.ts) fetches the [pinned revision](../exact3/sdk.mjs) from the new `main` history into `.exact/exact3-sdk-<revision>`. To use a specific checkout, set `EXACT3` to its path. An explicit checkout must match the pin.

Rerun `bun run setup:exact3` and restart the launcher after a pin change or an edit to [the metadata reader](../exact3/metadata.rs). Setup builds the compiler, metadata reader and native TypeScript driver into `.exact/exact3-target-<revision>`. The first build for each pin takes longer because it generates fresh SDK tables and leaves earlier builds intact. The launcher checks the installed revision before running. Set `EXACT_TS_TOOLS_DIR` only if you have a matching driver, esbuild 0.28.2 and TypeScript 7.0.2.

- Edit the Slate contracts and Forma themes under [exact3/studio](../exact3/studio/app.contract) and [exact3/ember](../exact3/ember/app.contract). **Apply writes to this Ember copy.** The launcher watches Contract, Forma, the manifest, TypeScript, web modules and artwork, including Ember’s linked assets. Reload Studio to see its changes. Restart the launcher after editing host code.
- The browser host shares the existing [Studio workspace service](../studio/studio-service.ts), [browser controls](../studio/modules/web/index.js) and icon assets. Ember owns its [Exact3 data sources](../exact3/ember/app.ts). It uses Exact3 compiler maps to associate rendered instances with source. Drafts are checked against file digests and the compiler checks the complete batch before Apply.
- `bun run build:exact3` publishes release sites for Studio and Ember under a new directory in `.exact/exact3-web`. It prints both paths. Use the launcher for live inspection and the helper.
- `bun run check:exact3` runs the SDK's `exact check web` in both apps and exits nonzero if either fails. Identical diagnostics are grouped by message with distinct source locations.
- `bun run test:exact3` checks Apply and theme proposals on a scratch app, then runs the existing Studio and Ember scenario files in isolated browser contexts on ports 5373–5375 and temporary fixture ports. Use `CASE='ember|onboarding'` to filter by app or title. Native, Expo and chat scenarios use local fixtures. Run `CASE='^ember|^connection' bun run test:exact3` for the Ember and connection checks. These include [a small data-only screen](../exact3/tests/ember-data.contract) built by the official web publisher and two-tab tests on standalone and Studio-connected Ember.
- With both versions already running, `bun run compare:exact3` takes eight Studio and twenty Ember screenshot pairs in fresh browser contexts. Use `CASE='^studio'` for the editor in both themes, a narrow window, a selected layer, live Today previews in both themes, onboarding and full-screen Preview. The connected captures include the different server addresses. Review the PNG pairs under `.exact/exact3-visuals`. The reported percentage counts pixels where any RGB channel differs by more than eight levels. Use `CASE=diary` to compare one screen or `CASE='-desktop$'` for the Add Food and Log Workout sheets opened directly. Use `CASE='-keyboard$'` for the four phone and desktop pairs after Tab focuses Close. Keep both sets. On direct links the original app leaves focus on the page while Exact3 focuses the sheet heading, which draws a visible ring.

For web controls, check the clickable area as well as the visible icon. The Studio tree chevrons use 24px-wide buttons. Plan options shares the bottom toolbar’s 32px button width. On narrow phones the tools shrink together to a minimum of 24px. Keep the neighboring labels and toolbar buttons clear of those hit areas. The interaction and connection tests check which control receives input near each edge.

The Exact3 migration is experimental. The [launcher](../exact3/run.ts) uses the SDK web publisher for both apps. Its metadata reader extracts route names and ordered service parameters from Contract. The original Studio and demo commands still use the original SDK. Native Studio, iOS and Expo builds remain separate.

The [Studio scenario runner](../exact3/tests/studio-probes.mjs) publishes a temporary copy with read-only data attributes for the values asserted in the test file. The SDK evaluates those expressions. Development and release builds omit these attributes.

The preview associates each rendered element with its compiler site. Keyed ancestor paths distinguish repeated instances. The SDK now preserves [inline calls](https://github.com/expo/exact3/issues/1235) and [shared component owners](https://github.com/expo/exact3/issues/1236). The source tooltip shows the declaring component and nearest call. Inline calls come from the compiler chain. Shared bodies use the mounted component-use index and the compiler's `component_uses` table. These hints never supply an edit address. Run `CASE='connection hourly chart|connection shared charts' bun run test:exact3` to check the source maps, selection and draft preview.

Run `CASE='interactions|studio data publication' bun run test:exact3` to check sheet isolation, browser history, the reset dialog, menu positioning and recovery after a forced reload.

Studio enables the SDK’s `web_shortcuts` policy in [app.json](../exact3/studio/app.json). Keep shortcuts on the Contract buttons. The [editor module](../exact3/studio-preview.js) uses the same declarations for unhandled non-Latin letters by physical key position and for Undo, Redo and Save when the toolbar hides them. The SDK’s `when_hidden` compares literal IDs, while routed buttons receive instance-specific suffixes.

Run `EXACT3_WEBKIT=1 CASE='^studio shortcuts$|^studio chat rendering$' bun run test:exact3` to check tools, workspace undo and redo, and saving across reload in Chromium and WebKit. The test simulates Russian keyboard events and checks the collapsed toolbar at 650px. The connected chat check also exercises Page Up and End in the conversation on both engines in discovery mode.

Studio's `Menu` style hides popovers in the prerender. The [editor stylesheet](../exact3/studio-preview.js) restores flex layout for open popovers. An unconditional flex layout overrides the browser's default hiding rule and puts closed menu items in the Tab sequence. A native host needs its own presentation rule.

Run `CASE='web input' bun run test:exact3` for keyboard navigation, sheet names and simulated touch in both Ember builds, plus touch selection in connected Studio. The check switches motion preferences in place and verifies the energy ring and card animate together. It also checks that Tab returns to the selected screen after exploring the tab strip and that keyboard focus outlines the whole food search field in dark mode.

Run `EXACT3_WEBKIT=1 CASE='^preview focus$' bun run test:exact3` to check the full-screen Studio dialog and keyboard navigation into and out of Ember. The test uses Option+Tab in macOS WebKit to include ordinary buttons. It checks the focus rings on Close and Search, then verifies both sheet openers and their routes after Escape. Add `--module-previews` to repeat it with the compatibility module. Contract owns whether Preview is mounted. The web module presents the shared dialog with `showModal()` so the browser keeps the editor inert. A native Studio host will need equivalent focus handling.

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

**Chat replies.** Rerun `bun run setup:exact3` after upgrading the SDK. Setup copies the Markdown reader from the pinned web publisher's Cargo output. The launcher serves it at `/studio-reader.wasm` and the [reply module](../exact3/studio/modules/web/reply.js) loads it on the first assistant reply. When upgrading, check the reader's binary format against `web/src/live_reader.rs` in the SDK.

The [built-in reader](https://github.com/expo/exact/blob/e5527fa52028004d0982632c7c1e27a6262d5671/web/DATA.md#preview-a-selected-markdown-document) accepts gated data, wrappers, siblings and conditional Markdown in a keyed loop, including on client-routed pages. The [publication fixture](../exact3/tests/studio-data.contract) renders the same mixed transcript through that path and the Studio module. The publisher still rejects the interactive change cards and nested diffs in the same loop (`web.static-required`), so the drawer uses the module. Links, images, values above 16 KiB or 512 pieces and replies without a working reader stay literal. Run `CASE='studio data publication|studio chat rendering|the chat changes' bun run test:exact3` to compare mixed rows with the built-in reader, check that only assistant replies are formatted in the Studio drawer, and exercise undo and the timeline.

On macOS the [reply adapter](../exact3/mac-replies.ts) reads the same pinned Markdown pieces in the local data service. The native publisher drops inline styles from a read-only Markdown label ([expo/exact#4854](https://github.com/expo/exact/issues/4854)), so Studio sends the pieces to a wrapping [AppKit label](../exact3/reply-text/macos/ReplyText.swift). The label applies weight, scale, italic, monospace and strikethrough and reports its measured height to Contract. Only outgoing assistant rows carry styled content. Unsupported replies and a missing reader fall back to literal text. Stored transcripts stay unchanged.

**Browser controls.** Keep `studio-data` inside the editor's `main`. It [mounts the preview controls](../exact3/studio-preview.js) there and releases them when the module is destroyed. Only macOS uses the `preview-engines` hatch. The web publisher needs a single literal `:active` value across a control's class choices. Keep the neutral press in Contract and use `data-press-tone` with the existing selection state for selected colors. The launcher supplies those colors from the compiled Forma theme.

Studio uses Exact3’s clipboard adapter for **Copy Contract**. Studio declares only `clipboard.write` in [app.json](../exact3/studio/app.json). Tests replace the browser clipboard so the adapter runs without reading or changing your clipboard.

For a Studio context menu, put `data-context-menu="studio-menu"` on the same node as the Contract `contextmenu` action. Contract selects the subject and renders the actions. The [editor module](../exact3/studio-preview.js) waits for the right button to come up before opening the popover. Escape cancels a pending menu before the canvas handles the key. The menu flips left or up when space runs out and uses an 8px inset when neither side fits. Resizing the window or changing the available actions updates its position. The [shared menu controls](../studio/modules/web/menus.js) handle keyboard navigation and return focus to the source button or canvas. Leave text fields to the browser’s own editing menu. A future native host will need its own presentation.

The editor attaches passive wheel listeners to `#chat-drawer` and `#native-drawer`. Keep the transcript inside `#chat-scroll` with one content column that can grow beyond the viewport. The web module sets overflow on the transcript so route restoration cannot reset chat after a discovery reload. When either size changes, the editor keeps following unless the reader has scrolled more than one pixel above the previous bottom. This lets a scroll up or a send take effect even when a reply grows in the same frame. Sending a message scrolls to `#chat-end` and resumes following, including when the message queues. Native Studio will need equivalent drawer and transcript handling.

Run `CASE='^studio data publication|^studio interactions|^studio chat rendering|^connection$' bun run test:exact3` to check copying, drawer scrolling, camera isolation, chat updates, theme switching, keyboard controls and shared Ember previews.

**Dynamic styles.** Contract computes layer dimensions in screen pixels, before canvas zoom. Pass the same screen width to the layer and its selection outline. Choose directional icon paths and keep pulse delays literal. The editor’s [web module](../exact3/studio-preview.js) handles percentage translations, progress transitions and the layer and swatch values supplied through declared data attributes. Browsers without typed CSS `attr()` use scoped CSS variables. The published data screen renders the real `ScreenLayer` and exercises both paths. The connection test checks that the canvas accepts input during the loading fade.

**Control states.** The pinned compiler puts `:hover` and `:focus-visible` in `table.looks`, which the macOS host cannot read. Studio keeps `:active` and `:disabled` in Contract. The [web module](../exact3/studio-preview.js) uses `data-look` and compiled Forma colors for hover and focus. Follow the [control conventions](studio-design-system.md#interaction-states) when adding a control. The Studio data publication test checks these styles in the browser.

**Canvas wheel input.** The [local view](../exact3/studio/modules/canvas-input/module.contract) sends stage-relative coordinates, deltas and zoom intent to the same Studio action on both hosts. Contract owns the camera and cancels animated pans. The [web provider](../exact3/studio/modules/canvas-input/web/index.mjs) listens on the stage so forwarded preview events and middle drags use the same path. The [Mac provider](../exact3/studio/modules/canvas-input/macos/CanvasInput.swift) monitors its own window while mounted. Keep the canvas and stage identifiers on their hit targets. A future native project preview should identify its container as `canvas-preview` only while the canvas owns scrolling. Drawers and full-screen previews must retain their own scroll events.

**Native view probe.** On a Mac with Xcode, run `bun run test:exact3:mac-views` after setup. It copies the [probe](../exact3/tests/mac-views/app.contract) to a temporary directory, tests AppKit wheel units, modifiers and scroll ownership, tests alignment and gap labels in a hostless session, inspects the three views, checks the Contract and builds a macOS app. Open the resulting app to check the [AppKit provider](../exact3/tests/mac-views/modules/studio-probe/macos/StudioProbe.swift). At the starting zoom, use **Move guide** to move the vertical line between 104 and 200 points. **Offset** moves the frame one unit off both targets and hides the lines. Press it again, then use **Gaps** to check both 80-unit dimensions. Move the guide again to measure from the opposite edges. Select **Align** to return to alignment mode. **Align** and **Gaps** use Studio’s segmented control styles. Hold down each button, release inside and outside it, and check the selected segment. Click the input through the line. Toggle the preview off and check that both segments are disabled, then turn it back on. The input should start empty on remount. Scroll over the preview and check the pan values. Pinch or hold Control or Command while scrolling to zoom around the pointer. Scroll outside the preview and check that the camera stays still. The guide test uses local HTML with scripts disabled.

For a live check, start `bun run dev:exact3` on the default ports and open Ember in Studio so its bridge is running. Click **Toggle live Ember** in the probe. Check that Loading changes to Loaded and that you can interact with Ember. Toggle it off and on to start a new session. The automated [WebKit test](../exact3/tests/live-preview.ts) uses two private loopback projects and the real inspection bridge. It checks fixture readiness, a button click, page zoom, inspector registration and fresh storage on a same-origin remount. It also checks that rejected redirects and downloads leave the current page mounted and that HTTP errors never signal readiness.

**Live native workspace.** After `bun run setup:exact3`, run `bun run dev:exact3:macos` with Bun 1.4.5 on a Mac with Xcode. Keep the terminal running. Each launch starts a private helper and data service, builds the editor with a fresh session token and opens it. Quit Studio to stop both services, agent processes, owned simulators and Expo sessions. Shutdown cancels queued captures and waits for any cloud simulator already starting so it can stop it. Leave the launcher running until cleanup completes. It waits for chat providers to exit and force-stops any that ignore termination for two seconds. Launch through the script each time, since a saved binary has an expired address and token.

Native projects, drafts and history live in `~/Library/Application Support/Exact Design/Exact3`, separate from legacy and browser storage. The launcher locks the workspace for one session at a time. No project server is needed for blank screens. For live previews, start the project separately. The Mac launcher reserves a private bridge for `http://127.0.0.1:5274` by default, so it can preview Ember while `bun run dev:exact3` serves the web editor. Discovery and canvas frames reuse the ports compiled into the signed app. Add another loopback origin at launch with `bun run dev:exact3:macos --preview-project=http://127.0.0.1:5174`. The Mac helper checks the editing server’s source folder against the registered app before native capture or Expo access. A web-only Exact3 project such as Ember on 5274 can still show web frames. It cannot use the legacy Ember simulator build or its Expo account. Mac Apply uses the same editing session and validation as web Studio. Once the data service accepts Apply, normal quit waits for the file replacements or rollback, the Timeline entry and draft storage. Keep the project server running until the launcher exits. Force-quitting the launcher can interrupt a write. Quitting also cancels queued messages, provider startup and background model discovery, waits for accepted Undo and Redo writes and records their final state in Timeline. If Expo cannot confirm a simulator’s status, Studio keeps its ID for cleanup and asks you to retry. Connected editing, live chat and captures still need end-to-end validation.

Run `bun run test:exact3:macos` to exercise the full editor in the background. The test creates its own temporary workspace, adds a screen, changes the zoom, quits and verifies that both the screen and zoom survive relaunch. The launcher and test keep separate compiler outputs in `.exact/mac-dev-<revision>` and `.exact/mac-test-<revision>`. Keep both private.

**Native Studio data.** Run `bun run test:exact3:mac-data` on a Mac with Xcode after setup. It checks session access, edits, undo, redo, live updates and reopening a saved workspace. Then it builds and launches a signed [probe](../exact3/tests/mac-data.contract) with Studio’s 18 source declarations in a temporary directory. The app adds a screen and waits for both a preview update and a [probe-only check](../exact3/tests/reply-check/macos/ReplyCheck.swift) of the mounted reply’s text and font attributes before saving the camera. The check selects the read-only reply and verifies that its styles survive selection and focus loss. The test verifies the saved file and closes the probe. Add `--interactive` to keep the window open and try Add screen, Undo and Redo. Check that **Updated** appears bold, *style* appears italic, old is struck through, `Today` appears as code, and the user’s asterisks and the assistant’s link syntax remain visible. Quit the app to stop the launcher.

The [Mac launcher](../exact3/mac-data.ts) binds a private loopback port and writes its address and a per-run token into the staged Contract and Swift module. Keep these development builds local. Launch through the script each time. The [native view](../exact3/studio-data/macos/StudioData.swift) opens the session and signals resource changes. Contract sends the JSON requests directly. Closing the control stream releases subscriptions. The probe uses its own workspace files and leaves browser storage, legacy Studio and project sources alone. Native helper integration for source edits, chat and captures still needs end-to-end checks.

**Full macOS check and build.** After setup, run `bun run check:exact3:macos` for Studio itself. Add `--json` for source locations. The [Mac adapter](../exact3/mac-previews.ts) stages [Studio](../exact3/studio/app.contract) in a temporary directory with native views for the web iframes and data service. Diagnostics refer to that copy.

Run `bun run build:exact3:macos` on a Mac with Xcode to build a signed development app. The command prints the temporary path to `ExactDesign.app`. This step also bakes the vector catalog, which the check skips. Both commands use an inert data endpoint. The app can show the editor shell, but it cannot open or save a workspace. Use the live native workspace command above for editing.

**Spacing labels on Mac.** The pinned host reports `paint.border-current-colour` when it cannot resolve a computed border color and the box also has a computed foreground. Keep the fixed `ink.primary` fallback on the spacing button and its mirror. Their child text uses `spacingInk` so padding, margin and gap values keep their own colors. The web test “label every gap and show that they share one value” exercises editing, mirroring and cancellation.

**Motion on Mac.** The pinned host accepts only opacity keyframes. The [Mac adapter](../exact3/mac-keyframes.ts) keeps the opacity stops in frame and chat pulses and chat entrances. Spinners and the sliding progress bar pulse in place. The original bindings control timing, stagger and reduced motion. Web animations and the veil fades stay unchanged. To check the progress pulse, open the native view probe and look beside **Toggle live Ember** with the preview off. Relaunch with Reduce Motion enabled and check that the bar stays still.

**Pressed controls on Mac.** The pinned host rejects the `PressFeedback` table. The [Mac adapter](../exact3/mac-controls.ts) blanks only the known single-fill `:active` blocks in the staged app and shared control styles. Additional declarations need explicit handling. Web keeps the authored fills. AppKit tracks native button presses, but custom controls may have no visible highlight. Verify toolbar icons, tree rows, menus and segments in both themes before cutover. Retest without the adapter when upgrading the host.

**Live Mac previews.** The [WebKit view](../exact3/project-preview/macos/LivePreview.swift) accepts only HTTP on 127.0.0.1 at a bridge port selected at build time. The check and probe use the default Ember bridge on 43962. Navigation stays on the starting bridge. Popups, downloads and nested frames are denied. This policy covers document navigation, not all network requests made by project code. Use trusted local projects. Each mounted URL has a private, ephemeral data store. The bridge still injects its inspection client. The native view waits for the fixture hold marker to disappear before signaling readiness. Dynamic discovery, shared sessions across frames, canvas message forwarding and end-to-end editing still need native integration.

Before cutover, verify AppKit keyboard focus and hover feedback on the full editor. Mac tree actions stay visible so users can find them without hovering. The web module supplies vertical resizing for the inspector textarea and whole-command selection for sign-in instructions. Verify equivalent native editing and selection before cutover.

Before enabling the Exact3 macOS Studio, implement and verify native equivalents for the web module’s floating bar and label centering, swatch colors, layer text colors and sizes, corner radii, and progress offsets and transitions. The macOS host does not run the web module.

**Drawing surfaces.** The Contract column labeled `Design canvas` receives pointer input. Keep its `studio-marks` child transparent to pointer events. Studio uses [the canvas module](../exact3/studio-marks.js) to draw frame labels, selections and snap guides with [Studio’s renderer](../studio/render.ts). The publisher supplies strings for module properties, so convert booleans and numbers before drawing. The module also redraws when its box, pixel density or fonts change. For Exact3 macOS, [staging](../exact3/mac-marks.ts) replaces that child with [Contract guides](../exact3/mac-guides.contract) during snapped frame drags. They use the first matching target on each axis from the same scene that drives the drag. The native probe shares this component and Studio’s theme.

Switching projects can update the surface in place. When the editor unmounts, the publisher calls the module’s `destroy` hook.

Run `CASE='^tabs$|^studio interactions$|^studio data publication$' bun run test:exact3` to check project-switch cleanup, panning in the editor and high-density rendering, resizing and cleanup in the published fixture.

### Published Studio previews

Run `bun run dev:exact3` to serve both apps through the official Exact3 web publisher. Studio uses release output. Ember uses the publisher’s development output because release pages omit the source sites needed for inspection. Open the connection link printed by the launcher.

The [development bridge](../exact3/published-preview.js) keeps Studio’s frame parameters separate from Ember’s route inputs. It combines compiler sites with the renderer’s keyed ancestor path to distinguish repeated rows and shared components. Live frames share unsaved form values through BroadcastChannel. The SDK discards queued module events when the view’s props change. Deliver each field after the previous dispatch microtask and suppress echoes until the entire update has landed. Each frame navigates independently. On source changes, the bridge reloads the current route with the original Studio frame parameters. Durable edits still go through IndexedDB. The launcher retains earlier publications for comparison. If compilation or publication fails, the last good site stays live. Read the diagnostic in the launcher terminal and fix the source to retry. Ember’s development endpoint `/__dev/status` reports `building`, `failed` or `ready`.

The Activity chart and shared card styles live in [cards.contract](../exact3/ember/cards.contract). Select an hourly bar to see its declaration and the caller in [app.contract](../exact3/ember/app.contract). Apply a chart gap change to edit only the declaration.

Before writing source, Inspector Apply, chat edits, Undo and Redo run both `exact check web app.contract --json` and `contract build app.contract --target web` on the same private copy of the complete batch, including additions, removals and Forma edits. The [web checker verifies TypeScript signatures](https://github.com/expo/exact3/issues/1729). The compiler also rejects an extra export left in `app.ts` after its last resource is removed. Studio parses every top-level Contract for metadata, including files outside the import graph, and rechecks the input digests before writing. Both source writes and `bun run check:exact3` reject `web.ts-check-skipped`. Rerun `bun run setup:exact3` and restart Studio if the signature tools are missing.

**Type-only imports at `e5527fa52`.** The [web linker can omit a local dependency](https://github.com/expo/exact/issues/4611) used only for types. For example, `import type { Query } from "./types"` can fail with TS2307 even when `types.ts` is next to `app.ts`. This also affects `./types.mjs` backed by `types.mts`. Publication and Studio writes are blocked until the project passes the web check. Move the type into the importing file or a module already used at runtime. Validation, Timeline comparisons and live reload still track the declaration files.

Selection restoration waits for every changed file’s expected digest before starting the frame timeout. Run `CASE='^connection' bun run test:exact3` to exercise live reload, recovery and imported source selection. The scripted chat check renames a component in both files in one turn.

Run `CASE='^connection published' bun run test:exact3` to check Auto height at each list setting, the Before frame after navigation and multi-field edits across three viewports. Run `bun run test:exact3` to exercise the pair, including draft previews, shared charts and Ember scenarios. Test runs serve a private copy of Ember so Apply never edits the demo checkout.

Run `CASE='^connection apply$' bun run test:exact3` to exercise draft undo, Apply, live rebuild, selection restoration and Timeline persistence. The test runs last because it changes the private app. While the Exact3 publisher serves the old source digest, Studio allows up to two minutes for the new build. Once the expected digest arrives, the preview has 15 seconds to restore the selected element. A different source digest cancels restoration.

Run `CASE='^connection$|^studio interactions$|^studio chat rendering$|^studio data publication$' bun run test:exact3` to check onboarding, full-screen Preview, Plan view, canvas navigation, drawer scrolling, shared data and source selection.

Exact3 scopes element IDs inside repeated editors. Use the stable `data-testid` markers for the canvas stage, drawers and transcript. Keep the stage and frame selectors in [canvas navigation](../studio/modules/web/canvas-navigation.js) so preview events, Plan view, menu focus and paint rules target the same elements.

`bun run publish:exact3:studio` writes the SDK output, data adapter, service worker and reader to a fresh directory under `.exact/exact3-published`. Set `STUDIO_SITE` to choose a new output path. The build uses the pinned syntax adapter for source argument order and pressed colors. Serve at the origin root on loopback with the matching helper at `DESIGN_PORT + 2`. Use the launcher for local editing. This output depends on local services.

Studio uses [Exact3’s sandboxed iframes](https://github.com/expo/exact3/issues/1114) in onboarding, the canvas and full-screen Preview. `bun run dev:exact3` and `bun run test:exact3` discover projects by default. The previous `--discover-previews` flag still works. Connect a trusted local app from Projects or a setup link. New projects need a loopback HTTP origin, a readable Exact `/routes.json` and a free bridge port.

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

Run `bun run check:exact3` and `bun run build:exact3` to verify publication. Pass the same project flags to both commands. Run `CASE='^(connection|tabs)$' bun run test:exact3 --builtin-previews` to check connected previews, switching in both directions and isolation across two tabs. The test launcher declares its own discovery fixture as the second project.

The native host still needs a matching frame view. Track native behavior, the publisher’s early input warning and editing with published Ember in [the migration checklist](https://github.com/diegoag64/exact-design/issues/59).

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

After `bun run setup:exact3`, run `bun run publish:exact3:ember`. The launcher prints the fresh output directory under `.exact/exact3-published`. Serve that directory at the site root. The official Exact3 publisher produces the HTML for every route, live bindings and [Ember's web module](../exact3/ember/modules/web/index.js). It has no Studio editing bridge.

To test specific output, choose a new directory for each publication. Exact3 refuses to overwrite a directory. The last command uses the original Ember demo on port 5174 as a reference.

```sh
export EMBER_SITE=".exact/ember-$(date +%s)"
bun run publish:exact3:ember
CASE='^published' bun run test:exact3
bun run compare:exact3
unset EMBER_SITE
```

Without `EMBER_SITE`, the full `bun run test:exact3` suite publishes to a temporary directory. It runs all nine Ember scenarios against the official output and checks live rings, macro widths, meal icons and tints, sheet backdrops, hourly bars and responsive tabs. Tests serve the files in isolated browser contexts. With `EMBER_SITE` set, comparisons cover Ember only and write to `.exact/exact3-visuals/published`. Match the original app's clock, viewport, theme and motion preference before comparing captures manually.

- Contract drives the ring values. [The web module](../exact3/ember/modules/web/ring.js) draws SVG arcs and [the stylesheet](../exact3/ember/modules/web/ember.css) supplies the web tabs, sheets, glass button and animation delays. Keep its module color variables in sync with [Forma](../exact3/ember/app.forma). A native host still needs an equivalent view.
- The [web module](../exact3/ember/modules/web/index.js) uses the published Forma paths as masks to match fractional icon sizes. Forced colors and browsers that block data images keep the inline SVG. The parent tab stays mounted and inert behind an open sheet so direct links show the same background as in-app navigation.
- Keep the checked radio button as each group's only Tab stop in Contract. If the selected date leaves the seven-day window at midnight, Tab reaches the first visible day without changing the diary date. The web module moves focus with arrow keys and presses the destination button. Run `CASE='radio navigation' bun run test:exact3` to check the rollover and all five groups in both the development and standalone builds.
- Reflow the Activity cards in place to preserve keyboard focus and avoid restarting animations. The publisher [preserves percentage heights in reused components](https://github.com/expo/exact3/issues/1198). A private test build renders two copies of `Hourly` to check all 48 bar identities.
- The SDK [resolves declared Forma icons through functions](https://github.com/expo/exact3/issues/1199). When adding a food kind, include its SVG name in `foodIcon`. The publisher needs a finite set of icon names and rejects a name built from an arbitrary string. Run `CASE='connection .*chart|ember interactions|published interactions|published Ember graphics' bun run test:exact3` after an upgrade to check selection, focus, live icons and bar sizes.
- Exact3 reports `early-control-interference` for repeated controls. It cannot replay presses before startup. Ember keeps the route and tab strip inert until the journal opens. The [Notes fixtures](https://github.com/expo/exact/blob/e5527fa52028004d0982632c7c1e27a6262d5671/web/DATA.md#offline-data-on-the-web) in `apps/notes/fixtures/local` and `apps/notes/release` both fail the web check with `web.input-invalid` for origin collections. Ember also needs aggregate reads. The app-owned IndexedDB view avoids the 65,536-character limit on persisted Contract state. Calculations still use a full in-memory JSON snapshot.

## Develop on Windows with WSL2

Run the studio and its helper in Ubuntu on WSL2. Open the studio in your Windows browser. The pinned SDK's compiler and source-editing server fail on native Windows. The compiler can overflow its stack, and the editing server requires Unix filesystem operations. The root launchers stop with these instructions before starting a native Windows build or helper.

1. In an administrator PowerShell, install Ubuntu:

	```powershell
	wsl --install -d Ubuntu-24.04
	```

	Restart Windows if requested. Open Ubuntu and complete its username and password setup. Use `wsl --list --verbose` to check that Ubuntu uses version 2. See Microsoft's [WSL installation guide](https://learn.microsoft.com/en-us/windows/wsl/install) for installation problems.

2. Run the remaining setup commands in Ubuntu. Install the build prerequisites:

	```sh
	sudo apt-get update
	sudo apt-get install -y --no-install-recommends build-essential pkg-config libssl-dev unzip curl git ca-certificates
	```

3. Install [Bun](https://bun.sh/docs/installation) and [Rust through rustup](https://rust-lang.org/tools/install/):

	```sh
	curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.2"
	curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
	export PATH="$HOME/.bun/bin:$HOME/.cargo/bin:$PATH"
	```

4. Clone into the Linux home directory and run setup:

	```sh
	git clone https://github.com/diegoag64/exact-design.git ~/exact-design
	cd ~/exact-design
	bun run setup
	sudo "$HOME/.bun/bin/bun" .exact-sdk/node_modules/playwright-core/cli.js install-deps chromium
	```

	Keep the checkout in the [WSL filesystem](https://learn.microsoft.com/en-us/windows/wsl/filesystems), such as `~/exact-design`. A checkout under `/mnt/c` adds filesystem overhead and shares Windows file semantics. Keep the SDK, dependencies, and build output in the Linux checkout too. A Windows checkout and a Linux clone are separate copies; edits do not synchronize automatically.

5. Start the studio from that checkout:

	```sh
	bun run dev
	```

	In a second Ubuntu terminal, run `cd ~/exact-design` and `bun run demo`. Open `http://127.0.0.1:5173` in your Windows browser, or use the setup link printed by the demo. WSL forwards the loopback ports to Windows. Keep both terminals open and press Ctrl+C to stop each server.

Run the checks below in Ubuntu too. `test:ui` and `verify` use private ports and leave the studio running. If a URL does not load, confirm both servers are running and ports 5173, 5174, and 5175 are not occupied by another Windows or WSL process. Use `127.0.0.1` consistently for the editor and demo.

## Commands

Commands run from the repository root after `bun run setup`.

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the studio on port 5173 and the helper on 5175 |
| `bun run demo` | Start Ember on port 5174 and print its setup link |
| `bun run demo:waymark` | Start Waymark on port 5176 and print its setup link |
| `bun run demo:lumen` | Start Lumen on port 5177 and print its setup link |
| `bun run test` | Test models, persistence, source editing, and preview services |
| `bun run test:ui` | Run Exact behavior tests |
| `bun run test:preview` | Run browser regressions in isolated app copies |
| `bun run verify` | Run the Exact layout and behavior audit |
| `bun run build` | Build the studio web app into `studio/dist` |
| `bun run profile:canvas` | Benchmark canvas pan and zoom with many live previews |
| `bun run mac` | Build and open the native macOS studio, which uses the helper from `bun run dev` |
| `bun run icons` | Generate the Contract icon component from vendored SVGs |
| `bun tools/demo.mjs test web` | Run Ember behavior tests |
| `bun tools/demo.mjs --app waymark test web` | Run Waymark behavior tests |
| `bun tools/demo.mjs --app lumen test web` | Run Lumen behavior tests |

Setup links for a new app open onboarding. Scripts and Contract tests that need the instant setup add `&skip=1`, as `tools/profile-canvas.mjs` does.

Onboarding runs inside a project's own workspace. A setup link, **Connect another app…**, or **Project settings…** on an unconnected workspace sends the `library` op `prepare`. It resolves the app's workspace as any connection does, including the **Use saved** and **New workspace** choices, but adds no screens. Its reply sets `onboard` when that workspace has none of the app's routes, and the studio then opens onboarding there. Finishing sends `onboard`, which calls `WorkspaceEditor.onboard` for a first connection and `WorkspaceEditor.review` for a project that already holds the app's screens. **Review screens and devices…** opens the same dialog with the project's screens and devices chosen.

`test:ui` and `verify` copy current tracked and untracked source into `.exact/verification/run-*/workspace`. They start private helper and fixture servers on OS-assigned ports, then substitute those origins only in the copied app and tests. Each run has separate build output. The copied generated launcher uses the pinned SDK and retains its Bun version check. Direct SDK commands, including `bun tools/run.mjs test web`, still use fixed ports and are not isolated. The preview tests create temporary copies under `.exact` and use separate ports. Tests that compile Contract require the SDK toolchain even when run through `bun run test`.

Each verification run prints its artifact directory. `output.log` retains console output, `result.json` records the source HEAD, SDK revision, dirty state, command, private origins, and exit status, and `shots/` retains SDK audit captures and findings when available. Runs remove their copied source and builds and stop their owned servers and child processes, including on SIGINT or SIGTERM. Output is piped to retain logs, so SDK terminal colors and interactive progress may be absent. Logs and captures remain until you delete that run directory. A forced kill cannot run cleanup.

A bind failure in the runner's helper or fixture reports a socket-permission diagnostic before compilation. SDK server and browser failures retain the SDK's own diagnostic. If an agent sandbox blocks local sockets, rerun the same root command with approved local-server access. A permissions failure is not evidence of a code regression.

The root launchers set `EXACT_FEEDBACK=0`. Generated SDK instructions describe a broader workflow than this repository uses. To report SDK problems to the Exact team afterward, use the [exact-retro skill](https://github.com/diegoag64/skills).

## Source layout

| Location | Responsibility |
| --- | --- |
| `studio/app.contract`, `studio/app.ts` | Original Studio UI, actions and SDK adapter |
| `studio/studio-service.ts` | Shared workspace operations and per-tab editor sessions |
| `studio/model.ts`, `studio/workspace.ts` | Document edits, Contract export, screens, and viewports |
| `studio/projects.ts` | Project list, per-project storage, migration of earlier saves, and connection resolution |
| `studio/persistence.ts`, `studio/draft-storage.ts` | Workspace saves and per-project drafts |
| `tools/project-identity.ts` | App identity from the editing API's app folder |
| `studio/render.ts` | Canvas labels and selection handles |
| `studio/ui.contract`, `studio/app.forma` | Shared controls and theme tokens |
| `studio/modules/web/` | Browser input, focus, and preview runtime lifecycle |
| `studio/modules/apple/` | The same for the native macOS studio |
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
| `tools/event-stream.ts`, `tools/shared-runtime.ts` | Shared connections and the pinned runtime adapter |
| `studio/chat.contract`, `tools/agent-chat.ts` | Chat drawer, and the conversation, undo, timeline revert and stream behind it |
| `tools/agent-provider.ts`, `tools/agent-codex.ts`, `tools/agent-claude.ts` | The person's Codex and Claude programs |
| `tools/agent-tools.ts`, `tools/change-set.ts` | What the model can do, and compiled multi-file writes with undo |
| `tools/preview-states.ts` | Fixture-backed preview states and their SDK launch adapter |
| `tools/app-states.ts` | Read an app's `preview-states.json` and shared test fixtures |
| `studio/test-data.ts` | Onboarding's Test data model: shared data and each state's changes |
| `studio/design-history.ts`, `studio/draft-review.ts` | Persistent timeline and draft review model |
| `examples/ember/` | Interactive demo app |
| `examples/waymark/` | Art-directed demo app: a game companion |
| `examples/lumen/` | Finance example app |
| `fixtures/ember/` | Notebook app used by browser regressions |

The [studio design system](studio-design-system.md) describes UI ownership and interaction rules in detail.

## Native macOS studio

Run `bun run dev` and your app, then `bun run mac`. The Mac studio needs the helper on port 5175, and it keeps its own saved workspaces. It runs without the SDK's live reload (`--no-live`), whose server takes the port after the studio's, 5174, where Ember runs. Quit the app and run the command again to see your changes.

`studio/modules/apple/Studio.swift` does with AppKit and WebKit what `studio/modules/web/` does with the DOM. When you change a web module's behavior, change it there too. AppKit ignores CSS translation and scale when it gives a web view its events, so on the Mac the view places each frame with `left` and `top`, and the iframe carries the zoom. Menus, popovers and dialogs use Exact's native controls and need no code there.

Previews on the Mac sit inside an insecure wrapper page, so WebKit gives them no Web Locks and keeps their storage in memory. `tools/web-locks-client.js` supplies the locks that Exact's file storage needs. Changes to an app's data last until the Mac studio quits.

`bun tools/run.mjs test macos --size 1440x900` uses the fixed ports. A native `reload` starts the app again without its address, so Contract tests that reload a setup link or an open dialog fail on the Mac. `agent macos screenshot` draws previews at full size and cropped, because it ignores an iframe's scale. The window itself draws them correctly.

## Projects and saved data

The studio keeps one workspace per project in the browser's storage for its origin (`app:/data`):

| Path | Contents |
| --- | --- |
| `projects.json` | An index: each project's key, name, address and identity, and the project opened last |
| `projects/<key>/workspace.json` | Screens, viewports, selection, and the camera when the project was last left |
| `projects/<key>/drafts.json` | Unapplied design drafts, one per app identity (`origin:<address>` for an app without one) |
| `projects/<key>/history.json` | The project's timeline |

A key (`p-` and up to 48 lowercase letters, digits or hyphens) names a workspace, not an app; keys reach file paths, so `validKey` checks every one. A project's folder is what makes it exist, and its `workspace.json` is the source of its name, address and identity: the index is rebuilt from the folders whenever a page reads it, so two tabs that add projects at once do not lose either. Each tab writes only the projects it changes, and re-reads drafts and timelines before appending. Two tabs on the same project still save last-writer-wins, as before.

Every source a page asks (`document`, `edit`, `library`, `camera`, `history`, `savedDrafts`, and `design` on `open`) names its project key, so a reply that arrives after the tab switched lands in its own project. An editing session stays bound to the project and draft bucket it opened with. The Contract keeps the tab's project in its address (`/?project=<key>`) and the camera in its persisted `px`, `py` and `zoom`; `cameraProject` records which project that camera belongs to.

**Identity.** `POST /identify` on the helper (`tools/project-identity.ts`) asks the app's local editing API for its token and `hello`. A local `hello` names the app's folder; the identity is `app-` and the first 24 hex digits of the SHA-256 of that folder's real path, so a symlink or another port gives the same identity and another folder or checkout a different one. It never reads `exact.json`, which starts a dev loop's native producers. Results are `verified`, `unverified` (the server answers but names no folder) or `offline`. `resolveConnection` in `studio/projects.ts` maps a request to a project:

| Live app | Outcome |
| --- | --- |
| Verified, a project has its identity | That project opens; a new address relinks its screens |
| Verified, an unverified project is at the address | The person chooses: adopt that project, or a new workspace |
| Verified, another app's project is at the address | The person confirms a new workspace or cancels; the other project never changes |
| Verified, none | A new workspace opens; setup links and new connections never reuse the current workspace, so two tabs cannot set up two apps in one starter |
| Unverified or offline | Saved work at the address reopens only by choice. Moving a connected project to such an address needs a choice too; renaming does not |

From Project settings, only the untouched starter connects without a question: an unconnected workspace that holds screens (one that was disconnected, say) asks first, and a verified project asked to point at another verified app offers that app a new workspace instead. Setup re-reads the identity after reading the routes and stops if the app changed in between.

On `open`, `design` refuses a project screen unless the app at the address has the project's identity, and the helper checks it again against `hello` before restoring drafts. Apply re-reads `hello` and refuses if the folder changed. Unverified projects edit only an app that is also unverified, by address, as before. While the app at a project's address is not its own (`mismatch`, `confirm`, `unconfirmed`), **Add all**, **Remove** and the discovered route list are unavailable, so another app's routes never change its screens. While nothing answers at the address (`offline`), the project's route screens request no preview, as for `mismatch`, and editing waits; the page asks `connection` again every 5 seconds and on each project switch. A slower check asked earlier never replaces a later one in the page's `checks`. A page that returns to a project another tab saved since reloads it before acting, and untouched starter workspaces are hidden from other pages' project menus.

**Migration.** When `projects.json` is missing, `ProjectStore` reads `design.json`, `design-drafts.json` and `design-history.json`, copies the workspace unchanged to `projects/p-legacy/`, splits drafts and timeline entries by origin (other origins become `p-legacy-<digest>` projects, keyed by a SHA-256 of the whole origin and named after it), and writes the index last. Outputs depend only on the inputs, so two tabs migrating at once write the same files. The original files are never changed or removed, and migrated projects stay unverified until the person confirms their app.

## Profile canvas navigation

Use a settled workspace with the same routes, viewport sizes, zoom, and browser dimensions for each comparison. Measure idle, pan, and zoom separately. Run performance measurements after other browser tests finish.

Exact's `agent web` driver supports `perf canvas-stage during "tap zoom-in"` to count binding evaluations and authored elements. Give the drive a named `--storage` and advance its clock through setup before sampling. These counters describe Exact's work, not browser painting or GPU cost.

For browser timings, the pinned SDK's `suiteBrowser('chromium', {needs: ['perf']})` selects full Chromium instead of the headless shell. It still runs with `--headless=new`, and Playwright pages default to a device scale factor of 1, so its timings do not match a headed browser on a high-density display. Capture animation-frame intervals and a Chromium rendering trace. Check an idle sample first: callbacks near one second apart indicate throttling, not useful interactive timings. Keep warmup, browser flags, and instrumentation identical between variants.

The decoration renderer in `studio/render.ts` caches the current serialized scene and bounded label widths per drawing context, and clears the widths after a font load. It measures labels at their fixed screen size and skips offscreen inactive decorations. Exact's canvas recorder still measures each `fillText` call on the page, so native `measureText` counts include draw replay work as well as label fitting.

Frame intervals do not show texture cost. To see it, record a `disabled-by-default-memory-infra` trace, request a detailed memory dump (`Tracing.requestMemoryDump`), and sum the renderer's `cc/tile_memory` allocators about seven seconds after the camera rests, when the compositor has dropped pooled tiles. In a `cc` trace, `LayerTreeHostImpl::CalculateRenderPasses` reports `missing tiles` for each drawn frame, and `DidPrepareTiles` reports the tile budget (`hard_memory_limit_in_bytes`, 512 MB on desktop) and `did_oom_on_last_assign`. Measure after zooming in and back out as well as on a fresh load: a preview's texture scale depends on the zooms it has passed through.

The pinned SDK starts a frame sampler on every development page (`host/web/frames.js`). Its `requestAnimationFrame` loop continues while an animation runs and calls `document.getAnimations()` on each frame, which forces a style pass, so an app with a looping animation kept every canvas preview's main thread working. The preview proxy adapts the served `frames-*.js` chunk (`quietFrameSampler` in `tools/shared-runtime.ts`): where `canvas-input-client.js` has set `__exactDesignCanvas`, the sampler's activity hook does nothing and the loop never starts. Chunk requests carry no `__ed_` parameters, so the page answers at run time. Full-screen Preview keeps its sampler, and a chunk that does not match the pinned shape is served unchanged. Check the adapter after each SDK upgrade.

The canvas keeps separate preview layers. A shared transformed parent reduced Exact binding evaluations in an Ember experiment but increased rendering cost. Pausing preview animations at every zoom reduced idle work without improving navigation timings, and it changes what a readable preview shows, so previews keep their animations at normal zoom. Below the low-detail zoom (15%) the decision is narrower: looping animations are parked, because their motion is not visible at that size and one running animation makes the browser composite every frame. With nothing animating, the compositor reuses its tiles while the canvas is still. Animations that end by themselves are left to finish.

These idle and zoom changes were measured against `063d905` on 2026-11-29: Ember previews in headless Chromium at 1280×800 and device scale 2, on an 8-core Mac at load averages of 2–6, six alternating trials for each cell. CPU is process CPU time as a percentage of one core, which a busy machine does not stretch the way wall-clock timings are. Each value is the median before → after.

| Measure | 30 previews | 50 previews |
| --- | --- | --- |
| Idle at fit zoom, all processes | 105% → 15% | 177% → 24% |
| Idle at fit zoom, renderer | 41% → 8% | 75% → 15% |
| Idle at fit zoom, GPU process | 49% → 0.1% | 80% → 0.1% |
| Idle at 100% with one preview in view, all processes | 64% → 48% | 79% → 64% |
| Uploads at idle | 3.5 MB/s → 15 kB/s | 5.8 MB/s → 28 kB/s |
| Time until the loading veil clears | 2.8 s → 2.5 s | 4.8 s → 3.4 s |
| Longest frame while zooming across 15% | 67 ms → 17 ms | 83 ms → 17 ms |
| Pan at fit zoom, frames over 20 ms of 240 | 0 → 0 | 7 → 2 |
| Pan at fit zoom, all processes | 86% → 69% | 119% → 85% |
| Memory at the end of a trial, all processes | 1.6 GB → 1.5 GB | 1.9 GB → 1.8 GB |

What remains at idle is timer work: each preview checks `exact.plan` every 100ms (`design-preview-client.js`), runs its 400ms report tick, and posts a report every 1.2 seconds. With 50 previews that is about 600 timer callbacks and 44 requests a second. At 100% the preview in view also runs its own animations. A pan step still costs the main thread about as much as before, and memory did not change. Loading takes about 7 CPU-seconds across the browser's processes for 30 previews and 10 for 50 before the veil clears, down from 8 and 13.

## Preview states

A preview state opens a route against fixture data instead of the app's server: a named set of `answer fetch` responses plus values seeded into the app's store. [Use the studio](use-the-studio.md#preview-screens-with-fixture-data) describes `preview-states.json`.

`tools/app-states.ts` finds the app's folder the way native previews do: among the bundled examples, `EXACT_DESIGN_APPS` and `EXACT_DESIGN_NATIVE_APPS`, it reads only the one whose `app.json` matches the project's `manifest.json`. It reads the shared fixtures of `fixtures` through the pinned compiler (`.exact-sdk/target/debug/contract test <file> --app <dir>`), taking the steps above the file's first `test` line, and caches them by modification time. `/discover` lists each state as a screen whose route ends in `__ed_state=<id>`, with `state` and the readable `path`, and passes the states to the project's bridge with `ElementBridge.setPreviewStates`. A bridge asked for a state it lacks, as after a helper restart, reads them again once. A plain route whose path a state opens is `covered`: setup and **Add all** skip it.

The pinned SDK has no public way to open a page in a state ([diegoag64/exact#7](https://github.com/diegoag64/exact/issues/7)), so the bridge adapts the handshake its test driver uses:

1. It redirects the frame to its route with `agent=1`, `storage=exact-design-<id>` and `failFetch=1`. The SDK keeps these on History entries and restores them on a dev-loop reload, so the state survives in-app navigation.
2. It sends the fixture table to the dev server as `x-exact-faults` on that request, and removes the header from every other request.
3. A script at the top of the page sets `__exactLaunchFaults`, gives the frame its own in-memory `localStorage` seeded under the store's development prefix, and settles the agent clock (`exact.agentSettled`) after load and after input. Frames of a project share an origin, so the shared `localStorage` never receives a state's session.
4. The frame leaves the project's shared state (`tools/shared-state-client.js`): its data module runs in the frame, so its own fixtures answer it.

Onboarding's **Test data** tab reviews the states without repeating the shared data. `readStates` also returns `testData`: the shared answers and store values, each answer with its source (`fixtures` for the test file, `shared` for the top level of `preview-states.json`), and for each state only what it declares itself, with `replaces` on an entry that takes a shared one's place and `removed` for the shared store values it drops. Bodies are cut to 160 characters. `/discover` sends the shared part once as `testData` and each state's part as `changes` on its screen (`discovered` in `tools/discovery-server.ts`). `studio/test-data.ts` turns the report into the lines the tab shows: shared data grouped by file and server, a blocked prefix worded as intended, and each state's changes. The `discover` source passes them to the Contract as `Discovery.shared` and `DiscoveredScreen.changes`. A helper started before the studio was built sends no `testData`; the tab then shows a notice to restart `bun run dev` instead of the lists (`SharedData.reported`).

The test launchers register `tools/states-fixture`, a folder with only `app.json` and `preview-states.json`. The discovery fixture's `states` mode serves the matching manifest, so Contract tests and `verify` read real states through the helper.

`tools/states-fixture/rakazo/` keeps the states used to preview Rakazo, with setup steps in its README. No test reads it. It is temporary until [diegoag64/exact#7](https://github.com/diegoag64/exact/issues/7) adds preview states to the SDK.

Agent mode freezes animation clocks; settling moves them to rest, so transitions jump to their end instead of playing. A state frame stays invisible until its first settle, or 4 s, so a sheet never shows the screen below it first. Onboarding keeps the previously shown screen's frame loaded under the current one, so that screen stays in view while the next one settles. Streams without a fixture fail, and app timers do not fire. `studio/preview-states.test.ts` checks the table against the pinned SDK's `parseFaults`. Check the handshake after each SDK upgrade.

## Native iOS previews

The **Native preview** drawer shows screenshots of the app's native build running in the iOS Simulator. While it is open, the studio asks the helper for one frame per connected screen with a route, on the drawer's device and appearance; the frame id is the screen id. The canvas never shows native frames, and `loadWorkspace` turns native frames saved by earlier builds into fixed-height web frames. The studio helper (`tools/discovery-server.ts`) owns the pipeline in `tools/native-previews.ts`; under the test launchers (`EXACT_DESIGN_TEST=1`) it serves the canned states in `tools/native-fixture.ts` instead, so no Xcode is needed for `test:ui` or `verify`. `nativeDevices` in `studio/devices.ts` names each native device's CoreSimulator device type; these devices are not viewport presets.

### Attribution

The native capture loop draws on ideas and techniques from [Expo Explore](https://github.com/expo/explore), by Expo and its contributors. We consulted revision [`1de4213`](https://github.com/expo/explore/tree/1de4213db59dba306a2f9c930d514e83594b4455), particularly:

- [Local Simulator helpers](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/local-simulator.ts): approve the app's link scheme once and switch appearance through `simctl`.
- [Root-link resets](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/route-reset.ts): keep the app running and return to its root before opening each route.
- [Route capture](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/route-capture.ts) and [readiness](https://github.com/expo/explore/blob/1de4213db59dba306a2f9c930d514e83594b4455/src/capture/readiness.ts): observe the accessibility tree to decide when a screen is ready to capture.

Exact Design implements these techniques with the Exact SDK and local Simulator tools. Explore is a design reference, not a runtime dependency. The Exact-specific readiness checks, pixel fallback, frame cache, and memory guards are implemented in this repository.

### Pipeline

1. **Find the app.** The studio sends only the project URL. The helper reads that server's `manifest.json` and matches it, by `name` and `protocol_handlers`, against registered app folders: `examples/ember`, `examples/lumen` and each entry of `EXACT_DESIGN_NATIVE_APPS` (separated by `:`, absolute or relative to the repository). The helper never builds a folder named by a request.
2. **Build.** `tools/native-build.mjs` runs the SDK's per-app CLI with `ios --no-install`, as `tools/demo.mjs` does. The input signature hashes the app folder's files (skipping `.exact`, `target`, `node_modules`, `dist` and dot-folders), the SDK revision and the Xcode version. An unchanged signature skips the build. The helper tracks installed builds by device and bundle ID across projects, so switching projects with the same bundle ID reinstalls the correct build. After a helper restart, the first capture reinstalls once because installation ownership is unknown. The build keeps the signature read before it starts. Source edits during a build leave its screenshots stale. If the SDK adds native settings to `app.json` on the first build, the next refresh rebuilds once to include those changes. A first build needs 20 GB free and any build 10 GB. A build is first when the helper has no app for the checkout and its `target/aarch64-apple-ios-sim` folder is missing, so a checkout built by `bun exact.mjs ios` or an interrupted refresh rebuilds as warm. The helper streams the build's output through `BuildProgress`, which names the build's stage from cargo's `Compiling <crate>` lines and the SDK's Swift and packaging lines, and records each build's duration. The cache and `target/` belong to the checkout, so a new checkout or worktree starts with a cold build.
3. **Prepare devices.** Each device runs on the newest installed iOS runtime that supports its device type. A runtime can support only a few types; on the development Mac, iOS 27.1 runs only iPhone Duo, so iPhone 17 uses iOS 27.0. The helper creates and reuses simulators named `Exact Design <device>` and never touches others. Capture jobs from different projects queue across the helper so they cannot drive the same device at once. Each job lists the simulators once (`simctl list devices`). A device is prepared once per helper process: boot, the 9:41 status bar, install when the build changed, approval of the app's link scheme, and Reduce Motion. A later job skips these unless the device was shut down or the app reinstalled. The helper finds simctl once with `xcrun --find simctl` and runs it directly. It keeps the simulators it booted running until `bun run dev` stops. Shutdown discards queued jobs and stops the active job between steps, then closes accessibility sessions and shuts down owned devices. An external command already in progress must finish first.
4. **Open and capture.** The scheme approval (a `com.apple.launchservices.schemeapproval` default) lets `simctl openurl` open the app's links without the "Open in …?" prompt. The app keeps running between screens and jobs. It is launched only when it is not running, and relaunched only after an install or a Reduce Motion change. For each screen the helper opens the root link `<scheme>://`, which dismisses a sheet and leaves a full-screen route, waits until the screen is ready, opens `<scheme>://<route>`, waits again, and takes a PNG with `simctl io screenshot`. For `/`, the root link is the capture. A screen that does not become ready is reset and opened once more; a second miss marks that frame as an error and keeps its previous screenshot visible with a compact error notice.
5. **Readiness.** By default the helper reads the app's accessibility tree through the SDK's touch runner (`.exact-sdk/host/apple/touches.mjs`), one session per device. A screen is ready when the app is in front, shows no alert and an Exact route container (`exact-navigation-*`), and its elements (type, identifier and frame, not text) have held still for 600 ms. They must also differ from the screen before the link, or 1500 ms must have passed, for a link to the screen already shown. A transition can hold still without a route container, so stillness alone is not enough. The deadline is 8 s, twice that within 60 s of a boot or launch, one and a half times on pixels, and two and a half times for a first launch. Without a runner the helper compares BMP screenshots: ready when two in a row differ in under 0.5 % of sampled pixels and, unless 1500 ms have passed, differ from the screen before the link. Starting a runner is heavy, so runners open only between jobs, or at once when the app is already running at the start of a job; until then, and when one fails to open twice, the device uses screenshots.
6. **Reduce Motion.** Managed simulators run with Reduce Motion on. The stills look the same, but Ember's animated backgrounds then hold still between screenshots; without it no screen ever stops changing.
7. **Choose frames.** **Refresh all** captures only frames that are not current for the build, device, route and appearance; when every frame is current the job ends at once. **Refresh** captures the frames it names again. Each frame has an appearance (`light` or `dark`); a device's frames are grouped by appearance, switched with `simctl ui appearance`, and the device goes back to light at the end.
8. **Run devices in parallel.** Devices run together up to `EXACT_DESIGN_NATIVE_PARALLEL`. Booted devices go first. At the start of a job, each device that is not booted needs 2 GB of available memory (`vm_stat`: free, inactive and speculative pages). Before each cold boot, if memory is short and another device is still booting or launching, the helper waits for it (up to 90 s) and then boots anyway.

| Variable | Default | Purpose |
| --- | --- | --- |
| `EXACT_DESIGN_NATIVE_APPS` | none | Extra app folders, separated by `:` |
| `EXACT_DESIGN_NATIVE_CACHE` | `.exact/native-previews` | Cache folder |
| `EXACT_DESIGN_NATIVE_PARALLEL` | 4 | Devices at once, before the memory guard |
| `EXACT_DESIGN_NATIVE_REDUCE_MOTION` | on | `0` turns Reduce Motion off |
| `EXACT_DESIGN_NATIVE_READINESS` | `ax` | `pixel` uses screenshots only and never opens a touch runner |
| `EXACT_DESIGN_NATIVE_POLL_MS` | 300 | Accessibility tree poll interval |
| `EXACT_DESIGN_NATIVE_STABLE_MS` | 600 | How long a screen's elements must hold still |
| `EXACT_DESIGN_NATIVE_READY_MS` | 8000 | Readiness deadline before multipliers |
| `EXACT_DESIGN_NATIVE_AX_MIN_GB` | 0 | Available memory each touch runner needs to start; 0 means no check |

The cache lives in `.exact/native-previews/<app key>/` (`EXACT_DESIGN_NATIVE_CACHE` moves it): `state.json`, `build.log`, and the latest screenshot for each device, route and appearance. Readiness screenshots go to `.exact/native-previews/probe/`.

Measured with Ember on the development Mac: a cold build took 343 s and about 5.5 GB; a rebuild with no changes took 18 s; installing took 16 s.

Measured during capture-loop development on this 16 GB Mac with 4 devices × 4 routes, at load averages of 150–900 from the simulators themselves and other work. The old loop, which relaunched the app for each screen: cold 326 s, warm full refresh 313 s (about 20 s per screen), a refresh with no changes 313 s because it recaptured everything, and no single-frame refresh. The current loop: cold 210–255 s; warm full refresh 24 s with every touch runner up, 84 s on screenshots only, and up to 146 s while runners were failing to start; a refresh with no changes is instant ("up to date"); a single frame takes 4.4–7.2 s with the accessibility tree and 21 s on screenshots. One warm device takes about 3.5 s per screen with the tree; iPhone 17 alone captured 2 screens in 7.4 s. These runs used different readiness settings and system loads, so they are not a controlled speedup comparison. Four simulators make a 16 GB Mac swap: use fewer devices, or set `EXACT_DESIGN_NATIVE_READINESS=pixel` if touch runners fail to start.

`studio/native-previews.test.ts` tests the pipeline with a fake command runner, fake readiness and a fake clock. Its end-to-end test runs only with `EXACT_DESIGN_NATIVE_E2E=1` on a Mac with Xcode: it captures Ember's `/` and `/diary/add` on iPhone 17, captures them again warm, and checks that a refresh with no changes captures nothing. Run it from the repository root with `EXACT_DESIGN_NATIVE_E2E=1 bun run test`.

### macOS later

`tools/simulators.ts` keeps the platform steps behind `NativeTarget`. A macOS target would build with `mac` instead of `ios --no-install`, launch the `.app` once and open each route with its link (`open <scheme>://<route>`), size its window to the frame, and capture that window with `screencapture -l <window id>`; readiness would compare those window captures. The catalog would gain `platform: 'macos'` devices; the protocol already carries the device per frame.

### Expo Simulators

`tools/expo-sessions.ts` runs the drawer's **Test remotely** with [EAS CLI](https://docs.expo.dev/eas/simulators/), pinned as `EAS_CLI` and run with `bun x` (`EXACT_DESIGN_EAS_CLI` overrides it). Under the test launchers, `tools/expo-fixture.ts` answers instead and never runs EAS CLI.

- **Setup** (`POST /expo/setup` with `{project, token}`): `eas whoami` checks the token. `eas init --non-interactive --force` creates or links the project `exact-design-<app name>` in a link folder, `<cache>/<app key>/expo/project/`, which holds only `package.json` and `app.json`. The token is stored in `<cache>/<app key>/expo/token` with mode 0600; `account.json` keeps the account and project ID. An empty token removes both and stops the session. The token never reaches the studio, the workspace, or a snapshot.
- **Test** (`POST /expo` with `{project, device, route, run, action}`; `action` is `test` or `stop`): like `/native`, it answers with a stream of snapshots, and a new `run` token starts one job. The build is the native previews build (`AppPreviews.build`), queued with capture jobs. One session runs per app. `simulator:get` confirms that it is still in progress, and a different device stops it and starts another. `simulator:start --type agent-device --device <remote name>` limits the session to 60 minutes, or 15 idle. When the build signature changed since the last upload, the helper packs the `.app` as `app.tar.gz`, then `app.install` and `app.approveUrlScheme` it. EAS rejects `.ipa` and `.zip` archives. Each test opens `<scheme>://`, then `<scheme>://<route>`, with `app.openUrl`, as native captures do. Without a scheme, it uses `app.launch`. `tools/run.mjs` stops every session when `bun run dev` exits.
- **Open in Simulator** (`GET /expo/open?project&key&device&route`): starts the same test job and answers with a page (`tools/expo-open-page.ts`) that polls `GET /expo/status?project&key` and replaces itself with the session's URL when the job ends. Both require a random per-process key. The studio learns it only from the `open` link in `/expo` snapshots, a POST that the helper's origin check guards, so another site cannot start a session by linking to the helper. Contract links take only `_blank` or `_self` targets, so each click opens a new tab.
- **Watch**: while a session runs, the helper checks it with `simulator:get` every 20 s (`EXACT_DESIGN_EXPO_WATCH_MS`). An explicit stopped, errored or finished status clears it and reports "The cloud iPhone ended on expo.dev."; a failed check changes nothing. The fixture ends a session on `POST /expo/setup` with `{"mode":"end","project":…}`.
- **Snapshot**: `open` (that link without device and route), `configured`, `account`, `state` (`idle`, `working`, `error`, `unavailable`), `message`, `error`, `steps` (`build`, `session`, `upload`, `open`), `elapsed`, `estimate`, `running`, `device`, `url` (the session's expo.dev preview page), and `stale` (the app's source changed since the upload).

Each native device's `remote` field in `studio/devices.ts` is its Simulator name on Expo's runners. Measured with Ember and a warm build: connecting took 9 s; a first test took 72 s (37 s to start, 2 s to pack the 19 MB archive, 28 s to upload and install, 4 s to open the route); showing another screen on the running session took 3 s.

### Helper protocol

`POST /native` with a JSON body answers with `text/event-stream`. Each `data:` line is a complete JSON snapshot; the stream stays open and sends a new snapshot whenever anything in it changes, including a frame going stale after a source edit.

```json
{"project":"http://127.0.0.1:5174","run":"","capture":[],"frames":[{"id":"screen-7","device":"native-iphone-17","route":"/diary/add","appearance":"light"}]}
```

- `project` is the connected project's local origin. `device` is a catalog slug from `studio/devices.ts` whose platform is `ios`. `route` is the screen's route. `appearance` is `light` or `dark`; it defaults to `light`, and a screenshot is kept per device, route and appearance.
- `run` is `""` to report status only. A new non-empty token starts one capture job, building first when the inputs changed. Repeating a token the helper has already started reports that job and never starts it again; the studio sends a fresh token for each press.
- `capture` chooses what that job captures. Empty or absent (**Refresh all**): every listed frame that is not `ready`, so a frame already current for the build and its device is skipped; when every frame is current the job ends at once with "Native previews are up to date." A list of frame ids (**Refresh**): exactly those frames, captured again even when current. `capture` without a new `run` token does nothing.

```json
{"state":"working","phase":"build","message":"Building Ember for iOS…","error":"","done":0,"total":4,
 "frames":[{"id":"screen-7","state":"ready","shot":"http://127.0.0.1:5175/native/shot/<key>/<file>.png?v=1794540000000","width":1206,"height":2622,"capturedAt":1794540000000,"error":""}]}
```

| Field | Values |
| --- | --- |
| `state` | `idle` (nothing running), `working`, `error` (the last job failed as a whole), `unavailable` (no Mac, no Xcode, or no simulator runtime) |
| `phase` | `""`, `build`, `boot`, `install`, `capture` while `working` |
| `message` | One short sentence for the drawer's status line |
| `error` | The job's failure, or why native previews are unavailable |
| `done`, `total` | Frames captured in the current job, of those it will capture (skipped current frames are not counted) |
| `steps` | While `working` and past the queue: `build`, `device` and `capture`, each with a `label`, a `state` (`pending`, `active`, `done`, `skipped`, `failed`) and a `detail` such as `Compiling Rust · exact-apple · 43 crates`, `Up to date` or `1 of 2`. One step is active at a time; a step that has to wait for an earlier one again, as a capture waits for the app to launch, returns to `pending`. Empty otherwise |
| `progress` | `done / total` while capturing, otherwise -1. A build reports no fraction: cargo prints no total, and the SDK replays swift-build's `[n / m]` counts only after Swift finishes |
| `elapsed` | Seconds the active step has run. The helper sends a snapshot every second while a job runs |
| `estimate` | Seconds the last comparable build took (cold or incremental, from `state.json`), or 0 |
| `frames[].state` | `empty` (never captured), `queued`, `capturing`, `ready`, `stale` (a screenshot exists but the app's inputs changed since), `error` |
| `frames[].shot` | Absolute URL of the latest screenshot, or `""`. A `stale`, `queued` or `capturing` frame keeps its previous screenshot |
| `frames[].width`, `height` | Screenshot size in device pixels, or 0 |

Frame ids are echoed unchanged. `GET /native/shot/<key>/<file>.png` serves a screenshot from the helper's cache.

## Chat

The drawer streams a conversation from the helper (`POST /agent` with `{project}`) and acts on it with `POST /agent/action`. The helper keeps one conversation for each app address, in memory. These two endpoints accept only the studio's own origin, because they change source files; other helper endpoints accept any local page.

**Programs.** `codex app-server` and `claude -p` run on the person's own sign-in, with API keys removed from their environment, in an empty temporary folder. Their own tools, MCP servers and settings are off, so they act only through the studio's tools. Codex receives those as `dynamicTools`, which is part of its experimental protocol and may change between versions. Claude connects to a loopback MCP server that exists for that chat and answers only to its token. The helper looks for both programs on the terminal's `PATH` and skips the `node_modules/.bin` folders `bun run` adds, which can hold older copies.

**Edits.** `set_theme` plans token edits through the app's design server. `edit_source` replaces exact text. Both go through `writeChanges`, which compiles the whole batch before it writes any file. An answer's saves fold into one change set, and Undo merges it out with `git merge-file`. The selected element is followed to its new line, so it stays selected.

**Comparing.** Before an answer's first save, `tools/app-builds.ts` leases the app's current build from its dev server, which then keeps serving it. **Before** on the newest answer shows that build. On an earlier answer, or after an undo, `buildWith` copies the app's source into its `target` folder, takes out that answer's changes with the same merge as Undo, makes a dev build of the copy (`host/web-js/build.mjs --dev`, as the dev loop does) and leases it among the dev server's kept builds, which then serves it like its own. The card shows **Building…** meanwhile, and the build is released when the comparison ends. Switching to **Before** has each preview load the build in a frame over the page (`tools/compare-client.js`), and later switches only show or hide the frame. The earlier build reads the project's shared data and state as a guest and changes neither.

**Try a real turn** without the studio, with an app running. It edits that app's source and uses your plan:

```sh
bun tools/agent-chat.ts http://127.0.0.1:5174 "Make the cards a little rounder" --model claude/sonnet
```

**Timeline.** A finished answer becomes one timeline entry. The helper hands the studio a record with `ref`, a name for the change, and `kept`: the folder identity the change was made in and each file's text before and after, compressed together with Brotli (`packChange` in `tools/change-set.ts`). The two texts are nearly the same, so an edit to a 70 KB `app.contract` keeps about 20 KB. A change over 256 KB packed is recorded without `kept` and can't be reverted from the timeline. The studio saves the record in the project's `history.json`. A card's Undo or Redo sends a record with the same `ref`, and the studio changes that entry's `state` (`DesignHistory.mark`) instead of adding one.

**Revert** and **Reapply** in the timeline send the entry's `kept` back with `revert` or `reapply` on `/agent/action`, so the helper needs no memory of the conversation. `AgentChat.revert` unpacks and checks it, then takes the same path as Undo (`flip`): the project's identity, the folder the change was made in, unapplied design drafts, the `git merge-file` merge, and `writeChanges` for the whole batch. While the answer's card is still in the conversation, the card's own Undo runs instead, so the card and the entry show one state. A source that already matches is left alone and the entry takes the state it asked for.

The standard test suites use a scripted model and never contact a provider.

### Exact3 chat editing and undo

Run `bun run test:exact3:chat fixture` for a local Chromium check. It starts Studio and a disposable Ember copy on ports 5473–5475 (override with `DESIGN_PORT`). Only the model is scripted. The fixture asks Studio to rename the Water heading on Today and the Hourly component across files in one turn, then uses Undo and Redo in Chat. It checks multiline Markdown, literal fallback, keyboard focus on the diff, Page Down scrolling the diff without moving the conversation, and Before/After switching. A second turn changes Energy. Comparing the first answer must keep the Energy edit visible without writing either file. The check then undoes the second answer, clears chat, reloads Studio and reverts the first answer from Timeline. It checks both source and published preview throughout.

For a real turn, explicitly choose **one** of the following commands. Use a clean demo checkout. The selected program uses your signed-in account and plan. Its provider receives the prompt, route and theme context, and any source excerpts requested through Studio’s tools. The temporary folder protects your working files from edits. It does not redact the demo source.

```sh
bun run test:exact3:chat codex
bun run test:exact3:chat claude
```

The launcher offers only the requested provider, selects its first available model and limits the chat to the temporary Ember folder. It prints the model ID and each completed check. A missing sign-in or a reply without the requested edit cannot pass the check.

## Preview limits

The shared runtime supports the pinned Exact JavaScript development bundle and TypeScript request/reply data sources. Streaming sources, Rust sources, and native module operations need separate adapters. Unsupported bundles and browsers without SharedWorker retain independent state.

The bundle adapter resolves the runtime's exported name from its hashed chunk and supports both inline and separate TypeScript installers. It validates the runtime and installer before enabling sharing. Only the elected viewport runs scheduled tasks; other viewports still apply shared state and local navigation.

Preview adapters change served code without changing app source or the SDK. Apply is the explicit source-write operation. CSS classes alone cannot identify editable source because Exact deduplicates identical styles.

Workspace timeline entries retain document snapshots. Source entries retain patches, addresses, and file hashes, not complete application snapshots. Chat answers retain their changed files' text before and after, and are the only entries that can be reverted. Historical replay and rollback of other entries are not implemented.

## Benchmark canvas navigation

`bun run profile:canvas` measures pan and zoom with 30 live Ember previews. It copies the studio, its helper, and Ember under `.exact`, serves them on free ports, and leaves a running editor and its saved data untouched. Each trial starts a fresh Chromium, opens the setup link, waits for every preview, and fits all screens. It then records idle, pan, and zoom with a rendering trace for each.

Pan moves in one direction and back. Zoom sweeps from the fitted overview to 100% and back, pivoting on the canvas centre. Both send one wheel event per animation frame unless `--events-per-frame` says otherwise.

| Option | Default | Purpose |
| --- | --- | --- |
| `--variant name=ref` | `worktree=WORKTREE` | Studio version to measure: a Git ref, or `WORKTREE` for files on disk. Repeat to compare versions. |
| `--trials N` | 5 | Trials per variant. Variants alternate in ABBA order to cancel drift. |
| `--frames N` | 120 | Animation frames per scenario |
| `--events-per-frame N` | 1 | Wheel events per frame. The total pan or zoom stays the same. |
| `--dpr N` | 2 | Device scale factor |
| `--headed` | off | Show the browser. The default runs `--headless=new`, which does not present to a display. |
| `--out FILE` | `.exact/profile-canvas.json` | Report with every trial. `FILE.partial` is updated after each trial, so an interrupted run keeps its results. |
| `--traces DIR` | none | Save each Chromium trace |
| `--categories LIST` | none | Add trace categories, such as `disabled-by-default-viz.quads` |
| `--preview-css NAME=CSS` | none | Inject CSS into every preview of variant `NAME`, to test an effect's cost |
| `--reduce-effects NAME` | none | Hide blur and animations with **Preview effects** in variant `NAME` before measuring. Repeat for several variants. |
| `--zoom-levels LIST` | none | Also record idle and pan at each zoom, such as `0.25,0.5`, centred on the nearest preview. Each scenario reports how many previews were visible. |
| `--keep` | off | Keep the temporary copies under `.exact` after the run |

The summary reports, per variant and scenario, the median across trials of each trial's mean and p95 frame interval, and the spread of trial means. Frame intervals come from animation-frame callbacks on the studio page. The trace columns give the share of trace time the GPU main thread was busy, the share of compositor frames dropped or partly presented, and layerization time per frame. Each trial in the report also lists the busiest events on the GPU, renderer, and compositor threads.

Compare variants only when repeated runs of one version agree. Run benchmarks after other browser tests finish, and avoid other heavy work on the machine while they run.
