import { platform } from '../../tauri/platform';
import { googleAuthService } from './googleAuth';
import { DriveFileItem } from '../../renderer/types/screenplay';
import { normalizeOutlineLabel, type OutlineSource } from './outlineHeadings';

export interface GoogleDocsRgbColor {
  red?: number;
  green?: number;
  blue?: number;
}

export interface GoogleDocsTextStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  foregroundColor?: {
    color?: {
      rgbColor?: GoogleDocsRgbColor;
    };
  };
}

export interface GoogleDocsTextRun {
  content?: string;
  textStyle?: GoogleDocsTextStyle;
}

export interface GoogleDocsParagraphElement {
  textRun?: GoogleDocsTextRun;
  pageBreak?: Record<string, unknown>;
}

export interface GoogleDocsParagraphStyle {
  namedStyleType?: string;
  headingId?: string;
  alignment?: string;
}

export interface GoogleDocsParagraph {
  paragraphStyle?: GoogleDocsParagraphStyle;
  bullet?: {
    listId?: string;
    nestingLevel?: number;
  };
  elements?: GoogleDocsParagraphElement[];
}

export interface GoogleDocsNestingLevel {
  glyphType?: string;
  glyphFormat?: string;
  glyphSymbol?: string;
}

export interface GoogleDocsListProperties {
  nestingLevels?: GoogleDocsNestingLevel[];
}

export interface GoogleDocsStructuralElement {
  paragraph?: GoogleDocsParagraph;
}

export interface GoogleDocsBody {
  content?: GoogleDocsStructuralElement[];
}

export interface GoogleDocsDocument {
  documentId?: string;
  title?: string;
  revisionId?: string;
  lists?: Record<string, { listProperties?: GoogleDocsListProperties }>;
  body?: GoogleDocsBody;
  tabs?: Array<{
    tabProperties?: { tabId?: string };
    documentTab?: { body?: GoogleDocsBody };
  }>;
}

interface DriveFilesResponse {
  files?: Array<{
    id?: string;
    name?: string;
    modifiedTime?: string;
    mimeType?: string;
    iconLink?: string;
  }>;
}

export interface RawScriptElement {
  type: string;
  text: string;
}

export interface GoogleDocResult {
  id: string;
  title: string;
  revisionId?: string;
  elements: RawScriptElement[];
}

function paragraphText(paragraph: GoogleDocsParagraph): string {
  return (paragraph.elements || []).map(element => element.textRun?.content || '').join('').trim();
}

async function googleApiGet<T>(
  url: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
  const sendWithToken = async (token: string) => {
    const res = await platform.httpFetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: options.timeoutMs ?? 20_000,
      signal: options.signal
    });
    return res;
  };

  let token = await googleAuthService.getAccessToken(false);
  let res = await sendWithToken(token);

  if (res.status === 401) {
    token = await googleAuthService.getAccessToken(true);
    res = await sendWithToken(token);
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    let parsed: any = {};
    try {
      parsed = bodyText ? JSON.parse(bodyText) : {};
    } catch {
      parsed = {};
    }
    const errMsg = parsed?.error?.message || `Google API request failed (HTTP ${res.status})`;
    const err: any = new Error(errMsg);
    err.status = res.status;
    err.response = { status: res.status, data: parsed };
    throw err;
  }

  return res.json() as Promise<T>;
}

