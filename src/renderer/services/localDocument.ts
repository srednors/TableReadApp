/// <reference types="vite/client" />

import { unzipSync } from 'fflate';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type { DocumentParagraph } from './documentImport';

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_WORD_XML_SIZE = 20 * 1024 * 1024;
const WORD_XML = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const STRICT_WORD_XML = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
const SCENE_HEADING = /^(?:INT\.?\s*\/\s*EXT\.?|I\/E\.?|INT\.|EXT\.|EST\.)\s+/i;
const TRANSITION = /^(?:(?:[A-Z][A-Z ]* )?CUT TO:|FADE (?:IN|OUT)[.:]?|DISSOLVE TO:|SMASH TO:)$/i;
const SCREENPLAY_STYLES: Record<string, string> = {
  sceneheading: 'HEADING_1',
  slugline: 'HEADING_1',
  action: 'HEADING_2',
  character: 'HEADING_3',
  parenthetical: 'HEADING_4',
  dialogue: 'HEADING_5',
  transition: 'HEADING_6'
};

interface LocalParagraph extends DocumentParagraph {
  screenplayStyle?: string;
  continuesPreviousLine?: boolean;
}

export async function readLocalDocument(file: File, isScreenplay: boolean): Promise<DocumentParagraph[]> {
  if (file.size > MAX_FILE_SIZE) throw new Error('Choose a file smaller than 50 MB.');

  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension !== 'docx' && extension !== 'pdf' && extension !== 'txt') {
    throw new Error('Choose a Word (.docx), PDF (.pdf), or text (.txt) file.');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (extension === 'txt') return readLocalText(decodeTextFile(bytes), isScreenplay);

  const paragraphs = extension === 'docx' ? readWordParagraphs(bytes) : await readPdfParagraphs(bytes, isScreenplay);
  if (!paragraphs.length) {
    throw new Error(extension === 'pdf'
      ? 'This PDF has no selectable text. Try a text-based PDF or a Word file.'
      : 'This Word document has no readable text.');
  }

  return isScreenplay ? classifyScreenplay(paragraphs) : paragraphs;
}

export function readLocalText(text: string, isScreenplay: boolean): DocumentParagraph[] {
  if (text.length > MAX_FILE_SIZE) throw new Error('Choose a shorter text excerpt.');
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) throw new Error('This document has no readable text.');

  const blocks = normalized.split(/\n(?:[^\S\n]*\n)+/);
  if (!isScreenplay) {
    return blocks.map((block) => ({ type: 'NORMAL_TEXT', text: block.trim() }));
  }

  const paragraphs = blocks.flatMap((block): LocalParagraph[] =>
    block.split('\n').map((line, index) => ({
      type: 'NORMAL_TEXT',
      text: line.trim(),
      continuesPreviousLine: index > 0
    }))
  );
  return classifyScreenplay(paragraphs);
}

function decodeTextFile(bytes: Uint8Array): string {
  const littleEndian = bytes[0] === 0xff && bytes[1] === 0xfe;
  const bigEndian = bytes[0] === 0xfe && bytes[1] === 0xff;
  const encoding = littleEndian ? 'utf-16le' : bigEndian ? 'utf-16be' : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Could not read this text file. Save it as UTF-8 and try again.');
  }
}

function readWordParagraphs(bytes: Uint8Array): LocalParagraph[] {
  let files: ReturnType<typeof unzipSync>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (file.name !== 'word/document.xml' && file.name !== 'word/styles.xml') return false;
        if (file.originalSize > MAX_WORD_XML_SIZE) throw new Error('Word XML exceeds the import limit');
        return true;
      }
    });
  } catch {
    throw new Error('This Word file could not be opened. Check that it is a valid .docx file.');
  }

  const documentXml = files['word/document.xml'];
  if (!documentXml) throw new Error('This Word file is missing its document text.');
  const xml = readXml(documentXml);
  const namespace = xml.documentElement.namespaceURI;
  if (namespace !== WORD_XML && namespace !== STRICT_WORD_XML) throw new Error('Unrecognised Word document format.');
  const body = xml.getElementsByTagNameNS(namespace, 'body')[0];
  if (!body) throw new Error('This Word file is missing its document body.');

  const styles = new Map<string, string>();
  const stylesXml = files['word/styles.xml'];
  if (stylesXml) {
    for (const style of readXml(stylesXml).getElementsByTagNameNS(namespace, 'style')) {
      const id = style.getAttributeNS(namespace, 'styleId');
      const name = style.getElementsByTagNameNS(namespace, 'name')[0]?.getAttributeNS(namespace, 'val');
      if (id && name) styles.set(id, name);
    }
  }

  return Array.from(body.getElementsByTagNameNS(namespace, 'p')).flatMap((paragraph) => {
    const text = Array.from(paragraph.getElementsByTagNameNS(namespace, '*'))
      .filter((node) => node.closest('p') === paragraph)
      .map((node) => {
        if (node.localName === 't') return node.textContent || '';
        if (node.localName === 'tab') return '\t';
        if (node.localName === 'br' || node.localName === 'cr') return '\n';
        return '';
      }).join('').trim();
    if (!text) return [];

    const properties = Array.from(paragraph.children).find(child => child.localName === 'pPr');
    const styleId = properties?.getElementsByTagNameNS(namespace, 'pStyle')[0]?.getAttributeNS(namespace, 'val') || '';
    const style = (styles.get(styleId) || styleId).toLowerCase().replace(/[^a-z0-9]/g, '');
    const outline = properties?.getElementsByTagNameNS(namespace, 'outlineLvl')[0]?.getAttributeNS(namespace, 'val');
    const heading = style.match(/^heading([1-9])$/)?.[1] ||
      (outline && /^[0-8]$/.test(outline) ? String(Number(outline) + 1) : undefined);
    const type = heading ? `HEADING_${heading}` : style === 'title' ? 'TITLE' : style === 'subtitle' ? 'SUBTITLE' : 'NORMAL_TEXT';
    return [{ type, text, screenplayStyle: SCREENPLAY_STYLES[style] }];
  });
}

