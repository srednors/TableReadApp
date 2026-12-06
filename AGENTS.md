# TableRead agent rules

## Rebuild and install after every change

After any change to the app's code or bundled assets, once tests and the typecheck pass:

1. Run `scripts/install-app.sh`. It runs `npm run build:dir` (a universal build for Intel and Apple Silicon), quits a running TableRead with a normal quit signal, replaces `~/Applications/TableRead.app` if that exists (otherwise `/Applications/TableRead.app`), checks that the installed `app.asar` matches the build, and reopens the app if it was open.
2. If the script reports that TableRead did not quit, ask the user to quit it, then run `scripts/install-app.sh --skip-build`. Never force-kill the app.
3. Report the result, including when the build or install failed.

Changes that only touch documentation or tests need no rebuild.

## User data

The app reads `~/.tableread/config.json` into memory at launch and writes it back whenever Settings is saved. Quit TableRead before editing that file by hand, otherwise the running app can overwrite the edit. Never print `geminiApiKey`.
