import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { OAuth2Client } from 'google-auth-library';

interface DesktopOAuthClient {
  client_id: string;
  client_secret: string;
  redirect_uris?: string[];
}

declare const __TABLEREAD_DESKTOP_OAUTH__: DesktopOAuthClient | null;
const bundledClient = typeof __TABLEREAD_DESKTOP_OAUTH__ === 'undefined' ? null : __TABLEREAD_DESKTOP_OAUTH__;

const SCOPES = [
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/drive.readonly'
];

// Locations to check for credentials
const SCREENPLAY_READER_CREDS = path.join(os.homedir(), '.screenplayReader', 'credentials');
const TABLE_READ_CREDS = path.join(os.homedir(), '.tableread', 'credentials');

export class GoogleAuthService {
  private oauth2Client: OAuth2Client | null = null;
  private authServer: http.Server | null = null;

  constructor() {
    this.ensureDirs();
  }

  private ensureDirs() {
    if (!fs.existsSync(TABLE_READ_CREDS)) {
      fs.mkdirSync(TABLE_READ_CREDS, { recursive: true });
    }

    // Auto-migrate credentials.json from ScreenplayReader if TableRead doesn't have one yet
    const localCreds = path.join(TABLE_READ_CREDS, 'credentials.json');
    const sprCreds = path.join(SCREENPLAY_READER_CREDS, 'credentials.json');
    if (!fs.existsSync(localCreds) && fs.existsSync(sprCreds)) {
      try {
        fs.copyFileSync(sprCreds, localCreds);
      } catch (err) {
        console.warn('Could not auto-import credentials.json from ScreenplayReader:', err);
      }
    }
  }

  private findCredentialsPath(): { credsPath: string | null; tokenPath: string | null } {
    // 1. Check TableRead local credentials
    const localCreds = path.join(TABLE_READ_CREDS, 'credentials.json');
    const localToken = path.join(TABLE_READ_CREDS, 'token.json');

    let credsPath: string | null = null;
    if (fs.existsSync(localCreds)) {
      credsPath = localCreds;
    } else {
      const sprCreds = path.join(SCREENPLAY_READER_CREDS, 'credentials.json');
      if (fs.existsSync(sprCreds)) {
        credsPath = sprCreds;
      }
    }

    // TableRead strictly uses its own token.json to avoid stale cross-app Python token collisions
    const tokenPath = fs.existsSync(localToken) ? localToken : null;

    return { credsPath, tokenPath };
  }

  private readOAuthClient(credsPath: string | null): DesktopOAuthClient | null {
    if (!credsPath) return bundledClient;
    const credentials = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
    return credentials.installed || credentials.web || null;
  }

  public getStatus(): {
    isAuthenticated: boolean;
    hasCredentialsConfig: boolean;
    source: string;
    credsPath: string | null;
  } {
    const { credsPath, tokenPath } = this.findCredentialsPath();
    const hasCredentialsConfig = Boolean(credsPath || bundledClient);
    const isAuthenticated = hasCredentialsConfig && !!tokenPath;
    const source = credsPath
      ? credsPath.includes('.tableread')
        ? 'TableRead App credentials (~/.tableread/credentials/credentials.json)'
        : 'Imported from ScreenplayReader (~/.screenplayReader/credentials/credentials.json)'
      : bundledClient ? 'TableRead Google sign-in' : 'No Google sign-in configuration found';

    return { isAuthenticated, hasCredentialsConfig, source, credsPath };
  }

  public async resetAuth(): Promise<{ success: boolean }> {
    const localToken = path.join(TABLE_READ_CREDS, 'token.json');
    if (fs.existsSync(localToken)) {
      try {
        fs.unlinkSync(localToken);
      } catch (err) {
        console.warn('Could not remove stale token.json:', err);
      }
    }

    this.oauth2Client = null;

    if (this.authServer) {
      try {
        this.authServer.close();
      } catch {}
      this.authServer = null;
    }

    return { success: true };
  }

