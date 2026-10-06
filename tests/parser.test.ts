import { describe, it, expect } from 'vitest';
import {
  mapHeadingToElementType,
  normalizeSceneHeading,
  normalizeCharacter,
  normalizeActionProse,
  preProcessElements,
  partitionIntoScenes,
  partitionScenesIntoChunks
} from '../src/renderer/services/parser';

describe('TableRead Parser', () => {
  it('maps headings correctly', () => {
    expect(mapHeadingToElementType('HEADING1', 'INT. OFFICE - DAY')).toBe('SCENE_HEADING');
    expect(mapHeadingToElementType('HEADING2', 'Joshua walks in.')).toBe('ACTION');
    expect(mapHeadingToElementType('HEADING3', 'JOSHUA')).toBe('CHARACTER');
    expect(mapHeadingToElementType('HEADING4', '(smiling)')).toBe('PARENTHETICAL');
    expect(mapHeadingToElementType('HEADING5', 'Hello world.')).toBe('DIALOGUE');
    expect(mapHeadingToElementType('HEADING6', 'FADE OUT.')).toBe('TRANSITION');
  });

  it('normalizes scene headings to natural spoken form', () => {
    expect(normalizeSceneHeading('INT. MANSION - NIGHT')).toBe('Interior Mansion, night.');
    expect(normalizeSceneHeading('EXT. CENTRAL PARK - DAY')).toBe('Exterior Central Park, day.');
    expect(normalizeSceneHeading('INT./EXT. CAR - CONTINUOUS')).toBe('Interior/Exterior Car, continuous.');
  });

  it('normalizes character names and extensions', () => {
    const charVo = normalizeCharacter('JOSHUA (V.O.)');
    expect(charVo.name).toBe('Joshua');
    expect(charVo.extension).toBe('voiceover');
    expect(charVo.cleanText).toBe('Joshua (voiceover)');

    const charContd = normalizeCharacter('PROVOST (CONT\'D)');
    expect(charContd.name).toBe('Provost');
    expect(charContd.contd).toBe(true);
    expect(charContd.cleanText).toBe('Provost (continuing)');
  });

  it('de-capitalizes sound effects and known character names in action prose', () => {
    const knownChars = [{ rawName: 'JOSHUA', baseName: 'Joshua', name: 'Joshua' }];
    const action = normalizeActionProse('JOSHUA opens the heavy metal door. CLUNK.', knownChars);
    expect(action).toBe('Joshua opens the heavy metal door. Clunk!');
  });

  it('partitions script elements into scenes and smart chunks', () => {
    const rawElements = [
      { type: 'SCENE_HEADING' as const, text: 'INT. COFFEE SHOP - DAY' },
      { type: 'ACTION' as const, text: 'Rain streaks the glass window.' },
      { type: 'CHARACTER' as const, text: 'SARAH' },
      { type: 'DIALOGUE' as const, text: 'Two coffees, please.' },
      { type: 'SCENE_HEADING' as const, text: 'EXT. STREET - CONTINUOUS' },
      { type: 'ACTION' as const, text: 'She steps out into the downpour.' }
    ];

    const { processed } = preProcessElements(rawElements);
    const scenes = partitionIntoScenes(processed);
    expect(scenes.length).toBe(2);
    expect(scenes[0].slugline).toBe('Interior Coffee Shop, day.');
    expect(scenes[1].slugline).toBe('Exterior Street, continuous.');

    const chunks = partitionScenesIntoChunks(scenes, 'Test Script');
    expect(chunks.length).toBe(2);
    expect(chunks[0].title).toContain('Sc. 1: Interior Coffee Shop, day.');
    expect(chunks[1].title).toContain('Sc. 2: Exterior Street, continuous.');
  });
});