export class GoogleDocsService {
  public async getOutlineSource(docId: string, signal: AbortSignal): Promise<OutlineSource> {
    const paragraphFields = 'paragraphStyle(headingId,namedStyleType),elements(textRun(content))';
    const fields = `tabs(tabProperties(tabId),documentTab(body(content(paragraph(${paragraphFields})))))`;
    const url = new URL(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}`);
    url.searchParams.set('includeTabsContent', 'true');
    url.searchParams.set('fields', fields);

    const doc = await googleApiGet<GoogleDocsDocument>(url.toString(), {
      timeoutMs: 10_000,
      signal
    });
    const tab = doc.tabs?.[0];
    const tabId = tab?.tabProperties?.tabId;
    const content = tab?.documentTab?.body?.content;
    if (!tabId || !content) throw new Error('Google Docs did not identify the screenplay tab.');

    const paragraphs = content.flatMap(item => item.paragraph ? [item.paragraph] : []);
    const otherLabels = new Set(
      paragraphs.filter(paragraph => paragraph.paragraphStyle?.namedStyleType !== 'HEADING_1')
        .map(paragraph => normalizeOutlineLabel(paragraphText(paragraph)))
    );
    const sceneHeadings = paragraphs
      .filter(paragraph => paragraph.paragraphStyle?.namedStyleType === 'HEADING_1')
      .map(paragraph => {
        const label = normalizeOutlineLabel(paragraphText(paragraph));
        return {
          label,
          headingId: paragraph.paragraphStyle?.headingId || undefined,
          sharedLabel: otherLabels.has(label)
        };
      })
      .filter(heading => heading.label);
    return { tabId, sceneHeadings };
  }

  public async getRawDoc(documentId: string): Promise<GoogleDocsDocument> {
    try {
      const cleanId = this.extractDocId(documentId);
      const url = `https://docs.googleapis.com/v1/documents/${encodeURIComponent(cleanId)}`;
      return await googleApiGet<GoogleDocsDocument>(url);
    } catch (err: any) {
      if (googleAuthService.isAuthError(err)) {
        await googleAuthService.resetAuth();
        throw new Error('AUTH_EXPIRED: Google session expired or invalid (invalid_grant). Please sign in again.');
      }
      throw err;
    }
  }

  public async getDoc(documentId: string): Promise<GoogleDocResult> {
    try {
      const cleanId = this.extractDocId(documentId);
      const doc = await this.getRawDoc(cleanId);

      const title = doc.title || 'Untitled Screenplay';
      const revisionId = doc.revisionId || undefined;
      const elements: RawScriptElement[] = [];

      const content = doc.body?.content || [];
      for (const item of content) {
        if (item.paragraph) {
          const style = item.paragraph.paragraphStyle?.namedStyleType || 'NORMAL_TEXT';
          const cleanText = paragraphText(item.paragraph);
          if (cleanText) {
            elements.push({
              type: style,
              text: cleanText
            });
          }
        }
      }

      return {
        id: cleanId,
        title,
        revisionId,
        elements
      };
    } catch (err: any) {
      if (googleAuthService.isAuthError(err)) {
        await googleAuthService.resetAuth();
        throw new Error('AUTH_EXPIRED: Google session expired or invalid (invalid_grant). Please sign in again.');
      }
      throw err;
    }
  }

  public async listDriveDocs(query?: string): Promise<DriveFileItem[]> {
    try {
      let q = "mimeType = 'application/vnd.google-apps.document' and trashed = false";
      if (query && query.trim()) {
        const words = query
          .trim()
          .split(/\s+/)
          .map((w) => w.replace(/['\\]/g, ''))
          .filter(Boolean);
        if (words.length > 0) {
          const nameQueries = words.map((w) => `name contains '${w}'`).join(' and ');
          q += ` and (${nameQueries})`;
        }
      }

      const url = new URL('https://www.googleapis.com/drive/v3/files');
      url.searchParams.set('q', q);
      url.searchParams.set('pageSize', '25');
      url.searchParams.set('fields', 'files(id, name, modifiedTime, mimeType, iconLink)');
      url.searchParams.set('orderBy', 'modifiedTime desc');

      const data = await googleApiGet<DriveFilesResponse>(url.toString());
      const files = data.files || [];
      return files.map((f) => ({
        id: f.id || '',
        name: f.name || 'Untitled Document',
        modifiedTime: f.modifiedTime || undefined,
        mimeType: f.mimeType || 'application/vnd.google-apps.document',
        iconUrl: f.iconLink || undefined
      }));
    } catch (err: any) {
      if (googleAuthService.isAuthError(err)) {
        await googleAuthService.resetAuth();
        throw new Error('AUTH_EXPIRED: Google session expired or invalid (invalid_grant). Please sign in again.');
      }
      throw err;
    }
  }

  public extractDocId(input: string): string {
    const trimmed = input.trim();
    // Matches https://docs.google.com/document/d/<ID>/edit...
    const urlMatch = trimmed.match(/\/document\/d\/([a-zA-Z0-9-_]+)/);
    if (urlMatch && urlMatch[1]) {
      return urlMatch[1];
    }
    return trimmed;
  }
}

export const googleDocsService = new GoogleDocsService();
