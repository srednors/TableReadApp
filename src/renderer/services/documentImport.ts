import type { ScreenplayChunk, ScreenplayDocument, ScreenplayElement, ScreenplayScene } from '../types/screenplay';
import { parseGoogleDocElements, partitionIntoScenes, partitionScenesIntoChunks, simpleHash } from './parser';

export interface DocumentParagraph {
  type: string;
  text: string;
}

interface ImportedDocument {
  id: string;
  title: string;
  revisionId?: string;
  source?: 'local';
  elements: DocumentParagraph[];
}

const MAX_PARAGRAPH_CHARS = 2300;

function splitLongParagraph(text: string): string[] {
  const parts: string[] = [];
  let remaining = text;
  while (remaining.length > MAX_PARAGRAPH_CHARS) {
    const window = remaining.slice(0, MAX_PARAGRAPH_CHARS);
    const sentenceEnd = Array.from(window.matchAll(/[.!?]\s+/g)).at(-1)?.index ?? 0;
    const wordEnd = window.search(/\s+\S*$/u);
    const boundary = sentenceEnd >= MAX_PARAGRAPH_CHARS / 2
      ? sentenceEnd + 1
      : wordEnd > 0 ? wordEnd : MAX_PARAGRAPH_CHARS;
    parts.push(remaining.slice(0, boundary).trimEnd());
    remaining = remaining.slice(boundary).trimStart();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

function partitionDocumentIntoSections(paragraphs: DocumentParagraph[]): ScreenplayScene[] {
  const sections: ScreenplayScene[] = [];
  let current: ScreenplayScene | undefined;
  let index = 0;
  for (const paragraph of paragraphs) {
    const text = paragraph.text.trim();
    if (!text) continue;

    const isHeading = /^(?:TITLE|SUBTITLE|HEADING[_ -]?\d+)$/i.test(paragraph.type);
    if (!current || isHeading) {
      const label = isHeading ? text : 'Opening';
      current = { sceneNumber: sections.length + 1, slugline: label, rawSlugline: label, elements: [] };
      sections.push(current);
    }
    const section = current;
    splitLongParagraph(text).forEach((part, partIndex) => {
      const element: ScreenplayElement = { index: index++, type: 'ACTION', raw: part, clean: part };
      if (isHeading && partIndex === 0) element.sectionHeading = true;
      section.elements.push(element);
    });
  }
  return sections;
}

export function asNarrationChunk(chunk: ScreenplayChunk): ScreenplayChunk {
  if (chunk.narrationOnly) return chunk;
  const opening = chunk.elements[0];
  return {
    ...chunk,
    narrationOnly: true,
    contentHash: simpleHash(`narration:${chunk.rawText}`),
    title: opening?.sectionHeading ? opening.clean : `Part ${chunk.partNumber}`,
    dramatistText: undefined,
    audioPath: undefined
  };
}

export function buildImportedDocument(
  doc: ImportedDocument,
  fallbackTitle: string,
  ignoreFormatting = false
): ScreenplayDocument {
  const screenplay = ignoreFormatting ? undefined : parseGoogleDocElements(doc.elements, doc.title);
  const title = screenplay?.parsedTitle || doc.title || fallbackTitle;
  const scenes = screenplay ? partitionIntoScenes(screenplay.processed) : partitionDocumentIntoSections(doc.elements);
  const chunks = partitionScenesIntoChunks(scenes, title);

  const documentChunks = ignoreFormatting ? chunks.map(asNarrationChunk) : chunks;

  return {
    id: doc.id,
    title,
    author: screenplay?.parsedAuthor,
    revisionId: doc.revisionId,
    source: doc.source,
    ignoreFormatting,
    scenes,
    chunks: documentChunks,
    characters: screenplay?.characters || [],
    totalChars: chunks.reduce((count, chunk) => count + chunk.charCount, 0)
  };
}
