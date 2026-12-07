import { randomUUID } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import type { KindleExportOptions, ScreenplayElementType } from '../../renderer/types/screenplay';

const stylesheet = `
body { line-height: 1.4; }
h1 { font-size: 1.45em; text-align: center; margin: 1em 0 0.5em; }
.title-page { text-align: center; margin: 1em 0 2em; }
p { margin: 0 0 0.65em; }
.scene { font-size: 1em; font-weight: bold; text-transform: uppercase; margin: 1.6em 0 0.65em; }
.scene, .character, .parenthetical { page-break-after: avoid; break-after: avoid; }
.character { text-align: center; text-transform: uppercase; margin: 1em 8% 0.15em; font-weight: bold; }
.parenthetical { margin: 0 15% 0.15em; font-style: italic; }
.dialogue { margin: 0 8% 0.6em; }
.transition { text-align: right; text-transform: uppercase; margin: 1em 0; }
.intertitle { text-align: center; font-weight: bold; }
`;

const paragraphClasses: Record<ScreenplayElementType, string> = {
  TITLE: 'intertitle',
  SCENE_HEADING: 'scene',
  ACTION: 'action',
  NORMAL: 'action',
  CHARACTER: 'character',
  PARENTHETICAL: 'parenthetical',
  DIALOGUE: 'dialogue',
  TRANSITION: 'transition'
};

const xml = (value: string) => value
  .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

const inlineText = (value: string) => xml(value).replace(/\r\n?|\n/g, '<br />');

function xhtml(title: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
  <head><title>${title}</title><link rel="stylesheet" type="text/css" href="screenplay.css" /></head>
  <body>${body}</body>
</html>`;
}

export function createKindleEpub({ title, author, elements, omitWriterDetails }: KindleExportOptions): Uint8Array {
  const bookTitle = title?.trim() || 'Screenplay';
  const safeTitle = xml(bookTitle);
  const creator = omitWriterDetails ? '' : xml((author ?? '').replace(/\s+/g, ' ').trim()).trim();
  const creatorMetadata = creator ? `<dc:creator>${creator}</dc:creator>` : '';
  const titleDetails: string[] = [];
  const body: string[] = [];
  const scenes: string[] = [];

  for (const element of elements ?? []) {
    const text = element.text.trim();
    if (!text) continue;

    if (!body.length && element.type === 'TITLE') {
      if (!omitWriterDetails && text.toLowerCase() !== bookTitle.toLowerCase()) {
        titleDetails.push(`<p>${inlineText(text)}</p>`);
      }
      continue;
    }

    if (element.type === 'SCENE_HEADING') {
      const id = `scene-${scenes.length + 1}`;
      scenes.push(`<li><a href="screenplay.xhtml#${id}">${xml(text.replace(/\s+/g, ' '))}</a></li>`);
      body.push(`<h2 class="scene" id="${id}">${inlineText(text)}</h2>`);
    } else {
      const className = paragraphClasses[element.type] ?? 'action';
      body.push(`<p class="${className}">${inlineText(text)}</p>`);
    }
  }

  if (!body.length) throw new Error('No screenplay content is currently loaded to export.');

  const contents = scenes.length ? scenes.join('\n') : '<li><a href="screenplay.xhtml#screenplay">Screenplay</a></li>';
  const document = xhtml(safeTitle, `
    <header class="title-page"><h1>${safeTitle}</h1>${titleDetails.join('\n')}</header>
    <main id="screenplay">${body.join('\n')}</main>`);
  const navigation = xhtml('Scenes', `<nav epub:type="toc" id="toc"><h1>Scenes</h1><ol>${contents}</ol></nav>`);
  const packageDocument = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:${randomUUID()}</dc:identifier>
    <dc:title>${safeTitle}</dc:title><dc:language>en</dc:language>
    ${creatorMetadata}
    <meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta>
  </metadata>
  <manifest>
    <item id="screenplay" href="screenplay.xhtml" media-type="application/xhtml+xml"/>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="screenplay.css" media-type="text/css"/>
  </manifest>
  <spine><itemref idref="screenplay"/></spine>
</package>`;
  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">
  <rootfiles><rootfile full-path="EPUB/book.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(container),
    'EPUB/book.opf': strToU8(packageDocument),
    'EPUB/nav.xhtml': strToU8(navigation),
    'EPUB/screenplay.xhtml': strToU8(document),
    'EPUB/screenplay.css': strToU8(stylesheet)
  });
}
