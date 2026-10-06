import { google } from 'googleapis';
import { googleAuthService } from './googleAuth';
import { DriveFileItem } from '../../renderer/types/screenplay';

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

export class GoogleDocsService {
  public async getDoc(documentId: string): Promise<GoogleDocResult> {
    const auth = await googleAuthService.getClient();
    const docs = google.docs({ version: 'v1', auth });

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
        let text = '';
        if (item.paragraph.elements) {
          for (const el of item.paragraph.elements) {
            if (el.textRun?.content) {
              text += el.textRun.content;
            }
          }
        }
        const cleanText = text.replace(/[\r\n]+$/, '').trim();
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
  }

  public async listDriveDocs(query?: string): Promise<DriveFileItem[]> {
    const auth = await googleAuthService.getClient();
    const drive = google.drive({ version: 'v3', auth });

    let q = "mimeType = 'application/vnd.google-apps.document' and trashed = false";
    if (query && query.trim()) {
      const sanitized = query.replace(/['\\]/g, '');
      q += ` and name contains '${sanitized}'`;
    }

    const res = await drive.files.list({
      q,
      pageSize: 25,
      fields: 'files(id, name, modifiedTime, mimeType, iconLink)',
      orderBy: query ? 'relevance desc' : 'viewedByMeTime desc, modifiedTime desc'
    });

    const files = res.data.files || [];
    return files.map((f) => ({
      id: f.id || '',
      name: f.name || 'Untitled Document',
      modifiedTime: f.modifiedTime || undefined,
      mimeType: f.mimeType || 'application/vnd.google-apps.document',
      iconUrl: f.iconLink || undefined
    }));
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
