# Studio design system

The studio follows Figma's UI3 layout: two full-height panels around an unobstructed canvas, with no top bar. The left panel opens with the project header; the right panel opens with the document actions. Floating chrome — the tool bar, zoom control, status toast, and collapsed-panel headers — sits on the canvas. Blue identifies selection and primary actions. Spacing overlays follow the browser developer-tools convention: green for padding, orange (dashed) for margin, and hatched magenta for gaps. App previews retain their own appearance. The shell supports light and dark system themes.

## Source of truth

| File | Responsibility |
| --- | --- |
| `exact3/studio/app.forma` | Semantic colors, typography, radii, and elevation |
| `exact3/studio/ui.contract` | Shared styles, controls, and panel widths |
| `exact3/studio/icons.contract` | Generated inline Lucide icon component |
| `studio/assets/lucide/` | Pinned Lucide 1.72.0 SVG sources and ISC license |
| `studio/modules/web/menus.js` | Browser menu focus and keyboard navigation |
| `studio/modules/web/tooltips.js` | Hover and keyboard-focus tooltips for `data-tip` |
| `studio/modules/web/number-fields.js` | Arrow-key steps, prefix scrubbing and math for `data-nudge` fields |
| `studio/modules/web/canvas-navigation.js` | Browser gestures and validated iframe input |
| `exact3/mac-workspace.ts` | Native macOS workspace launcher |
| `exact3/studio/app.contract` | Feature composition, selection, and camera state |

The Exact Contract owns view state and actions. Browser hatches handle browser-specific input and focus. They invoke existing controls or dispatch canvas input; they do not maintain a second document or camera model. The project a tab shows lives in its address (`/?project=<key>`), and each project's camera is saved with its workspace when the tab leaves it.

## Tokens and dimensions

| Role | Tokens / values |
| --- | --- |
| Surfaces | `surface.panel`, `surface.field`, `surface.raised` (selected segment), `surface.canvas`, `surface.notice` (pending drafts, info tiles) |
| Interaction | `surface.hover-wash` (hover, over any fill), `surface.hover` and `surface.pressed` (neutral rows and buttons), `surface.selected` / `surface.selected-pressed`, `surface.action` / `surface.action-pressed` |
| Review diffs | `surface.diff-add` / `ink.diff-add`, `surface.diff-remove` / `ink.diff-remove` |
| Text and icons | `ink.primary`, `ink.secondary`, `ink.muted`, `ink.selected`, `ink.on-action`, `ink.danger` |
| Boundaries | `line.subtle`, `line.strong`, `line.hover` (segment hover edge) |
| Accent | `accent`, also used by canvas selection outlines |
| Typography | `type.body` 12px, `type.caption` 11px, `type.heading` 13px, `type.mono` 11px for source, routes, and diffs, `type.frame-size` 9.5px for the Mac's frame size badge |
| Corners | `radius.control` 5px, `radius.panel` 8px, `radius.menu` 12px (menus, dialogs, floating bars) |
| Elevation | `shadow.menu` for menus and dialogs, `shadow.toolbar` for floating bars, `shadow.raised` for selected segments |
| Panel widths | `screensWidth()` 240px, `inspectorWidth()` 260px |
| Control sizes | 48px panel headers, 40px section title rows, 32px tool buttons, 28px fields, buttons, and tree rows, 24px section actions |
| Spacing | 4px grid. Panel sections pad 12px top, 16px left and bottom, 12px right; 8px between controls, 10px between inspector properties, 1px between tree rows. Tree rows indent 12px per level |

Panel geometry and camera calculations read the same width helpers. Spacing labels and draft-count badges use `rem` sizes and grow with the browser's text size. Most dense tool typography still uses fixed-size tokens; broader support for larger text remains a separate accessibility task. The canvas renderer uses the fixed `#0d99ff` accent because its drawing API does not resolve Forma tokens. `canvas.title` and `canvas.handle` hold its title grey and handle white for the Mac's frame marks.

## Components

Import components and styles from `./ui.contract`; import `Icon` from `./icons.contract`. Exact props are explicit: the compiler does not support prop defaults.

| Primitive | Use |
| --- | --- |
| `Icon` | `name`, `size`, `angle`; inherits the enclosing control's text color |
| `IconButton` | Labeled 32px tool button with selected, disabled, hint, shortcut, and test ID props; selected uses `ToolSelected` |
| `ToolbarButton` | Floating-toolbar tool; the active tool uses `ToolAction`, filled with the action colour |
| `SmallButton` | 24px icon action beside a section title or field (add, delete, duplicate, revert), with an optional `hint` tooltip; selected uses `SmallToolSelected` |
| `InlineField` | Figma-style field: a prefix letter (X, Y, W, H, T/R/B/L) or icon shares one `FieldShell` box with its input |
| `PropertyField` | `InlineField` with a letter prefix and a descriptive accessible label |
| `FieldLabel` | Caption above a full-width control |
| `SectionHeading` | Consistent compact inspector heading |
| `PrimaryButton` / `SecondaryButton` | 28px text buttons with optional leading icon; one primary action per surface |
| `Segmented` / `Segment` / `SegmentOn` | Segmented control; the selected option uses `SegmentOn`, chosen from the same condition as its `aria-pressed` |
| `RowButton` | Full-width secondary action with a leading icon |
| `FloatingBar` | Canvas chrome surface: toolbar, zoom, collapsed headers, status toast |
| `Dialog` | Modal surface for Add screen, Project, Export, and Review |
| `Divider` / `Kbd` | Toolbar separator; keyboard hint chip |
| `MenuItem` | Action, optional icon and shortcut hint, disabled/destructive state, closing menu target |
| `MenuDivider` | Separation between groups of related actions |
| `MenuCheck` | Setting in a menu: a check mark while on, `role="menuitemcheckbox"`, and the menu stays open |
| `MenuChoice` | One of several choices in a menu, such as a project or a layout: a check mark on the current one, its label in bold, an optional muted second line and trailing icon, `role="menuitemradio"`; choosing closes the menu |
| `Tool` / `SmallTool` | Custom button compositions using the standard hit area and interaction states |
| `Chip` / `ChipSelected` | Timeline point pill and its selected state |
| `Field` | Native text inputs and selects; Exact owns their focus behavior |
| `TreeRow` / `TreeRowSelected` | Layer, screen and viewport row hover, press and keyboard focus treatment; a selected row uses `TreeRowSelected` |
| `VisibilityButton` | 24px eye toggle at the end of a tree row. It appears while the row is hovered or focused, and stays visible with `eye-off` while the item is hidden |
| `RowAction` | 24px icon action at the end of a tree row, such as a layer's focus button. It appears while the row is hovered or the action has keyboard focus |
| `Crumb` | Compact text button for a path item, such as the Layers focus path, or a quiet text action, such as the chat's Undo and Show code |
| `InspectorValue` | Single compound-value field with an inline All/Both identifier |
| `PanelSection` | Padding, vertical rhythm, and divider for inspector groups |
| `Menu` | Popover surface, width, border, radius, and elevation |

