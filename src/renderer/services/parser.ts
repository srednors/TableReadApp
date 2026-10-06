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

export function mapHeadingToElementType(heading: string, text: string): ScreenplayElementType {
  const h = String(heading || '').toUpperCase();
  if (h === 'HEADING1' || h === 'HEADING_1') return 'SCENE_HEADING';
  if (h === 'HEADING2' || h === 'HEADING_2' || h === 'SUBTITLE') return 'ACTION';
  if (h === 'HEADING3' || h === 'HEADING_3') return 'CHARACTER';
  if (h === 'HEADING4' || h === 'HEADING_4') return 'PARENTHETICAL';
  if (h === 'HEADING5' || h === 'HEADING_5') return 'DIALOGUE';
  if (h === 'HEADING6' || h === 'HEADING_6') return 'TRANSITION';
  if (h === 'TITLE') return 'TITLE';

  // Fallback: if text matches standard screenplay scene heading pattern
  if (text && /^(INT\.|EXT\.|INT\.\/EXT\.|INT\/EXT|I\/E\.?)\s+/i.test(text.trim())) {
    return 'SCENE_HEADING';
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
        const fullUpper = charInfo.rawName.toUpperCase();
        const fullRe = new RegExp('\\b' + fullUpper + "(?:['’]S)?\\b", 'g');
        text = text.replace(fullRe, (match) => {
          const isPossessive = /['’]S$/i.test(match);
          return toTitleCase(charInfo.rawName) + (isPossessive ? "'s" : '');
        });
      }

      if (baseRaw) {
        const baseUpper = baseRaw.toUpperCase();
        const re = new RegExp('\\b' + baseUpper + "(?:['’]S)?\\b", 'g');
        text = text.replace(re, (match) => {
          const isPossessive = /['’]S$/i.test(match);
          return baseTitle + (isPossessive ? "'s" : '');
        });
      }
    });
  }

  text = text.replace(/\b([A-Z]{2,})\b(\.|\!|\?)?/g, (match, word, punct) => {
    if (/^(TV|FBI|CIA|DNA|USA|UK|ID|DJ)$/.test(word)) return match;
    const title = toTitleCase(word);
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

export function partitionIntoScenes(elements: ScreenplayElement[]): ScreenplayScene[] {
  const scenes: ScreenplayScene[] = [];
  let currentScene: ScreenplayScene | null = null;
  let sceneCount = 0;

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];

    if (el.type === 'SCENE_HEADING' || currentScene === null) {
      if (el.type === 'SCENE_HEADING') {
        sceneCount++;
      }
      currentScene = {
        sceneNumber: sceneCount > 0 ? sceneCount : 1,
        slugline: el.type === 'SCENE_HEADING' ? el.clean : 'Opening',
        rawSlugline: el.type === 'SCENE_HEADING' ? el.raw : 'Opening',
        elements: []
      };
      scenes.push(currentScene);
    }

    currentScene.elements.push(el);
  }

  return scenes;
}

const MAX_SCENE_CHUNK_CHARS = 2000;

export function partitionScenesIntoChunks(
  scenes: ScreenplayScene[],
  docTitle: string
): ScreenplayChunk[] {
  const chunks: ScreenplayChunk[] = [];
  let chunkIdx = 0;

  for (let s = 0; s < scenes.length; s++) {
    const scene = scenes[s];
    const sceneChars = scene.elements.reduce((acc, el) => acc + el.clean.length + 2, 0);

    // If scene is within normal budget, it is 1 chunk
    if (sceneChars <= MAX_SCENE_CHUNK_CHARS) {
      const rawText = scene.elements.map((e) => e.clean).join('\n\n');
      const hash = simpleHash(rawText);
      chunks.push({
        id: `chunk_${chunkIdx}_sc${scene.sceneNumber}`,
        chunkIndex: chunkIdx,
        partNumber: chunkIdx + 1,
        sceneStart: scene.sceneNumber,
        sceneEnd: scene.sceneNumber,
        title: `Sc. ${scene.sceneNumber}: ${scene.slugline}`,
        slugline: scene.slugline,
        charCount: sceneChars,
        elements: scene.elements,
        rawText,
        contentHash: hash,
        status: 'idle'
      });
      chunkIdx++;
    } else {
      // Long scene: smartly split at natural action/dialogue boundaries into sub-chunks
      let currentSubElements: ScreenplayElement[] = [];
      let currentSubChars = 0;
      let subIndex = 0;
      const subSuffixes = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

      for (let e = 0; e < scene.elements.length; e++) {
        const el = scene.elements[e];
        const elLen = el.clean.length + 2;

        // If we exceed target and have reached a natural break (after action or after dialogue turn)
        if (
          currentSubChars + elLen > MAX_SCENE_CHUNK_CHARS &&
          currentSubElements.length > 0 &&
          (el.type === 'ACTION' || el.type === 'CHARACTER')
        ) {
          const subLetter = subSuffixes[subIndex] || `${subIndex + 1}`;
          const rawText = currentSubElements.map((item) => item.clean).join('\n\n');
          chunks.push({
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
        chunks.push({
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
      }
    }
  }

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
