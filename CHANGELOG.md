# Changelog

Notable changes to Exact Design. Dated development entries summarize Git commit history, not versioned releases.

## Unreleased

### Added

- Set `blockUnmatchedFetch` in `preview-states.json` to reject unmatched browser fetches in fixture screens. Studio warns when it has no asset list and this also blocks static files. Live screens keep their normal network access.
- Reopen removed projects with their drafts and Timeline from **Removed projects** on Mac and web. In **Review screens and devices**, check missing routes and device changes, then keep the saved layout or start fresh. Studio checks the route list again before applying changes and keeps saved fixtures when their definitions are unreadable.
- Paste a running `exact dev` URL into web Studio on macOS or Linux to edit a local Exact3 app without restarting Studio. Studio verifies the source folder and checks for a changed server before writing.
- Open one or more local Exact3 web apps for editing with `bun run dev --project=../my-app` or `bun run mac --project=../my-app`. Repeat `--project` for each folder. Ember remains the web demo when no folder is supplied.

- `bun run dev:exact3:macos` opens the native Studio editor with a private workspace service. Studio restores saved screens and camera settings on the next launch. Mac and web Studio can preview the same project at once. Mac Studio verifies the project folder before native captures and Expo uploads. Quitting waits for Apply to finish or roll back and preserves saved chat edits and their Undo or Redo state in Timeline. It also cancels queued captures and model discovery, waits for chat providers to exit and stops simulator sessions.

- `bun run build:exact3:macos` builds a signed Studio shell with Lucide icons. It uses an inert data endpoint for local verification.

- The Exact3 Mac data probe now shows bold, italic, inline code and strikethrough in assistant replies. User messages, links, images and replies outside the reader’s limits stay literal.

- The Exact3 Mac view probe now shows Studio’s alignment lines and gap measurements. Toggle **Gaps** and **Move guide** to check both sides of a frame.

- The Exact3 macOS view probe now supports two-axis wheel panning and pointer-centered zoom with a pinch or Control or Command plus the wheel. Studio uses the same camera action on web and macOS.

