import { docs as createDocsClient, type docs_v1 } from '@googleapis/docs';
import { drive as createDriveClient } from '@googleapis/drive';
import { googleAuthService } from './googleAuth';
import { DriveFileItem } from '../../renderer/types/screenplay';
import { normalizeOutlineLabel, type OutlineSource } from './outlineHeadings';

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

function paragraphText(paragraph: docs_v1.Schema$Paragraph): string {
  return (paragraph.elements || []).map(element => element.textRun?.content || '').join('').trim();
}

export class GoogleDocsService {
  public async getOutlineSource(docId: string, signal: AbortSignal): Promise<OutlineSource> {
    const auth = await googleAuthService.getClient();
    const docs = createDocsClient({ version: 'v1', auth });
    const paragraphFields = 'paragraphStyle(headingId,namedStyleType),elements(textRun(content))';
    const res = await docs.documents.get(
      {
        documentId: docId,
        includeTabsContent: true,
        fields: `tabs(tabProperties(tabId),documentTab(body(content(paragraph(${paragraphFields})))))`
      },
      { timeout: 10_000, retry: false, signal }
    );
    const tab = res.data.tabs?.[0];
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

  public async getRawDoc(documentId: string): Promise<docs_v1.Schema$Document> {
    try {
      const auth = await googleAuthService.getClient();
      const docs = createDocsClient({ version: 'v1', auth });
      const cleanId = this.extractDocId(documentId);
      const res = await docs.documents.get({ documentId: cleanId });
      return res.data;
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
      const auth = await googleAuthService.getClient();
      const docs = createDocsClient({ version: 'v1', auth });

      // Clean docId if passed as full URL
      const cleanId = this.extractDocId(documentId);

      const res = await docs.documents.get({ documentId: cleanId });
      const doc = res.data;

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
      const auth = await googleAuthService.getClient();
      const drive = createDriveClient({ version: 'v3', auth });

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

      const res = await drive.files.list({
        q,
        pageSize: 25,
        fields: 'files(id, name, modifiedTime, mimeType, iconLink)',
        orderBy: 'modifiedTime desc'
      });

      const files = res.data.files || [];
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
