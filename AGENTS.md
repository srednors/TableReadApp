# TableRead agent rules

## Rebuild and install after every change

After any change to the app's code or bundled assets, once tests and the typecheck pass:

1. Run `scripts/install-app.sh`. It builds the Universal Tauri app, quits the running copy normally, installs **TableRead Tauri.app** in Applications, verifies the bundle, and reopens it if it was open.
2. If the app does not quit, ask the user to quit it and rerun with `--skip-build`. Never force-kill the app.
3. Report the install result.

Changes that only touch documentation or tests need no rebuild.

## User data

The app reads `~/.tableread/config.json` into memory at launch and writes it back whenever Settings is saved. Quit TableRead before editing that file by hand, otherwise the running app can overwrite the edit. Never print `geminiApiKey`.
