import { describe, it, expect } from 'vitest';
import {
  mapHeadingToElementType,
  normalizeSceneHeading,
  normalizeCharacter,
  normalizeActionProse,
  preProcessElements,
  partitionIntoScenes,
  partitionScenesIntoChunks,
  buildPromptText,
  parseFountainTitlePage,
  parseGoogleDocElements,
  getOpeningAuthorCredit,
  computeCharacterDialogueFrequencies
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

  it('recases capitalised words without leaving stray capitals after apostrophes or accents', () => {
    expect(normalizeActionProse("She yells: DON'T MOVE!")).toBe("She yells: Don't Move!");
    expect(normalizeActionProse('He mouths WHAT’S THAT?')).toBe('He mouths What’s That?');
    expect(normalizeActionProse('The CAFÉ sign flickers.')).toBe('The Café sign flickers.');
    expect(normalizeActionProse("O'CONNOR and I'M fine")).toBe("O'Connor and I'm fine");
    expect(normalizeActionProse('A McDONALD sign. I wait.')).toBe('A McDONALD sign. I wait.');
    expect(normalizeActionProse('The FBI arrive.')).toBe('The FBI arrive.');
  });

  it('matches accented and punctuated character names in action prose', () => {
    const knownChars = [
      { rawName: 'JOSÉ', baseName: 'José', name: 'José' },
      { rawName: 'DR. KAY', baseName: 'Dr. Kay', name: 'Dr. Kay' }
    ];
    expect(normalizeActionProse('JOSÉ’S hat falls. DR. KAY laughs. DRX KAY is a typo.', knownChars)).toBe(
      'José’s hat falls. Dr. Kay laughs. Drx Kay is a typo.'
    );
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
    expect(chunks.length).toBe(1);
    expect(chunks[0].sceneStart).toBe(1);
    expect(chunks[0].sceneEnd).toBe(2);
    expect(chunks[0].title).toContain('Sc. 1–2: Interior Coffee Shop, day.');
    expect(chunks[0].slugline).toContain('Exterior Street, continuous.');
  });

  it('rolls consecutive short scenes together and ends early at scene boundary before a larger scene', () => {
    const rawElements = [
      { type: 'SCENE_HEADING' as const, text: 'INT. HALLWAY - DAY' },
      { type: 'ACTION' as const, text: 'Short hallway beat with two lines of action.' },
      { type: 'SCENE_HEADING' as const, text: 'INT. KITCHEN - DAY' },
      { type: 'CHARACTER' as const, text: 'MAYA' },
      { type: 'DIALOGUE' as const, text: 'Did you grab the keys?' },
      { type: 'SCENE_HEADING' as const, text: 'EXT. PORCH - DAY' },
      { type: 'ACTION' as const, text: 'They step onto the porch.' },
      { type: 'SCENE_HEADING' as const, text: 'INT. OFFICE - DAY' },
      { type: 'ACTION' as const, text: 'A'.repeat(1850) }
    ];

    const { processed } = preProcessElements(rawElements);
    const scenes = partitionIntoScenes(processed);
    expect(scenes.length).toBe(4);

    const chunks = partitionScenesIntoChunks(scenes, 'Short Scenes Script');
    expect(chunks.length).toBe(2);
    expect(chunks[0].sceneStart).toBe(1);
    expect(chunks[0].sceneEnd).toBe(3);
    expect(chunks[0].title).toBe('Sc. 1–3: Interior Hallway, day.');
    expect(chunks[1].sceneStart).toBe(4);
    expect(chunks[1].sceneEnd).toBe(4);
    expect(chunks[1].title).toBe('Sc. 4: Interior Office, day.');
  });

  it('keeps moderately long scenes intact and balances splits only on extra-long scenes', () => {
    const mediumScene = [
      { type: 'SCENE_HEADING' as const, text: 'INT. COURTROOM - DAY' },
      { type: 'ACTION' as const, text: 'B'.repeat(2800) }
    ];
    const { processed: medProcessed } = preProcessElements(mediumScene);
    const medChunks = partitionScenesIntoChunks(partitionIntoScenes(medProcessed), 'Medium');
    expect(medChunks.length).toBe(1);
    expect(medChunks[0].subPart).toBeUndefined();

    const longScene = [
      { type: 'SCENE_HEADING' as const, text: 'INT. BALLROOM - NIGHT' },
      { type: 'ACTION' as const, text: 'C'.repeat(1400) },
      { type: 'CHARACTER' as const, text: 'LORD VANE' },
      { type: 'DIALOGUE' as const, text: 'D'.repeat(1400) },
      { type: 'ACTION' as const, text: 'E'.repeat(1400) }
    ];
    const { processed: longProcessed } = preProcessElements(longScene);
    const longChunks = partitionScenesIntoChunks(partitionIntoScenes(longProcessed), 'Long');
    expect(longChunks.length).toBe(2);
    expect(longChunks[0].subPart).toBe('a');
    expect(longChunks[1].subPart).toBe('b');
    expect(longChunks[0].charCount).toBeGreaterThan(1300);
    expect(longChunks[1].charCount).toBeGreaterThan(1300);
  });

  it('parses Fountain formatted title pages accurately', () => {
    const rawTitleElements = [
      { type: 'NORMAL_TEXT', text: 'Title: THE CLOISTER TRIAL' },
      { type: 'NORMAL_TEXT', text: 'Credit: written by' },
      { type: 'NORMAL_TEXT', text: 'Author: Alex Rivera' },
      { type: 'NORMAL_TEXT', text: 'Draft date: October 2026' }
    ];

    const { info, elements } = parseFountainTitlePage(rawTitleElements);
    expect(info.title).toBe('THE CLOISTER TRIAL');
    expect(info.credit).toBe('written by');
    expect(info.author).toBe('Alex Rivera');
    expect(info.draftDate).toBe('October 2026');
    expect(elements.length).toBe(2);
    expect(elements[0].clean).toBe('THE CLOISTER TRIAL');
    expect(elements[1].clean).toBe('Written by Alex Rivera');
  });

  it('reads multi-line author entries on Fountain title pages', () => {
    const rawTitleElements = [
      { type: 'TITLE', text: 'Title:' },
      { type: 'TITLE', text: '_MASTER_' },
      { type: 'TITLE', text: 'Pilot Episode: "Who Made Thee?"' },
      { type: 'TITLE', text: '~ebook_title: MASTER' },
      { type: 'TITLE', text: 'Credit: Written by' },
      { type: 'TITLE', text: 'Author: Sam Rivera' },
      { type: 'TITLE', text: '& Alex Rivera' },
      { type: 'TITLE', text: 'Contact: sam.rivera@example.com' },
      { type: 'TITLE', text: 'contact.alex.rivera@example.com' },
      { type: 'TITLE', text: 'Draft date:' }
    ];

    const { info, elements } = parseFountainTitlePage(rawTitleElements);
    expect(info.title).toBe('_MASTER_');
    expect(info.author).toBe('Sam Rivera & Alex Rivera');
    expect(info.contact).toBe('sam.rivera@example.com\ncontact.alex.rivera@example.com');
    expect(elements.find((e) => e.clean.includes('Sam Rivera'))?.clean).toBe(
      'Written by Sam Rivera & Alex Rivera'
    );
  });

  it('parses full Google Docs screenplay styles and partitions multiple scenes properly', () => {
    const gdocElements = [
      // Title page in Fountain format
      { type: 'NORMAL_TEXT', text: 'Title: The Mystery of the Abbey' },
      { type: 'NORMAL_TEXT', text: 'Author: Jane Doe' },
      { type: 'NORMAL_TEXT', text: 'Author: Renée Rivera' },
      // Scene 1 (Heading 1)
      { type: 'HEADING_1', text: 'INT. ANCIENT CLOISTERS - NIGHT' },
      { type: 'HEADING_2', text: 'Heavy rain lashes against the high gothic windows.' },
      { type: 'HEADING_3', text: 'JOSHUA' },
      { type: 'HEADING_4', text: '(whispering)' },
      { type: 'HEADING_5', text: 'Did you hear that sound?' },
      // Normal text in body should be treated as Heading 2 (Action)
      { type: 'NORMAL_TEXT', text: 'A shadow flickers across the stone archway.' },
      { type: 'HEADING_6', text: 'CUT TO:' },
      // Scene 2 (Heading 1)
      { type: 'HEADING_1', text: 'EXT. ABBEY TOWER - CONTINUOUS' },
      { type: 'HEADING_2', text: 'Lightning flashes across the dark sky.' },
      { type: 'HEADING_3', text: 'ELDER VANCE' },
      { type: 'HEADING_5', text: 'It has begun.' }
    ];

    const { processed, characters, parsedTitle, parsedAuthor } = parseGoogleDocElements(gdocElements, 'Fallback Title');
    expect(parsedTitle).toBe('The Mystery of the Abbey');
    expect(parsedAuthor).toBe('Jane Doe & Renée Rivera');
    expect(characters).toContain('Joshua');
    expect(characters).toContain('Elder Vance');

    const scenes = partitionIntoScenes(processed);
    expect(getOpeningAuthorCredit(scenes[0].elements)).toBe('Jane Doe & Renée Rivera');
    expect(getOpeningAuthorCredit(scenes[1].elements)).toBe('');
    expect(scenes.length).toBe(2);
    expect(scenes[0].slugline).toBe('Interior Ancient Cloisters, night.');
    expect(scenes[1].slugline).toBe('Exterior Abbey Tower, continuous.');

    // Scene 1 contains the title elements prepended
    const titleEls = scenes[0].elements.filter((e) => e.type === 'TITLE');
    expect(titleEls.length).toBeGreaterThanOrEqual(1);
    expect(titleEls[0].clean).toBe('THE MYSTERY OF THE ABBEY');

    const chunks = partitionScenesIntoChunks(scenes, parsedTitle!);
    expect(chunks.length).toBe(1);
    expect(chunks[0].sceneStart).toBe(1);
    expect(chunks[0].sceneEnd).toBe(2);
    expect(chunks[0].slugline).toContain('Interior Ancient Cloisters, night.');
    expect(chunks[0].slugline).toContain('Exterior Abbey Tower, continuous.');
  });

  it('imports the text of every Google Docs style in order when screenplay formatting is ignored', () => {
    const paragraphs = [
      { type: 'TITLE', text: 'ALL CAPS.' },
      { type: 'SUBTITLE', text: 'A subtitle' },
      { type: 'NORMAL_TEXT', text: 'A paragraph before the first heading.' },
      { type: 'HEADING_1', text: 'INT. CAFE - DAY' },
      { type: 'HEADING_2', text: 'The next section' },
      { type: 'HEADING_3', text: 'NOT a character name' },
      { type: 'HEADING_4', text: 'No added parentheses' },
      { type: 'HEADING_5', text: 'A line of text' },
      { type: 'HEADING_6', text: 'CUT TO:' },
      { type: 'UNRECOGNIZED_STYLE', text: 'Another paragraph' }
    ];
    const { processed, characters, parsedTitle } = parseGoogleDocElements(
      [...paragraphs, { type: 'NORMAL_TEXT', text: '  ' }],
      'Drive document name',
      true
    );
    const chunks = partitionScenesIntoChunks(partitionIntoScenes(processed), parsedTitle!);

    expect(parsedTitle).toBe('Drive document name');
    expect(characters).toEqual([]);
    expect(chunks.flatMap((chunk) => chunk.elements.map((element) => element.clean)))
      .toEqual(paragraphs.map((paragraph) => paragraph.text));
    expect(chunks).toHaveLength(1);
    expect(buildPromptText(chunks[0].elements)).toBe(paragraphs.map((paragraph) => paragraph.text).join('\n'));
  });

  it('computes character dialogue frequencies accurately across scenes', () => {
    const rawElements = [
      { type: 'SCENE_HEADING' as const, text: 'INT. CAFE - DAY' },
      { type: 'CHARACTER' as const, text: 'SARAH' },
      { type: 'DIALOGUE' as const, text: 'Hi, are you ready?' },
      { type: 'CHARACTER' as const, text: 'JOSHUA' },
      { type: 'DIALOGUE' as const, text: 'Almost ready.' },
      { type: 'CHARACTER' as const, text: 'SARAH' },
      { type: 'PARENTHETICAL' as const, text: '(checking watch)' },
      { type: 'DIALOGUE' as const, text: 'We have five minutes.' },
      { type: 'CHARACTER' as const, text: 'SARAH' },
      { type: 'DIALOGUE' as const, text: 'Seriously, hurry up.' },
      { type: 'CHARACTER' as const, text: 'WAITER' },
      { type: 'DIALOGUE' as const, text: 'Here is the check.' }
    ];

    const { processed } = preProcessElements(rawElements);
    const scenes = partitionIntoScenes(processed);
    const frequencies = computeCharacterDialogueFrequencies(scenes);

    expect(frequencies['Sarah']).toBe(3);
    expect(frequencies['Joshua']).toBe(1);
    expect(frequencies['Waiter']).toBe(1);
  });
});
