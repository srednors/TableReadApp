import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { googleAuthService } from '../src/main/services/googleAuth';
import { googleDocsService } from '../src/main/services/googleDocs';

describe('GoogleAuthService & GoogleDocsService', () => {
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