```contract
IconButton(icon="hand", label="Pan", hint="Pan (H) · Hold Space to pan",
  shortcut="h", selected=hand, disabled=false, testId="hand-tool", press=handTool)

PropertyField(label="X", accessibleLabel="X position", value=`${node.x}`,
  testId="position-x", change=moveX)
```

Native inputs and selects cannot take state parts, so they keep the platform focus ring. Prefix glyphs never overlay a control: they sit in the same `FieldShell` beside a transparent input, which keeps the verify audit's covered-text check clean.

Use accessible labels for icon-only controls and descriptive names for fields. A tooltip supplements the label.

## Interaction states

Every control that can be selected or active shows rest, hover, pressed and keyboard focus differently in both themes, whether it is selected or not. A selected or active fill keeps its colour while hovered and never falls back to the neutral grey.

| State | Unselected | Selected or active |
| --- | --- | --- |
| Rest | Transparent or `surface.field` | `surface.selected` with `ink.selected` for every glyph, or `surface.action` with `ink.on-action` |
| Hover | `surface.hover-wash` over the rest fill | `surface.hover-wash` over the selected fill |
| Pressed | `surface.pressed` for buttons, `surface.field` for rows | `surface.selected-pressed` or `surface.action-pressed`, darker than rest in both themes |
| Keyboard focus | Accent ring | Accent ring; tool buttons add a `surface.panel` band inside it, which keeps the ring visible on the action fill |

