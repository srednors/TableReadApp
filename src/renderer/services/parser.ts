import {
  ScreenplayElementType,
  ScreenplayElement,
  ScreenplayScene,
  ScreenplayChunk,
  CharacterMeta
} from '../types/screenplay';

// Fallback simple MD5 hash for client-side hashing
export function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

export function toTitleCase(str: string): string {
  if (!str) return '';
  const minors = /^(a|an|and|as|at|but|by|for|in|nor|of|on|or|so|the|to|up|yet|with)$/i;
  const words = str.toLowerCase().split(/\s+/);
  return words
    .map((word, idx) => {
      if (idx > 0 && minors.test(word)) {
        return word;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function mapHeadingToElementType(
  heading: string,
  text: string,
  isBodyText: boolean = true
): ScreenplayElementType {
  const h = String(heading || '').toUpperCase().replace(/[\s_-]/g, '');
  if (h === 'HEADING1') return 'SCENE_HEADING';
  if (h === 'HEADING2') return 'ACTION';
  if (h === 'HEADING3') return 'CHARACTER';
  if (h === 'HEADING4') return 'PARENTHETICAL';
  if (h === 'HEADING5') return 'DIALOGUE';
  if (h === 'HEADING6') return 'TRANSITION';
  if (h === 'TITLE') return 'TITLE';

  // Fallback: if text matches standard screenplay scene heading pattern
  if (text && /^(INT\.|EXT\.|INT\.\/EXT\.|INT\/EXT|I\/E\.?)\s+/i.test(text.trim())) {
    return 'SCENE_HEADING';
  }

  // Everything else in screenplay body is assumed to be Heading 2 (Action)
  if (isBodyText) {
    return 'ACTION';
  }

  return 'NORMAL';
}

export function normalizeSceneHeading(rawText: string): string {
  if (!rawText) return '';
  let text = rawText.trim();

  let prefix = '';
  if (/^(INT\.\/EXT\.|INT\/EXT|I\/E\.?)\s*/i.test(text)) {
    prefix = 'Interior/Exterior ';
    text = text.replace(/^(INT\.\/EXT\.|INT\/EXT|I\/E\.?)\s*/i, '');
  } else if (/^INT\.\s*/i.test(text)) {
    prefix = 'Interior ';
    text = text.replace(/^INT\.\s*/i, '');
  } else if (/^EXT\.\s*/i.test(text)) {
    prefix = 'Exterior ';
    text = text.replace(/^EXT\.\s*/i, '');
  }

  const parts = text.split(/\s*[-–—]\s*/);
  const location = parts[0] ? toTitleCase(parts[0].trim()) : '';
  const timeOfDay = parts.slice(1).join(', ').trim().toLowerCase();

  let result = prefix + location;
  if (timeOfDay) {
    result += ', ' + timeOfDay;
  }

  if (!/[.!?]$/.test(result)) {
    result += '.';
  }

  return result;
}

export function normalizeCharacter(rawText: string): CharacterMeta {
  if (!rawText) {
    return { raw: '', name: '', baseName: '', extension: null, contd: false, cleanText: '' };
  }
  let text = rawText.trim();
  let contd = false;

  if (/\((CONT['’]D|CONTD|CONTINUED)\)/i.test(text)) {
    contd = true;
    text = text.replace(/\s*\((CONT['’]D|CONTD|CONTINUED)\)/gi, '').trim();
  }

  let extension: string | null = null;
  if (/\((V\.O\.|VO|VOICEOVER)\)/i.test(text)) {
    extension = 'voiceover';
    text = text.replace(/\s*\((V\.O\.|VO|VOICEOVER)\)/gi, '').trim();
  } else if (/\((O\.S\.|OS|OFF-SCREEN)\)/i.test(text)) {
    extension = 'off-screen';
    text = text.replace(/\s*\((O\.S\.|OS|OFF-SCREEN)\)/gi, '').trim();
  } else if (/\((O\.C\.|OC|OFF-CAMERA)\)/i.test(text)) {
    extension = 'off-camera';
    text = text.replace(/\s*\((O\.C\.|OC|OFF-CAMERA)\)/gi, '').trim();
  }

  const rawBase = text.replace(/^(THE|A|AN)\s+/i, '').trim();
  const baseName = toTitleCase(rawBase);
  const name = toTitleCase(text);

  let cleanText = name;
  if (contd) {
    cleanText += ' (continuing)';
  }
  if (extension) {
    cleanText += ' (' + extension + ')';
  }

  return {
    raw: rawText,
    name,
    baseName,
    extension,
    contd,
    cleanText
  };
}

export function normalizeParenthetical(rawText: string): string {
  if (!rawText) return '';
  let text = rawText.trim();
  text = text.replace(/^\(+|\)+$/g, '').trim();
  return '(' + text + ')';
}

const UPPERCASE_WORD = /(?<![\p{L}\p{N}\p{M}])(\p{Lu}[\p{Lu}\p{M}]*(?:['’]\p{Lu}[\p{Lu}\p{M}]*)*)(?![\p{L}\p{N}\p{M}])([.!?])?/gu;
const CONTRACTION_ENDING = /^(?:s|t|m|d|ll|re|ve)$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** "DON’T" → "Don’t", "O’CONNOR" → "O’Connor", "CAFÉ" → "Café". */
function titleCaseUppercaseWord(word: string): string {
  const parts = word.toLowerCase().split(/(['’])/);
  return parts
    .map((part, idx) => {
      if (idx === 0) return part.charAt(0).toUpperCase() + part.slice(1);
      if (idx % 2 === 1) return part; // the apostrophe itself
      const beforeApostrophe = parts[idx - 2] || '';
      const isNamePrefix = Array.from(beforeApostrophe).length === 1 && !CONTRACTION_ENDING.test(part);
      return isNamePrefix ? part.charAt(0).toUpperCase() + part.slice(1) : part;
    })
    .join('');
}

/** Replaces a character name written in capitals (optionally possessive) with its display form. */
function replaceUppercaseName(text: string, rawName: string, displayName: string): string {
  const re = new RegExp(
    '(?<![\\p{L}\\p{N}\\p{M}])' + escapeRegExp(rawName.toUpperCase()) + "(?:(['’])S)?(?![\\p{L}\\p{N}\\p{M}])",
    'gu'
  );
  return text.replace(re, (_match, apostrophe?: string) =>
    displayName + (apostrophe ? apostrophe + 's' : '')
  );
}

export function normalizeActionProse(
  rawText: string,
  knownCharacters: Array<{ rawName: string; baseName: string; name: string }> = []
): string {
  if (!rawText) return '';
  let text = rawText.trim();

  if (knownCharacters.length) {
    const sortedChars = [...knownCharacters].sort(
      (a, b) => (b.rawName || '').length - (a.rawName || '').length
    );

    sortedChars.forEach((charInfo) => {
      if (!charInfo.rawName) return;
      const baseRaw = charInfo.rawName.replace(/^(THE|A|AN)\s+/i, '').trim();
      const baseTitle = charInfo.baseName || toTitleCase(baseRaw);

      if (/^(THE|A|AN)\s+/i.test(charInfo.rawName)) {
        text = replaceUppercaseName(text, charInfo.rawName, toTitleCase(charInfo.rawName));
      }

      if (baseRaw) {
        text = replaceUppercaseName(text, baseRaw, baseTitle);
      }
    });
  }

  // A capitalised word runs across apostrophes and accented letters ("DON’T", "CAFÉ", "O’CONNOR"),
  // so it is recased as one unit instead of leaving a stray capital after the break.
  text = text.replace(UPPERCASE_WORD, (match, word, punct) => {
    if (Array.from(word.replace(/['’]/g, '')).length < 2) return match;
    if (/^(TV|FBI|CIA|DNA|USA|UK|ID|DJ)$/.test(word)) return match;
    const title = titleCaseUppercaseWord(word);
    if (punct === '.' && word.length <= 6) {
      return title + '!';
    }
    return title + (punct || '');
  });

  return text
    .replace(/\b([Tt]he)\s+[Tt]he\b/g, '$1')
    .replace(/\b([Aa])\s+[Aa]\b/g, '$1')
    .replace(/\b([Aa]n)\s+[Aa]n\b/g, '$1');
}

export function preProcessElements(
  elements: Array<{ type: ScreenplayElementType; text: string }>
): { processed: ScreenplayElement[]; characters: string[] } {
  const knownCharacters: Array<{ rawName: string; baseName: string; name: string }> = [];
  const charMap: Record<string, boolean> = {};

  elements.forEach((el) => {
    if (el.type === 'CHARACTER') {
      const norm = normalizeCharacter(el.text);
      if (norm.name && !charMap[norm.name.toLowerCase()]) {
        charMap[norm.name.toLowerCase()] = true;
        knownCharacters.push({
          rawName: el.text.replace(/\s*\(.*?\)/g, '').trim(),
          baseName: norm.baseName,
          name: norm.name
        });
      }
    }
  });

  const processed: ScreenplayElement[] = [];
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    const text = el.text ? el.text.trim() : '';
    if (!text) continue;

    const item: ScreenplayElement = {
      index: i,
      type: el.type,
      raw: text,
      clean: ''
    };

    switch (el.type) {
      case 'SCENE_HEADING':
        item.clean = normalizeSceneHeading(text);
        break;
      case 'CHARACTER': {
        const charMeta = normalizeCharacter(text);
        item.clean = charMeta.cleanText;
        item.meta = charMeta;
        break;
      }
      case 'PARENTHETICAL':
        item.clean = normalizeParenthetical(text);
        break;
      case 'DIALOGUE':
        item.clean = text;
        break;
      case 'ACTION':
        item.clean = normalizeActionProse(text, knownCharacters);
        break;
      case 'TRANSITION':
        item.clean = toTitleCase(text);
        break;
      case 'TITLE':
        item.clean = text;
        break;
      default:
        item.clean = normalizeActionProse(text, knownCharacters);
        break;
    }

    processed.push(item);
  }

  return {
    processed,
    characters: knownCharacters.map((c) => c.name)
  };
}

export interface FountainTitlePageInfo {
  title?: string;
  credit?: string;
  author?: string;
  source?: string;
  draftDate?: string;
  contact?: string;
  copyright?: string;
  notes?: string;
  otherLines: string[];
}

export function parseFountainTitlePage(elements: Array<{ type: string; text: string }>): {
  info: FountainTitlePageInfo;
  elements: ScreenplayElement[];
} {
  let title = '';
  let credit = '';
  let author = '';
  let hasExplicitAuthor = false;
  let source = '';
  let draftDate = '';
  let contact = '';
  let copyright = '';
  let notes = '';
  const otherLines: string[] = [];
  let awaitingAuthor = false;
  let currentKey: string | null = null;

  for (const el of elements) {
    const raw = (el.text || '').trim();
    if (!raw) continue;

    // Remove Fountain centered markers: > text < or > text
    const cleanLine = raw.replace(/^>\s*/, '').replace(/\s*<$/, '').trim();

    // Match Fountain Key: Value (including custom ~key: metadata)
    const kvMatch = cleanLine.match(
      /^(Title|Credit|Authors?|Source|Draft\s+date|Date|Contact|Copyright|Notes?|Revision|~[a-z0-9_]+):\s*(.*)$/i
    );
    if (kvMatch) {
      awaitingAuthor = false;
      const key = kvMatch[1].toLowerCase();
      const val = kvMatch[2].trim();
      if (key === 'title') {
        currentKey = 'title';
        title = val;
      } else if (key === 'credit') {
        currentKey = 'credit';
        credit = val;
      } else if (key.startsWith('author')) {
        currentKey = 'author';
        if (!hasExplicitAuthor) author = val;
        else if (val) author = author ? `${author} & ${val}` : val;
        hasExplicitAuthor = true;
        if (!credit) credit = 'Written by';
      } else if (key === 'source') {
        currentKey = 'source';
        source = val;
      } else if (key === 'draft date' || key === 'date') {
        currentKey = 'draftDate';
        draftDate = val;
      } else if (key === 'contact') {
        currentKey = 'contact';
        contact = val;
      } else if (key === 'copyright') {
        currentKey = 'copyright';
        copyright = val;
      } else if (key.startsWith('note')) {
        currentKey = 'notes';
        notes = val;
      } else {
        currentKey = 'other';
      }
      continue;
    }

    if (awaitingAuthor) {
      author = author ? `${author} ${cleanLine}` : cleanLine;
      awaitingAuthor = false;
      currentKey = 'author';
      continue;
    }

    // Continuation lines for multi-line Fountain title page keys (e.g. second author line)
    if (currentKey === 'author') {
      author = author ? `${author} ${cleanLine}` : cleanLine;
      continue;
    }
    if (currentKey === 'contact') {
      contact = contact ? `${contact}\n${cleanLine}` : cleanLine;
      continue;
    }
    if (currentKey === 'source') {
      source = source ? `${source} ${cleanLine}` : cleanLine;
      continue;
    }
    if (currentKey === 'notes') {
      notes = notes ? `${notes}\n${cleanLine}` : cleanLine;
      continue;
    }

    // Check style TITLE
    const s = String(el.type || '').toUpperCase().replace(/[\s_-]/g, '');
    if (s === 'TITLE' && !title) {
      title = cleanLine;
      continue;
    }

    // Check standalone by / written by line
    if (/^(by|written\s+by|screenplay\s+by)$/i.test(cleanLine)) {
      credit = cleanLine.toLowerCase().startsWith('screenplay') ? 'Screenplay by' : 'Written by';
      awaitingAuthor = true;
      continue;
    }

    // Check inline 'written by ...'
    if (/^(by|written\s+by|screenplay\s+by)\s*:?\s*(.+)$/i.test(cleanLine)) {
      const byMatch = cleanLine.match(/^(?:by|written\s+by|screenplay\s+by)\s*:?\s*(.+)$/i);
      credit = cleanLine.toLowerCase().startsWith('screenplay') ? 'Screenplay by' : 'Written by';
      if (byMatch && byMatch[1]) {
        author = byMatch[1].trim();
      }
      continue;
    }

    // Fallback: if title not yet found, first non-empty line is title
    if (!title) {
      title = cleanLine;
    } else if (!author && !credit) {
      author = cleanLine;
      credit = 'Written by';
    } else {
      otherLines.push(cleanLine);
    }
  }

  const titleElements: ScreenplayElement[] = [];
  let idx = 0;

  if (title) {
    titleElements.push({
      index: idx++,
      type: 'TITLE',
      raw: title,
      clean: title.toUpperCase()
    });
  }

  if (author) {
    const cred = credit ? toTitleCase(credit) : 'Written by';
    titleElements.push({
      index: idx++,
      type: 'TITLE',
      raw: `${cred} ${author}`,
      clean: `${cred} ${author}`
    });
  }

  if (source) {
    titleElements.push({
      index: idx++,
      type: 'TITLE',
      raw: source,
      clean: source
    });
  }

  return {
    info: {
      title,
      credit,
      author,
      source,
      draftDate,
      contact,
      copyright,
      notes,
      otherLines
    },
    elements: titleElements
  };
}

export function parseGoogleDocElements(
  rawElements: Array<{ type: string; text: string }>,
  defaultTitle?: string,
  ignoreFormatting = false
): {
  processed: ScreenplayElement[];
  characters: string[];
  parsedTitle?: string;
  parsedAuthor?: string;
} {
  if (ignoreFormatting) {
    const processed = rawElements.flatMap((element, index): ScreenplayElement[] => {
      const text = element.text.trim();
      return text ? [{ index, type: 'ACTION', raw: text, clean: text }] : [];
    });
    return { processed, characters: [], parsedTitle: defaultTitle };
  }

  // 1. Find where the first scene heading begins
  const firstSceneIndex = rawElements.findIndex((el) => {
    const norm = String(el.type || '').toUpperCase().replace(/[\s_-]/g, '');
    const isHeading1 = norm === 'HEADING1';
    const isSlugline = /^(INT\.|EXT\.|INT\.\/EXT\.|INT\/EXT|I\/E\.?)\s+/i.test((el.text || '').trim());
    return isHeading1 || isSlugline;
  });

  let titleElements: ScreenplayElement[] = [];
  let parsedTitle: string | undefined = undefined;
  let parsedAuthor: string | undefined;
  let scriptBodyRaw: Array<{ type: string; text: string }> = [];

  if (firstSceneIndex > 0) {
    // Elements before the first scene heading belong to the Fountain title page
    const titlePageRaw = rawElements.slice(0, firstSceneIndex);
    const { info, elements: parsedTitleEls } = parseFountainTitlePage(titlePageRaw);
    titleElements = parsedTitleEls;
    parsedAuthor = info.author || undefined;
    if (info.title) {
      parsedTitle = info.title;
    }
    scriptBodyRaw = rawElements.slice(firstSceneIndex);
  } else if (firstSceneIndex === 0) {
    scriptBodyRaw = rawElements;
  } else {
    // No scene headings found, treat all elements as body
    scriptBodyRaw = rawElements;
  }

  const scriptBodyElements: Array<{ type: ScreenplayElementType; text: string }> = scriptBodyRaw.map((el) => ({
    type: mapHeadingToElementType(el.type, el.text, true),
    text: el.text
  }));

  // Pre-process body elements (identifies characters, normalizes sluglines, dialogue, action prose)
  const { processed: bodyProcessed, characters } = preProcessElements(scriptBodyElements);

  // Combine title page elements + processed screenplay elements
  const allProcessed = [...titleElements, ...bodyProcessed];

  return {
    processed: allProcessed,
    characters,
    parsedTitle: parsedTitle || defaultTitle,
    parsedAuthor
  };
}

export function getOpeningAuthorCredit(elements: ScreenplayElement[]): string {
  for (const element of elements) {
    if (element.type === 'SCENE_HEADING') break;
    if (element.type !== 'TITLE') continue;
    // Older cached documents store the rendered byline in their title elements.
    const byline = element.raw.trim().match(/^(?:authors?\s*:\s*|(?:written\s+by|screenplay\s+by|by)(?:\s*:\s*|\s+))([\s\S]+)$/i);
    if (byline) return byline[1].replace(/\s+/g, ' ').trim();
  }
  return '';
}

export function partitionIntoScenes(elements: ScreenplayElement[]): ScreenplayScene[] {
  const scenes: ScreenplayScene[] = [];
  let currentScene: ScreenplayScene | null = null;
  let sceneCount = 0;

  const firstSceneHeadingIndex = elements.findIndex((e) => e.type === 'SCENE_HEADING');

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];

    if (el.type === 'SCENE_HEADING') {
      sceneCount++;
      currentScene = {
        sceneNumber: sceneCount,
        slugline: el.clean,
        rawSlugline: el.raw,
        elements: [el]
      };
      scenes.push(currentScene);
    } else if (currentScene === null) {
      // Elements before the first scene heading
      if (firstSceneHeadingIndex !== -1 && (el.type === 'TITLE' || el.type === 'TRANSITION')) {
        // Defer title and transition banners to prepend to the first real scene
      } else {
        sceneCount++;
        currentScene = {
          sceneNumber: sceneCount,
          slugline: 'Opening',
          rawSlugline: 'Opening',
          elements: [el]
        };
        scenes.push(currentScene);
      }
    } else {
      currentScene.elements.push(el);
    }
  }

  // Prepend any deferred title elements to the first scene if applicable
  if (firstSceneHeadingIndex > 0 && scenes.length > 0) {
    const titleElements = elements
      .slice(0, firstSceneHeadingIndex)
      .filter((e) => e.type === 'TITLE' || e.type === 'TRANSITION');
    if (titleElements.length > 0) {
      scenes[0].elements.unshift(...titleElements);
    }
  }

  return scenes;
}

const TARGET_MULTI_SCENE_CHUNK_CHARS = 2000;
const MAX_SCENES_PER_CHUNK = 4;
const MAX_SINGLE_SCENE_CHARS = 3800;
const TARGET_LONG_SCENE_SPLIT_CHARS = 2400;
const MIN_TRAILING_SUBCHUNK_CHARS = 400;

function computeSceneCharCount(elements: ScreenplayElement[]): number {
  return elements.reduce((acc, el) => acc + el.clean.length + 2, 0);
}

function buildChunkFromScenes(
  scenesGroup: ScreenplayScene[],
  chunkIdx: number
): ScreenplayChunk {
  const firstScene = scenesGroup[0];
  const lastScene = scenesGroup[scenesGroup.length - 1];
  const elements = scenesGroup.flatMap((s) => s.elements);
  const rawText = elements.map((e) => e.clean).join('\n\n');
  const charCount = computeSceneCharCount(elements);
  const isMultiScene = firstScene.sceneNumber !== lastScene.sceneNumber;

  const id = isMultiScene
    ? `chunk_${chunkIdx}_sc${firstScene.sceneNumber}-${lastScene.sceneNumber}`
    : `chunk_${chunkIdx}_sc${firstScene.sceneNumber}`;

  const title = isMultiScene
    ? `Sc. ${firstScene.sceneNumber}–${lastScene.sceneNumber}: ${firstScene.slugline}`
    : `Sc. ${firstScene.sceneNumber}: ${firstScene.slugline}`;

  const slugline = scenesGroup.map((s) => s.slugline).join(' • ');

  return {
    id,
    chunkIndex: chunkIdx,
    partNumber: chunkIdx + 1,
    sceneStart: firstScene.sceneNumber,
    sceneEnd: lastScene.sceneNumber,
    title,
    slugline,
    charCount,
    elements,
    rawText,
    contentHash: simpleHash(rawText),
    status: 'idle'
  };
}

function splitLongSceneIntoChunks(
  scene: ScreenplayScene,
  sceneChars: number,
  startingChunkIdx: number
): ScreenplayChunk[] {
  const result: ScreenplayChunk[] = [];
  const subSuffixes = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

  // Distribute elements into balanced sub-chunks so we don't leave a tiny tail stub
  const numParts = Math.max(2, Math.ceil(sceneChars / TARGET_LONG_SCENE_SPLIT_CHARS));
  const partBudget = Math.ceil(sceneChars / numParts);

  const elementLengths = scene.elements.map((el) => el.clean.length + 2);
  const suffixRemainingChars = new Array<number>(scene.elements.length + 1).fill(0);
  for (let i = scene.elements.length - 1; i >= 0; i--) {
    suffixRemainingChars[i] = suffixRemainingChars[i + 1] + elementLengths[i];
  }

  let currentSubElements: ScreenplayElement[] = [];
  let currentSubChars = 0;
  let subIndex = 0;
  let chunkIdx = startingChunkIdx;

  for (let e = 0; e < scene.elements.length; e++) {
    const el = scene.elements[e];
    const elLen = elementLengths[e];
    const remaining = suffixRemainingChars[e];

    const isNaturalBreak = el.type === 'ACTION' || el.type === 'CHARACTER';
    const exceedsPartBudget = currentSubChars + elLen > partBudget;
    const avoidsTinyStub = remaining >= MIN_TRAILING_SUBCHUNK_CHARS || currentSubChars + remaining > MAX_SINGLE_SCENE_CHARS;

    if (
      currentSubElements.length > 0 &&
      isNaturalBreak &&
      exceedsPartBudget &&
      avoidsTinyStub
    ) {
      const subLetter = subSuffixes[subIndex] || `${subIndex + 1}`;
      const rawText = currentSubElements.map((item) => item.clean).join('\n\n');
      result.push({
        id: `chunk_${chunkIdx}_sc${scene.sceneNumber}${subLetter}`,
        chunkIndex: chunkIdx,
        partNumber: chunkIdx + 1,
        subPart: subLetter,
        sceneStart: scene.sceneNumber,
        sceneEnd: scene.sceneNumber,
        title: `Sc. ${scene.sceneNumber}${subLetter}: ${scene.slugline}`,
        slugline: scene.slugline,
        charCount: currentSubChars,
        elements: currentSubElements,
        rawText,
        contentHash: simpleHash(rawText),
        status: 'idle'
      });
      chunkIdx++;
      subIndex++;
      currentSubElements = [];
      currentSubChars = 0;
    }

    currentSubElements.push(el);
    currentSubChars += elLen;
  }

  if (currentSubElements.length > 0) {
    const subLetter = subSuffixes[subIndex] || `${subIndex + 1}`;
    const rawText = currentSubElements.map((item) => item.clean).join('\n\n');
    result.push({
      id: `chunk_${chunkIdx}_sc${scene.sceneNumber}${subLetter}`,
      chunkIndex: chunkIdx,
      partNumber: chunkIdx + 1,
      subPart: subLetter,
      sceneStart: scene.sceneNumber,
      sceneEnd: scene.sceneNumber,
      title: `Sc. ${scene.sceneNumber}${subLetter}: ${scene.slugline}`,
      slugline: scene.slugline,
      charCount: currentSubChars,
      elements: currentSubElements,
      rawText,
      contentHash: simpleHash(rawText),
      status: 'idle'
    });
  }

  return result;
}

export function partitionScenesIntoChunks(
  scenes: ScreenplayScene[],
  _docTitle: string
): ScreenplayChunk[] {
  const chunks: ScreenplayChunk[] = [];
  let chunkIdx = 0;
  let pendingGroup: ScreenplayScene[] = [];
  let pendingChars = 0;

  const flushPendingGroup = () => {
    if (pendingGroup.length === 0) return;
    chunks.push(buildChunkFromScenes(pendingGroup, chunkIdx));
    chunkIdx++;
    pendingGroup = [];
    pendingChars = 0;
  };

  for (let s = 0; s < scenes.length; s++) {
    const scene = scenes[s];
    const sceneChars = computeSceneCharCount(scene.elements);

    // Extra-long scene: finish the prior scene cleanly first, then split only this long scene
    if (sceneChars > MAX_SINGLE_SCENE_CHARS) {
      flushPendingGroup();
      const subChunks = splitLongSceneIntoChunks(scene, sceneChars, chunkIdx);
      chunks.push(...subChunks);
      chunkIdx += subChunks.length;
      continue;
    }

    // Adding this whole scene would exceed the multi-scene budget or scene cap:
    // End early at the end of the previous scene rather than pushing on and cutting mid-scene.
    const wouldExceedMultiBudget =
      pendingGroup.length > 0 &&
      (pendingChars + sceneChars > TARGET_MULTI_SCENE_CHUNK_CHARS ||
        pendingGroup.length >= MAX_SCENES_PER_CHUNK);

    if (wouldExceedMultiBudget) {
      flushPendingGroup();
    }

    pendingGroup.push(scene);
    pendingChars += sceneChars;
  }

  flushPendingGroup();

  return chunks;
}

export function buildPromptText(elements: ScreenplayElement[]): string {
  const lines: string[] = [];
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    switch (el.type) {
      case 'SCENE_HEADING':
        lines.push(`\n[SCENE]: ${el.clean}`);
        break;
      case 'ACTION':
        lines.push(el.clean);
        break;
      case 'CHARACTER': {
        const charPrompt = el.clean.toUpperCase().replace(/[:.]+$/, '') + ':';
        lines.push(`\n${charPrompt}`);
        break;
      }
      case 'PARENTHETICAL':
        lines.push(el.clean);
        break;
      case 'DIALOGUE':
        lines.push(el.clean);
        break;
      case 'TRANSITION':
        lines.push(`\n[TRANSITION]: ${el.clean}`);
        break;
      default:
        lines.push(el.clean);
        break;
    }
  }
  return lines.join('\n').trim();
}

/**
 * Compute the dialogue frequency (number of dialogue elements spoken) for each character
 * across the script scenes or element list.
 */
export function computeCharacterDialogueFrequencies(
  scenesOrElements: Array<{ elements?: ScreenplayElement[] } | ScreenplayElement>
): Record<string, number> {
  const counts: Record<string, number> = {};
  let currentSpeaker: string | null = null;

  const elements: ScreenplayElement[] = Array.isArray(scenesOrElements)
    ? scenesOrElements.flatMap((item: any) => item.elements || item)
    : [];

  for (const el of elements) {
    if (!el) continue;
    if (el.type === 'CHARACTER') {
      const norm = normalizeCharacter(el.raw || el.clean || '');
      currentSpeaker = norm.name;
    } else if (el.type === 'DIALOGUE') {
      if (currentSpeaker) {
        counts[currentSpeaker] = (counts[currentSpeaker] || 0) + 1;
      }
    } else if (el.type === 'SCENE_HEADING') {
      currentSpeaker = null;
    }
  }

  return counts;
}

