# TableRead - Desktop Screenplay Audio Studio

A lightweight desktop application for reading and listening to screenplays from Google Docs, powered by **Gemini 3.8 Flash TTS** and your choice of **Gemini model** for the Dramatist Engine.

---

## Features

- **Google Drive & Docs Direct Integration**:
  - Open Google Docs directly via Google Drive file search or URL paste.
  - Import Google sign-in credentials in Settings or the setup guide. TableRead stores them in `~/.tableread/credentials`.
  - **Live Refresh with Differential Caching**: Make edits in your Google Doc, hit **Refresh**, and only modified scenes are invalidated. Unaltered scenes keep their cached audio.
  - **Clean** keeps Heading 1 (scene heading) entries in the original Google Docs outline and removes other heading types.
- **Smart Scene Chunking**:
  - Automatically parses screenplays into natural scene chunks (~500–1,500 characters).
  - Automatically splits extra-long scenes at natural action/dialogue boundaries into sub-parts (`Sc. 3a`, `Sc. 3b`).
- **Two-Stage Gemini AI Pipeline**:
  - **Stage 1 (Dramatist Engine)**: The Gemini model of your choice turns raw script formatting into spoken audio prose with natural attributions and inline emotional vocal tags (`<laugh>`, `<sigh>`, `<pause>`).
  - **Stage 2 (Gemini 3.8 Flash TTS)**: State-of-the-art studio voice generation with multi-speaker support.
- **Hybrid Voice Casting**:
  - Auto-detects all characters from script headings.
  - Assign distinct voices from Gemini's HD prebuilt voice library to each character and the Narrator.
  - One-click toggle for Single Narrator mode (audiobook style).
- **Custom Prompts & Direction**:
  - Customize the **Dramatist System Prompt** for script rewriting rules.
  - Customize the **TTS Performance Note** (`systemInstruction`) for overall acting direction and room tone.
- **Interactive Two-Pane Reader & Player**:
  - Left pane: Scene index with live status indicators (Cached, Generating, Playing).
  - Center pane: Formatted screenplay paper with active-chunk auto-scrolling.
  - Bottom bar: Persistent audio controls with 10s skips, scrub timeline, playback speed (0.8x–1.5x), Auto-Advance, and 1-chunk lookahead background pre-buffering.

---

## Getting Started

### 1. Installation

```bash
cd "TableReadApp"
npm install
```

### Clean a Google Docs Outline

On macOS, open the screenplay in Google Chrome with editing access and expand the outline of its first document tab. In Chrome, turn on **View → Developer → Allow JavaScript from Apple Events**. The first time you run the cleaner, macOS may ask whether TableRead can control Chrome.

Load the same screenplay in TableRead and click **Clean**. TableRead checks the outline against the document’s Heading 1 paragraphs, restores missing scene headings with Google Docs’ **Add to document outline** command, then removes other entries. **Stop** pauses after the current batch. **Retry** checks the document and live outline again. If TableRead cannot verify a scene heading for restoration, use the heading link and restore it in Google Docs before retrying.

---

## First-run setup

TableRead opens the setup guide on a fresh install. Create or copy a key in Google AI Studio, paste it into TableRead, then sign in to Google Drive. The key check lists available models. Audio and script processing run only when requested and use the tester's own Gemini project. A billing-enabled Gemini project is required when making the app available to users in the UK, EEA, or Switzerland. See [Google's Gemini API terms](https://ai.google.dev/gemini-api/terms).

Open the guide again from **Settings → Open setup guide**. To replay the automatic launch, quit TableRead, set `"showSetupOnLaunch": true` in `~/.tableread/config.json`, then reopen the app. Completing or deferring setup sets it to `false`. Existing installs with a saved key keep their normal launch unless they enable the flag.

## Open a document

Use **Open** for Word (`.docx`), PDFs with selectable text, and plain-text (`.txt`) files, or to paste text directly. Use **Google Drive** to open a Google Doc. Both dialogs share the **This document is a screenplay** checkbox. Its setting persists across imports and app launches. For regular documents, TableRead uses headings where available and sends the text straight to the narrator.

## Build for beta testers

1. Set up a TableRead Google Cloud project once. Enable the Google Drive and Google Docs APIs. Configure Google Auth Platform for **External** users, add each tester's Google account under **Test users**, and download a **Desktop app** OAuth client JSON. External testing grants generally need renewing after seven days. See [Google's OAuth testing rules](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview).
2. Keep the downloaded JSON outside the checkout. Set `TABLEREAD_GOOGLE_OAUTH_FILE` to its absolute path each time you build a beta. This includes the desktop client configuration in the app so testers can sign in with their own accounts. The client configuration is readable in the bundle and must be for a Desktop app. Keep Gemini keys, Google user tokens, and Apple signing credentials out of the app. Local OAuth client files still take precedence when present.
3. Install a **Developer ID Application** signing identity and configure [Tauri’s Apple notarization credentials](https://v2.tauri.app/distribute/sign/macos/#notarization). Reuse the same Google client, signing identity, and notarization credentials for subsequent builds.

   ```bash
   export TABLEREAD_GOOGLE_OAUTH_FILE="/absolute/path/to/desktop-client.json"
   npm run build
   xcrun stapler validate "src-tauri/target/universal-apple-darwin/release/bundle/macos/TableRead.app"
   ```

4. Before sharing, open the resulting app on a clean Mac account. Confirm the app opens, the setup guide appears, Google Drive sign-in works with an allowlisted account, and a short scene generates with that tester's Gemini key. Review [Apple's macOS distribution guide](https://developer.apple.com/macos/distribution/) for signing and notarization.

A build without a bundled desktop client can still use a client file imported in the guide. Public Drive sign-in with the current broad read scopes needs Google's production verification. See [Google's scope classifications](https://developers.google.com/workspace/docs/api/auth).

## Build TableRead

TableRead is a native Tauri desktop app with no bundled Node runtime. The installed build is named **TableRead.app**.

Build on a Mac with Xcode Command Line Tools, Node, and Rust. Install both Rust targets for a Universal build.

```bash
npm ci
rustup target add x86_64-apple-darwin aarch64-apple-darwin
npm run build
```

Choose a single architecture with `npm run build -- silicon` (`aarch64-apple-darwin`), `npm run build -- intel` (`x86_64-apple-darwin`), or `npm run build -- universal`. The bundle is written under `src-tauri/target/<target>/release/bundle/macos/` unless `CARGO_TARGET_DIR` overrides the build directory. Testers do not need to install Node for TableRead.

TableRead reads settings, credentials, the last document, and cached audio from `~/.tableread`. Use the same `TABLEREAD_GOOGLE_OAUTH_FILE` when testing an upgrade from a build that used a bundled Google client. For an isolated startup check, launch the preview executable with a temporary `HOME` and `TABLEREAD_TAURI_HEADLESS=1`.

PDF export uses the existing `afterwriting` installation (and system Node.js when `afterwriting` runs as a `.js` script).