function readXml(bytes: Uint8Array): XMLDocument {
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('This Word file contains invalid document data.');
  return xml;
}

interface PdfLine {
  text: string;
  x: number;
  y: number;
  size: number;
}

function collectPdfLines(items: TextItem[]): PdfLine[] {
  const lines: PdfLine[] = [];
  let line: PdfLine | undefined;
  let right = 0;
  for (const item of items) {
    const x = item.transform[4];
    const y = item.transform[5];
    const size = Math.hypot(item.transform[2], item.transform[3]) || 12;
    if (item.str) {
      if (!line || Math.abs(y - line.y) > Math.max(2, line.size * 0.35)) {
        line = { text: item.str, x, y, size };
        lines.push(line);
      } else {
        if (x - right > line.size * 0.2 && !/\s$/.test(line.text) && !/^\s/.test(item.str)) line.text += ' ';
        line.text += item.str;
      }
      right = x + item.width;
    }
    if (item.hasEOL) line = undefined;
  }
  return lines.filter((row) => row.text.trim());
}

function pdfPageParagraphs(lines: PdfLine[], isScreenplay: boolean): LocalParagraph[] {
  const glyphsBySize = new Map<number, number>();
  for (const line of lines) {
    const size = Math.round(line.size);
    glyphsBySize.set(size, (glyphsBySize.get(size) || 0) + line.text.trim().length);
  }
  const bodySize = [...glyphsBySize].sort((a, b) => b[1] - a[1])[0]?.[0] || 12;

  const paragraphs: LocalParagraph[] = [];
  let previous: PdfLine | undefined;
  for (const line of lines) {
    const text = line.text.trim();
    const heading = text.length < 160 && line.size >= bodySize * 1.2;
    const last = paragraphs.at(-1);
    const startsScriptElement = isScreenplay && (SCENE_HEADING.test(text) || TRANSITION.test(text));
    const endsScriptElement = isScreenplay && last &&
      (SCENE_HEADING.test(last.text) || TRANSITION.test(last.text));
    const startsParagraph = startsScriptElement || endsScriptElement || !previous || !last || heading || last.type !== 'NORMAL_TEXT' ||
      line.y > previous.y || previous.y - line.y > Math.max(line.size, previous.size) * 1.6 ||
      Math.abs(line.x - previous.x) > line.size * 0.8;
    if (startsParagraph) paragraphs.push({ type: heading ? 'HEADING_1' : 'NORMAL_TEXT', text });
    else last.text += ' ' + text;
    previous = line;
  }
  return paragraphs;
}

async function readPdfParagraphs(bytes: Uint8Array, isScreenplay: boolean): Promise<LocalParagraph[]> {
  const [{ getDocument, GlobalWorkerOptions }, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  ]);
  GlobalWorkerOptions.workerSrc = new URL(workerUrl, document.baseURI).href;
  const task = getDocument({ data: bytes, useSystemFonts: true });
  try {
    const pdf = await task.promise;
    const paragraphs: LocalParagraph[] = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      try {
        const { items } = await page.getTextContent();
        paragraphs.push(...pdfPageParagraphs(collectPdfLines(items.filter((item): item is TextItem => 'str' in item)), isScreenplay));
      } finally {
        page.cleanup();
      }
    }
    return paragraphs;
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new Error('This PDF is password-protected. Open an unlocked copy.');
    }
    console.warn('PDF text extraction failed:', error);
    throw new Error('Could not read this PDF. Check that the file opens and has selectable text.');
  } finally {
    await task.destroy();
  }
}

function classifyScreenplay(paragraphs: LocalParagraph[]): DocumentParagraph[] {
  let inScene = false;
  let inDialogue = false;
  return paragraphs.map(({ text, type, screenplayStyle }, index) => {
    const next = paragraphs[index + 1]?.text;
    let role = screenplayStyle;
    if (!role && SCENE_HEADING.test(text)) role = 'HEADING_1';
    if (!role && TRANSITION.test(text)) role = 'HEADING_6';

    if (role === 'HEADING_1') inScene = true;
    if (!role && inScene && next && !SCENE_HEADING.test(next) && !TRANSITION.test(next) &&
        text.length <= 48 && /^[\p{Lu}\p{N}][\p{Lu}\p{N}\p{M} .'’()\-]*$/u.test(text) && /\p{Lu}/u.test(text)) {
      role = 'HEADING_3';
    }
    if (!role && inDialogue) role = /^\([^\n]*\)$/.test(text) ? 'HEADING_4' : 'HEADING_5';
    inDialogue = role === 'HEADING_3' || role === 'HEADING_4' ||
      (role === 'HEADING_5' && paragraphs[index + 1]?.continuesPreviousLine === true);
    return { type: role || (type === 'TITLE' ? 'TITLE' : 'NORMAL_TEXT'), text };
  });
}
