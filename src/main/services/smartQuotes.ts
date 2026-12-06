type StraightQuote = '"' | "'";
export type OpenQuotes = Set<StraightQuote>;

const MARKS = {
  '"': ['“', '”'],
  "'": ['‘', '’']
} as const;
const WORD = /[\p{L}\p{N}\p{M}]/u;
const SPACE = /\s/u;
const OPEN_BOUNDARY = /[\p{Ps}\p{Pi}:—–-]/u;
const CLOSE_BOUNDARY = /[\p{Pe}\p{Pf}.,:;!?…—–-]/u;
const LEADING_ELISION = /^(?:\d{2}s?|bout|cause|cept|cos|em|round|til|till|tis|twas|twere)\b/i;
const EMAIL_WITH_APOSTROPHE = /[\w.+-]+(?:'[\w.+-]+)+@[\w-]+(?:\.[\w-]+)+/g;

function canOpen(before: string, after: string): boolean {
  return (!before || SPACE.test(before) || OPEN_BOUNDARY.test(before)) &&
    Boolean(after) && !SPACE.test(after) && !/[\p{Pe}\p{Pf},:;!?]/u.test(after);
}

function canClose(before: string, after: string): boolean {
  return Boolean(before) && !SPACE.test(before) && !/[\p{Ps}\p{Pi}]/u.test(before) &&
    (!after || SPACE.test(after) || CLOSE_BOUNDARY.test(after) || after === '"' || after === "'");
}

function hasSingleQuoteCloser(characters: string[], start: number): boolean {
  for (let i = start + 1; i < characters.length; i++) {
    const mark = characters[i];
    if ((mark === '.' || mark === '?' || mark === '!') && SPACE.test(characters[i + 1] ?? '')) return false;
    if (mark === '‘') return false;
    if (mark !== "'" && mark !== '’') continue;
    const before = characters[i - 1];
    const after = characters[i + 1] ?? '';
    if (WORD.test(before) && WORD.test(after)) continue;
    return canClose(before, after);
  }
  return false;
}

export function smartenQuotes(text: string, openQuotes: OpenQuotes = new Set()): string {
  const characters = Array.from(text);
  const emails = text.matchAll(EMAIL_WITH_APOSTROPHE);
  let email = emails.next().value;
  let offset = 0;
  for (const [index, mark] of characters.entries()) {
    const position = offset;
    offset += mark.length;
    if (email && position >= email.index + email[0].length) email = emails.next().value;

    const kind = mark === '"' || mark === '“' || mark === '”' ? '"'
      : mark === "'" || mark === '‘' || mark === '’' ? "'" : null;
    if (!kind) continue;
    // Keep literal apostrophes in addresses so the address can still be copied and used.
    if (mark === "'" && email && position >= email.index) continue;

    const [opening, closing] = MARKS[kind];
    const before = characters[index - 1] ?? '';
    const after = characters[index + 1] ?? '';
    const startsQuote = canOpen(before, after);
    if (kind === "'" && (
      (WORD.test(before) && WORD.test(after)) ||
      (mark === "'" && startsQuote && LEADING_ELISION.test(characters.slice(index + 1, index + 9).join('')) &&
        !hasSingleQuoteCloser(characters, index))
    )) {
      characters[index] = closing;
      continue;
    }

    const endsQuote = canClose(before, after);
    const isOpening = mark !== kind ? mark === opening
      : startsQuote !== endsQuote ? startsQuote
      : Boolean(after) && !openQuotes.has(kind);
    characters[index] = isOpening ? opening : closing;
    if (isOpening) openQuotes.add(kind);
    else openQuotes.delete(kind);
  }
  return characters.join('');
}
