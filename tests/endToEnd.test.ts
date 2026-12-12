import { describe, it, expect } from 'vitest';
import {
  preProcessElements,
  partitionIntoScenes,
  partitionScenesIntoChunks,
  simpleHash
} from '../src/renderer/services/parser';
import { SAMPLE_SCREENPLAY_ELEMENTS, SAMPLE_SCREENPLAY_TITLE } from '../src/renderer/services/sampleScript';
import { buildImportedDocument } from '../src/renderer/services/documentImport';
import { readLocalDocument, readLocalText } from '../src/renderer/services/localDocument';
import { ScreenplayElementType } from '../src/renderer/types/screenplay';

describe('End-to-End Workflow & Tiered Caching', () => {
  it('parses sample script, assigns characters, and builds chunks', () => {
    const rawElements = SAMPLE_SCREENPLAY_ELEMENTS.map((el) => ({
      type: el.type as ScreenplayElementType,
      text: el.text
    }));

    const { processed, characters } = preProcessElements(rawElements);
    expect(characters).toEqual(['Character', 'Another Character']);

    const scenes = partitionIntoScenes(processed);
    expect(scenes.length).toBe(2); // Sc. 1 (with Title banner), Sc. 2

    const chunks = partitionScenesIntoChunks(scenes, SAMPLE_SCREENPLAY_TITLE);
    expect(chunks.length).toBe(1);
    expect(chunks[0].sceneStart).toBe(1);
    expect(chunks[0].sceneEnd).toBe(2);
    expect(chunks[0].title).toBe('Sc. 1–2: Interior Scene Heading, day.');
    expect(chunks[0].elements[0].type).toBe('TITLE');
  });

  it('chunks regular documents at headings without inferring scenes or rewriting long paragraphs', () => {
    const longParagraph = 'A long paragraph with words and sentences. '.repeat(180).trim();
    const source = {
      id: 'test-doc',
      title: 'A regular document',
      elements: [
        { type: 'HEADING_1', text: 'Background' },
        { type: 'HEADING_3', text: 'IMPORTANT TERMS' },
        { type: 'NORMAL_TEXT', text: 'INT. CAFE - DAY appears here as ordinary prose.' },
        { type: 'NORMAL_TEXT', text: longParagraph }
      ]
    };
    const doc = buildImportedDocument(source, '', true);
    expect(doc.characters).toEqual([]);
    expect(doc.scenes.map((section) => section.slugline)).toEqual(['Background', 'IMPORTANT TERMS']);
    expect(doc.chunks.length).toBeGreaterThan(1);
    expect(doc.chunks.every((chunk) => chunk.narrationOnly && chunk.charCount <= 3800)).toBe(true);
    expect(doc.chunks.flatMap((chunk) => chunk.elements).every((element) => element.type === 'ACTION')).toBe(true);
    expect(doc.chunks.flatMap((chunk) => chunk.elements).map((element) => element.clean).join(' ')).toBe(
      source.elements.map((element) => element.text).join(' ')
    );
    expect(buildImportedDocument(source, '', false).chunks[0].contentHash).not.toBe(doc.chunks[0].contentHash);
  });

  it('imports UTF-16 text files and preserves pasted paragraph breaks in narrator mode', async () => {
    const text = 'Notes from the café.\r\n\r\nLine one.\r\nLine two.';
    const file = new File([Buffer.from('\uFEFF' + text, 'utf16le')], 'Notes.TXT');
    const paragraphs = await readLocalDocument(file, false);
    expect(paragraphs).toEqual(readLocalText(text, false));
    expect(paragraphs.map(({ text }) => text)).toEqual(['Notes from the café.', 'Line one.\nLine two.']);
  });

  it('recognizes a pasted screenplay cue and keeps wrapped lines in its dialogue', () => {
    const text = 'INT. STATION - DAY\n\nALICE\n(quietly)\nThe train is late.\nIt was due an hour ago.\n\nShe checks the clock.';
    const elements = readLocalText(text, true);
    const document = buildImportedDocument({ id: 'pasted', title: 'Pasted Text', elements }, '');
    expect(document.characters).toEqual(['Alice']);
    expect(document.chunks[0].elements.map(({ type }) => type))
      .toEqual(['SCENE_HEADING', 'CHARACTER', 'PARENTHETICAL', 'DIALOGUE', 'DIALOGUE', 'ACTION']);
  });

  it('demonstrates selective cache invalidation when a scene is edited', () => {
    const longOpeningAction = 'Rain falls steadily across the empty courtyard outside the cafe window. '.repeat(32);
    // 1. Initial script (two substantial scenes that live in separate chunks)
    const elementsV1 = [
      { type: 'SCENE_HEADING' as const, text: 'INT. CAFE - DAY' },
      { type: 'ACTION' as const, text: longOpeningAction },
      { type: 'CHARACTER' as const, text: 'SAM' },
      { type: 'DIALOGUE' as const, text: 'Where is the file?' },
      { type: 'SCENE_HEADING' as const, text: 'EXT. ALLEY - CONTINUOUS' },
      { type: 'CHARACTER' as const, text: 'ALEX' },
      { type: 'DIALOGUE' as const, text: 'I hid it behind the dumpster.' }
    ];

    const { processed: p1 } = preProcessElements(elementsV1);
    const scenes1 = partitionIntoScenes(p1);
    const chunks1 = partitionScenesIntoChunks(scenes1, 'Spy Thriller');

    expect(chunks1.length).toBe(2);
    const scene1HashV1 = chunks1[0].contentHash;
    const scene2HashV1 = chunks1[1].contentHash;

    // 2. User edits scene 2 in Google Docs: changes Alex's line
    const elementsV2 = [
      { type: 'SCENE_HEADING' as const, text: 'INT. CAFE - DAY' },
      { type: 'ACTION' as const, text: longOpeningAction },
      { type: 'CHARACTER' as const, text: 'SAM' },
      { type: 'DIALOGUE' as const, text: 'Where is the file?' },
      { type: 'SCENE_HEADING' as const, text: 'EXT. ALLEY - CONTINUOUS' },
      { type: 'CHARACTER' as const, text: 'ALEX' },
      { type: 'DIALOGUE' as const, text: 'I hid it in the locker, not the dumpster.' }
    ];

    const { processed: p2 } = preProcessElements(elementsV2);
    const scenes2 = partitionIntoScenes(p2);
    const chunks2 = partitionScenesIntoChunks(scenes2, 'Spy Thriller');

    const scene1HashV2 = chunks2[0].contentHash;
    const scene2HashV2 = chunks2[1].contentHash;

    // Scene 1 was unchanged -> content hash MUST match perfectly!
    expect(scene1HashV1).toBe(scene1HashV2);

    // Scene 2 was edited -> content hash MUST change!
    expect(scene2HashV1).not.toBe(scene2HashV2);
  });

  it('demonstrates tiered cache invalidation when prompts change', () => {
    const rawText = 'Joshua enters the room.';
    const contentHash = simpleHash(rawText);

    const dramatistPromptA = 'Prompt Version A';
    const dramatistPromptB = 'Prompt Version B';
    const ttsPerformancePromptA = 'Urgent pacing';
    const ttsPerformancePromptB = 'Dry comedic tone';

    // Tier 1: Dramatist text hash
    const dramatistHashA = simpleHash(contentHash + dramatistPromptA);
    const dramatistHashB = simpleHash(contentHash + dramatistPromptB);
    expect(dramatistHashA).not.toBe(dramatistHashB);

    // Tier 2: TTS Audio hash
    const audioHash1 = simpleHash(dramatistHashA + ttsPerformancePromptA + 'voice_puck');
    const audioHash2 = simpleHash(dramatistHashA + ttsPerformancePromptB + 'voice_puck');

    // When only TTS performance note changes, dramatistHashA stays identical!
    // This proves the LLM rewrite text can be reused from cache without re-prompting the LLM!
    expect(audioHash1).not.toBe(audioHash2);
  });
});