- Run `bun run check:exact3:macos` to check the full Studio against the pinned macOS host. The [native view probe](docs/development.md#studio-data-on-exact3) can now load live Ember through its local bridge. Run `bun run test:exact3:macos` to exercise the full editor with temporary storage.

- Run `bun run test:exact3:mac-data` to try Studio’s workspace edits and live data updates in a signed Mac probe with temporary storage.

- Exact3 Studio shows an accent ring around the focused conversation or code diff. Press Page Up to read earlier replies and End to follow new ones. While comparing an earlier answer, only its After button advertises the B shortcut.

- Exact3 Studio can edit Ember’s imported chart and shared styles at their declarations. Apply, chat, Undo and Redo check related Contract edits and TypeScript signatures together. The inspector keeps the caller selected while imported styles rebuild. Live previews reload after web module, CSS and artwork changes and keep the last working build through compiler errors. Run `bun run setup:exact3` to update the SDK.

- Run `bun run test:exact3:chat fixture` to check chat edits, Undo, Redo and Timeline recovery on a disposable Ember copy. [Opt in to a real Codex or Claude turn](docs/development.md#exact3-chat-editing-and-undo) to exercise a signed-in provider.

- Connect local Exact apps to [built-in Studio previews](docs/development.md#published-studio-previews) without restarting the launcher. Run `bun run dev:exact3` and choose Projects. If the app starts later, click **Refresh screens** to load its preview.

- Run `bun run dev:exact3 --builtin-previews` to restrict [SDK-managed previews](docs/development.md#published-studio-previews) to the paired Ember app. Add `--preview-project=http://127.0.0.1:5174` for each additional local app you want to preview and switch between.

- Connect [published Studio and Ember](docs/development.md#published-studio-previews) with `bun run dev:exact3`. Inspect repeated items, preview drafts and share form edits across viewports on the Exact3 web renderer.

- Run the full [Exact3 Studio web release](docs/development.md#published-studio-previews) with `bun run dev:exact3`. Onboarding, canvas and full-screen previews use sandboxed live frames.

- Exact3 Studio chat formats assistant replies with bold text, code and lists while preserving user messages, tool steps and change controls. Rerun `bun run setup:exact3` and restart the launcher to use the updated reader.
- [Publish standalone Ember with Exact3](docs/development.md#standalone-ember-on-exact3) using `bun run publish:exact3:ember`. The experimental web build includes responsive navigation, sheets, live progress rings and activity charts. It uses separate browser storage.

- **Chat**. Ask for a change in words, from the selected element to a new theme for the whole app, and watch every screen update. Codex or Claude makes the change on your own sign-in, and each answer can be undone, redone or compared with the app without it. Every answer is one entry in the timeline, marked Applied or Reverted, and **Revert** there takes it back even after a new chat or a restart of `bun run dev`; undoing and redoing change that entry's state and never add entries. The number beside the send button is the tokens the conversation has used, with an estimated price for Claude. Open it with the speech bubble in the bottom toolbar, or press C.
- A native macOS studio. Run `bun run dev` and your app, then `bun run mac`. It has the web studio's canvas, live previews, app editing, plan view, regions, tooltips and number fields, with native menus and dialogs. It keeps its own workspaces, and changes made to an app's data in its previews last until you quit.
- Projects. Each app you connect has its own workspace, with its own screens, layout, camera, drafts and timeline. The project menu under the project name lists them: choose one to switch, **Project settings…** to change the shown project's connection, or **Connect another app…** to open another app in its own workspace. Each tab's address names its project, so two tabs can edit two apps side by side.
- Screens whose routes the app no longer lists are flagged in the Screens panel and show why on the canvas instead of the app's not-found page. **Remove** deletes them in one undo step.
- Onboarding when you connect an app. Connecting from **Project settings…** or **Connect another app…**, or opening a setup link, shows the app's screens with a live preview, the test data its preview states use, and the devices to start with, beginning with iPhone Pro Max. While a preview gets ready, the last screen stays in view with a **Loading…** indicator, so a dialog never flashes the screen below it. After **Add screens**, the canvas shows **Loading screens** until the new previews are ready. **Test data** lists each state with what it changes, shows the shared answers and store values once with the file each comes from, and marks blocked addresses as intended. You can change the devices' sizes before adding them, such as a 440-point Phone for an app that needs a wider screen. **Connect only** connects without adding screens.
- **Review screens and devices…** in the project menu opens onboarding again for the shown project, with its screens and devices chosen. Change the choices and click **Apply** to add and remove screens and devices to match, in one undo step. Screens you drew, and routes onboarding doesn't list, stay.
- Workspace devices. Each workspace keeps its own size for each device: change Phone once in **Devices** beside **Tidy up**, or **Devices…** in the menu, and every Phone viewport follows, along with screens you add later. Add a device to every screen, or remove one everywhere, in one undo step.
- Preview states: show screens that need a server with fixture data instead. Declare states in `preview-states.json` beside the app's `app.json`, each a route with the answers its requests get and the store values it starts with, and reuse the answers your test file already declares. Start the studio with `EXACT_DESIGN_APPS` naming the app's directory. Each state appears under Available screens with a **Fixtures** tag, and setup links and **Add all** add them in place of the plain routes they cover. A state preview signs in, opens records and shows empty or failing responses without a running server, keeps its own store, and settles its animations.
- A size filter under the Screens heading. Choose **Phone**, **Tablet** or **Desktop** to see only the viewports of that size on the canvas and in the Screens list; **All** shows every size again. Previews of the other sizes stay loaded out of sight with their looping animations held, so switching between sizes shows them at once instead of starting every app of that size together. A tidied workspace lines the matching screens up left to right, in the order of the Screens list, and fits them in view. The choice is saved with the workspace and is not an undo step.
- Focus a group in the Layers tree. Hover a layer that holds others and click its focus button, or right-click an element on the canvas or in the tree and choose **Focus in layers**. The tree then shows only that group, indented from the group itself, so deep nesting reads clearly again. A path above the tree goes back to the parent group or to all layers. Selection and preview highlights work as usual. Selecting an element outside the group widens the focus to a group that holds both, and if the group leaves the page, the tree shows its nearest remaining parent.
- A layout menu beside **Tidy up** in the Screens panel. Choose **Single column** or **Collage**, each described in a line under its name, to arrange the canvas at once; the menu marks the current layout, works from the keyboard, and the studio remembers the choice for later tidies and loading previews. The `layout=collage` address option still selects the collage when a page loads.
- A collage arrangement for demos: add `layout=collage` to the studio's address, and **Tidy up** and setup links pack screens into columns so the workspace fits one view. Each screen's viewports stay side by side.
- **Plan view** in the bottom toolbar (⇧P). Canvas previews become line plans: surfaces as outlines with their corners, text as bars that follow each wrapped line, icons and inline SVGs as their outlines, and photos as crossed boxes. Progress bars and rings keep a light tint so their values stay readable. Lines stay one pixel wide at every zoom. The plan uses paper and graphite in light mode and a blueprint in dark mode, following the screens' theme, and the setting is remembered. Selection, spacing labels and app editing work as usual.
- Plan view options, in the arrow beside the plan view button. **Layout boxes** (⇧B) outlines the rows, columns and other containers the app never paints. **Readable text** (⇧T) shows the app's own words in place of the bars. Both are remembered.
- An **Appearance** menu beside the zoom controls sets light or dark for the studio and, separately, for your app in canvas previews. Each can match the system, and both are remembered. Plan view follows the screens' choice.
- Regions. Shift-drag over a screen to measure everything inside the rectangle: padding, gaps and margins in the spacing colours, sizes, corner radius and the region's own size. Rows with the same structure are labeled once and marked ×N. **Copy** puts the region's spec on the clipboard as an outline of its layers. Alt+A measures the whole screen under the pointer, and Escape or a click outside clears the region. Regions work with or without plan view.
- Precise number editing. In the inspector, ↑ and ↓ step a value (Shift by 10, Option by 0.1) and keep its unit, dragging a field's letter or icon scrubs it, and math such as `16*2` evaluates on Enter. Canvas spacing labels can be dragged to adjust padding, margins and gaps.
- Hold Option (Alt) over another element to measure the distance from the selection to it, or to each edge of its parent.
- Theme colours in the inspector. Colour fields show the swatch of their theme token, such as `ember`. The swatch opens a picker that lists the app's theme colours first, with a custom value below, and raw colours that are not theme tokens are flagged.
- A 3×3 alignment grid for flex containers that sets both axes as one change, and Hug, Fill and Fixed sizing for width and height.
- Native iOS previews. The **Native preview** drawer shows the selected screen as the app's native build renders it in the iOS Simulator, with its UIKit tab bar, sheets and Liquid Glass controls, on iPhone SE, iPhone 17, iPhone 17 Pro Max or iPad Pro 11 in light or dark appearance. Open it from the bottom toolbar, the screen's inspector or the canvas context menu. The canvas keeps the editable web frames, so you can edit the app with the drawer open. **Refresh** builds the app when its source changed, opens the route through its deep link and captures it; **Refresh all** captures every connected screen whose screenshot is missing or stale. While it works, the drawer lists the build, simulator and capture steps with a timer, the crate being compiled, capture progress, and the last build's duration. It notes when unapplied draft edits are not yet in the native build, and shows stale screenshots and errors such as missing Xcode or low disk space. Refreshes keep the app running between captures and reuse current screenshots and builds.
- **Test remotely** on [Expo Simulators](https://docs.expo.dev/eas/simulators/) from the Native preview drawer. Connect an Expo access token once per project. Then one click builds your latest saved code, starts a cloud iPhone, uploads the app and opens the selected screen. **Open in Simulator** then shows the selected screen on the running iPhone in a new tab, in a few seconds, and uploads a new build first when your code changed. Sessions stop with **Stop**, after 15 idle minutes, or when the studio stops.
- Ember opens any route from a `web+ember://` link, and the first native build records its iOS host in `app.json`.
- Setup links accept `show`, a list of screen names or routes that start visible. The link still adds every screen, but the others start hidden and don't load their previews. The Ember link printed by `bun run dev` shows Today, Welcome and Onboarding Goal.
- An MIT license and open-source project files: a contributing guide, a security policy, a code of conduct, issue forms, and a pull request template with before-and-after screenshots.
- Tooltips for every icon button. They appear quickly on hover or keyboard focus, show the keyboard shortcut, and explain what the button does.
- Hide screens and individual viewports with the eye button that appears when you hover a row in the Screens panel, or from a viewport's context menu. Hidden frames leave the canvas, stop loading their previews, and are skipped by hit testing, snapping, and **Fit all screens**. Visibility is saved with the workspace and can be undone.
- A loading veil over the canvas when the page opens. It hides the canvas from the first frame, counts live previews as they render, then fades out so the screens appear together. Fast loads show only the empty canvas, workspaces without visible live previews skip it, a click or **Edit app** dismisses it, it leaves on its own if loading stalls, and it returns only when onboarding adds screens.
- **Preview effects** beside the zoom controls. Its popup shows or hides backdrop blur and CSS animations in canvas previews, each on its own. Hiding blur lightens panning and zooming on a busy canvas; hiding animations keeps the GPU nearly idle while the canvas is still. Full-screen Preview is unchanged, and both settings are remembered.

### Changed

- Exact3 is now the only supported SDK. Run `bun run setup` and `bun run dev` to start Studio and Ember together on ports 5273 and 5274. Use `bun run mac` for native Studio.
- Removed the Exact 2 editor, demo launchers, Waymark, Lumen and the single-workspace importer. Old project servers no longer provide source editing. Existing workspace files are left untouched. [Prepare your drafts before upgrading](docs/use-the-studio.md#upgrade-from-exact-2). Blank screens export Exact3 Slate.

- The Exact3 Mac view probe shows Studio’s progress pulse beside **Toggle live Ember**. The bar stays still with Reduce Motion enabled.

- The Exact3 Mac view probe uses Studio’s **Align** and **Gaps** segments to switch guide modes. Both are disabled while the preview is hidden.

- Exact3 Studio keeps tree actions visible on macOS and uses the system focus ring. On the web, keyboard focus reveals row actions and uses a system outline in forced colors.

- Exact3 now uses `expo/exact` at `e4fd9cbfe`. Studio edits and web publication now accept [type-only imports from local TypeScript files](https://github.com/expo/exact/issues/4611). Rerun `bun run setup` and restart the launcher. For WebKit checks, install the browser from the new SDK as described in [development setup](docs/development.md#exact3-development).

- Setup fetches the pinned SDK from `expo/exact`. Exact3 uses a project-local checkout by default. Set `EXACT3` to opt into a matching checkout elsewhere.

- Updated Exact3 to `fa6a2bcc0`. Studio runs both the web check and compiler before saving edits, including when a removed resource leaves an extra TypeScript export. If the signature tools are missing, Studio blocks the write and explains how to restore them. Rerun `bun run setup:exact3` and restart Studio.

- Updated Exact3 to `c1ab411d2`. Exact3 now publishes the full list of declared preview origins directly. Rerun `bun run setup:exact3` and restart the launcher. [Studio previews](docs/development.md#published-studio-previews) now use SDK iframes and discover local Exact apps by default. For direct web URLs, restart with `--module-previews`.

- Exact3 development, builds and tests now use the SDK web publisher for both apps. Rerun `bun run setup:exact3` and restart the launcher. The original SDK commands are unchanged.

- Exact3 Studio draws frame labels, selection handles and snap guides through a shared web module. It redraws them when the canvas changes size, fonts load or the window moves between displays.

- Exact3 Studio fades the loading overlay as soon as previews are ready. The canvas accepts input during the fade, and reduced motion skips it.
- Exact3 Studio now mounts its preview controls through the web module. The published test screen checks light and dark themes and pressed colors for layer rows, toolbar buttons and timeline chips.
- Exact3 Ember uses the SDK’s icon helpers. Activity charts stay editable and keyboard focus stays in place on resize. Rerun `bun run setup:exact3` and restart the launcher after updating. Each SDK revision now builds in its own directory.
- Standalone Exact3 Ember now dims the page behind Add Food and Log Workout. Rerun `bun run setup:exact3` after upgrading. Setup can fetch the pinned SDK without switching your sibling Exact3 checkout.
- [Exact3 Studio](docs/development.md#studio-data-on-exact3) now uses declared sources for project data, edits and live previews. Existing workspaces reopen on the same origin. Rerun `bun run setup:exact3` and restart the launcher. The web studio needs service workers and local storage enabled.
- [Exact3 Ember](docs/development.md#ember-data-and-publication) saves journals in IndexedDB across web builds on the same origin. It imports earlier preview and published journals, lets you choose between different copies, and keeps simultaneous edits from overwriting each other. Rerun `bun run setup:exact3` to install the TypeScript driver.
- Switching projects shows **Loading screens** while the project's previews load, then shows them together, as when the page opens. A project with no previews to load opens at once.
- Apps are identified by their folder, read from Exact's local editing API, not by their address. An app that moves to another port keeps its workspace. When a different app answers at a project's address, the project's screens pause, editing is refused, and the running app can open in its own workspace. Work saved before identities were checked, or an address that cannot be verified, waits for you to confirm or start a new workspace before an app is tied to it.

- A setup link for an app without a workspace, or whose workspace has none of its screens, opens onboarding instead of adding every screen at once. Add `&skip=1` to keep the instant setup, as scripts and tests do.

- Compress Waymark artwork to WebP at its original dimensions, with lossless ornaments and transparency. Art regeneration includes the compression step.

- Upgrade the pinned Exact SDK from `114bb88f` to `32f79aa8`. Migrate theme files and the local editing protocol from Tamber to Forma, including compiler validation and preview fixtures. The SDK now uses Rust 1.99.1 and includes web transform-layer promotion, navigation fixes, and native rendering updates. Connected apps must use the Forma editing API.

- While editing an app, Escape clears the selected element, from the canvas or the studio, and inspection continues. With nothing selected, Escape finishes editing. The inspector also has a **×** beside the selected element's name.

- Below 15% zoom, canvas previews pause looping animations as well as dropping backdrop blur. Each animation waits at its current frame and continues from it once you zoom above 18%, so a zoomed-out canvas no longer keeps the GPU drawing every frame: with 30 Ember previews at rest, the browser's GPU process went from about half a processor core to idle. Animations that end by themselves still finish, and full-screen Preview is unchanged.

### Fixed

- Capture explicitly registered local iOS apps from web Studio with the pinned simulator linker. Refresh recovers after a helper restart or an app replacement. Concurrent launchers use separate simulators and capture caches, even for the same project. Refresh checks the current appearance even when the app is already running. Stopping the launcher shuts down simulators it booted. See [native preview setup](docs/development.md#native-ios-previews). Stopping a refresh midway keeps the last saved frames intact.
- Mac Studio now scrolls long chat replies into view as they arrive. Scroll up to read earlier messages, then scroll to the bottom or send a message to resume following.
- Canvas samples now limit virtualized Exact lists as rows mount, even when their estimated and actual row heights differ. Auto height expands flexible lists inside fixed-height columns to show the selected rows.
- Removing the open project now clears its selected Timeline entry when Studio switches workspaces.
- Studio asks before switching to a saved app that takes over another project’s address. Canceling keeps both workspaces and their drafts unchanged. If the server changes while the prompt is open, choosing **New workspace** cannot rename or switch to a saved project.

- Ember previews with fixture data no longer share unsaved form fields with live previews.

- Mac Studio now records new Timeline entries with the actual date and time. Existing entries are unchanged.

- Selecting a layer in Mac Studio keeps its inspector fields available after the canvas has been idle in the background.

- Mac Studio no longer shows a thin light line along the right or bottom of dark canvas previews at fractional zoom sizes.

- Zooming the Mac Studio canvas now preserves the device’s page layout, so labels stay in proportion at low zoom and text stays sharp when magnified. Zooming in and out preserves the scroll position of responsive pages and nested panels.

- Mac Studio centers the selected frame’s size badge and hides crowded badges and titles until there’s room for them.

- Mac Studio now uses each canvas layer’s text color, font size and corner radius. Text on a white artboard stays readable in dark mode.

- In Mac Studio, dropdowns show their choices, Chat and Native preview open, and Preview fills the editor window. Use Escape or the close button to return to the canvas.

- On narrow screens, Studio keeps the screen list above the setup preview and uses an icon for the project menu when the inspector leaves too little room for the name.
- Web Studio hides canvas titles and dimensions that would cover nearby frames. Fit leaves room for floating controls.
- Native preview explains when a web build cannot run on iOS and hides unavailable capture and Expo actions.
- Web Studio opens the Single column and Collage menu beside the Tidy up arrow. Other dropdowns stay next to their buttons and flip above them when there is more room.

- Exact3 Studio spaces the bottom toolbar icons evenly and moves zoom controls above the toolbar when the canvas is narrow.

- The Exact3 Mac editor centers the canvas toolbar and moves zoom controls above it when space is tight. Chat and Native preview leave room for both bars.

- Full Exact3 Studio now passes `bun run check:exact3:macos` after a fix to the spacing labels’ borders.

- In Exact3 Ember, tabbing to Search foods now highlights the entire field, including its icon, in the app and in Studio Preview.

- Exact3 Ember previews keep the selected meal, date and search field in sync when a single action changes them together on the new SDK.

- Exact3 Ember lets you choose a readable journal when another saved copy is damaged. You can retry a failed open or refresh without reloading. Ember keeps the original copies intact.

- In Exact3 Studio Preview, closing Ember’s Add Food or Log Workout sheet in WebKit restores the previous screen address and keyboard focus. In Chrome, Forward can reopen a dismissed sheet even when returning to the previous screen takes several frames. Ember buttons now use the app’s accent color for keyboard focus.

- Exact3 Studio now responds to keyboard shortcuts for Select, Pan, Plan view, Chat, Undo, Redo and Save, including on non-Latin layouts. Undo, Redo and Save still work when their buttons are hidden in narrow windows. Text fields keep their normal editing keys.

- Exact3 Studio keeps the inspector selection after **Apply to code** when Ember takes more than 15 seconds to rebuild.

- Studio now discovers local apps entered in **Preview URL** and shows restart options when a preview cannot be registered.

- Exact3 Studio focuses the setup heading, keeps the editor visible but inactive behind it, and restores monospaced text for routes, paths and diffs.
- Studio now explains how to open remote and LAN previews when running with Exact3 discovery.
- The Exact3 chat drawer keeps the latest reply in view after Studio reloads to connect a new local project.

- Full-screen Preview in Exact3 Studio now keeps keyboard focus out of the editor. Escape from Close Preview dismisses the dialog and returns focus to Preview.

- Reopening Exact3 Studio at its root address after restarting `--discover-previews` keeps the live preview when Studio restores the saved project key and layout, including Collage.

- Onboarding previews now use the same bridge as the canvas when a local app address includes an explicit HTTP port 80 or leading zeros in the port.

- Opening an Exact3 Ember link to Add Food or Log Workout now focuses the sheet title once the journal loads. Embedded previews leave focus in Studio.
- Exact3 Studio waits for the workspace before accepting input. If storage is unavailable, the editor shows a readable error instead of an empty project. Rerun `bun run setup:exact3` and restart the launcher for the updated SDK.
- Tab skips closed menus in Exact3 Studio. Opening Appearance makes its controls reachable, and Escape returns focus to the button.

- In Exact3 Ember, Tab visits the navigation strip once and returns to the selected screen on re-entry. Home and End move focus without switching screens. The food and workout sheets expose their visible titles as accessible names.

- Exact3 Studio identifies the component that defines a selected element inside a shared template. Hover its source location to see where the component was called.

- Exact3 Studio's tree and Plan options buttons and Ember's Activity link are easier to tap. Ember keeps the underlying screen visible and inactive on direct sheet links. Opening Add Food or Log Workout moves focus to its heading. Icons, tab corners and sheet shadows match the original web app more closely.

- In Exact3 Ember, Tab visits each radio group once and the arrow keys move focus and selection together. Studio's preview selectors and Ember's tab dividers now match the original web controls more closely.

- Exact3 Studio carries camera position, themes and other preferences across the renderer upgrade. Rebuilding Ember keeps each live preview on its current screen.

- Published Ember previews keep Auto height for every list sample and preserve canvas settings in **Before**. Opening another meal clears the previous search across viewports.

- Published Exact3 Studio restores middle-button panning, wheel input from previews and Plan view. Scrolling the chat or native drawer leaves the canvas in place, and context menus keep their position when the window resizes.

- Exact3 Studio flips right-click menus near window edges and keeps them on screen as actions change. Escape cancels a held right-click without exiting Edit mode and returns focus to the source button or canvas when a menu is open.

- Exact3 Studio keeps your place when you scroll up during a streaming reply. Sending or queuing a message brings the latest reply back into view. **Copy Contract** now uses Exact3’s clipboard adapter.
- Exact3 Studio can select individual rows in reused preview components, even when two copies use the same row keys. The first click after entering Edit mode waits for the preview's layer tree.
- Exact3 Ember keeps replacement meals safe from stale deletes in other tabs. The import screen highlights differences between similar journals, and save errors stay on the screen where the change started.
- In the Exact3 preview, sheets prevent edits to the screen behind them. Ember returns to the tab that opened a sheet, keeps dismissed sheets out of Back navigation and separates the Reset and Cancel controls.
- Exact3 Studio restores workspaces after a hard reload and keeps context menus on screen. Source edits can use `split()`, and the editor reports unsupported preview calls before saving.
- Canvas previews load their data again after an edit is undone. Returning to an earlier build left some screens without it.
- Native previews stay current when the first build generates `app.contract.d.ts`.
- Onboarding previews load when the project URL ends in a slash.
- Selecting an element while editing an app outlines it only on viewports of the same screen. Outlines no longer appear over unrelated screens, and Escape removes them with the selection.
- Switching between **Phone**, **Tablet** and **Desktop** keeps every screen of the chosen size in view. Screens that grew as their previews loaded could end up outside the canvas, most often after switching twice in a row. The canvas now pans and zooms smoothly to the new size.
- Opening a project whose app server isn't running no longer fills the canvas with error pages. The studio checks the project's address when you switch to it, pauses its screens, and says the app server isn't running, with a button to check again. It checks again every few seconds by itself, and the screens load under **Loading screens** once the app starts.
- Opening a setup link for another app no longer adds its screens to the current app's workspace, and reopening the first app's link no longer leaves the other app's screens as "Not Found" frames.
- Two studio tabs on different projects no longer overwrite each other's workspace, drafts or timeline.

- Selected and active controls keep their colour on hover. The active toolbar tool, selected icon buttons, selected layer and screen rows, timeline points and selected segments no longer turn the neutral grey under the pointer. Hover shades the selected colour instead, pressing shows a deeper shade with readable text, and a selected segment gains an edge. Pressing a row or timeline point no longer fades its text. Keyboard focus on a tool adds a band in the panel colour inside the ring, so it stays visible on the blue fill. A keyboard-focused menu row has a ring that sets it apart from the row under the pointer, and menu shortcuts are easier to read.

- Panning a canvas with many screens no longer turns part of the canvas white or drops elements from screens. The browser was asked to keep every moving preview at full display resolution, which at 32% zoom is ten times the pixels in view and exceeded its tile memory (about 800 MB against a 512 MB budget with 30 Ember previews; now about 150 MB). Previews are drawn for the zoom the canvas rests at, so text is sharp above 100% instead of blurred, and zooming out no longer keeps zoomed-in textures. A zoom gesture keeps its textures between steps of one and a half times, and animated backgrounds are redrawn at the new size once the zoom settles.
- Loading a workspace no longer fills the browser console with `409 (Conflict)` errors. Each preview reported to the helper before its app had started, so the helper refused the preview's size, spacing and draft messages until the next report named the app's plan: about 110 refusals in the first two seconds with 30 Ember previews. A preview now reports its plan before it sends feedback for it. One refusal can remain per load, when a message sent just before the app starts arrives after the report.
- Canvas previews no longer read their whole layer tree every 400ms. They read it again only after the page changes: on the next report while **Edit app** is on, and at most every four seconds otherwise. With 30 previews the reading took about a sixth of the studio's main thread at all times.
- Canvas previews no longer upload their layer tree to the helper every 400ms. A preview sends its tree only when it changes, and otherwise a small report every 1.2 seconds to stay live. With 30 previews the repeated trees were about 3.3 MB/s of uploads at idle.
- Canvas previews of an app with a looping animation no longer keep the studio's main thread busy while the canvas is still. Exact's development frame recorder ran in every preview for as long as any animation played, and restyled the preview on each frame. Canvas previews now leave it off; full-screen Preview and the app's own page still record frames. With 30 Ember previews at rest, the studio's renderer process went from 33% of a processor core to 16%.
- A canvas with many previews of one project loads with less work. Each preview that joined announced its starting values to every other preview, even when the shared state already held them all, and each of those previews then ran an update for nothing: 870 of 900 deliveries with 30 previews, growing with the square of the preview count. Only previews with something to apply now hear about it, and a joining preview no longer checks every millisecond for its app to mount. The loading veil cleared in 3.4 seconds instead of 4.7 with 50 Ember previews, and in 2.5 instead of 2.7 with 30.
- Zooming a busy canvas across 15% no longer stalls. Crossing the low-detail threshold restyled every preview in the same frame, in the middle of the gesture. With 30 to 50 Ember previews the longest frame of such a zoom was 67 to 83ms and is now a single frame. The canvas now changes detail once the zoom rests, one preview per frame, and during a gesture sends each zoom step only to previews that draw with it: all of them in plan view, otherwise those showing a region.
- Canvas previews without draft edits no longer check for a rebuilt app ten times a second. The check now runs only while a preview shows drafts. With 50 Ember previews at rest, the studio's main thread runs about a quarter fewer tasks at fit zoom and half as many at 100%.

- Tidy up in a single column places hidden screens below the visible rows, as the collage does, instead of leaving gaps between visible screens. Setup links with `show` lay out the screens they hide the same way. Layout choices after setup links and bulk adds share their undo step. Later measurements update displayed positions without adding undo or timeline entries.

- Canvas previews show the first five repeated list rows by default, with per-viewport choices for 10, 20, or all loaded rows. Preview keeps the full scrollable app, and tidied screen rows stay separated as late content loads.

- Setup links fetch current screens when another app takes over the same local server URL, instead of reusing the previous app’s cached screens.

- Grouped draft edits roll back on failure and undo both alignment axes even at the history limit. Number scrubbing preserves valid negative values, alignment follows reversed flows, and Fixed sizing accounts for padding and borders.

- The inspector's **Flow** shows the direction an element renders when its source leaves `flex-direction` unset. A button or row laid out as a row read as Column.
- Draft previews of a theme colour named like a CSS colour keyword, such as `AccentColor`, show the theme's value. The preview showed the browser's system accent instead.
- Clicking the selected element again no longer hides its spacing overlay.
- Every gap in a selected flex container now shows its value on the canvas, not just the largest one. Hovering any gap highlights all the gaps that share that value. While you edit one, the others show the new value as you type, and the tooltip says how many gaps it changes.

- Native refreshes retain the pre-build source signature, retry failed Xcode checks, and serialize jobs across projects. Shutdown waits for accessibility cleanup and skips queued work. Projects sharing a bundle ID reinstall the correct build when switching. Capture errors keep the previous screenshot visible and show details in the inspector.
- Windows setup now points to the supported Ubuntu/WSL2 workflow and rejects native execution before starting SDK builds or the helper.
- Preserve resource identity across launches while still passing the page timestamp to the data sources. Loading-indicator frames use stable keys, and spacing labels and draft-count badges scale with browser text settings.

- `bun run setup` now builds the Contract compiler. On a fresh clone, Apply and the source-writing tests failed until it had been built some other way.
- Prevent a tooltip popover error when focus returns to a control as a context menu closes.

- Two studio pages open at once, such as two tabs, no longer overwrite each other's preview readiness, sizes, and editing state. Each page now scopes its frame ids.
- Refresh selection outlines after spacing drafts change or are removed, including repeated elements shifted by padding or gaps.
- Reduced canvas layout and label-measurement work during pan and zoom, and kept live previews on compositor layers as the camera moves. Overview navigation with many visible previews remains limited by browser rendering.

### Changed

- Spacing overlays are colored by kind: green padding, dashed orange margin, and hatched magenta gaps. Padding, Margin and Gap rows in the inspector show a matching color dot. The selected element's margins now appear on the canvas and can be edited there like padding.
- Upgrade the Exact SDK from `336a059f` to `114bb88f`, including upstream fixes for development reloads, canvas rendering, and native builds. Adapt shared previews to the SDK's split runtime bundles so controls and data still synchronize across viewports.
- Screen discovery no longer lists a protocol handler's landing route, such as Ember's `/open`, as a screen.
- `test:ui` and `verify` now use isolated source copies and private ports, preserving running studio sessions and retaining verification logs.
- Below 15% zoom, live canvas previews omit backdrop blur, which is only a few pixels wide at that size. Idle and pan with many visible previews no longer re-render each blur on every frame.
- Shortened the root README and separated usage and development documentation.
- Added repository-wide agent instructions, PR title and description requirements, a PR template, and a changelog maintenance convention.

## 2026-11-12 development

### Added

- Device presets and sets for phone, tablet, and desktop comparisons.
- **Add all** for discovered routes, **Tidy up** for frame arrangement, and setup links that connect a project and add its screens.

### Fixed

- Frame loading and automatic layout as previews load.
- Modal previews retain their device height.

Changes: [PR #3](https://github.com/diegoag64/exact-design/pull/3).

## 2026-11-11 development

### Added

- Local app inspection, a Layers tree, and source-backed layout, spacing, appearance, and literal text edits.
- Persistent design drafts with live previews, explicit Apply, source conflict checks, and compiler validation.
- Draft review grouped by file, with individual change reverts.
- Linked property controls, property additions, explicit expression overrides, and a persistent design timeline.
- Workspace autosave, automatic preview height, shared app state, and a shared preview connection.
- Linked hover highlights across viewports of the same page.
- Ember, the calorie and activity tracker demo. Morrow remains a test fixture.

### Changed

- Rebuilt the studio around Figma's UI3 layout with shared controls, semantic tokens, Lucide icons, and context menus.
- Organized inspector properties and added timeline action icons.

### Fixed

- Canvas navigation during app inspection and offscreen layer selection.
- Inspector identity and selection restoration after preview reloads.
- App data stalls across multiple previews.

Changes: [development commits](https://github.com/diegoag64/exact-design/compare/01f0b6d...38a2e10), including [PR #2](https://github.com/diegoag64/exact-design/pull/2).

## 2026-11-10 development

### Added

- Initial canvas editor with editable layers, undo, and Contract export.
- Multiple screens, linked viewports, responsive width constraints, and frame snapping.
- Live app previews, project connections, named routes, and route discovery.
- Persistent sidebar visibility controls.

History: [initial development commits](https://github.com/diegoag64/exact-design/commits/01f0b6d).
