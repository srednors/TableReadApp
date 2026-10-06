import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';

const SCOPES = [
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/drive.readonly'
];

// Locations to check for existing credentials
const SCREENPLAY_READER_CREDS = path.join(os.homedir(), '.screenplayReader', 'credentials');
const TABLE_READ_CREDS = path.join(os.homedir(), '.tableread', 'credentials');

export class GoogleAuthService {
  private oauth2Client: OAuth2Client | null = null;

  constructor() {
    this.ensureDirs();
  }

  private ensureDirs() {
    if (!fs.existsSync(TABLE_READ_CREDS)) {
      fs.mkdirSync(TABLE_READ_CREDS, { recursive: true });
    }
  }

  private findCredentialsPath(): { credsPath: string | null; tokenPath: string | null } {
    // 1. Check TableRead local credentials
    const localCreds = path.join(TABLE_READ_CREDS, 'credentials.json');
    const localToken = path.join(TABLE_READ_CREDS, 'token.json');
    if (fs.existsSync(localCreds)) {
      return { credsPath: localCreds, tokenPath: fs.existsSync(localToken) ? localToken : null };
    }

    // 2. Check ScreenplayReader credentials in home dir
    const sprCreds = path.join(SCREENPLAY_READER_CREDS, 'credentials.json');
    const sprToken = path.join(SCREENPLAY_READER_CREDS, 'token.json');
    if (fs.existsSync(sprCreds)) {
      return { credsPath: sprCreds, tokenPath: fs.existsSync(sprToken) ? sprToken : null };
    }

    return { credsPath: null, tokenPath: null };
  }

  public getStatus(): { isAuthenticated: boolean; hasCredentialsConfig: boolean; source: string } {
    const { credsPath, tokenPath } = this.findCredentialsPath();
    const hasCredentialsConfig = !!credsPath;
    const isAuthenticated = !!tokenPath;
    const source = credsPath?.includes('.screenplayReader')
      ? 'Detected from ScreenplayReader'
      : credsPath
      ? 'TableRead App credentials'
      : 'No credentials found';

    return { isAuthenticated, hasCredentialsConfig, source };
  }

  public async getClient(): Promise<OAuth2Client> {
    if (this.oauth2Client) {
      return this.oauth2Client;
    }

    const { credsPath, tokenPath } = this.findCredentialsPath();
    if (!credsPath) {
      throw new Error(
        'Google OAuth credentials.json not found. Please place credentials.json in ~/.tableread/credentials/ or configure it in Settings.'
      );
    }

    const credsRaw = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
    const installed = credsRaw.installed || credsRaw.web;
    if (!installed) {
      throw new Error('Invalid credentials.json: Missing "installed" or "web" OAuth client configuration.');
    }

    const { client_id, client_secret, redirect_uris } = installed;
    const redirectUri = redirect_uris?.[0] || 'http://localhost:3849/oauth2callback';

    const client = new google.auth.OAuth2(client_id, client_secret, redirectUri);

    if (tokenPath && fs.existsSync(tokenPath)) {
      const token = JSON.parse(fs.readFileSync(tokenPath, 'utf-8'));
      client.setCredentials(token);

      // Save refreshed tokens automatically
      client.on('tokens', (newTokens) => {
        const merged = { ...token, ...newTokens };
        fs.writeFileSync(tokenPath, JSON.stringify(merged, null, 2));
      });
    }

    this.oauth2Client = client;
    return client;
  }

  public async startAuthFlow(): Promise<{ success: boolean; error?: string }> {
    const { credsPath } = this.findCredentialsPath();
    if (!credsPath) {
      throw new Error('Cannot start OAuth flow: credentials.json is missing.');
    }

    const credsRaw = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
    const installed = credsRaw.installed || credsRaw.web;
    const port = 3849;
    const redirectUri = `http://localhost:${port}/oauth2callback`;

    const client = new google.auth.OAuth2(installed.client_id, installed.client_secret, redirectUri);

    return new Promise((resolve) => {
      const server = http.createServer(async (req, res) => {
        try {
          if (!req.url?.startsWith('/oauth2callback')) {
            res.writeHead(404);
            res.end();
            return;
          }

          const url = new URL(req.url, `http://localhost:${port}`);
          const code = url.searchParams.get('code');

          if (!code) {
            res.writeHead(400, { 'Content-Type': 'text/html' });
            res.end('<h1>Authorization failed: No code received.</h1>');
            server.close();
            resolve({ success: false, error: 'No authorization code returned' });
            return;
          }

          const { tokens } = await client.getToken(code);
          client.setCredentials(tokens);

          // Save to TableRead credentials token.json
          const saveTokenPath = path.join(TABLE_READ_CREDS, 'token.json');
          fs.writeFileSync(saveTokenPath, JSON.stringify(tokens, null, 2));

          this.oauth2Client = client;

          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(
            '<html><body style="font-family:sans-serif;text-align:center;padding:50px;"><h2>Authentication Successful!</h2><p>You can close this window and return to TableRead.</p></body></html>'
          );

          server.close();
          resolve({ success: true });
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'text/html' });
          res.end(`<h1>Authentication error</h1><p>${err.message}</p>`);
          server.close();
          resolve({ success: false, error: err.message });
        }
      });

      server.listen(port, () => {
        const authUrl = client.generateAuthUrl({
          access_type: 'offline',
          scope: SCOPES,
          prompt: 'consent'
        });

        // Open in default browser
        import('electron').then(({ shell }) => {
          shell.openExternal(authUrl);
        });
      });
    });
  }
}

export const googleAuthService = new GoogleAuthService();
