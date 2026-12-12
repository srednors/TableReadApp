import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GoogleDocsDocument } from '../src/main/services/googleDocs';
import {
  googleDocToFountain,
  elementsToFountain,
  renderFountainToPdf,
  sanitizePdfFilename
} from '../src/main/services/fountainExport';
import { SAMPLE_SCREENPLAY_ELEMENTS, SAMPLE_SCREENPLAY_TITLE } from '../src/renderer/services/sampleScript';

describe('fountainExport', () => {
  it('converts a structured Google Doc to Fountain markup with title page, formatting, lists, and scenes', () => {
    const sampleDoc: GoogleDocsDocument = {
      title: 'Test Script',
      lists: {
        'list-1': {
          listProperties: {
            nestingLevels: [
              { glyphType: 'DECIMAL', glyphFormat: '%0.' }
            ]
          }
        }
      },
      body: {
        content: [
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: 'Title: THE CLOISTER TRIAL\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
              elements: [{ textRun: { content: 'Author: Alex\n' } }, { pageBreak: {} }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_1' },
              elements: [{ textRun: { content: 'int. cloisters - night\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_2' },
              elements: [
                { textRun: { content: 'Water drips… ' } },
                {
                  textRun: {
                    content: 'loudly',
                    textStyle: {
                      bold: true,
                      italic: true,
                      foregroundColor: { color: { rgbColor: { red: 1, green: 0, blue: 0 } } }
                    }
                  }
                },
                { textRun: { content: '.\n' } }
              ]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_3' },
              elements: [{ textRun: { content: 'JOSHUA\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_4' },
              elements: [{ textRun: { content: 'whispering\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_5' },
              elements: [{ textRun: { content: 'Did you hear that?\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_2', alignment: 'CENTER' },
              elements: [{ textRun: { content: 'THE END\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_6' },
              elements: [{ textRun: { content: 'CUT TO:\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
              bullet: { listId: 'list-1', nestingLevel: 0 },
              elements: [{ textRun: { content: 'First item\n' } }]
            }
          }
        ]
      }
    };

    const fountain = googleDocToFountain(sampleDoc);

    expect(fountain).toContain('Title: THE CLOISTER TRIAL\n');
    expect(fountain).toContain('Author: Alex\n');
    expect(fountain).toContain('\n.INT. CLOISTERS - NIGHT #1#\n');
    expect(fountain).toContain('Water drips... |col #ff0000|***loudly***|/col|.');
    expect(fountain).toContain('\n@JOSHUA\n');
    expect(fountain).toContain('(whispering)\n');
    expect(fountain).toContain('Did you hear that?\n');
    expect(fountain).toContain('> THE END <');
    expect(fountain).toContain('\n\n>CUT TO:\n');
    expect(fountain).toContain('1. First item');
  });

  it('preserves plain Fountain title page syntax when TITLE runs are underlined or colored hyperlinks and never centers HEADING_3 character names', () => {
    const underlined = { underline: true };
    const mailtoStyle = {
      underline: true,
      foregroundColor: { color: { rgbColor: { red: 0.067, green: 0.333, blue: 0.8 } } }
    };

    const doc: docs_v1.Schema$Document = {
      title: 'Master - Episode 1',
      body: {
        content: [
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: 'Title: \n', textStyle: underlined } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: '_MASTER_\n', textStyle: underlined } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: '\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [
                { textRun: { content: '    Pilot Episode: ', textStyle: underlined } },
                { textRun: { content: '"' } },
                { textRun: { content: 'Who Made Thee?', textStyle: underlined } },
                { textRun: { content: '"\n' } }
              ]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: 'Credit: Written by\n', textStyle: underlined } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: 'Author: Sam Rivera \n', textStyle: underlined } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: '& Alex Rivera \n', textStyle: underlined } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [
                { textRun: { content: 'Contact: ', textStyle: underlined } },
                { textRun: { content: 'sam.rivera@example.com\n', textStyle: mailtoStyle } }
              ]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: 'Draft date:\n', textStyle: underlined } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_1' },
              elements: [{ pageBreak: {} }, { textRun: { content: '\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_1' },
              elements: [{ textRun: { content: 'EXT. RADCLIFFE SCHOOL — NIGHT\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_2', alignment: 'CENTER' },
              elements: [{ textRun: { content: 'SUPER: SIX MONTHS EARLIER\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_3', alignment: 'CENTER' },
              elements: [{ textRun: { content: 'BOY #1\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_5' },
              elements: [{ textRun: { content: 'Oh my god.\n' } }]
            }
          }
        ]
      }
    };

    const fountain = googleDocToFountain(doc);

    // Title page keys must not be wrapped in _..._ or |col ...|, and interior blank lines stay inside title page via "  \n"
    expect(fountain).toContain('Title: \n_MASTER_\n  \n Pilot Episode: “Who Made Thee?”\n');
    expect(fountain).toContain('Credit: Written by\n');
    expect(fountain).toContain('Author: Sam Rivera \n& Alex Rivera \n');
    expect(fountain).toContain('Contact: sam.rivera@example.com\n');
    expect(fountain).not.toContain('_Title:');
    expect(fountain).not.toContain('|col');

    // Centered HEADING_2 (action/super) stays centered, centered HEADING_3 (character) must NOT be bookended with > <
    expect(fountain).toContain('> SUPER: SIX MONTHS EARLIER <');
    expect(fountain).toContain('\n@BOY #1\n');
    expect(fountain).not.toContain('@> BOY #1 <');
  });

  it('converts sample elements fallback to Fountain and sanitizes filenames', () => {
    const fountain = elementsToFountain(SAMPLE_SCREENPLAY_TITLE, SAMPLE_SCREENPLAY_ELEMENTS);
    expect(fountain).toContain('Title: Sample Screenplay');
    expect(fountain).toContain('.INT. SCENE HEADING - DAY #1#');
    expect(fountain).toContain('.EXT. ANOTHER SCENE HEADING - NIGHT #2#');
    expect(fountain).toContain('@CHARACTER');
    expect(fountain).toContain('(parenthetical)');
    expect(fountain).toContain('>CUT TO:');

    expect(sanitizePdfFilename('My / Script: Draft*1')).toBe('My - Script- Draft-1');
  });

  it('preserves breaks and spaces without adding emphasis for whitespace-only Google Docs runs', () => {
    const doc: docs_v1.Schema$Document = {
      body: {
        content: [
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_1' },
              elements: [{ textRun: { content: 'INT. STUDY - DAY\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_3' },
              elements: [
                { textRun: { content: 'MISS THORNE' } },
                { textRun: { content: '\n', textStyle: { italic: true } } }
              ]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_5' },
              elements: [
                { textRun: { content: 'Other things I can’t talk about.' } },
                { textRun: { content: ' ', textStyle: { bold: true, underline: true } } },
                { textRun: { content: 'Really.', textStyle: { italic: true } } },
                { textRun: { content: '\n', textStyle: { bold: true } } }
              ]
            }
          }
        ]
      }
    };

    const fountain = googleDocToFountain(doc);
    expect(fountain).toContain('@MISS THORNE\nOther things I can’t talk about. *Really.*\n');
  });

  it('normalizes screenplay punctuation and cues before adding Fountain formatting', () => {
    const doc: docs_v1.Schema$Document = {
      body: {
        content: [
          ['HEADING_1', 'INT. HOUSE — NIGHT'],
          ['HEADING_2', 'Later.  “JANE DOE’s coat  …” She  waits .. here . Now ? Go !'],
          ['HEADING_2', 'We hear her later. LATER , she leaves. Keep ... and ....'],
          ['HEADING_3', 'JANE (O.C.) (cont’d)'],
          ['HEADING_3', 'JOHN (CONTD)'],
          ['HEADING_5', '‘Hello’ – and that’s it.'],
          ['HEADING_6', 'CUT TO BLACK'],
          ['HEADING_6', 'CUT TO BLACK.']
        ].map(([namedStyleType, text]) => ({
          paragraph: { paragraphStyle: { namedStyleType }, elements: [{ textRun: { content: `${text}\n` } }] }
        }))
      }
    };
    const original = JSON.stringify(doc);
    const fountain = googleDocToFountain(doc);

    expect(fountain).toContain('.INT. HOUSE - NIGHT #1#');
    expect(fountain).toContain('LATER: “JANE DOE’S coat...” She waits... here. Now? Go!');
    expect(fountain).toContain('We hear her later. LATER: she leaves. Keep... and....');
    expect(fountain).toContain('@JANE (O.S.) (CONT’D)');
    expect(fountain).toContain('@JOHN (CONT’D)');
    expect(fountain).toContain('‘Hello’ - and that’s it.');
    expect(fountain.match(/>CUT TO BLACK\./g)).toHaveLength(2);
    expect(fountain).not.toContain('CUT TO BLACK..');
    expect(JSON.stringify(doc)).toBe(original);
  });

  it('normalizes punctuation split across Google Docs runs and preserves formatting on the text', () => {
    const doc: docs_v1.Schema$Document = {
      body: {
        content: [{
          paragraph: {
            paragraphStyle: { namedStyleType: 'HEADING_2' },
            elements: [
              { textRun: { content: 'She  ' } },
              { textRun: { content: 'waits', textStyle: { bold: true } } },
              { textRun: { content: ' .' } },
              { textRun: { content: '. Then   …\n' } }
            ]
          }
        }]
      }
    };

    expect(googleDocToFountain(doc, true)).toContain('She **waits**... Then...');
  });

  it('orients nested quotes around styled words and uses apostrophes inside words', () => {
    const doc: docs_v1.Schema$Document = {
      body: { content: [{
        paragraph: {
          paragraphStyle: { namedStyleType: 'HEADING_2' },
          elements: [
            { textRun: { content: `She said, "'` } },
            { textRun: { content: 'Wait', textStyle: { bold: true } } },
            { textRun: { content: `,' and don't touch JANE DOE's coat."\n` } }
          ]
        }
      }] }
    };
    expect(googleDocToFountain(doc)).toContain('She said, “‘**Wait**,’ and don’t touch JANE DOE’S coat.”');
  });

  it('distinguishes quoted words and numbers from shortened words, years and possessives', () => {
    const fountain = elementsToFountain('The Show', [
      { type: 'ACTION', text: `'Twas the '90s. The kids' coats were gone. Tell 'em that.` },
      { type: 'ACTION', text: `She says: "Type '24 hours' or 'em'." He answers: '"Done."'` },
      { type: 'ACTION', text: `"The story starts here…` },
      { type: 'ACTION', text: `"…and ends here." “These already work,” she says.` },
      { type: 'ACTION', text: `L'école was across from O'Neil's office. JANE‘s gone. Email o'neil@example.com.` }
    ]);
    expect(fountain).toContain('’Twas the ’90s. The kids’ coats were gone. Tell ’em that.');
    expect(fountain).toContain('She says: “Type ‘24 hours’ or ‘em’.” He answers: ‘“Done.”’');
    expect(fountain).toContain('“The story starts here...\n\n“...and ends here.” “These already work,” she says.');
    expect(fountain).toContain("L’école was across from O’Neil’s office. JANE’S gone. Email o'neil@example.com.");
  });

  it('applies the same fixes to the sample or local screenplay export path', () => {
    const fountain = elementsToFountain('“A Test”', [
      { type: 'CHARACTER', text: 'JANE (Cont\'d)' },
      { type: 'DIALOGUE', text: 'Later.  It ends – here ..' },
      { type: 'TRANSITION', text: 'CUT TO BLACK :' }
    ]);

    expect(fountain).toContain('Title: “A Test”');
    expect(fountain).toContain('@JANE (CONT’D)\nLATER: It ends - here...');
    expect(fountain).toContain('>CUT TO BLACK.\n');
  });

  it('renders Fountain text into a valid PDF file using afterwriting', async () => {
    const fountain = elementsToFountain(SAMPLE_SCREENPLAY_TITLE, SAMPLE_SCREENPLAY_ELEMENTS);
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tableread-pdf-test-'));
    const outPdf = path.join(outDir, 'test-screenplay.pdf');

    try {
      const result = await renderFountainToPdf(fountain, outPdf);
      expect(result.pdfPath).toBe(outPdf);
      expect(fs.existsSync(outPdf)).toBe(true);

      const bytes = fs.readFileSync(outPdf);
      expect(bytes.length).toBeGreaterThan(1000);
      expect(bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

      // Verify PDF PageLabels start decimal numbering at 1 on the first script page (index 1)
      const latin1 = bytes.toString('latin1');
      expect(latin1).toContain('/PageLabels << /Nums [ 0 << /P (Title) >> 1 << /S /D /St 1 >> ] >>');
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }, 15000);

  it('keeps the cover, body and page labels while removing writer credits and contacts from the PDF', async () => {
    const doc: docs_v1.Schema$Document = {
      title: 'Draft for Private Writer Fixture',
      body: {
        content: [
          ['TITLE', 'Title: THE LIGHTHOUSE'],
          ['SUBTITLE', 'Credit: Written by'],
          ['NORMAL_TEXT', 'Authors: Private Writer Fixture'],
          ['NORMAL_TEXT', 'Another Writer Fixture'],
          ['NORMAL_TEXT', 'Contact: writer-fixture@example.com'],
          ['NORMAL_TEXT', 'longer_writer_contact@example.net'],
          ['NORMAL_TEXT', 'Phone: +44 7700 900000'],
          ['NORMAL_TEXT', 'Copyright: Glass Harbour Studio'],
          ['NORMAL_TEXT', 'Draft date: 30 November 2026'],
          ['NORMAL_TEXT', 'Notes: Submission draft'],
          ['HEADING_1', 'EXT. LIGHTHOUSE - DAY'],
          ['HEADING_2', 'The tide reaches the steps.'],
          ['HEADING_2', 'Contact: The radio falls silent.']
        ].map(([namedStyleType, text]) => ({
          paragraph: { paragraphStyle: { namedStyleType }, elements: [{ textRun: { content: `${text}\n` } }] }
        }))
      }
    };

    const standard = googleDocToFountain(doc);
    const anonymous = googleDocToFountain(doc, true);
    expect(standard).toContain('Contact: writer-fixture@example.com');
    expect(anonymous).toContain('Title: THE LIGHTHOUSE');
    expect(anonymous).toContain('Copyright: Glass Harbour Studio');
    expect(anonymous).toContain('Draft date: 30 November 2026');
    expect(anonymous).toContain('Notes: Submission draft');
    expect(anonymous).toContain('The tide reaches the steps.\n\nContact: The radio falls silent.');
    for (const detail of ['Written by', 'Writer Fixture', 'writer-fixture@example.com',
      'longer_writer_contact@example.net', '+44 7700 900000']) {
      expect(anonymous).not.toContain(detail);
    }

    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tableread-private-pdf-test-'));
    try {
      const standardPath = path.join(outDir, 'standard.pdf');
      const anonymousPath = path.join(outDir, 'anonymous.pdf');
      const [standardResult] = await Promise.all([
        renderFountainToPdf(standard, standardPath),
        renderFountainToPdf(anonymous, anonymousPath)
      ]);

      const standardPdf = fs.readFileSync(standardPath, 'latin1');
      const anonymousPdf = fs.readFileSync(anonymousPath, 'latin1');
      expect(standardResult.stdout).toContain('TableRead aligned contacts');
      expect(standardPdf).toContain('Private Writer Fixture');
      expect(standardPdf).toContain('/PageLabels');
      expect(anonymousPdf).toContain('(THE LIGHTHOUSE)');
      expect(anonymousPdf).not.toContain('Private Writer Fixture');
      expect(anonymousPdf).not.toContain('writer-fixture@example.com');
      expect(anonymousPdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
      expect(anonymousPdf).toContain('/PageLabels');
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }, 15000);

  it('preserves the opening paragraph after a title page break in a doc without screenplay headings', () => {
    const doc: docs_v1.Schema$Document = {
      body: {
        content: [
          { paragraph: { paragraphStyle: { namedStyleType: 'TITLE' }, elements: [{ textRun: { content: 'The Long Wait\n' } }] } },
          { paragraph: { elements: [{ textRun: { content: 'Written by Writer Fixture\n' } }] } },
          { paragraph: { elements: [{ textRun: { content: 'Writer Fixture Studio\n' } }] } },
          { paragraph: { elements: [{ pageBreak: {} }, { textRun: { content: 'An opening paragraph.\n' } }] } }
        ]
      }
    };

    const anonymous = googleDocToFountain(doc, true);
    expect(anonymous).toContain('Title: The Long Wait');
    expect(anonymous).toContain('An opening paragraph.');
    expect(anonymous).not.toContain('Writer Fixture');
    expect(anonymous).not.toContain('===');
  });

  it('retains the fallback screenplay title and its non-writer cover details', () => {
    const anonymous = elementsToFountain('Fallback filename', [
      { type: 'TITLE', text: 'The Ferry\nCredit: A radio play' },
      { type: 'TITLE', text: 'Written by Private Writer\nEmail: private@example.com\nSource: An old legend' },
      { type: 'SCENE_HEADING', text: 'EXT. FERRY - NIGHT' },
      { type: 'ACTION', text: 'The ferry slows.' }
    ], true);

    expect(anonymous).toContain('Title: The Ferry\nCredit: A radio play\nSource: An old legend');
    expect(anonymous).toContain('.EXT. FERRY - NIGHT #1#');
    expect(anonymous).not.toContain('Private Writer');
    expect(anonymous).not.toContain('private@example.com');
  });

  it('does not insert an extra blank page break when the first HEADING_1 carries a leading page break', () => {
    const doc: docs_v1.Schema$Document = {
      title: 'Leading Break Test',
      body: {
        content: [
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'TITLE' },
              elements: [{ textRun: { content: 'Title: LEADING BREAK\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_1' },
              elements: [{ pageBreak: {} }, { textRun: { content: 'INT. STUDY - NIGHT\n' } }]
            }
          },
          {
            paragraph: {
              paragraphStyle: { namedStyleType: 'HEADING_2' },
              elements: [{ textRun: { content: 'Rain hits the glass.\n' } }]
            }
          }
        ]
      }
    };

    const fountain = googleDocToFountain(doc);
    expect(fountain).toContain('Title: LEADING BREAK\n\n\n');
    expect(fountain).not.toContain('===');
    expect(fountain).toContain('.INT. STUDY - NIGHT #1#');
  });
});
