import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { docs_v1 } from 'googleapis';
import { smartenQuotes, type OpenQuotes } from './smartQuotes';

export const DEFAULT_AFTERWRITING_CONFIG = {
  embolden_scene_headers: false,
  show_page_numbers: true,
  split_dialogue: true,
  print_title_page: true,
  print_profile: 'a4',
  double_space_between_scenes: true,
  print_sections: false,
  print_synopsis: false,
  print_actions: true,
  print_headers: true,
  print_dialogues: true,
  number_sections: false,
  use_dual_dialogue: true,
  print_notes: false,
  print_header: '',
  print_footer: '',
  print_watermark: '',
  scenes_numbers: 'both',
  each_scene_on_new_page: false,
  scene_continuation_top: true,
  scene_continuation_bottom: true,
  merge_multiple_empty_lines: false
};

export interface SimpleFountainParagraph {
  namedStyleType: string;
  text: string;
  markdownText: string;
  alignment?: string | null;
  pageBreak: boolean;
  pageBreakBeforeText?: boolean;
}

const SCREENPLAY_EXPORT_FIXES: ReadonlyArray<readonly [RegExp, string]> = [
  [/…/g, '...'],
  [/[–—]/g, '-'],
  [/ {2,}/g, ' '],
  [/ +(?=[,.?!])/g, ''],
  [/(?<!\.)\.\.(?!\.)/g, '...'],
  [/(?<=\bLATER),/g, ':'],
  [/(?<=^[ \t]*)Later\.(?!\.)/g, 'LATER:'],
  [/(?<=\()O\.C\.(?=\))/gi, 'O.S.'],
  [/(?<=\()cont['‘’]?d(?=\))/gi, 'CONT’D'],
  [/(?<=\bCUT TO BLACK)\b(?!\.)(?: *[:!?])?/g, '.'],
  [/(?<=\b[A-Z]{2,}(?: [A-Z]{2,})*['‘’])s\b/g, 'S']
];

function normalizeScreenplayText(
  text: string,
  onEdit?: (start: number, length: number, replacement: string) => void,
  openQuotes?: OpenQuotes
): string {
  for (const [pattern, replacement] of SCREENPLAY_EXPORT_FIXES) {
    let offset = 0;
    text = text.replace(pattern, (match: string, index: number) => {
      onEdit?.(index + offset, match.length, replacement);
      offset += replacement.length - match.length;
      return replacement;
    });
  }
  // Curly quotes have the same UTF-16 width as the straight marks they replace.
  return smartenQuotes(text, openQuotes);
}

function normalizeTextRuns(runs: docs_v1.Schema$TextRun[], openQuotes: OpenQuotes) {
  const chunks = runs.map(run => run.content || '');
  // RegExp offsets and Google Docs character offsets both use UTF-16 code units.
  const owners = chunks.flatMap((chunk, index) => Array<number>(chunk.length).fill(index));
  const text = normalizeScreenplayText(chunks.join(''), (start, length, replacement) => {
    const delta = replacement.length - length;
    if (delta < 0) {
      owners.splice(start + replacement.length, -delta);
    } else if (delta > 0) {
      const end = start + length;
      owners.splice(end, 0, ...Array<number>(delta).fill(owners[end - 1] ?? owners[end]));
    }
  }, openQuotes);
  const cleaned = chunks.map(() => '');
  for (let i = 0; i < text.length; i++) cleaned[owners[i]] += text[i];
  return { text, runs: runs.map((run, index) => ({ ...run, content: cleaned[index] })) };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (val: number) => Math.max(0, Math.min(255, Math.floor(val * 255)));
  return (
    '#' +
    [r, g, b]
      .map((c) => clampByte(c).toString(16).padStart(2, '0'))
      .join('')
  );
}

function getRgbFromTextRun(textRun: docs_v1.Schema$TextRun): [number, number, number] {
  const rgb = textRun.textStyle?.foregroundColor?.color?.rgbColor;
  if (!rgb) return [0, 0, 0];
  return [
    typeof rgb.red === 'number' ? rgb.red : 0,
    typeof rgb.green === 'number' ? rgb.green : 0,
    typeof rgb.blue === 'number' ? rgb.blue : 0
  ];
}

function formatTextRunToMarkdown(textRun: docs_v1.Schema$TextRun): string {
  const rawContent = textRun.content || '';
  const content = rawContent.trim();
  // A styled line break has no printable text. Its markers can combine into a different Fountain style.
  if (!content) return rawContent;
  const style = textRun.textStyle || {};

  const leadingMatch = rawContent.match(/^\s*/);
  const trailingMatch = rawContent.match(/\s*$/);
  const leading = leadingMatch ? leadingMatch[0] : '';
  const trailing = trailingMatch ? trailingMatch[0] : '';

  let markdown = '';

  if (style.bold && style.italic) {
    markdown += '***';
  } else if (style.bold) {
    markdown += '**';
  } else if (style.italic) {
    markdown += '*';
  }

  if (style.underline) {
    markdown += '_';
  }

  markdown += content;

  if (style.underline) {
    markdown += '_';
  }

  if (style.bold && style.italic) {
    markdown += '***';
  } else if (style.bold) {
    markdown += '**';
  } else if (style.italic) {
    markdown += '*';
  }

  const [r, g, b] = getRgbFromTextRun(textRun);
  if (r !== 0 || g !== 0 || b !== 0) {
    const hexCol = rgbToHex(r, g, b);
    markdown = `|col ${hexCol}|${markdown}|/col|`;
  }

  return leading + markdown + trailing;
}

function toRoman(num: number, isUpper = true): string {
  const romanMap: Array<[number, string]> = isUpper
    ? [
        [100, 'C'],
        [90, 'XC'],
        [50, 'L'],
        [40, 'XL'],
        [10, 'X'],
        [9, 'IX'],
        [5, 'V'],
        [4, 'IV'],
        [1, 'I']
      ]
    : [
        [100, 'c'],
        [90, 'xc'],
        [50, 'l'],
        [40, 'xl'],
        [10, 'x'],
        [9, 'ix'],
        [5, 'v'],
        [4, 'iv'],
        [1, 'i']
      ];

  let remaining = num;
  let result = '';
  for (const [value, numeral] of romanMap) {
    while (remaining >= value) {
      result += numeral;
      remaining -= value;
    }
  }
  return result || String(num);
}

function getGlyph(
  listProperties: docs_v1.Schema$ListProperties | undefined,
  nestingLevel: number,
  count: number
): string {
  const nestingLevels = listProperties?.nestingLevels;
  if (!nestingLevels || nestingLevels.length <= nestingLevel) {
    return '*';
  }

  const props = nestingLevels[nestingLevel];
  const glyphType = props.glyphType;

  if (glyphType === 'DECIMAL') {
    return String(count);
  }
  if (glyphType === 'UPPER_ALPHA') {
    return String.fromCharCode('A'.charCodeAt(0) + ((count - 1) % 26));
  }
  if (glyphType === 'ALPHA') {
    return String.fromCharCode('a'.charCodeAt(0) + ((count - 1) % 26));
  }
  if (glyphType === 'ROMAN') {
    return toRoman(count, false);
  }
  if (glyphType === 'UPPER_ROMAN') {
    return toRoman(count, true);
  }
  if (glyphType === 'GLYPH_TYPE_UNSPECIFIED' || glyphType === 'NONE') {
    return '';
  }
  return props.glyphSymbol || '*';
}

export function extractFountainParagraphs(doc: docs_v1.Schema$Document): SimpleFountainParagraph[] {
  const paras: SimpleFountainParagraph[] = [];
  let bulletCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const lists = doc.lists || {};
  const content = doc.body?.content || [];
  const openQuotes: OpenQuotes = new Set();

  for (const item of content) {
    if (!item.paragraph) continue;

    const para = item.paragraph;
    let bulletText = '';

    if (para.bullet && para.bullet.listId) {
      const listId = para.bullet.listId;
      const nestingLevel = para.bullet.nestingLevel || 0;

      for (let idx = nestingLevel + 1; idx < bulletCounts.length; idx++) {
        bulletCounts[idx] = 0;
      }
      bulletCounts[nestingLevel] = (bulletCounts[nestingLevel] || 0) + 1;
      bulletText = '- ';

      const listProperties = lists[listId]?.listProperties;
      const nestingLevels = listProperties?.nestingLevels;
      if (nestingLevels && nestingLevels.length > nestingLevel) {
        const glyphFormat = nestingLevels[nestingLevel]?.glyphFormat || '';
        let formatted = glyphFormat;
        for (let i = 0; i <= nestingLevel; i++) {
          formatted = formatted.replace(`%${i}`, getGlyph(listProperties, i, bulletCounts[i]));
        }
        bulletText = formatted + ' ';
      }
    } else {
      bulletCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    }

    const elements = para.elements || [];
    let namedStyleType = para.paragraphStyle?.namedStyleType || 'NORMAL_TEXT';
    const pageBreakIndex = elements.findIndex((el) => Boolean(el.pageBreak));
    const pageBreak = pageBreakIndex !== -1;
    const pageBreakBeforeText = pageBreak && elements.slice(0, pageBreakIndex).every((el) => !el.textRun?.content?.trim());
    if (namedStyleType === 'HEADING_1' || pageBreakBeforeText) openQuotes.clear();
    const normalized = normalizeTextRuns(elements.flatMap(el => el.textRun ? [el.textRun] : []), openQuotes);
    if (pageBreak && !pageBreakBeforeText) openQuotes.clear();
    let text = bulletText + normalized.text;
    let markdownText = (
      bulletText +
      normalized.runs.map(formatTextRunToMarkdown).join('')
    ).replace(/\*\*\*\*/g, '');

    // Treat any empty heading (except HEADING_2) as an empty action line
    if (
      (namedStyleType.startsWith('HEADING_') ||
        namedStyleType === 'TITLE' ||
        namedStyleType === 'SUBTITLE') &&
      namedStyleType !== 'HEADING_2' &&
      !text.replace(/\u200b/g, '').trim()
    ) {
      namedStyleType = 'HEADING_2';
      text = '\n';
      markdownText = '\n';
    }

    paras.push({
      namedStyleType,
      text,
      markdownText,
      alignment: para.paragraphStyle?.alignment || null,
      pageBreak,
      pageBreakBeforeText
    });
  }

  return paras;
}

const TITLE_PAGE_KEY_RE =
  /^(?:title|credit|authors?|source|notes?|draft\s+date|date|contact|copyright|~[a-z0-9_]+)\s*:/i;

const WRITER_DETAIL_KEY_RE =
  /^(?:authors?|writers?|contacts?|e-?mail(?:\s+address)?|(?:phone|telephone|mobile|fax)(?:\s+number)?|(?:postal\s+)?address)\s*:/i;
const WRITING_BYLINE_RE =
  /^(?:by|(?:written(?:\s+(?:and|&)\s+directed)?|screenplay|story|teleplay|script|created)\s+by)(?:\s|:|$)/i;

const EMAIL_ADDRESS = /[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+/;
const EMAIL_LINE = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;

function prepareTitlePageEmailContacts(fountain: string) {
  const lines = fountain.split(/\r?\n/);
  const first = lines.findIndex(line => TITLE_PAGE_KEY_RE.test(line.trim()));
  const firstScene = lines.findIndex(line => /^(?:\.(?!\.)|(?:int\.?\/ext\.?|i\.?\/e\.?|int\.|ext\.|est\.)\s+)/i.test(line.trim()));
  const emails: Record<string, string> = {};
  if (first === -1 || (firstScene !== -1 && firstScene < first)) return { fountain, emails };

  // Fountain uses an empty line to end the title block. Two spaces preserve a blank line within it.
  const end = lines.findIndex((line, index) => index > first && !line.trim() && line !== '  ');
  const titleEnd = end === -1 ? lines.length : end;
  const title: string[] = [];
  const contacts: string[] = [];
  let inContact = false;
  for (const line of lines.slice(first, titleEnd)) {
    const field = line.trim().match(/^(contact|e-?mail)\s*:\s*(.*)$/i);
    if (field) {
      inContact = field[1].toLowerCase() === 'contact';
      if (field[2]) contacts.push(field[2]);
    } else if (!TITLE_PAGE_KEY_RE.test(line.trim()) && (inContact || EMAIL_LINE.test(line.trim()))) {
      contacts.push(line.trim());
    } else {
      inContact = false;
      title.push(line);
    }
  }

  if (!contacts.some(line => EMAIL_ADDRESS.test(line))) return { fountain, emails };
  const exportId = randomUUID().replace(/-/g, '');
  const contactLines = contacts.map((line, index) => {
    if (!line) return '  ';
    if (!EMAIL_ADDRESS.test(line)) return `    ${line}`;
    // Substitution at draw time preserves email punctuation that Fountain treats as formatting.
    const marker = `TableReadContact${exportId}x${index}`;
    emails[marker] = line;
    return `    ${marker}`;
  });
  return {
    fountain: [...lines.slice(0, first), ...title, 'Contact:', ...contactLines, ...lines.slice(titleEnd)].join('\n'),
    emails
  };
}

interface ContactPdfDocument {
  page: { width: number };
  _fontSize: number;
  widthOfString(text: string): number;
  fontSize(size: number): void;
  text(text: string, x?: number, y?: number, options?: Record<string, unknown>): unknown;
}

// This function is embedded in a preload for the local afterwriting process.
function alignTitlePageEmails(
  PdfDocument: { prototype: ContactPdfDocument },
  emails: Record<string, string>,
  onRendered: () => void
) {
  const drawText = PdfDocument.prototype.text;
  const pending = new Set(Object.keys(emails));
  PdfDocument.prototype.text = function (text, x, y, options) {
    if (!Object.hasOwn(emails, text)) return drawText.call(this, text, x, y, options);
    const email = emails[text];
    const originalSize = this._fontSize;
    const margin = 72;
    const width = this.widthOfString(email);
    const available = this.page.width - margin * 2;
    if (width > available) this.fontSize(originalSize * available / width);
    try {
      const left = this.page.width - margin - this.widthOfString(email);
      const result = drawText.call(this, email, left, y, {
        ...options, lineBreak: false, link: undefined, underline: false
      });
      if (pending.delete(text) && pending.size === 0) onRendered();
      return result;
    } finally {
      this.fontSize(originalSize);
    }
  };
}

function titlePageParagraphText(paragraph: SimpleFountainParagraph): string {
  return paragraph.text.replace(/^\n+|\n+$/g, '').replace(/\t/g, '    ');
}

function formatTitlePage(lines: string[]): string {
  const start = lines.findIndex(line => line.trim());
  if (start === -1) return '';
  let end = lines.length;
  while (!lines[end - 1].trim()) end--;
  // An interior blank needs two spaces to keep it inside the Fountain title block.
  return lines.slice(start, end).map(line => line.trim() ? line : '  ').join('\n') + '\n\n\n\n';
}

function formatAnonymousTitlePage(lines: string[], fallbackTitle = 'Screenplay'): string {
  let omitContinuation = false;
  const kept = lines.filter(line => {
    const text = line.trim();
    const credit = text.match(/^credit\s*:\s*(.*)$/i)?.[1];
    if (WRITER_DETAIL_KEY_RE.test(text) || WRITING_BYLINE_RE.test(credit ?? text)) {
      omitContinuation = true;
      return false;
    }
    if (TITLE_PAGE_KEY_RE.test(text)) omitContinuation = false;
    return !omitContinuation && !EMAIL_LINE.test(text);
  });

  if (!kept.some(line => /^\s*title\s*:/i.test(line))) {
    const first = kept.findIndex(line => line.trim());
    if (first >= 0 && !TITLE_PAGE_KEY_RE.test(kept[first].trim())) {
      kept[first] = `Title: ${kept[first].trim()}`;
    } else {
      kept.unshift(`Title: ${normalizeScreenplayText(fallbackTitle).replace(/\s+/g, ' ').trim() || 'Screenplay'}`);
    }
  }
  return formatTitlePage(kept);
}

function findBodyAfterTitlePage(paragraphs: SimpleFountainParagraph[], firstHeading1Index: number): number {
  if (firstHeading1Index !== -1) return firstHeading1Index;

  const firstScene = paragraphs.findIndex(({ text }) =>
    /^(?:int\.?\/ext\.?|i\.?\/e\.?|int\.|ext\.|est\.)\s+/i.test(text.trim())
  );
  const firstBreak = paragraphs.findIndex(({ pageBreak }) => pageBreak);
  let bodyStart = firstScene;
  if (firstBreak !== -1 && (firstScene === -1 || firstBreak < firstScene)) {
    bodyStart = paragraphs[firstBreak].pageBreakBeforeText ? firstBreak : firstBreak + 1;
  }

  const preamble = bodyStart === -1 ? paragraphs : paragraphs.slice(0, bodyStart);
  const hasTitlePage = preamble.some(({ namedStyleType, text }) =>
    namedStyleType === 'TITLE' || namedStyleType === 'SUBTITLE' ||
    TITLE_PAGE_KEY_RE.test(text.trim()) || WRITER_DETAIL_KEY_RE.test(text.trim()) ||
    WRITING_BYLINE_RE.test(text.trim()) || /^©/.test(text.trim())
  );
  if (!hasTitlePage) return 0;
  if (bodyStart === -1 || bodyStart >= paragraphs.length) {
    throw new Error('TableRead could not find where the title page ends. Add a page break or a scene heading before the screenplay and try exporting again.');
  }

  return bodyStart;
}

/**
 * Converts a Google Docs API Document resource into Fountain screenplay markup,
 * matching ScreenplayReader's gdoc2fountain / GoogleScreenplayDoc conversion.
 */
export function googleDocToFountain(doc: docs_v1.Schema$Document, omitWriterDetails = false): string {
  const paragraphs = extractFountainParagraphs(doc);
  let sceneCount = 1;
  const firstHeading1Index = paragraphs.findIndex((p) => p.namedStyleType === 'HEADING_1');
  const bodyStartIndex = omitWriterDetails
    ? findBodyAfterTitlePage(paragraphs, firstHeading1Index)
    : Math.max(firstHeading1Index, 0);
  const titlePageLines = paragraphs.slice(0, bodyStartIndex).map(titlePageParagraphText);
  let fountainDoc = omitWriterDetails
    ? formatAnonymousTitlePage(titlePageLines.flatMap(line => line.split(/\r?\n/)), doc.title || undefined)
    : formatTitlePage(titlePageLines);
  let titlePage = !omitWriterDetails && firstHeading1Index === -1;
  let seenTitlePageKey = false;

  for (let i = bodyStartIndex; i < paragraphs.length; i++) {
    const paragraph = paragraphs[i];

    if (paragraph.pageBreak) {
      if (titlePage) {
        titlePage = false;
        fountainDoc += '\n\n\n';
      } else if (!(i === bodyStartIndex && (firstHeading1Index > 0 || omitWriterDetails))) {
        fountainDoc += '\n===\n';
      }
    }

    const plainText = titlePageParagraphText(paragraph);

    const isTitleStyle =
      paragraph.namedStyleType === 'TITLE' || paragraph.namedStyleType === 'SUBTITLE';
    const isNormalTitlePageLine =
      titlePage &&
      paragraph.namedStyleType === 'NORMAL_TEXT' &&
      (TITLE_PAGE_KEY_RE.test(plainText.trim()) || seenTitlePageKey);
    const isTitlePageLine = !omitWriterDetails && (isTitleStyle || isNormalTitlePageLine);

    if (isTitlePageLine && TITLE_PAGE_KEY_RE.test(plainText.trim())) {
      seenTitlePageKey = true;
    }

    // Use plain text for title page lines so Google Docs style underlines or
    // mailto: link colors/underlines don't corrupt Fountain "Key: Value" syntax.
    let text = isTitlePageLine
      ? plainText
      : paragraph.markdownText.replace(/^\n+|\n+$/g, '').replace(/\t/g, '    ');

    const isActionStyle =
      paragraph.namedStyleType === 'HEADING_2' ||
      (paragraph.namedStyleType === 'NORMAL_TEXT' && !isTitlePageLine);

    if (!text.trim()) {
      text = '';
    } else if (paragraph.alignment === 'CENTER' && isActionStyle) {
      text = `> ${text} <`;
    }

    if (isTitlePageLine) {
      fountainDoc += `${text}\n`;
    } else if (paragraph.namedStyleType === 'HEADING_1') {
      if (titlePage) {
        titlePage = false;
      }
      if (text) {
        fountainDoc += `\n.${text.toUpperCase()} #${sceneCount}#\n`;
        sceneCount += 1;
      } else {
        fountainDoc += `\n${text}\n`;
      }
    } else if (paragraph.namedStyleType === 'HEADING_2' || paragraph.namedStyleType === 'NORMAL_TEXT') {
      fountainDoc += `\n${text}\n`;
    } else if (paragraph.namedStyleType === 'HEADING_3') {
      if (text) {
        fountainDoc += `\n@${text}\n`;
      } else {
        fountainDoc += `\n${text}\n`;
      }
    } else if (paragraph.namedStyleType === 'HEADING_4') {
      if (text) {
        if (!text.startsWith('(')) {
          text = `(${text}`;
        }
        if (!text.endsWith(')')) {
          text = `${text})`;
        }
        fountainDoc += `${text}\n`;
      } else {
        fountainDoc += `\n${text}\n`;
      }
    } else if (paragraph.namedStyleType === 'HEADING_5') {
      fountainDoc += `${text}\n`;
    } else if (paragraph.namedStyleType === 'HEADING_6') {
      if (text) {
        fountainDoc += `\n\n>${text}\n`;
      } else {
        fountainDoc += `\n${text}\n`;
      }
    } else {
      fountainDoc += `${text}\n`;
    }
  }

  return fountainDoc;
}

/**
 * Fallback converter for non-Google-Doc scripts (e.g. built-in sample screenplay).
 */
export function elementsToFountain(
  title: string,
  elements: Array<{ type: string; text: string }>,
  omitWriterDetails = false
): string {
  let sceneCount = 1;
  let fountainDoc = '';
  let bodyStartIndex = 0;
  const hasTitleElement = elements.some((el) => el.type === 'TITLE');
  if (omitWriterDetails) {
    while (elements[bodyStartIndex]?.type === 'TITLE') bodyStartIndex++;
    const titlePageLines = elements.slice(0, bodyStartIndex)
      .flatMap(({ text }) => normalizeScreenplayText(text).replace(/\t/g, '    ').split(/\r?\n/));
    fountainDoc = formatAnonymousTitlePage(titlePageLines, title);
  } else if (!hasTitleElement && title) {
    fountainDoc += `Title: ${normalizeScreenplayText(title)}\n\n\n`;
  }

  let titleConsumed = omitWriterDetails;
  const openQuotes: OpenQuotes = new Set();

  for (const el of elements.slice(bodyStartIndex)) {
    if (el.type === 'SCENE_HEADING' || el.type === 'TITLE') openQuotes.clear();
    let text = normalizeScreenplayText((el.text || '').trim(), undefined, openQuotes).replace(/\t/g, '    ');
    if (!text) continue;

    switch (el.type) {
      case 'TITLE':
        if (!titleConsumed) {
          titleConsumed = true;
          fountainDoc += `Title: ${text}\n\n\n`;
        } else {
          fountainDoc += `${text}\n`;
        }
        break;
      case 'SCENE_HEADING':
        fountainDoc += `\n.${text.toUpperCase()} #${sceneCount}#\n`;
        sceneCount += 1;
        break;
      case 'CHARACTER':
        fountainDoc += `\n@${text}\n`;
        break;
      case 'PARENTHETICAL':
        if (!text.startsWith('(')) text = `(${text}`;
        if (!text.endsWith(')')) text = `${text})`;
        fountainDoc += `${text}\n`;
        break;
      case 'DIALOGUE':
        fountainDoc += `${text}\n`;
        break;
      case 'TRANSITION':
        fountainDoc += `\n\n>${text}\n`;
        break;
      default:
        fountainDoc += `\n${text}\n`;
        break;
    }
  }

  return fountainDoc;
}

const AFTERWRITING_CANDIDATES = [
  '/usr/local/lib/node_modules/afterwriting/awc.js',
  '/opt/homebrew/lib/node_modules/afterwriting/awc.js',
  '/usr/local/bin/afterwriting',
  '/opt/homebrew/bin/afterwriting',
  path.join(os.homedir(), '.local', 'lib', 'node_modules', 'afterwriting', 'awc.js')
];

export function resolveAfterwritingBinary(): { execPath: string; argsPrefix: string[]; env: NodeJS.ProcessEnv } {
  for (const candidate of AFTERWRITING_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      let resolved = candidate;
      try {
        resolved = fs.realpathSync(candidate);
      } catch {
        // Keep original path if realpath fails
      }
      if (resolved.endsWith('.js')) {
        const env: NodeJS.ProcessEnv = { ...process.env };
        if (process.versions?.electron) {
          env.ELECTRON_RUN_AS_NODE = '1';
        }
        return {
          execPath: process.execPath,
          argsPrefix: [resolved],
          env
        };
      }
      return {
        execPath: resolved,
        argsPrefix: [],
        env: { ...process.env }
      };
    }
  }

  throw new Error(
    'Could not find afterwriting CLI. Install it for your user account with `npm install --global --prefix ~/.local afterwriting`.'
  );
}

/**
 * Appends a standards-compliant PDF incremental update adding `/PageLabels` to the
 * document catalog so PDF viewers (Preview, Acrobat, Chrome, etc.) label the title
 * page as "Title" and start decimal page numbering at 1 on the first script page.
 */
export function applyTitlePageLabelsToPdf(pdfBuffer: Buffer): Buffer {
  const raw = pdfBuffer.toString('latin1');

  const pageMatches = raw.match(/\/Type\s*\/Page\b/g);
  if (!pageMatches || pageMatches.length < 2) {
    return pdfBuffer;
  }

  const startXrefMatch = raw.match(/startxref\s+(\d+)\s+%%EOF\s*$/);
  if (!startXrefMatch) {
    return pdfBuffer;
  }
  const prevStartXref = parseInt(startXrefMatch[1], 10);

  const trailerIdx = raw.lastIndexOf('trailer');
  if (trailerIdx === -1) {
    return pdfBuffer;
  }
  const trailerSlice = raw.slice(trailerIdx, startXrefMatch.index);

  const rootMatch = trailerSlice.match(/\/Root\s+(\d+)\s+(\d+)\s+R/);
  const sizeMatch = trailerSlice.match(/\/Size\s+(\d+)/);
  if (!rootMatch || !sizeMatch) {
    return pdfBuffer;
  }

  const rootNum = parseInt(rootMatch[1], 10);
  const rootGen = parseInt(rootMatch[2], 10);
  const size = parseInt(sizeMatch[1], 10);
  const infoMatch = trailerSlice.match(/\/Info\s+\d+\s+\d+\s+R/);
  const idMatch = trailerSlice.match(/\/ID\s*\[[^\]]*\]/);

  const rootObjRe = new RegExp(`(?:^|[\\r\\n])${rootNum}\\s+${rootGen}\\s+obj\\s*<<([\\s\\S]*?)>>\\s*endobj`);
  const rootObjMatch = raw.match(rootObjRe);
  if (!rootObjMatch) {
    return pdfBuffer;
  }

  const existingCatalogBody = rootObjMatch[1];
  if (/\/PageLabels\b/.test(existingCatalogBody)) {
    return pdfBuffer;
  }

  const pageLabelsEntry = '/PageLabels << /Nums [ 0 << /P (Title) >> 1 << /S /D /St 1 >> ] >>';
  const updatedCatalogBody = `${existingCatalogBody.trimEnd()}\n${pageLabelsEntry}\n`;

  const prefix = raw.endsWith('\n') ? '' : '\n';
  const catalogOffset = pdfBuffer.length + Buffer.byteLength(prefix, 'latin1');
  const catalogObjStr = `${rootNum} ${rootGen} obj\n<<${updatedCatalogBody}>>\nendobj\n`;
  const xrefOffset = catalogOffset + Buffer.byteLength(catalogObjStr, 'latin1');

  const paddedOffset = String(catalogOffset).padStart(10, '0');
  const paddedGen = String(rootGen).padStart(5, '0');

  const trailerEntries = [
    `/Size ${size}`,
    `/Root ${rootNum} ${rootGen} R`,
    `/Prev ${prevStartXref}`
  ];
  if (infoMatch) trailerEntries.push(infoMatch[0]);
  if (idMatch) trailerEntries.push(idMatch[0]);

  const updateStr =
    `${prefix}${catalogObjStr}` +
    `xref\n` +
    `0 1\n` +
    `0000000000 65535 f \n` +
    `${rootNum} 1\n` +
    `${paddedOffset} ${paddedGen} n \n` +
    `trailer\n` +
    `<<\n${trailerEntries.join('\n')}\n>>\n` +
    `startxref\n` +
    `${xrefOffset}\n` +
    `%%EOF\n`;

  return Buffer.concat([pdfBuffer, Buffer.from(updateStr, 'latin1')]);
}

export async function renderFountainToPdf(
  fountainText: string,
  outputPdfPath: string,
  config: Record<string, unknown> = DEFAULT_AFTERWRITING_CONFIG
): Promise<{ pdfPath: string; stdout: string }> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tableread-fountain-'));
  const sourcePath = path.join(tempDir, 'screenplay.txt');
  const configPath = path.join(tempDir, 'afterwriting_config.json');
  const renderedPath = path.join(tempDir, 'screenplay.pdf');

  try {
    const { fountain, emails } = config.print_title_page === false
      ? { fountain: fountainText, emails: {} }
      : prepareTitlePageEmailContacts(fountainText);
    fs.writeFileSync(sourcePath, fountain, 'utf-8');
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');

    const { execPath, argsPrefix, env } = resolveAfterwritingBinary();
    const firstEmail = Object.keys(emails)[0];
    const layoutConfirmation = firstEmail && `TableRead aligned contacts for ${firstEmail}`;
    if (layoutConfirmation) {
      const entry = argsPrefix[0];
      const preloadPath = path.join(tempDir, 'align-title-emails.cjs');
      fs.writeFileSync(preloadPath, `
const cliEntry = ${JSON.stringify(entry ?? null)} ?? require('node:fs').realpathSync(process.argv[1]);
const loadAfterwritingDependency = require('node:module').createRequire(cliEntry);
(${alignTitlePageEmails.toString()})(loadAfterwritingDependency('pdfkit'), ${JSON.stringify(emails)}, () => {
  process.stdout.write(${JSON.stringify(layoutConfirmation + '\n')});
});
`, 'utf-8');
      if (entry) {
        argsPrefix.unshift('--require', preloadPath);
      } else {
        env.NODE_OPTIONS = [env.NODE_OPTIONS, `--require=${JSON.stringify(preloadPath)}`].filter(Boolean).join(' ');
      }
    }
    const args = [
      ...argsPrefix,
      '--overwrite',
      '--source',
      sourcePath,
      '--pdf',
      renderedPath,
      '--config',
      configPath
    ];

    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(execPath, args, { env, timeout: 30000 }, (err, out, stderr) => {
        if (err) {
          const details = (stderr || out || err.message || '').trim();
          reject(new Error(`afterwriting PDF generation failed: ${details}`));
          return;
        }
        resolve(out || '');
      });
    });

    if (!fs.existsSync(renderedPath) || fs.statSync(renderedPath).size === 0) {
      throw new Error('afterwriting completed without producing a non-empty PDF file.');
    }
    if (layoutConfirmation && !stdout.includes(layoutConfirmation)) {
      throw new Error('afterwriting did not render every title-page email contact.');
    }

    const rawPdf = fs.readFileSync(renderedPath);
    fs.writeFileSync(outputPdfPath, config.print_title_page === false ? rawPdf : applyTitlePageLabelsToPdf(rawPdf));

    return { pdfPath: outputPdfPath, stdout };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup failures
    }
  }
}

export function sanitizePdfFilename(title: string): string {
  const cleaned = (title || 'Screenplay')
    .replace(/[\/\\?%*:|"<>]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Screenplay';
}
