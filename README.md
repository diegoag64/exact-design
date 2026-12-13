# Exact Design

> **Very experimental.** Expect bugs and breaking changes.

**A visual editor for Exact apps.**

Compare phone, tablet, and desktop layouts on one canvas. Edit layout and appearance in live previews, then review your draft before applying it to source.

[Run locally](#run-locally) · [Try the demo](#try-the-demo) · [Use the studio](docs/use-the-studio.md) · [Changelog](CHANGELOG.md)

![Exact Design showing Ember at phone, tablet, and desktop sizes on one canvas](docs/images/studio-overview.png)

Blank screens support editable layers and Contract export.

## Run locally

To run the [Exact3 web migration](docs/development.md#exact3-web-migration) alongside the original studio, use `bun run setup:exact3` followed by `bun run dev:exact3`. The launcher prints a connection link for Ember.

On Windows, follow [the WSL2 setup](docs/development.md#develop-on-windows-with-wsl2). The pinned SDK does not support running the studio directly in PowerShell.

Install Bun 1.4.2 and Rust through rustup, then run:

```sh
bun run setup
bun run dev
```

Open [the studio](http://127.0.0.1:5173) at `http://127.0.0.1:5173`. Setup installs the pinned Exact SDK in `.exact-sdk`. The editor also uses port 5175 for its local preview helper.

## Try the demo

In a second terminal, start Ember:

```sh
bun run demo
```

Open the setup link printed in the terminal to add Ember's screens at phone, tablet, and desktop sizes.

`bun run demo:lumen` starts Lumen, a personal finance app, on port 5177 and prints its setup link.

Select a viewport, click **Edit app**, and change a property. Click **Review** to inspect the draft, then **Apply changes** to write it to source.

![The energy card selected across Ember's viewports, with the Layers tree and layout inspector open](docs/images/studio-inspector.png)

## Documentation

| Guide | What you'll find |
| --- | --- |
| [Use the studio](docs/use-the-studio.md) | Connect your app, arrange screens, and edit drafts |
| [Development](docs/development.md) | Commands, test requirements, and source layout |
| [Studio design system](docs/studio-design-system.md) | Shared controls, tokens, icons, and interactions |
| [Ember](examples/ember/README.md) | The demo app and its screens |
| [Waymark](examples/waymark/README.md) | A second, art-directed demo: a game companion app |
| [Lumen](examples/lumen/README.md) | A finance app with Liquid Glass panels |
| [Contributing](CONTRIBUTING.md) | Report issues, run checks, and open pull requests |

[Changelog](CHANGELOG.md) · [Security policy](SECURITY.md)

## Status

Browser previews run the web build, including at iPhone and iPad sizes. The native preview drawer shows read-only Simulator screenshots that you refresh by hand; live native mirroring and macOS previews are not implemented. Figma file import, structural source editing, and rollback of applied drafts are not implemented. Enlarged system text still needs accessibility work.

Native capture techniques draw on [Expo Explore](https://github.com/expo/explore), by Expo and its contributors. See the [attribution and source references](docs/development.md#attribution).

## License

Exact Design is released under the [MIT License](LICENSE). Vendored icons keep their own licenses: [Lucide](studio/assets/lucide/LICENSE) in the studio and [Phosphor](examples/ember/assets/icons/LICENSE) in Ember and [Lumen](examples/lumen/assets/icons/LICENSE). Waymark's typeface, Almendra, is under the [SIL Open Font License](examples/waymark/assets/fonts/OFL.txt).