The [Exact3 Mac staging step](development.md#studio-data-on-exact3) omits pressed fills until the host accepts them. Keep the shared `:active` rules for web. Check native highlights separately from the selected state.

A selected control takes a selected class, such as `ToolSelected`, `ToolAction`, `SmallToolSelected`, `TreeRowSelected`, `SegmentOn` or `ChipSelected`, chosen from the same condition as its `aria-pressed`. Do not paint the selected fill as the node's own `background-color` on a neutral class: a `:hover` row outranks the node's own fill and `:checked`, so the hover would replace it with grey.

Exact applies `:hover` and `:focus-visible` without asking the runner, so their rows are literals, and a node's classes must agree on them. Hover therefore adds the `surface.hover-wash` inset shadow over the fill rather than replacing it: it darkens a light fill and lightens a dark one, and on the panel it matches `surface.hover`. `:active` may differ per class, so each selected class names its own pressed colour. Exact paints the press on the node that has the `press`, so a row whose press belongs to a nested button, such as a viewport or element row, gives that button its own `:active` shade. While a control is focused, the focus ring replaces the hover wash. The wash stays on while a control is pressed, which lightens a dark fill, so dark pressed fills sink below the rest fill and rows press to `surface.field` rather than `surface.pressed`. Text on a hoverable or pressable row uses `ink.secondary` or stronger; `ink.muted` is for icons there. A button nested in a row sets a transparent `:hover`, which replaces the platform's hover wash, so that wash does not stack on the row's. `studio/theme-contrast.test.ts` checks text and icon contrast over each fill, with the wash where it applies.

Segments are the exception: the wash would turn a raised white option grey. Their hover draws a `line.hover` edge and full ink, and leaves the fill and `shadow.raised` alone. Menu rows highlight with `surface.selected` on hover and `surface.selected-pressed` while pressed, without the wash; their shortcuts use `ink.secondary`, which keeps 4.5:1 on both fills. The menu moves focus only by keyboard, so a focused row also carries the accent ring. A checked `MenuCheck` row shows its check mark, not a fill. A hidden item's `VisibilityButton` shows `eye-off` and stays visible; it has no selected fill.

### Exact3 control states

In Exact3 Studio, keep press and disabled styles in Contract. Pair each class with its `data-look` value so the [web module](../exact3/studio-preview.js) can apply hover and keyboard focus. Use the same value for both branches of a selected class. Shared components in [ui.contract](../exact3/studio/ui.contract) already provide it.

| Control | `data-look` |
| --- | --- |
| Tool and SmallTool, including selected and action variants | `tool` |
| TreeRow and Chip, including selected variants | `wash` |
| VisibilityButton and RowAction | `reveal` |
| RowButton, PrimaryButton, SecondaryButton | `row`, `primary`, `secondary` respectively |
| Segment and SegmentOn | `segment` |
| MenuRow and Crumb | `menu` and `crumb` respectively |
| Nested tree label and onboarding preview button | `label` and `onboard` respectively |

The web focus ring replaces the hover wash. A pressed fill wins over the hover fill. Keep the selected press overrides on `data-press-tone`. Mac tree actions remain visible and buttons use AppKit focus rings.

## Tooltips

Every icon-only control has a tooltip. Write it as `data-tip`, not `title`: the tooltips hatch shows it in the top layer after a short hover, or right away when moving between controls, and on keyboard focus. Native `title` tooltips are slow and unstyled, so the studio uses `title` only on the preview iframe, as its accessible name.

Give every element with `data-tip`, `data-nudge`, `data-scrub` or `data-scrub-spacing`, and every `select`, `hatch="control"`. The web finds them by their attributes; the Mac module sees only elements with a hatch.

Write tooltip text as `Name (shortcut) · detail · detail`. The name repeats the accessible label in plain words; a trailing shortcut such as `(⌘Z)`, `(H)` or `(⇧1)` becomes a key chip; each detail becomes a muted line that says what the control does or a condition, in a short sentence without a period. Name a toggle by what pressing it does now, such as `Hide screens panel` or `Hide plan view`. Leave the details out when the name says everything, as for `Zoom in`.

Tooltips use a fixed dark surface in both themes, so they read against the panels and canvas. Pointer down, scrolling, the wheel, Escape and leaving the window hide them. Disable actions that are temporarily unavailable; omit operations the tool does not implement. Do not add decorative eyebrows, placeholder tabs, or buttons that cannot perform an action.

## Exact3 Studio styles

[Exact3 Studio](../exact3/studio/ui.contract) uses `BodyText`, `CaptionText`, `HeadingText`, `MonoText` and `FrameSizeText`. They combine [Forma size and family tokens](../exact3/studio/app.forma) with literal line heights so macOS can resolve them. When a control already has a class, put the same properties in its style. Give both segment states an explicit box shadow, including `none` for the unselected state.

Keep canvas frame coordinates on `left` and `top` so the scale origin stays independent of translation. Parked frames remain mounted, transparent and inert. The web module also hides them with CSS.

## Icons

[Lucide](https://lucide.dev/) supplies every studio glyph under its [ISC license](https://lucide.dev/license). The vendored subset has no network or runtime package dependency. `bun run icons` regenerates both [Studio](../exact3/studio/icons.contract) and [Exact3 Studio](../exact3/studio/icons.contract) from those SVGs. Exact3’s `Icon` takes only `name` and `size`. Choose `chevron-right` or `chevron-down` directly for collapsing rows. On the web, the generator combines each icon into one path and looks it up by name.

The pinned Mac builder requires literal SVG geometry. [Mac staging](../exact3/mac-icons.ts) uses the [same Lucide paths](../tools/lucide.mjs) and selects the whole SVG by name. An unknown name reserves the requested space without drawing a glyph. Run `bun run build:exact3:macos` after changing the catalog to verify vector packaging.

Icons use a 24-unit viewBox, a 1.75-unit stroke, and a 16px box; tree glyphs use 14px. Controls center the box with flex layout. Inline paths use `currentColor`, including selected and disabled states. Do not render monochrome UI icons through an external SVG image: the image document cannot inherit the enclosing button's color.

## Canvas interaction

In web and Mac Studio, frame titles and dimension badges keep their screen size as frames zoom. Leave 20 screen pixels above a frame for its title. Hide a title if the frame above crowds it, and hide the selected frame’s badge when it would cover another frame or its title. Fit leaves extra space under floating headers.

Below 700 pixels, stack the setup preview under the scrollable list of screens. When the open inspector leaves less than 180 pixels for the floating header, keep the project icon and include the project name in its accessible label.

The [Mac toolbar adapter](../exact3/mac-toolbar.ts) centers the tool group in a full-width row because the web module supplies the centering transform only in browsers. Empty space passes pointer input to the canvas. Zoom stays at the right edge and moves up when the visible canvas is narrower than 800 points. Chat and Native preview use the same breakpoint for their bottom inset and preview sizing. At 1100 points with both panels open, check that Send and Stop clear the zoom bar.

Live previews come from another origin, so the browser composites each one apart from the canvas and snaps it to device pixels on its own. Each frame's position is rounded to whole pixels, and nothing is painted behind a live preview: a colour there would show as a hairline at the frame's edges at some zoom levels. The preview proxy gives a page without a background of its own the browser's default `Canvas` colour, as a tab would. Blank screens keep their paper.

| Input | Behavior |
| --- | --- |
| Trackpad / wheel | Pan without selecting or moving app elements |
| Pinch / Ctrl or Command + wheel | Zoom around the pointer |
| H / V | Pan / Select tool |
| Hold Space and drag | Temporary Pan throughout the studio, including app editing |
| Release Space during a drag | Finish the drag before restoring the previous tool |
| Middle-mouse drag | Pan without changing tools or selection |
| Shift+1 | Fit all screens |
| Shift+2 | Fit the active screen, or selected local layer |
| Shift+P | Show or hide plan view |
| Shift+B / Shift+T | While plan view is on: layout boxes / readable text |
| C | Open or close the chat |
| B | While the chat shows its latest answer's changes: switch between Before and After |
| Shift-drag over a screen | Measure a region; the pointer is a crosshair while Shift is held |
| Alt+A | Measure the whole screen under the pointer, or the one being edited; again to clear |
| Escape / click outside a region | Clear the region |
| Escape while editing | Clear the selected element, or finish editing when nothing is selected. A region clears first. Inside a preview, Exact's inspector would end inspection on Escape, so `canvas-input-client.js` relays it to the studio instead |
| Click a screen in the sidebar | Smoothly pan to its top; keep zoom unchanged |
| Click a row's eye in the sidebar | Hide or show that screen or viewport. Hidden frames are not drawn, loaded, hit-tested, snapped to, or fitted |
| Choose a size under Screens | Show only phone, tablet or desktop viewports, and smoothly pan and zoom to fit them. The other sizes are treated like hidden frames |
| Select an offscreen app layer | Move the canvas camera just enough to reveal it |

Text entry keeps its own keys. Source apps receive their normal input in Preview mode. Canvas iframe gestures are accepted only from a registered window inside the canvas with the expected origin and `__ed_canvas=1`. Input ownership survives native inspection ending or restarting; full-screen Preview uses `__ed_canvas=0`. Camera updates remain in the Contract and persist through the existing workspace storage.

**List preview** is a per-viewport workspace setting (`listRows`: 5 by default, 10, 20, or 0 for all loaded rows). The inspector names the sample and explains that Preview shows the full app. The proxy clips vertical groups of repeated source sites inside Exact lists, including their pagination tail, without removing nodes or replacing source identities. It leaves carousels and grids alone. Sampled canvas lists suppress scroll events so layout changes do not request another page; full-screen Preview retains native scrolling and has no sample. The layer tree omits rows outside the sample clip. Samples are presentation only, not fixtures or limits on the app's data requests.

**Tidy up** saves row layout in the workspace (`arranged`), including the collage choice (`arrangedCollage`) from the layout menu or setup URL. Displayed row positions follow measured content heights without adding undo steps or saving measurements. A manual frame move or X/Y change keeps the current positions and exits row layout. Undo restores that layout choice.

Frame marks are each frame's title, the selection's outline and resize handle, the selected frame's size badge, and the snap guides. A title is the screen's name at 11px and 500 weight, then the viewport's name in a quieter tone, with its baseline 8px above the frame. A name longer than the frame ends in an ellipsis, and the viewport's name shows only where two of its letters fit. Both take the accent while the frame is selected. On the web `studio/render.ts` draws every mark on the canvas element, in the same frame as the previews move. On the Mac, AppKit replays a canvas on another thread and shows it a step after the frames have moved, so marks drawn there trail the previews through a pan or zoom. The Mac therefore draws titles and the selection as elements (`FrameMarks`, `LayerMarks` and `SelectionBox` in `app.contract`), placed from the same camera values as the frames and rounded like them, so one layout pass moves both. Exact3 macOS uses [Contract guide elements](../exact3/mac-guides.contract) for those lines too. Keep the `canvas.guide` stroke one point wide, extend alignments by 12 points, and keep gap labels at 10 points while zooming. Change a mark’s look across hosts together. The elements read `accent`, `canvas.title` and `canvas.handle`, which hold the renderer's fixed colours.

Each canvas frame uses CSS translation and scale, and the preview hatch decides how the browser's textures follow them. Exact adds `will-change` to a frame while its transform changes, but under that hint Chrome keeps a layer at the device scale or above from 25% zoom up: at 32% that is ten times the pixels in view, which exceeds the tile budget with many screens and blanks tiles of the previews and of the studio. The hatch therefore outranks the hint (`will-change: auto !important`) and keeps each frame on its own layer with `transform: translateZ(0)`, so a pan moves textures drawn for the current zoom. During a zoom gesture it runs a compositor animation on the frames (`ed-zoom-hold`, a Z translation that changes nothing on screen without perspective). While it runs Chrome keeps the textures and draws again only when the zoom passes 1.5 times their scale; the hatch restarts it (`release`) when a zoom-out leaves them 1.5 times too large, and removes it 200ms after the last zoom step, when Chrome draws the previews at the zoom they rest at. An app's own running transform animation keeps its layer's largest scale, so once the zoom rests at least 1.25 times below the largest zoom since the last restart, the hatch sends `exact-design:preview-settle` and each canvas preview holds its running animations for 80ms; they resume from the same point at the new size. Frames remain mounted during navigation so app state, source identities, and editing sessions survive camera changes. Below 15% zoom, canvas previews show low detail. They drop CSS backdrop filters: at that size a blur spans a few screen pixels, but the GPU still re-renders it on every frame. They also park looping animations, which move a pixel or two at that size while the browser composites every frame for them. A parked animation is paused through the Animation API at its current frame and continues from it, so nothing snaps to a resting style. Animations that end by themselves keep running, because an entry animation paused at its first frame would leave its element hidden, and a looping animation that starts during low detail is parked when it starts. Full detail returns above 18%, and the gap prevents flicker near the boundary. The level changes only once the zoom rests, when the texture hold ends: dropping or restoring the filters restyles a whole preview, and a gesture that crossed the threshold used to do that to every preview in one frame. The previews then switch one per frame, and a new zoom gesture pauses the rest until it settles. The hatch reads the zoom from the frame scale that Exact writes, so camera state stays in the Contract. During a zoom gesture it sends each zoom step only to previews that draw with it: all of them in plan view, and otherwise those showing a region, which each preview reports. The other previews receive the zoom when it rests. A setting such as plan view or Preview effects still reaches every preview at once. A preview that loads or reloads receives the current detail level. Full-screen Preview always shows full detail.

In the staged macOS editor, loading indicators pulse in place and chat entries fade in. Keep reduced-motion guards on the original animation bindings. See the [Mac animation adapter](../exact3/mac-keyframes.ts).

On page load, a veil covers the canvas from the first frame until every visible live preview has rendered (`booting`), so frames appear together instead of loading in one by one. Its indicator (pulsing device outlines, a count and a progress bar) fades in after 300ms, so a fast load shows only the empty canvas. The veil waits for a setup link to finish and for the check of the project's address, and leaves the moment every preview has reported. It also leaves on a click, on **Edit app**, after 4 seconds without progress, or after 15 seconds in all. A workspace with no visible live previews drops it as soon as the workspace loads, without the indicator or a fade. It returns when onboarding adds screens, when the tab switches to another project, and when the app server of the shown project starts again. Under reduced motion it appears and leaves without animation.

The studio scopes each frame id it sends to the helper to the page (`<page>~view-1`, from the page's start time), and strips the scope from replies. Two studio pages showing the same workspace therefore never share a frame's readiness, size, or editing state. Each time a page shows a project again, its frames get new ids, so readiness the helper holds from the last visit never lifts the veil over frames that are still loading. Each reload registers new ids, so when the helper's 200-frame table is full it evicts the frame that a closed page left behind longest ago. Live frames report every 400ms. Each report repeats the layer tree as last read. The preview reads the tree again only after a page mutation or a resize: on the next report while the app is inspected, and at most every tenth report otherwise. While inspected it also reads on every fifth report, for changes that leave no mutation, and on the four reports after inspection begins, a pick or a selection, because Exact's inspector then loads instance paths without changing the page.

**Plan view** (`planView`, a persisted Contract state) works the same way: the view writes `data-plan-view` on the hatch element, and the hatch relays it with the zoom in each preview's detail message. `canvas-input-client.js` loads `plan-client.js` on the first plan or region message, so previews that never show either pay nothing. The app keeps its real layout at `opacity: 0`, and a fixed SVG layer draws the plan from the live boxes, so hit testing, selection and drafts reach the real elements. Surfaces (a fill, border, shadow or backdrop) become 1px outlines with their corner radii; layout-only wrappers and decorative layers (painted, empty, and bleeding past the screen, blurred or `aria-hidden`) draw nothing. Shapes paint in stacking order with a paper fill, so upper surfaces hide the lines beneath them. Text becomes bars at x-height for each line, display text (20px and up) becomes outlined bars, mask and image icons become their SVG outlines, wide SVG strokes become outlined bands, and dashed strokes and fills that share their track's height keep a light tint as values. Lines and labels divide by the zoom, so they stay one screen pixel and one label size at every zoom. The plan colours follow the Screens theme. They are fixed in `plan-client.js` because the preview cannot read Forma: paper `#fcfcfd` and ink `#1e2a3a` in light mode, `#0f1724` and `#c9d7ea` in dark mode, with the accent and spacing colours from `app.forma`.

Open modal dialogs remain in the plan because `:modal` opacity comes from the plan's own hiding rule. An author-set `opacity: 0` on a modal cannot be distinguished from that rule, so the plan draws it too. Descendants still honor their own opacity. Open modal dialogs and popovers start with the viewport clip instead of ancestor overflow clips; their own overflow and descendant overflow still clip normally.

Plan view has two options, `planBoxes` and `planText`, both persisted Contract states. They sit in the `plan-menu` popover, opened by the arrow beside the toolbar button, and travel to previews as `data-plan-boxes` and `data-plan-text` in the same detail message. Shift+B and Shift+T press the menu's rows while plan view is on, from the studio (`plan-regions.js`) or relayed from a focused preview, so the Contract keeps the state. **Layout boxes** draws a dashed outline at 32% ink for each layout-only wrapper that holds elements, unless its box matches the screen's or its parent's (`layoutBox` in `plan-geometry.js`). **Readable text** draws each line's words as SVG text in the app's font, size, weight and letter spacing, in ink. Each line is pinned to its measured width, so wrapping and alignment match the app even where a font renders differently. Field values are not pinned, because their width is estimated. Password values become one bullet per character before measuring or drawing; empty passwords can show their placeholder. Button inputs show their value only. Checkbox, radio, range, color, file, image and hidden inputs contribute no text.

A region is transient preview state, like Alt-hover distances. Repeat badges group siblings only when their recursive structure, height, four paddings, row and column gaps, four corner radii, display and flex direction match, and the siblings' own widths and four margins match. A descendant's width and margins are not compared, because its width and used auto margins follow its text or value, but media widths and heights are. Numeric comparisons round to whole pixels and ignore positions. The preview draws it with `measureSpacing` for every element inside it. Spacing labels are outlined in their kind's colour, and sizes, radius, ×N badges and the region size are solid accent pills. Radius annotations draw an arc at each rounded corner and one label near the first rounded corner in bottom-right, top-right, top-left, bottom-left order. Labels and copied specs use one value for equal radii or four values in CSS corner order, rounded to whole pixels. Outlines and annotations scale all four radii by the same factor when adjacent corners exceed a side's length, following CSS corner overlap rules. A label that collides slides along its line within the region, and otherwise waits for a higher zoom. Outside app editing, frames do not take the pointer, so `plan-regions.js` relays Shift-drags, Alt+A, Escape and Copy clicks from the studio. While editing, the preview handles them itself in `canvas-input-client.js` before Exact's inspector. Both listen in the capture phase of the window so a region never also starts a frame drag or a selection.

**Appearance** (`studioTheme` and `screenTheme`, persisted Contract states: `system`, `light` or `dark`) opens from the zoom bar as a small dialog with one segmented control for each. The view writes `data-studio-theme` and `data-screen-theme` on the hatch element. A chosen scheme is pinned the way Exact's own dev pin does it: a `:root{color-scheme:…!important}` style, so `light-dark()` colours follow it, and `exact.systemScheme`, which the runtime reads again on a resize. The hatch pins the studio page itself and relays the screens' scheme in each preview's detail message. Plan view's paper follows the screens' scheme, or the browser's while Screens is **System**, because the plan is a drawing of the screens. **System** removes the pin.

**Tidy up layout** (`tidyLayout`, a persisted Contract state: `column` or `collage`) opens from the arrow beside **Tidy up** in the Screens header as the `layout-menu` popover, with a `MenuChoice` for each layout. Choosing one tidies the canvas in it as one undo step; the Tidy up icon and tooltip name the current layout. `layout=collage` in the address selects the collage on each load until a layout is chosen on that page (`tidyLayoutChosen`). The workspace records its active arrangement in `arranged` and `arrangedCollage`. Displayed geometry follows measurements without changing saved positions, undo depth, or the timeline. The automatic layout choice after a bulk add or setup joins that action's undo step; another edit or undo prevents a pending choice from changing it. The Contract keeps a 20-second loading window (`tidyWhenReady`, keyed by `tidyRun`) for initial layout selection and camera fitting, not row placement. Undo, redo, dragging a frame, or an X or Y edit ends the window. An explicit tidy fits the view once. Only bulk adds and setup links keep refitting the camera as measurements arrive (`tidyFit`).

**Size filter** (`filter` in the workspace: absent, `phone`, `tablet` or `desktop`) is a `Segmented` control under the Screens heading, aligned with the heading like an inspector field. Its options size to their labels, and an option with no viewports is disabled. It is hidden until the workspace holds more than one kind. The labels are text because the phone and tablet glyphs read alike at 14px. A viewport's kind comes from its width (`kindOfWidth` in `studio/devices.ts`: under 600, 600 to 1199, 1200 and up), which every preset follows, and the tree row's icon uses the same kind. The filter lives in the workspace model, not in Contract state, because hit testing, snapping, bounds, preview requests and row placement all read it through `isShown`. It is a view of the workspace, like the camera: `setFilter` replaces the document without an undo step, undo and redo carry the current filter onto the document they restore, and the timeline ignores it. The Screens list shows each screen's matching viewports; a screen with none stays as a dimmed row without a fold arrow or an eye. While a filter is on, an arranged workspace places each screen's matching frames as one cell and flows the cells left to right in library order, wrapping into even lines whose outline is nearest 16:10; both tidy layouts share this flow. The remaining frames keep a row each below it, so a drag that freezes positions never leaves overlaps. Saved positions do not change, and the tidy layout returns when the filter ends. Free-placed workspaces keep their positions. The active viewport moves to the same screen's matching size and keeps a frame selection. Choosing a size (`chooseSize`) glides the camera to its screens once they are laid out, and follows them (`sizeFit`) while preview heights arrive and rewrap the lines. Each choice follows for 20 seconds; moving the camera, editing the workspace, or **Edit app** ends it sooner. Zoom animates with the pan (`glideTo`), so canvas drawing reads `cameraX`, `cameraY` and `cameraZoom`, while `px`, `py` and `zoom` hold the target. Reduced motion moves at once. An added or resized viewport outside the filter ends it, so the frame the user just made never disappears. A viewport the page has drawn and the filter then hides is **parked**, not removed: its frame stays on the stage with `visibility: hidden`, inert, and marked `data-parked`, and the preview hatch tells it to hold its looping animations as low detail does. Its preview keeps running, so choosing its size again shows it without a load. Removing the frames instead started every app of a size at the same moment, about ten for Ember, and their entry animations stuttered. A viewport hidden with the eye is still removed, and a reload loads only the shown size. Which viewports have been drawn is kept by the page (`drawn` in `studio/app.ts`), not saved.

**Preview effects** (`previewBlur` and `previewAnimations`, persisted Contract states, both on by default) opens from the zoom bar as the `effects-menu` dialog, built like Appearance: a **Show**/**Hide** segmented control and a one-line description for each. Hiding blur drops backdrop filters at every zoom. Hiding animations removes CSS animations with `animation: none`, so animated elements show their resting style. The two are independent. The zoom-bar button takes the selected colours while either is hidden, and its tooltip gives both states. The view writes `data-preview-blur` and `data-preview-animations` on the hatch element, and the hatch relays them to each canvas preview with the zoom detail level. Switching restyles every visible preview at once, which costs a single long frame; showing animations again restarts the previews' CSS animations.

## Native preview drawer

The drawer floats over the right edge of the canvas, like the other floating chrome, and leaves the canvas frames mounted and editable. The bottom toolbar's phone button, **Preview on iOS** under a project screen's route, and the canvas context menu toggle it; `nativeOpen`, the device and the appearance persist in the Contract. It follows the active screen. The drawer sizes the simulator's screen from the viewport height so the screenshot keeps its aspect ratio, and hides while a sidebar overlays the canvas. **Refresh** is the drawer's primary action. During a job, a step card floats over the screenshot area: each step shows a check, a spinner or a pending dot, the active step shows a timer and a progress bar that fills only while capturing, where the helper sends a real fraction, and slides otherwise, and reduced motion stops the spinner and sliding bar. The job's message, completion and errors appear in a line under the actions, not in a canvas toast. While the app editor holds unapplied drafts, a notice above the actions says the native build does not include them.

The drawer's last section is **Expo Simulators**. Its header pairs Expo's mark (`ExpoMark` in `ui.contract`, a filled glyph on an inverted ink tile, so it reads as a brand rather than a tool icon) with the service name, the connected account, and a settings pencil. Before setup, a one-line explanation sits beside **Set up**. Once connected, **Test remotely** is a secondary button, so the local **Refresh** stays the drawer's one primary action. While a test runs, the section lists its steps inline, styled like the native step card. With a session running, one **Open in Simulator** link opens a helper page in a new tab that moves the session to the selected screen, shows the same steps, and then becomes the simulator. A status line with a green dot names the device, a muted line under it gives the idle limit the helper reports, and **Stop** sits at its end; a muted dot and "Your code changed" replace it when the upload is stale. Links that leave the studio carry the `external-link` icon. The setup dialog is a route, like Project and Add screen: three numbered steps, a password field for the token, and a notice about plan usage above its actions.

## Chat drawer

`exact3/studio/chat.contract` owns the chat. It is a floating panel on the canvas's right edge, above the zoom controls, with the same surface as the other floating bars. The native preview drawer uses the same place, so opening one closes the other, and **Fit** leaves room for the open chat.

- The person's messages are the only bubbles. The model's words are plain text on the panel, and what it is doing is one quiet row: looking around shares a row however many files it reads, and each save has its own.
- An answer that saved something ends in one change card with its summary, the colours it set, **Undo**, **Show code** and the **Before**/**After** switch. While the canvas shows the earlier app, a pill at its top says so and switches back. Cards, not messages, carry actions.
- A card and its timeline entry show one state. **Undo** on the card and **Revert** in the timeline are the same operation, and each updates the other.
- The composer keeps one button in one place: send, or stop while the model works and the field is empty.
- A condition that prevents sending, such as unapplied design changes or a missing sign-in, appears above the composer with the action that resolves it.
- Drawers over the canvas stop wheel events, so they scroll instead of moving the camera.
- The drawer has its own stream and draft, so arriving words never redraw the canvas. Reduced motion removes its entrances and pulses.

## Projects

The project header at the top of the left panel (and the collapsed header on the canvas) opens the `project-menu` popover, as Figma's file name does. It lists the saved projects with `MenuChoice` rows, each with the app's address as its second line and a check on the shown project, followed by **Project settings…** and **Connect another app…**. The Project dialog has two modes: settings edit the shown project, and **Connect another app** opens the result in its own workspace, so its title says so and it has no Disconnect.

Requests that need the person's decision before an app is tied to saved work, and connection problems with the shown project, use a `FloatingBar` 108px above the canvas bottom, in the same place as setup progress and errors, and never more than one at a time: setup first, then a pending choice, then the connection notice. A choice offers **New workspace** and **Use saved** as secondary buttons and an × to cancel. The connection notice uses `ink.danger` for a different app or an app server that isn't running (`offline`: nothing answers at the address) and an info icon otherwise, its own primary **Confirm** only when confirming is the expected next step, and a refresh icon to check again. While the app is offline the studio also checks again every 5 seconds (`connectionRetry`). Inside the Project dialog, the same choice appears under the message with secondary buttons.

Frames whose screen cannot load (a route the app no longer lists, or a project whose address another app answers) draw a dashed `surface.panel` placeholder with the reason instead of the app's not-found page. While the app's server isn't running, frames draw the same placeholder empty, and the connection notice gives the reason once. The Screens panel marks such screens with `circle-alert` in `ink.danger`, and a `surface.notice` row above the list counts them with **Remove**.

## Dropdown placement

In web Studio, keep button popovers 4px from the button, centered on it with at least 8px of horizontal clearance from the window edges. Open on the side with more vertical space and scroll long menus internally. The browser uses the opening button as the anchor, including when the user opens it with the keyboard.

## Context menus

Canvas and tree rows share the `studio-menu` popover. Right-clicking a tree row first selects that row. Canvas hit testing uses the camera coordinates. App inspection offers parent selection, draft undo, finish editing, viewport navigation, and panel actions. Local screens additionally offer duplication, viewport variants, and deletion. Unsupported source restructuring commands are omitted.

Exact owns placement, viewport-edge fitting, action dismissal, and click-away dismissal. The browser menu adapter focuses the first enabled item and supports Up/Down, Home/End, type-ahead, Enter, and Escape. Closing returns focus without scrolling the canvas. Menus preserve native editing behavior inside text fields.

## Layers focus

The Layers tree can focus one group (`layerFocus`, Contract state for the editing session). The tree shows that group and its descendants, indenting from the group, so the 8-level indent limit counts from the focus. Row test IDs keep their full-tree index. A `nav` named **Focused layer path** sits above the tree: a back arrow to the parent group, an **All layers** crumb drawn as the layers icon, an **…** crumb for the grandparent when more groups sit above, the parent, and the focused group marked `aria-current="location"`. The parent crumb shrinks before the focused group's name. Crumbs outline their element in the previews on hover, like rows. Screen roots are never a focus.

Focus stores the source identities (site and repeated instance) of the group and its ancestors, each paired with its tree id, kind and label, and the compiled plan they came from. The view resolves the deepest one still rendered, so a group that disappears falls back to its nearest surviving ancestor and returns when it renders again, and an index shift in tree ids cannot focus another element. Sites belong to a plan, and a rebuild can give a new sibling an old site and path, so after a rebuild only a layer whose identity, tree id, kind and label all match keeps the focus. Collapsed groups above the focus do not hide rows inside it. A tree row's context menu acts on that row, not on a selection still being replaced. A selection outside the focus widens it to the closest group that contains both. Drilling in moves keyboard focus to the back arrow, and the path stays mounted while the focus falls back. Going up focuses the row of the group it left. Starting or finishing editing clears the focus.

## Linked hover

Canvas and layer-tree hover use one active target per connected project. Viewports match by route, query, hash, compiled plan, source site, and repeated-item identity. Internal preview parameters do not distinguish pages. Hidden elements, ambiguous matches, and other routes receive no outline. Hover never changes selection or creates timeline entries.

The preview bridge pushes matching targets to each viewport. Each frame draws its outline from its own element bounds. Pointer exit, cancellation, focus loss, panning, and edit-session closure clear hover. A late leave from a previous viewport cannot clear the current viewport's hover. Source-page reloads invalidate the target; new matching viewports receive the current target.

Exact's native pointer gate runs after the studio's hover handler. The local proxy exposes a read-only instance-table warmup from the pinned inspector module, so repeated items resolve before the first selection. No SDK or application files are changed.

## Design inspector

Properties are grouped into collapsible Position, Layout, Spacing, Text, Typography, Appearance, Fill, Stroke, and Effects sections. Dimensions and typography metrics use paired fields. The source adapter in `tools/inspector-fields.ts` supplies property names, groups, and compound-field metadata; the view does not infer source semantics from displayed labels.

Padding and margin follow Top, Right, Bottom, Left order. Border radius follows Top left, Top right, Bottom right, Bottom left. Gap uses Row and Column. A selected chain control means one value updates every edge or axis. Unlinking exposes independent fields; editing one preserves the others. Linking unequal values uses the first value, as its tooltip explains. Each edit remains one draft operation and one undo step.

On the canvas, every padding side, positive margin, and gap segment of the selection carries its value, colored by kind (`spacing.padding`, `spacing.margin`, `spacing.gap` tokens, each with `-strong`, `-edge`, and `-ink` variants). Spacing rows in the inspector carry a dot in the same color. Dragging a label scrubs its value; release applies it like Enter.

Holding Alt (Option) over another element in the selected element's frame replaces the spacing overlay with redlines (`measure.line`, labels in `measure.ink`): the gap on each axis where the elements are apart, the inset to each edge when one encloses the other, or the offset between matching edges when they overlap. The preview's spacing client measures in the guest's coordinates and sends the lines as `measure-x`, `measure-y` and `measure-target` boxes in the same packet as the spacing boxes. In canvas mode, `canvas-input-client.js` forwards each pointer move to it before the studio's hover handler takes the move. Focus is usually in the studio, so the preview hatch relays Alt presses and releases, and the window losing focus, to each canvas preview as an `exact-design:alt` message; a release or a new selection clears the distances. The packet also carries the selection's untransformed CSS size, which **Fixed** sizing starts from, and its rendered flex direction, which the alignment grid maps its cells by when source leaves `flex-direction` unset. Hovering a label strengthens its fill. Clicking the selected element again keeps its overlay. Segments of one gap property are linked: hovering any of their labels highlights all of them, editing one mirrors the typed value on the others, and their tooltip names the number of gaps it changes.

Linking values is separate from sharing source. The layers icon identifies a shared style. A repeated template shows its instance count beneath the selected element. Source locations remain visible on the selection and available on property tooltips. Dynamic and responsive style expressions stay read-only until the user chooses **Override**. That action stages a static value and records the original expression in the timeline; inspection alone never freezes responsive behavior. Package-owned sources and data-bound text remain read-only.

Number fields mark their input with `data-nudge`: `commit` fields (the inspector) apply a change about 450ms after the last arrow key, as one draft edit, and keep the caret in the field once the draft update re-enables it; the `live` canvas spacing editor only updates its text, so Enter still applies it. Fields whose values are not lengths or numbers (aspect ratio, font family, grid templates, shadows, transform origin) are `off`, so `16/9` stays a ratio. A prefix marked `data-scrub` scrubs the field beside it, 1 per 2px, 10 with Shift. Enter evaluates `+ - * / ( )` with one unit. Fields with non-negative values declare `data-nudge-min="0"`: padding, gaps, dimensions and their limits, border radius and width, font size, line height, opacity, and font weight. Arrow steps and scrubs use that minimum. Margins, position offsets, rotation, letter spacing, and z-index allow negatives, including the canvas margin editor. The hatch raises the field's own `input` and `change` events, so the Contract keeps every value.

Colour rows (`color`, `background-color`, `border-color`) show the swatch of their theme token. The helper reads colour tokens from the design's `describe` answer when the source files change and returns them as `colors`, with each token's light and dark values. The swatch opens the `color-picker` popover: theme colours first, split diagonally when light and dark differ, then a custom value. A literal colour in an app whose theme has colour tokens shows a "Not a theme color" marker.

Once the preview reports that the selection renders as flex, the alignment grid replaces the Align row; other displays keep the Align and Distribute controls. **Stretch** and **Baseline** sit beside the grid, since they have no cell. Its cell sets `justify-content` and `align-items` for the rendered direction through the `align` design operation, which stages both atomically as one undo step, including when the draft undo history is full. Reversed flows mirror the main axis when setting and highlighting a cell. Width and height offer Hug (`auto`), Fill (`100%`) and Fixed. Fixed is available once the preview has measured the current selection in its frame and build, and writes that measurement, zero included. It uses `offsetWidth` or `offsetHeight`, subtracting padding and borders for content-box elements, so transforms do not inflate the size. An unwritten `flex-direction` reads as the direction the preview renders, not the catalog default. Draft previews resolve a theme name before CSS: a role such as `AccentColor` has no CSS variable, so the preview uses its folded value rather than the browser's system colour of the same name.

Common controls appear even when no attribute is written on the element. Editing an unset value adds a local source attribute. **Add property** exposes additional sizing, flex, grid, positioning, and visual settings from `tools/property-catalog.ts`; choosing one stages its default value. X and Y become editable after choosing a positioning mode such as Relative or Absolute. Opacity accepts percentages. Flow and alignment use labeled icon controls.

Source adapters distinguish literal replacement, new inline attributes, and explicit expression replacement. `tools/source-properties.ts` locates complete values and safe insertion points without evaluating expressions. Additions at the same source location are grouped into a single formatted insertion. Every Apply checks file digests and validates the entire batch with the pinned compiler before writing. Unsupported or ambiguous source locations are not offered as writable controls.

Background polling does not set write-busy state, fade draft actions, or refresh the timeline. Actual write responses clear write-busy state; successful journal changes refresh history. Transient request errors preserve the last inspector result while reporting the error.

Literal text uses a multiline Content field. Preview text overrides preserve the runtime's underlying text and restore it on undo or discard. Source writes escape the literal, validate the batch, and check the file digest. Text bound to application data remains read-only here.

## Review before Apply

Pending drafts appear in a highlighted card at the top of the inspector with a count, undo, discard, **Review**, and **Apply**. **Review** opens a dialog that groups `draftFiles` by source file in line order. Each change shows its property icon, readable name, element label, line, and a `property=value` diff, with swatches for literal colours and badges for new properties, replaced expressions, and shared styles. A per-change revert sends the `revert` design operation: it removes one patch, keeps the rest of the draft, adds one undo step, and records a timeline entry. Applying or discarding from the dialog uses the same checked operations as the card, and the dialog closes when the draft is empty.

`studio/draft-review.ts` builds the review model from the serialized draft, so older saved drafts render without migration. Patches store the selected element's label when staged.

## Design timeline

The clock button in the floating toolbar opens a horizontal sequence of edits. Each point uses an icon for its operation or edited property. Selecting it shows the action, element, author, time, source address, and before/after values. `studio/history-icons.ts` derives icons from event metadata, so older saved entries gain the same treatment. Opening history does not rewind the live design. Closing it restores the full canvas area.

A chat answer is one point for its whole life. Its detail row carries a state pill, **Applied** or **Reverted**, on `surface.field` like the header's count, and beside it the entry's one action: a 24px `SecondaryButton` reading **Revert** (`undo-2`) or **Reapply** (`redo-2`). The button sits with the state it changes, not at the panel's far edge. Its tooltip names the action and what it does, or the condition that disables it; a refusal appears under the row as an `ink.danger` icon with the helper's reason, and clears when another point is selected. A reverted point keeps the chat icon at 45% opacity and strikes its number through, so the state reads without colour, and its tooltip and accessible name say "reverted". The action is the next Tab stop after the points. An answer saved without its code shows the pill and a muted note instead of the button.

`studio/design-history.ts` persists a journal in each project's `history.json`. Entries have an ID, parent ID, timestamp, project, actor (`user` or `ai`), operation kind, target, structured changes, and before/after state. Entries are only added, with one exception: a chat answer's `state`. The manual editor records `user`. The chat records one `ai` entry for each finished answer through the helper's `/agent/action`: the studio takes the records with `records`, saves them, then confirms them with `recorded`, so a failed save keeps them for the next try. The entry holds the helper's name for the change (`ref`) and the change itself (`kept`), which never reaches the view. An undo or redo, from the card or the timeline, changes the entry's `state` in place (`DesignHistory.mark`), so comparing an answer back and forth adds nothing.

Timelines saved before this hold an `ai-undo` or `ai-redo` row for every flip. `foldChat` leaves those rows out of the view and gives the answer they name the state the flips ended in; the saved file is not rewritten. Those answers kept no code, so they show their state without **Revert**.

Source events include draft edits, undo, discard, and Apply to code. Workspace events include screen-library changes, geometry, local layer properties, creation, deletion, undo, and redo. Pointer movement is committed as one geometry edit. Selection, hovering, camera movement, and no-op writes create no entries. History is scoped by the connected project origin, like saved drafts, and survives editor and helper restarts in the same browser storage.

Workspace events retain document snapshots. Source events retain draft patches, original values, source addresses, and file hashes. These are comparison evidence, not full source-repository or application-state snapshots. Point comparison, branching, replay, and rollback of applied design edits are not implemented; a chat answer is the one entry that can be taken back. Undoing or discarding a draft adds an event rather than removing its earlier history.

## Verification

- `bun run test`: source editing, persistence, selection, geometry, proxy, and theme contrast tests.
- `bun run test:ui`: Exact behavior tests, including camera coordinates and context actions.
- `bun run verify` and `bun run build` check both web apps and publish release output.

New controls use these primitives and add behavior tests where they introduce interaction or state. Changes to tokens apply to all consumers; feature-specific source editing belongs outside the component library.
