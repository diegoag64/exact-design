# Use the studio

Start the editor with the [README setup commands](../README.md#run-locally).

## Connect your app

1. In your Exact app directory, start its development server with the editor port allowed:

```sh
EXACT_TOOL_PORT=5173 bun exact.mjs web --port 5174
```

2. In the editor, click the project name above Screens and choose **Project settings…**.
3. Enter a project name and `http://127.0.0.1:5174`, then click **Connect**.
4. Set up the app in the onboarding that opens:
	- **Screens** lists every screen the app declares, with a live preview of the one you click. Clear a screen's check to leave it out. Screens backed by [preview states](#preview-screens-with-fixture-data) have a **Fixtures** tag. A route that a state also opens is marked **Live** and starts unchecked, because without a server it may show only a sign-in screen.
	- **Test data** reviews what the preview states use. The left side lists each state with what it changes: an answer it replaces or adds, an address it blocks, or a store value it sets or starts without. A state with no changes shows **Shared data only**. The right side shows once what every state starts with: its store values, its answers grouped by server, and the addresses blocked on purpose, each with the file it comes from. Hover a line for the full address and response. The tab is read-only: edit the named file, then click **Refresh screens**.
	- **Devices** chooses the devices every screen starts with, and their sizes. Without a `viewports` setting it starts with iPhone Pro Max at 440 × 956, which fits apps that need a phone wider than 400 points.

	While a screen's preview gets ready, the last one stays in view with a **Loading…** indicator, so a sheet or dialog never flashes the screen below it.
5. Click **Add screens**. The canvas shows **Loading screens** while the new previews load, then shows them together. **Connect only** connects the app without adding screens, and the close button leaves it unconnected.

Click **+** beside Screens later to add a discovered route with its viewports. Use **Add all** to add routes that are not already on the canvas. For a dynamic route, replace parameters with a real path, such as `/note/7`. Use **Refresh screens** after adding routes to your app.

A setup link opens the same onboarding with the app and its choices filled in:

```text
http://127.0.0.1:5173/?connect=http://127.0.0.1:5174&name=Ember&viewports=Core
```

Replace the app URL and name with your own. Set `viewports` to a device preset or a set: `Core`, `Apple%20devices`, or `Every%20size`. A link opens its app's own workspace. The first time, or while that workspace has none of the app's screens, it opens onboarding; closing onboarding leaves the app unconnected, and opening the link again offers onboarding again. Once the workspace has the app's screens, the link opens it as you left it. To add every screen without onboarding, as scripts and tests do, add `&skip=1`. With `skip=1`, `show` takes a comma-separated list of screen names or routes that start visible, such as `&show=Today,/welcome`. The link still adds every screen, with the hidden ones placed below the visible ones; show the others from the Screens panel. A link with a different `show` list sets which screens are visible again. If setup fails, start the app and click **Retry**.

If a preview is blank, use `127.0.0.1` for the editor URL and restart the app with `EXACT_TOOL_PORT` matching the editor port. Keep the app server running.

## Work on several projects

Each app you connect is a project with its own workspace: its screens, layout, camera, drafts and timeline. Projects never share a canvas.

- Click the project name above Screens to open the project menu. Choose a project to switch to it. The project you leave keeps its camera and everything else. The canvas shows **Loading screens** while the project's previews load, then shows them together.
- **Connect another app…** opens a new app in its own workspace, starting with onboarding. A setup link for another app does the same.
- **Project settings…** renames the shown project or changes its address. Entering the address of an app that already has a project opens that project instead.
- **Review screens and devices…** opens onboarding again for the shown project. Its screens and devices start chosen. Check a screen to add it, clear one to remove it, and change the devices or their sizes, then click **Apply**. The changes are one undo step. Screens you drew, and routes onboarding doesn't list, stay as they are.
- Each tab's address names its project (`/?project=…`). Open two tabs to work on two apps side by side; reloading a tab keeps its project. A tab opened without one shows the project you opened last.

The studio identifies an app by its folder, which Exact's local editing server reports, not by its address. An app that restarts on another port keeps its project. If a different app answers at a project's address, the studio says so: the project's screens pause, editing is refused, and **Open** opens the running app in its own workspace. Click the refresh button in the notice to check again. If nothing answers at a project's address, the notice says its app server isn't running and each screen waits instead of showing an error page. The studio checks again every few seconds, and the screens load once you start the app. A setup link or **Project settings** that points at an address where another app's project ran asks before opening the new app in a **New workspace**; × cancels and leaves everything as it was.

Two cases need your choice before the studio ties an app to saved work:

- **Saved before identities.** Projects migrated from an earlier version don't know their app yet. When an app answers at their address, the notice asks: **Confirm** ties it to the project, and **Open separately** opens the app in a new workspace. A setup link to that address asks the same with **Use saved** and **New workspace**. Drafts saved before migration stay with the address until you confirm.
- **An app that can't be identified.** A server without Exact's editing API, or one that isn't running, can't say which app it is. A setup link to an address with saved work asks whether to **Use saved** or start a **New workspace**, and changing a connected project to such an address asks the same. Editing stays paused until the project's own app answers there.

While another app answers at a project's address, its route list is not offered: **Add all** and **Remove** wait until the project's own app is back.

When the app no longer lists a screen's route, the Screens panel marks that screen and the canvas shows why instead of the app's not-found page. Click **Remove** in the panel to delete those screens in one undo step, or add the route back to your app.

### Preview screens with fixture data

Some screens need a server to show anything: a signed-in session, a record with a known ID, or an empty list. Declare preview states to show those screens with fixture data instead of the app's server. Each state is a route with the answers its requests get and the values its store starts with.

1. Add `preview-states.json` next to the app's `app.json`:

	```json
	{
	  "fixtures": "app.test.contract",
	  "store": {"session.token": "fixture-token"},
	  "states": [
	    {"id": "inbox", "name": "Inbox", "route": "/"},
	    {"id": "signed-out", "name": "Sign in", "route": "/", "store": {"session.token": null}},
	    {"id": "chat", "name": "Chat", "route": "/chat/7", "fetch": [
	      {"prefix": "https://api.example.com/chats/7", "status": 200, "body": {"title": "Launch"}}
	    ]}
	  ]
	}
	```

	- `fixtures` names a test file. Every state gets the `answer fetch` and `fail fetch` lines above its first test.
	- `fetch` lists answers, at the top level for every state or inside a state for that state. Each answer has a URL `prefix`, a `status`, a `body` and optional `method` and `headers`. A text body is plain text, and any other value is JSON. `{"prefix": …, "fail": true}` blocks the prefix instead: its requests are refused, so the screen never reaches a real server there. A state's answer replaces a shared answer for the same prefix and method.
	- `store` seeds the app's store, at the top level or inside a state. A state's value of `null` removes a shared value.
	- Each state needs a unique `id` of lowercase letters, digits and dashes, a `name`, and a concrete `route`, such as `/chat/7`, not `/chat/:id`.

2. Start the studio with the app's directory registered. The bundled examples are registered already:

	```sh
	EXACT_DESIGN_APPS=/path/to/app bun run dev
	```

	Separate several directories with `:`. The studio reads only registered directories whose `app.json` matches the connected app.

3. Connect the app, or click **Refresh screens**. Each state appears under Available screens with its name and a **Fixtures** tag. A setup link and **Add all** add the states. Each route a state opens stays in the list to add by hand, without fixtures.

A state opens in its own world. It has its own store, reset on reload, so the session it seeds never reaches the app's other previews. Animations finish at once instead of playing. Requests without an answer still go to the network, and a stream without an answer fails. If `preview-states.json` has a mistake, a notice above the screen list names it, and the app's routes still list. Edit the file and click **Refresh screens**, then reload a preview to apply changed answers.

## Arrange screens

- Click a sidebar screen or viewport to pan to it without changing zoom.
- Drag a frame title to move it. Hold Option or Alt to bypass snapping.
- Drag the lower-right handle to resize a frame, or enter dimensions in the inspector.
- Click **+** beside Viewport to add a linked size or device set.
- Click **Tidy up** beside Screens to arrange the canvas. Click the arrow beside it to choose a layout: **Single column** stacks one row per screen, and **Collage** packs those rows into columns so the workspace fits one view, such as for a demo screenshot. Choosing a layout tidies the canvas in it at once, and the arrow's menu marks the current one. Both layouts keep each screen's viewports side by side, use loaded content heights so frames never overlap, and place hidden screens below the visible ones. The studio remembers the layout for later tidies. Arranged rows follow content heights, including after reload, without adding undo steps. Moving a frame or changing its X or Y returns to free placement. One **Undo** restores the previous arrangement. The chosen layout stays selected.
- To start a page in the collage, add `layout=collage` to the studio's address (`http://127.0.0.1:5173/?layout=collage`), for example on a setup link. The address selects the collage each time the page loads, until you choose a layout from the menu.
- Click the zoom percentage to fit all screens.
- Hover a screen or viewport in the sidebar and click its eye to hide it. A hidden screen hides all of its viewports. Hidden rows stay dimmed with a crossed-out eye; click it to show them again. Showing a viewport inside a hidden screen shows only that viewport.

Linked viewports share screen content. To create independent content, duplicate the screen instead.

### Devices

Each workspace keeps its own size for each device. Click the device button beside **Tidy up** in the Screens panel, or choose **Devices…** in the studio menu:

- Change a device's **W** or **H** to resize every viewport of that device at once. Screens you add later use the new size.
- Choose a device under **Add to every screen** and click **Add** to give every screen a viewport of it. The canvas tidies so the rows don't overlap.
- Click a device's trash button to remove its viewports from every screen. A screen that shows only that device keeps it.

Each change is one **Undo** step. A viewport resized by hand in the inspector gets a custom size and leaves its device, so device changes pass it by. Choose a device in its inspector to rejoin.

### Show one size

To work on one size of your app, choose **Phone**, **Tablet** or **Desktop** under the Screens heading. The canvas and the Screens list then show only the viewports of that size. The canvas moves to fit them all, and keeps them in view while their previews load, until you move the canvas or make an edit. Choose **All** to see every size again. Previews you have already seen stay loaded while their size is filtered out, so switching between sizes is immediate. The control appears once the workspace has more than one kind of size.

- Phone sizes are narrower than 600, tablet sizes run from 600 to 1199, and desktop sizes start at 1200. A custom size is sorted by its width.
- In a tidied workspace, the matching screens line up left to right in the order of the Screens list and wrap into rows that fit the view. **All** returns them to the layout you chose for **Tidy up**. Frames you placed by hand stay where they are; click **Tidy up** to line them up.
- A screen with no viewport of the chosen size stays in the list, dimmed. The eye buttons work as usual: showing a screen shows its viewports of the chosen size.
- The choice is saved with the workspace. It is not an undo step, and undo leaves it alone.
- Adding a viewport of another size, or resizing one out of the chosen range, returns to **All** so that frame stays visible. New screens keep the choice when they include a viewport of that size.

For local previews, use **Auto** beside Height to expand frames to their rendered content. Enter a height to test a fixed device viewport. Modal routes keep the device height. Auto height does not load unrendered items in infinite feeds or virtualized lists.

Connected Exact lists show a sample of the first five repeated rows on the canvas. Select a viewport and use **List preview** to choose 5, 10, 20, or **All loaded rows**. The choice is saved per viewport. Samples clip vertical row groups inside Exact lists; horizontal carousels, grids, and ordinary page content keep their layout. Rows outside the sample remain in the app's data. Sampling does not create fixtures or load missing rows.

Use **Preview** to scroll and interact with the full app at the viewport's device height, without the canvas sample. Local previews share supported app data and root state, while navigation and scroll remain separate for each frame.

## Preview on the iOS Simulator

Web frames approximate an iPhone or iPad. On iOS, an Exact app's tab bar, sheets and glass buttons are UIKit controls. The **Native preview** drawer shows the selected screen as the app's native build renders it in the iOS Simulator. The canvas keeps the editable web frames, so you can edit the app with the drawer open and refresh it to check the native result.

You need a Mac with Xcode and an iOS Simulator runtime. The first build takes several minutes and about 20 GB of free disk space; later refreshes reuse it.

1. Give your app a deep link for each route. Add a protocol handler to `app.json`, such as `"protocol_handlers": [{"protocol": "web+myapp", "url": "/open?u=%s"}]`, and an `/open` route that opens `web+myapp://<route>` at that route. [Ember's README](../examples/ember/README.md#deep-links) shows both.
2. Tell the helper where the app's folder is: start the studio with `EXACT_DESIGN_NATIVE_APPS=/path/to/app bun run dev`. Separate several folders with `:`. Ember is registered already.
3. Select a screen from the project and open the drawer: click the phone button in the bottom toolbar, **Preview on iOS** under the screen's route in the inspector, or **Show native preview** in the canvas context menu.
4. Choose a device and **Light** or **Dark**, then click **Capture**.

The helper builds the app, starts its own simulators (named `Exact Design …`), opens the route through its deep link, and captures it. While it works, the drawer lists three steps (**Build app**, **Prepare simulator** and **Capture**) with a timer on the current one. While it builds, the step names the Rust crate being compiled and counts them, then Swift and packaging, with a sliding bar: the build doesn't report how much is left. The bar fills as screens are captured. A rebuild shows how long the last one took.

The first build in a checkout compiles everything and takes several minutes. Each checkout and worktree keeps its own build and screenshots, so a new checkout builds again. After that, a refresh with no source changes skips the build, and a change to the app rebuilds incrementally, usually in seconds. The drawer follows the selected screen and keeps one screenshot per screen, device and appearance. **Refresh** captures the selected screen again even when it is current. **Refresh all** captures every connected screen whose screenshot is missing, stale or failed; when every screen is current, the drawer says the previews are up to date. A screenshot marked **Stale** is from before the app's source last changed. Refresh skips the build when nothing changed. If a refresh fails, an existing screenshot stays visible with a failure notice, and the drawer shows the error details.

The native build reads the app's source files. Unapplied draft edits appear in the web frames but not in the drawer, and the drawer says so while you have them. **Apply** them, then **Refresh**.

Workspaces saved with the earlier read-only native canvas frames open them as editable web frames of the same size.

The first refresh boots the simulators and can take a few minutes. Later refreshes keep the app running and reuse its build. Each device in the drawer runs its own simulator. Several simulators can cause swapping on a 16 GB Mac. The simulators run with Reduce Motion on, so animated screens hold still for the screenshot; they look the same otherwise.

The first native build adds `ios` to the app's `app.json` hosts, as `bun exact.mjs ios` does. The simulators stay running while the studio is open and shut down when you stop `bun run dev`.

## Test remotely on Expo Simulators

[Expo Simulators](https://docs.expo.dev/eas/simulators/) runs your app on a cloud iPhone that you use in a browser tab. The studio builds your latest saved code, uploads it, and opens the selected screen. Use it to try the app by hand, share a screen, or test on a device you don't have locally. You need an Expo account whose plan includes Simulators, and the same Mac and Xcode setup as native previews (steps 1 and 2 of [Preview on the iOS Simulator](#preview-on-the-ios-simulator)). The app is still built on your Mac.

**Connect once per project.**

1. Open the **Native preview** drawer and click **Set up** under **Expo Simulators**.
2. Click **Open Access tokens**, sign in to expo.dev, create a token, and copy it.
3. Paste it into **Access token** and click **Connect**.

The studio checks the token with Expo and creates an Expo project for the app (`exact-design-<app name>`), or links the existing one. The token is saved on this computer for this project only, in the helper's cache (`.exact/native-previews/<app>/expo/token`, readable only by you). It is not saved in the workspace or the repository. To use another account, or to forget the token, click the pencil in the drawer's Expo section.

**Test a screen.**

1. Select a screen and click **Test remotely**. The drawer shows four steps: **Build your latest code**, **Start a cloud iPhone**, **Upload the app**, and **Open this screen**. The first test takes about a minute after any build: starting the simulator takes about 30 seconds and uploading about 30.
2. Click **Open in Simulator**. A new tab shows the same steps, then becomes the cloud iPhone, at the selected screen. Sign in to expo.dev if it asks.
3. To check another screen, select it and click **Open in Simulator** again. It reuses the running iPhone, so it takes a few seconds. If your saved code changed, it rebuilds and uploads the app first; the drawer says "Your code changed" until then. Each click opens a new tab, and every tab shows the same iPhone, so you can close the older ones.

The cloud iPhone uses the drawer's device. Choosing another device and testing again replaces the session. Unapplied drafts aren't in the build; **Apply** them first. The drawer's **Light** and **Dark** apply only to local captures.

A running cloud iPhone uses your plan's simulator time. It stops when you click **Stop**, after 15 idle minutes, after an hour in all, or when you stop `bun run dev`. The studio checks the session with Expo every 20 seconds, so one you end on expo.dev, or one that times out, leaves the drawer within about 20 seconds.

## Change the app by asking

The chat changes the connected app's source code while you watch the canvas. It uses Codex or Claude Code on your computer, on the plan you are signed in with there. Sign in once with `codex login` or `claude auth login`.

1. Click the speech bubble in the bottom toolbar, or press C.
2. Choose a model under the message field.
3. Describe the change and press Return. Shift-Return adds a line.

A request can cover the whole app, such as "Give every screen a calmer, darker theme", or one thing. To ask about one element, click **Edit app** and select it. The message field shows its name, and "this" in your message means that element.

Each save compiles before it is written, then the previews update. When an answer is finished, a card lists what it changed:

- **Undo** takes the whole answer back and **Redo** applies it again. Edits you made since to other lines stay. If the same lines changed, nothing is written and the chat says so.
- **Show code** lists the changed lines. In Exact3 Studio, Tab into the conversation or an open code comparison to scroll it with the keyboard. Press End in the conversation to follow new replies again.
- **Before** and **After** switch every screen between the app without that answer and the app now, without changing your code. On an earlier answer, **Before** takes out only that answer and keeps the ones after it; the studio builds that version first, which takes a few seconds. Press B to flip the latest one when you aren't typing. The first switch takes a moment to load; after that it is immediate. Sending a message, undoing or closing the chat returns to the current app.

Chat follows the latest reply as it arrives. Scroll up to read earlier messages without moving the canvas. Scroll to the bottom or send another message to resume following.

While the model works, you can send the next message, which waits its turn, or stop the answer. Anything already saved stays, with its **Undo** button. **New chat** clears the conversation and leaves the app as it is.

Every answer that changed the app is also one entry in the [timeline](#inspect-the-timeline). The entry outlasts the conversation: after **New chat**, or after `bun run dev` restarts, select it there and click **Revert** to take the change back.

If you quit Exact3 Mac Studio mid-answer, let the launcher finish closing. It records saved edits in the original project’s timeline so you can revert them after reopening. Force-quitting the launcher can interrupt that step.

The number beside the send button is the tokens this conversation has used. Point at it for the breakdown. Text the model rereads from its cache costs much less and is listed apart. With Claude, the breakdown also estimates what the chat would cost at API prices. Codex doesn't report a price.

Apply or discard your own design changes before asking, so both edits don't touch the same code. For the paired Exact3 app, chat can edit top-level `.contract` and `.forma` files and read `app.ts`. The original SDK also allows edits to `app.ts`. It can't run commands, open other files or browse the web. Your messages and the source it reads go to the provider of the model you choose. The conversation lasts until the studio's helper stops; its changes stay in the timeline.

## Review and apply edits

1. Select a connected viewport and click **Edit app**.
2. Select an element on the canvas or in the Layers tree. Press Escape, or click **×** beside its name in the inspector, to clear the selection. With nothing selected, Escape finishes editing.
3. Change its properties in the inspector. Press Enter or leave the field to preview a value.
4. Click **Review** to inspect changes grouped by source file.
5. Revert individual changes if needed, then click **Apply changes**.

In the experimental Exact3 Studio, hover the file and line beneath the selected element. The tooltip names the component that defines it. **Called at** shows where the app used that component, when available. Editing a shared declaration still affects all its instances.

### Focus a nested group

In a deep layout, focus one group of the Layers tree to see only what it holds. Hover a layer that holds others and click its focus button, or right-click an element on the canvas or in the tree and choose **Focus in layers**. For an element without children, the menu focuses its parent group. The focused tree indents from the group, so nesting stays readable however deep the group sits.

The path above the tree shows the layers icon (**All layers**), the parent group and the focused group. Click the back arrow or the parent to go up one level, the **…** to go up two, or the layers icon to see the whole tree again. Going up keeps the group you came from in view and focused. Hovering a layer or a path item outlines its element in the previews, and selecting works as usual. Selecting an element outside the focused group, on the canvas or with **Select parent**, widens the focus to the closest group that holds both, or shows all layers. If the focused group leaves the page, the tree focuses its nearest parent that remains, and returns to the group when it renders again. Finishing editing clears the focus.

Property edits create a local draft. They do not write source until Apply. Drafts survive reloads and remain after **Done editing**. Use draft undo to undo an edit, or discard to restore the source values.

### Adjust values precisely

- **Number fields:** press ↑ or ↓ to step a value by 1, with Shift for 10 or Option (Alt) for 0.1. The unit is kept, and the change previews when you stop pressing. Drag a field's letter or icon, such as **W** or the radius icon, sideways to scrub the value. Type simple math such as `16*2` or `(24 - 8) / 2` and press Enter.
- **Spacing on the canvas:** click a padding, margin or gap label to type a value, or drag the label to adjust it and release to preview. In the label's editor, ↑ and ↓ step the value and Enter applies it.
- **Measure distances:** with an element selected, hold Option (Alt) and point at another element. Red lines show the distance to it, or to each edge of a parent. Release Option to see the spacing overlay again.
- **Colours:** a colour field's swatch shows the colour of its theme token, such as `ember`. Click the swatch to choose from the app's theme colours first, or enter a custom value. A raw colour that is not one of the theme's tokens shows a warning icon, because it will not follow light and dark mode.
- **Alignment:** in a flex container, the 3×3 grid sets alignment on both axes in one change, so one undo reverts both. It follows the direction the container renders. **Distribute** still offers the space-between options.
- **Sizing:** beside Width and Height, choose **Hug** (fit the content, `auto`), **Fill** (`100%` of the parent), or **Fixed** (starts from the element's current rendered size).

Use the chain control to link spacing or corner values. Unlink them to edit each value separately. Shared-style edits affect other elements that use that style. For a responsive expression, choose **Override** only when you want a static replacement.

Apply checks source hashes and validates the complete batch with the Exact compiler before writing. If source has changed externally, discard the stale draft before editing again. Use source control to revert an applied batch. Draft undo cannot reverse it.

Editing requires a local Exact development server with the `forma/1` editing API. Remote previews, package sources, data-bound text, and ambiguous source locations remain read-only.

## Choose light or dark

Click the sun-and-moon button beside the zoom controls. **Studio** sets the panels and canvas, and **Screens** sets your app in the canvas previews and the paper of plan view. Each one can match your system or stay light or dark, so you can check your app's dark theme without changing your Mac. Full-screen Preview always follows your system, and the **Native preview** drawer has its own Light and Dark. Both choices are remembered.

## Check layout in plan view

Click the compass button in the bottom toolbar, or press ⇧P, to show every screen as a line plan. Surfaces become outlines, text becomes bars that follow each line, and icons keep only their outlines. Plan view hides colour, imagery and effects, so alignment and spacing are easier to see. Selection, spacing labels and editing work as usual. Click the button again to see the real styling. Full-screen Preview always shows the app as it is.

The arrow beside the compass button opens two options, and both are remembered:

- **Layout boxes** (⇧B) outlines the containers your app never paints, such as rows and columns, with faint dashed lines. Use it to see how the layout is nested and where each group starts and ends.
- **Readable text** (⇧T) replaces the bars with the app's own words, in their font and on the same lines. Use it to check copy, truncation and baseline alignment.

Password fields use bullets in readable text and measure their bars from those bullets. Non-text inputs, such as checkboxes and sliders, contribute no text.

The shortcuts work while plan view is on.

To measure part of a screen, hold Shift and drag a rectangle over it. The region shows every padding, gap and margin inside it, the size of each surface and image, and the corner radii. Radius labels and copied specs show one value when all corners match, or four values in top-left, top-right, bottom-right, bottom-left order, such as `radius 12 12 0 0`. Each radius is clamped to half the smaller side. Rows with the same structure and layout measurements are labeled once and marked, for example, ×3. Grouping compares each row's own width and four margins, and the height, padding, gaps, four corner radii and layout direction of the row and everything inside it, rounded to whole pixels. Positions can differ, and so can a child's width and used auto margins that follow its text or value. Click **Copy** above the region to copy its spec as an indented outline, such as `Column "Energy" · 342 × 455 · padding 22 · gap 20 · radius 28`. Press Alt+A (Option+A) over a screen to measure the whole screen. Press Escape or click outside the region to clear it. Regions also work without plan view, over the app's real styling.

Labels keep the same size at every zoom. When labels would overlap, some wait until you zoom in.

## Inspect the timeline

Click the clock button in the bottom toolbar to inspect saved design changes. Select an entry to see its target and before-and-after values. Selecting an entry changes nothing, and entries for your own design edits are a record only.

A chat answer is one entry, marked **Applied** or **Reverted**. Select it and click **Revert** to take that answer out of your code, or **Reapply** to put it back. This works without the conversation that made the change, so you can go back to before an answer after starting a new chat, restarting `bun run dev`, or reloading the studio. The entry keeps its place and only its state changes, so switching back and forth, here or with the chat's **Undo** and **Redo**, never adds entries. A reverted entry shows its number struck through.

Reverting follows the same rules as the chat's **Undo**. Edits made since to other lines stay. If the same lines changed since, nothing is written and the entry says why. Apply or discard your own design changes first. A change is only reverted in the app it was made in.

The timeline is saved in this browser, with the project. Answers recorded before this feature show their state but have no **Revert**, because their code wasn't kept.

## Create a blank screen

Choose **Blank** when adding a screen. Add text, rectangles, or buttons from the bottom toolbar. Select a layer to move, resize, or edit it.

Use **Fill** width to preserve left and right insets across viewport sizes. Increase a text layer's height when wrapped text needs more room. Blank screens use flat layers with explicit vertical positions, without nested layout or automatic vertical flow.

Click **Export** to copy Contract source for the active viewport. Add button actions in your application. Connected app screens do not support this export.

## Save and navigate

Each project's workspace saves automatically, in this browser's storage for the studio's address and port. Reopen that address to restore it. Use **Save** to retry a failed write. Workspace saves and app design drafts are separate.

Saved data from earlier versions, one workspace for the whole studio, moves into projects the first time the studio opens. Its screens, layout, selection, drafts and timeline are kept, and the original files are left unchanged. Drafts and timeline entries saved for other app addresses become projects of their own, named after the address.

Use these shortcuts when a text field is not focused:

- **V** selects the Select tool.
- **H** selects the Pan tool.
- **Shift+P** shows or hides plan view. While it is on, **Shift+B** shows or hides layout boxes and **Shift+T** switches between bars and readable text.
- **Shift** with drag measures a region of a screen, and **Alt+A** (Option+A) measures the whole screen.
- **Space** with drag temporarily pans, including during app editing.
- **C** opens or closes the chat. While it shows the latest answer's changes, **B** switches between Before and After.
- **Command or Control+S** saves.
- **Command or Control+Z** undoes.
- **Command or Control+Shift+Z** redoes.

Scroll to pan and pinch to zoom. Use the panel buttons to hide or restore the sidebar and inspector. Below 15% zoom, canvas previews omit backdrop blur to keep navigation smooth. Zoom in, or use full-screen Preview, to see it. On a slower machine, on battery, or with many screens in view, open **Preview effects** (the lightning button beside the zoom controls) and hide **Blur**, **Animations**, or both. Hiding blur omits backdrop blur at every zoom, which makes panning and zooming lighter. Hiding animations skips CSS animations and shows each element at rest. The button is highlighted while either is hidden. Full-screen Preview always shows the real effects, and both settings are remembered.