  public isAuthError(err: any): boolean {
    if (!err) return false;

    const status = err.status || err.code || err.response?.status || err.response?.data?.error?.code;
    if (status === 401) return true;

    const msg = typeof err.message === 'string' ? err.message.toLowerCase() : '';

    let dataErr = '';
    const rawError = err?.response?.data?.error;
    if (typeof rawError === 'string') {
      dataErr = rawError.toLowerCase();
    } else if (rawError && typeof rawError === 'object') {
      const parts = [
        typeof rawError.message === 'string' ? rawError.message : '',
        typeof rawError.status === 'string' ? rawError.status : ''
      ];
      dataErr = parts.join(' ').toLowerCase();
    }

    let dataDesc = '';
    const rawDesc = err?.response?.data?.error_description || err?.response?.data?.message;
    if (typeof rawDesc === 'string') {
      dataDesc = rawDesc.toLowerCase();
    }

    const combined = `${msg} ${dataErr} ${dataDesc}`;

    return (
      combined.includes('invalid_grant') ||
      combined.includes('unauthenticated') ||
      combined.includes('no access, refresh token') ||
      combined.includes('invalid credentials') ||
      combined.includes('token expired') ||
      combined.includes('login required') ||
      status === 401
    );
  }

  public async getClient(): Promise<OAuth2Client> {
    if (this.oauth2Client) {
      return this.oauth2Client;
    }

    const { credsPath, tokenPath } = this.findCredentialsPath();
    if (!credsPath && !bundledClient) {
      throw new Error(
        'Google OAuth credentials.json not found. Please place credentials.json in ~/.tableread/credentials/ or configure it in Settings.'
      );
    }

    if (!tokenPath) {
      throw new Error(
        'NOT_AUTHENTICATED: Google account is not connected. Please sign in with Google to browse and open screenplays.'
      );
    }

    const installed = this.readOAuthClient(credsPath);
    if (!installed) {
      throw new Error('Invalid credentials.json: Missing "installed" or "web" OAuth client configuration.');
    }

    const { client_id, client_secret, redirect_uris } = installed;
    const redirectUri = redirect_uris?.[0] || 'http://localhost:3849/oauth2callback';

    const client = new OAuth2Client(client_id, client_secret, redirectUri);

    try {
      const token = JSON.parse(fs.readFileSync(tokenPath, 'utf-8'));
      if (token.token && !token.access_token) {
        token.access_token = token.token;
      }
      client.setCredentials(token);

      // Save refreshed tokens automatically
      client.on('tokens', (newTokens) => {
        try {
          const currentToken = fs.existsSync(tokenPath) ? JSON.parse(fs.readFileSync(tokenPath, 'utf-8')) : {};
          const merged = { ...currentToken, ...newTokens };
          fs.writeFileSync(tokenPath, JSON.stringify(merged, null, 2));
        } catch (e) {
          console.error('Failed to save refreshed token:', e);
        }
      });
    } catch (e) {
      await this.resetAuth();
      throw new Error('AUTH_EXPIRED: Stored Google token is invalid or expired. Please sign in again.');
    }

    this.oauth2Client = client;
    return client;
  }

