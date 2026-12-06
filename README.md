# TableRead - Desktop Screenplay Audio Studio

A lightweight desktop application for reading and listening to screenplays from Google Docs, powered by **Gemini 3.8 Flash TTS** and the **Gemini Flash Dramatist Engine**.

---

## Features

- **Google Drive & Docs Direct Integration**:
  - Open Google Docs directly via Google Drive file search or URL paste.
  - Automatic detection of Google OAuth credentials from `~/.screenplayReader/credentials`.
  - **Live Refresh with Differential Caching**: Make edits in your Google Doc, hit **Refresh Doc**, and only modified scenes are invalidated—unaltered scenes keep their cached audio.
  - **Clean Outline** keeps Heading 1 entries in the original Google Docs outline.
- **Smart Scene Chunking**:
  - Automatically parses screenplays into natural scene chunks (~500–1,500 characters).
  - Automatically splits extra-long scenes at natural action/dialogue boundaries into sub-parts (`Sc. 3a`, `Sc. 3b`).
- **Two-Stage Gemini AI Pipeline**:
  - **Stage 1 (Dramatist Engine)**: Gemini 3.8 / 2.5 Flash turns raw script formatting into spoken audio prose with natural attributions and inline emotional vocal tags (`<laugh>`, `<sigh>`, `<pause>`).
  - **Stage 2 (Gemini 3.8 Flash TTS)**: State-of-the-art studio voice generation with multi-speaker support.
- **Hybrid Voice Casting**:
  - Auto-detects all characters from script headings.
  - Assign distinct voices from Gemini's HD prebuilt voice library (Puck, Charon, Fenrir, Orus, Kore, Aoede, Zephyr, Leda) to each character and the Narrator.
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

### 2. Run in Development Mode

```bash
npm run dev
```

### 3. Build Desktop Application

```bash
npm run build
```

### Clean a Google Docs Outline

On macOS, open the screenplay in Google Chrome with editing access and expand the outline of its first document tab. In Chrome, turn on **View → Developer → Allow JavaScript from Apple Events**. The first time you run the cleaner, macOS may ask whether TableRead can control Chrome.

Load the same screenplay in TableRead and click **Clean Outline**. TableRead checks the outline against the document’s Heading 1 paragraphs, restores missing scene headings with Google Docs’ **Add to document outline** command, then removes other entries. **Stop** pauses after the current batch. **Retry** checks the document and live outline again. If TableRead cannot verify a scene heading for restoration, use the heading link and restore it in Google Docs before retrying.

---

## Configuration

1. **Gemini API Key**: Open Settings (gear icon) and paste your API key from [Google AI Studio](https://aistudio.google.com/). Keys linked to your Google AI Pro account use your subscription baseline quotas.
2. **Google Drive Access**: If not already configured, click "Connect Drive" or place your `credentials.json` in `~/.tableread/credentials/`.
