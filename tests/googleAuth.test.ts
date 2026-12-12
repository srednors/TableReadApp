import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { GoogleAuthService, googleAuthService } from '../src/main/services/googleAuth';
import { googleDocsService } from '../src/main/services/googleDocs';
import { platform } from '../src/tauri/platform';

describe('GoogleAuthService & GoogleDocsService', () => {
  it('uses TableRead credentials without importing another app’s credentials', async () => {
    const testHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tableread-auth-'));
    const home = vi.spyOn(platform, 'homeDir').mockReturnValue(testHome);
    try {
      const legacyDir = path.join(testHome, '.screenplayReader', 'credentials');
      fs.mkdirSync(legacyDir, { recursive: true });
      fs.writeFileSync(path.join(legacyDir, 'credentials.json'), '{}');

      const auth = new GoogleAuthService();
      const localDir = path.join(testHome, '.tableread', 'credentials');
      const localCreds = path.join(localDir, 'credentials.json');
      expect(await auth.getStatus()).toMatchObject({ hasCredentialsConfig: false, credsPath: null });
      expect(fs.existsSync(localCreds)).toBe(false);

      fs.writeFileSync(localCreds, '{}');
      fs.writeFileSync(path.join(localDir, 'token.json'), '{}');
      expect(await auth.getStatus()).toMatchObject({
        hasCredentialsConfig: true,
        isAuthenticated: true,
        credsPath: localCreds
      });
    } finally {
      home.mockRestore();
      fs.rmSync(testHome, { recursive: true, force: true });
    }
  });

  it('identifies OAuth invalid_grant errors accurately', () => {
    expect(googleAuthService.isAuthError(new Error('invalid_grant'))).toBe(true);
    expect(googleAuthService.isAuthError(new Error('Error: invalid_grant: Bad Request'))).toBe(true);
    expect(
      googleAuthService.isAuthError({
        response: { data: { error: 'invalid_grant', error_description: 'Token expired' } }
      })
    ).toBe(true);
    expect(googleAuthService.isAuthError({ code: 401 })).toBe(true);
    expect(googleAuthService.isAuthError(new Error('Network timeout'))).toBe(false);
    expect(
      googleAuthService.isAuthError({
        response: {
          data: {
            error: {
              code: 401,
              message: 'Request had invalid authentication credentials.',
              status: 'UNAUTHENTICATED'
            }
          }
        }
      })
    ).toBe(true);
    expect(
      googleAuthService.isAuthError({
        response: {
          data: {
            error: {
              code: 400,
              message: 'Invalid Value',
              status: 'INVALID_ARGUMENT'
            }
          }
        }
      })
    ).toBe(false);
    expect(googleAuthService.isAuthError(null)).toBe(false);
    expect(googleAuthService.isAuthError(undefined)).toBe(false);
  });

  it('extracts Google Doc IDs from plain IDs and URLs', () => {
    expect(googleDocsService.extractDocId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms')).toBe(
      '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
    );
    expect(
      googleDocsService.extractDocId(
        'https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit?usp=sharing'
      )
    ).toBe('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms');
  });

  it('handles resetAuth cleanly without throwing', async () => {
    const res = await googleAuthService.resetAuth();
    expect(res.success).toBe(true);
  });

  it('reports auth status structure correctly', async () => {
    const status = await googleAuthService.getStatus();
    expect(typeof status.hasCredentialsConfig).toBe('boolean');
    expect(typeof status.isAuthenticated).toBe('boolean');
    expect(typeof status.source).toBe('string');
  });
});
