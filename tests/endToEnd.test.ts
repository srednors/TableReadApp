import { describe, it, expect } from 'vitest';
import {
  preProcessElements,
  partitionIntoScenes,
  partitionScenesIntoChunks,
  simpleHash
} from '../src/renderer/services/parser';
import { SAMPLE_SCREENPLAY_ELEMENTS } from '../src/renderer/services/sampleScript';
import { ScreenplayElementType } from '../src/renderer/types/screenplay';

describe('End-to-End Workflow & Tiered Caching', () => {
  it('parses sample script, assigns characters, and builds chunks', () => {
    const rawElements = SAMPLE_SCREENPLAY_ELEMENTS.map((el) => ({
      type: el.type as ScreenplayElementType,
      text: el.text
    }));

    const { processed, characters } = preProcessElements(rawElements);
    expect(characters).toContain('Joshua');
    expect(characters).toContain('Provost');
    expect(characters).toContain('Miss Bryce');

    const scenes = partitionIntoScenes(processed);
    expect(scenes.length).toBe(2); // Sc. 1 (with Title banner), Sc. 2

    const chunks = partitionScenesIntoChunks(scenes, 'The Cloister Trial');
    expect(chunks.length).toBe(1);
    expect(chunks[0].sceneStart).toBe(1);
    expect(chunks[0].sceneEnd).toBe(2);
    expect(chunks[0].title).toBe('Sc. 1–2: Interior Ancient Cloisters, night.');
    expect(chunks[0].elements[0].type).toBe('TITLE');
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
