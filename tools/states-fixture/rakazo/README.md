# Rakazo preview states

> **Temporary.** This file exists until the Exact SDK supports preview states ([diegoag64/exact#7](https://github.com/diegoag64/exact/issues/7)). After that work lands, Rakazo declares its states as `preview` blocks in its own `app.test.contract`, and the studio reads them from the dev server. The format, the setup below, and this folder can then change or go away.

`preview-states.json` declares 15 states for [Rakazo](https://github.com/elie222/rakazo)'s Exact app: signed-in screens, an empty inbox, signed out, and each route that has parameters. Rakazo's repository doesn't include the file, so this copy keeps the demo reproducible. The file was written against Rakazo at commit `6794623`.

The tests don't read this folder. The studio reads `preview-states.json` only from a registered app folder.

To preview Rakazo with these states:

1. Clone Rakazo and start its Exact dev server.
2. Copy `preview-states.json` into Rakazo's `apps/exact/` folder, next to `app.json`.
3. Start the studio with that folder registered:

	```sh
	EXACT_DESIGN_APPS=/path/to/rakazo/apps/exact bun run dev
	```

4. Connect Rakazo's dev server. Onboarding lists the 15 states with a **Fixtures** tag.

The file's `"fixtures": "app.test.contract"` line reads the shared answers from Rakazo's test file, so the file works only inside a Rakazo checkout. The routines answers are in this file, because Rakazo's test file has none.
