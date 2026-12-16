# Exact Design

> **Very experimental.** Expect bugs and breaking changes.

**A visual editor for Exact apps.**

Compare phone, tablet, and desktop layouts on one canvas. Edit layout and appearance in live previews, then review your draft before applying it to source.

[Run locally](#run-locally) · [Try the demo](#try-the-demo) · [Use the studio](docs/use-the-studio.md) · [Changelog](CHANGELOG.md)

![Exact Design showing Ember at phone, tablet, and desktop sizes on one canvas](docs/images/studio-overview.png)

Blank screens support editable layers and Contract export.

Upgrading from Exact 2? [Check what happens to existing projects and drafts](docs/use-the-studio.md#upgrade-from-exact-2) before switching.

## Run locally

Install Bun 1.4.5, Node.js, Git and Rust through rustup. From the repository root run

```sh
bun run setup
bun run dev
```

Open [Studio](http://127.0.0.1:5273/). The launcher serves Studio, Ember and the local helper together. On a Mac with Xcode, run `bun run mac` in a second terminal for the native workspace.

Already running `exact dev`? In web Studio, choose **New project** and paste the local URL. Studio finds the source folder automatically on macOS and Linux. You can also launch an app with `bun run dev --project=/path/to/app`. See [Connect your app](docs/use-the-studio.md#connect-your-app).

## Try the demo

Open [Studio with Ember](http://127.0.0.1:5273/?connect=http://127.0.0.1:5274&name=Ember&viewports=Core&show=Today,Welcome,Onboarding%20Goal) or [Ember alone](http://127.0.0.1:5274/). Apply writes to the [Ember source](exact3/ember/app.contract) in this checkout.

Select a viewport, click **Edit app**, and change a property. Click **Review** to inspect the draft, then **Apply changes** to write it to source.

![The energy card selected across Ember's viewports, with the Layers tree and layout inspector open](docs/images/studio-inspector.png)

## Documentation

| Guide | What you'll find |
| --- | --- |
| [Use the studio](docs/use-the-studio.md) | Connect your app, arrange screens, and edit drafts |
| [Development](docs/development.md) | Commands, test requirements, and source layout |
| [Studio design system](docs/studio-design-system.md) | Shared controls, tokens, icons, and interactions |
| [Ember](docs/development.md#ember-data-and-publication) | Data, storage and web publication |
| [Contributing](CONTRIBUTING.md) | Report issues, run checks, and open pull requests |

[Changelog](CHANGELOG.md) · [Security policy](SECURITY.md)

## Status

Studio supports Exact3 only. Source editing and chat require a verified local project. Other URLs are preview-only. The bundled Ember build is web-only. Native Studio has separate workspace storage and does not share the web launcher’s editing session.

Native capture techniques draw on [Expo Explore](https://github.com/expo/explore), by Expo and its contributors. See the [attribution and source references](docs/development.md#attribution).

## License

Exact Design is released under the [MIT License](LICENSE). Vendored icons keep their own licenses. See [Lucide](studio/assets/lucide/LICENSE) and [Phosphor](exact3/ember/assets/icons/LICENSE).
