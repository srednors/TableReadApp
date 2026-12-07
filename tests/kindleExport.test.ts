import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createKindleEpub } from '../src/main/services/kindleExport';
import type { KindleExportOptions } from '../src/renderer/types/screenplay';

const screenplay: KindleExportOptions = {
  title: 'The Light & the Sea',
  author: ' Alex Rivera & Renée Dana ',
  elements: [
    { type: 'TITLE', text: 'THE LIGHT & THE SEA' },
    { type: 'TITLE', text: 'Written by Alex Rivera' },
    { type: 'SCENE_HEADING', text: 'EXT. PIER – DAWN' },
    { type: 'ACTION', text: 'A sign reads <KEEP OUT>.' },
    { type: 'CHARACTER', text: 'MARA (V.O.)' },
    { type: 'PARENTHETICAL', text: '(quietly)' },
    { type: 'DIALOGUE', text: 'Don’t move.\nI’m coming. 🌊' },
    { type: 'TRANSITION', text: 'CUT TO:' },
    { type: 'SCENE_HEADING', text: 'INT. BOAT – DAWN' }
  ]
};

describe('Kindle screenplay export', () => {
  it('packages a reflowable EPUB with linked scenes and distinct screenplay elements', () => {
    const book = createKindleEpub(screenplay);
    const header = new DataView(book.buffer, book.byteOffset, book.byteLength);
    expect(header.getUint32(0, true)).toBe(0x04034b50);
    expect(header.getUint16(8, true)).toBe(0);
    expect(header.getUint16(28, true)).toBe(0);
    expect(strFromU8(book.subarray(30, 38))).toBe('mimetype');

    const files = unzipSync(book);
    expect(strFromU8(files.mimetype)).toBe('application/epub+zip');
    expect(strFromU8(files['META-INF/container.xml'])).toContain('full-path="EPUB/book.opf"');
    expect(strFromU8(files['EPUB/book.opf'])).toContain('<dc:title>The Light &amp; the Sea</dc:title>');
    expect(strFromU8(files['EPUB/book.opf'])).toContain('<dc:creator>Alex Rivera &amp; Renée Dana</dc:creator>');
    expect(strFromU8(files['EPUB/book.opf'])).toContain('properties="nav"');

    const document = strFromU8(files['EPUB/screenplay.xhtml']);
    const contents = strFromU8(files['EPUB/nav.xhtml']);
    expect(document).toContain('Written by Alex Rivera');
    expect(document).not.toContain('THE LIGHT &amp; THE SEA');
    expect(document).toContain('<h2 class="scene" id="scene-1">EXT. PIER – DAWN</h2>');
    expect(document).toContain('<p class="action">A sign reads &lt;KEEP OUT&gt;.</p>');
    expect(document).toContain('<p class="character">MARA (V.O.)</p>');
    expect(document).toContain('<p class="parenthetical">(quietly)</p>');
    expect(document).toContain('<p class="dialogue">Don’t move.<br />I’m coming. 🌊</p>');
    expect(document).toContain('<p class="transition">CUT TO:</p>');
    expect(contents).toContain('screenplay.xhtml#scene-1">EXT. PIER – DAWN');
    expect(contents).toContain('screenplay.xhtml#scene-2">INT. BOAT – DAWN');
  });

  it('omits opening credits without removing screenplay text and supports scripts without scene headings', () => {
    const files = unzipSync(createKindleEpub({
      title: screenplay.title,
      author: screenplay.author,
      elements: [screenplay.elements[1], screenplay.elements[3]],
      omitWriterDetails: true
    }));
    const document = strFromU8(files['EPUB/screenplay.xhtml']);
    expect(document).toContain('<h1>The Light &amp; the Sea</h1>');
    expect(document).not.toContain('Alex Rivera');
    expect(strFromU8(files['EPUB/book.opf'])).not.toContain('dc:creator');
    expect(document).toContain('A sign reads');
    expect(strFromU8(files['EPUB/nav.xhtml'])).toContain('screenplay.xhtml#screenplay');
    expect(() => createKindleEpub({ ...screenplay, elements: screenplay.elements.slice(0, 2) }))
      .toThrow('No screenplay content');
  });

  it('leaves unknown authors unnamed in metadata', () => {
    const files = unzipSync(createKindleEpub({ ...screenplay, author: ' ' }));
    expect(strFromU8(files['EPUB/book.opf'])).not.toContain('dc:creator');
  });
});