  public async startAuthFlow(): Promise<{ success: boolean; error?: string }> {
    // If a server is already listening, close it
    if (this.authServer) {
      try {
        this.authServer.close();
      } catch {}
      this.authServer = null;
    }

    let { credsPath } = this.findCredentialsPath();
    if (!credsPath && !bundledClient) {
      return {
        success: false,
        error: 'Cannot start OAuth flow: credentials.json is missing. Please select your credentials file in Settings.'
      };
    }

    // Ensure credentials.json is copied to TABLE_READ_CREDS if it was in ScreenplayReader
    const localCredsPath = path.join(TABLE_READ_CREDS, 'credentials.json');
    if (credsPath && !fs.existsSync(localCredsPath) && fs.existsSync(credsPath)) {
      try {
        fs.copyFileSync(credsPath, localCredsPath);
        credsPath = localCredsPath;
      } catch (err) {
        console.warn('Could not copy credentials.json to local dir:', err);
      }
    }

    const installed = this.readOAuthClient(credsPath);
    if (!installed) {
      return { success: false, error: 'Invalid credentials.json: Missing "installed" or "web" OAuth client configuration.' };
    }

    const port = 3849;
    const redirectUri = `http://localhost:${port}/oauth2callback`;
    const client = new OAuth2Client(installed.client_id, installed.client_secret, redirectUri);

    return new Promise((resolve) => {
      let resolved = false;

      const server = http.createServer(async (req, res) => {
        try {
          const reqUrl = req.url || '';
          if (!reqUrl.startsWith('/oauth2callback') && !reqUrl.startsWith('/?code=')) {
            res.writeHead(404);
            res.end();
            return;
          }

          const url = new URL(reqUrl, `http://localhost:${port}`);
          const code = url.searchParams.get('code');
          const errorParam = url.searchParams.get('error');

          if (errorParam) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`
              <!DOCTYPE html>
              <html lang="en">
                <head>
                  <meta charset="utf-8">
                  <title>TableRead - Authorization Error</title>
                </head>
                <body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#121316;color:#f87171;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
                  <div style="background:#1c1d22;border:1px solid #7f1d1d;border-radius:12px;padding:32px;text-align:center;max-width:420px;">
                    <h2 style="margin:0 0 8px 0;font-size:16px;font-weight:600;color:#fca5a5;">Authorization denied</h2>
                    <p style="margin:0;font-size:13px;color:#94a3b8;">${errorParam}</p>
                  </div>
                </body>
              </html>
            `);
            cleanup();
            if (!resolved) {
              resolved = true;
              resolve({ success: false, error: `Google authorization denied: ${errorParam}` });
            }
            return;
          }

          if (!code) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h1 style="font-size:16px;color:#333;">Authorization failed: No code received.</h1>');
            cleanup();
            if (!resolved) {
              resolved = true;
              resolve({ success: false, error: 'No authorization code returned' });
            }
            return;
          }

          const { tokens } = await client.getToken(code);
          client.setCredentials(tokens);

          // Save to TableRead credentials token.json
          const saveTokenPath = path.join(TABLE_READ_CREDS, 'token.json');
          fs.writeFileSync(saveTokenPath, JSON.stringify(tokens, null, 2));

          this.oauth2Client = client;

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`
            <!DOCTYPE html>
            <html lang="en">
              <head>
                <meta charset="utf-8">
                <title>TableRead - Connected</title>
              </head>
              <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#121316;color:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
                <div style="background:#1c1d22;border:1px solid #2d2e35;border-radius:12px;padding:36px;text-align:center;max-width:400px;box-shadow:0 12px 32px rgba(0,0,0,0.5);">
                  <h2 style="margin:0 0 12px 0;font-size:17px;font-weight:600;color:#ffffff;">Authentication complete</h2>
                  <p style="margin:0;color:#94a3b8;font-size:13px;line-height:1.5;">You can close this tab and return to <strong>TableRead</strong>. Your Google Drive screenplays are now ready.</p>
                </div>
              </body>
            </html>
          `);

          cleanup();
          if (!resolved) {
            resolved = true;
            resolve({ success: true });
          }
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'text/html' });
          res.end(`<h1>Authentication error</h1><p>${err.message}</p>`);
          cleanup();
          if (!resolved) {
            resolved = true;
            resolve({ success: false, error: err.message });
          }
        }
      });

      this.authServer = server;

      const cleanup = () => {
        try {
          server.close();
        } catch {}
        this.authServer = null;
        if (timeout) clearTimeout(timeout);
      };

      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve({ success: false, error: 'Authentication timed out. Please try again.' });
        }
      }, 180000);

      server.on('error', (err: any) => {
        cleanup();
        if (!resolved) {
          resolved = true;
          resolve({ success: false, error: `Auth server error: ${err.message}` });
        }
      });

      server.listen(port, () => {
        const authUrl = client.generateAuthUrl({
          access_type: 'offline',
          scope: SCOPES,
          prompt: 'consent'
        });

        // Open in default browser
        import('../../tauri/desktopHost').then(({ shell }) => {
          return shell.openExternal(authUrl);
        }).catch(() => {
          console.log('Authorize URL:', authUrl);
        });
      });
    });
  }
}

export const googleAuthService = new GoogleAuthService();
