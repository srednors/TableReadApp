import { joinPath, platform } from '../../tauri/platform';

interface DesktopOAuthClient {
  client_id: string;
  client_secret: string;
  redirect_uris?: string[];
}

interface StoredOAuthToken {
  access_token?: string;
  token?: string;
  refresh_token?: string;
  expiry_date?: number;
  expires_in?: number;
  token_type?: string;
  scope?: string;
}

declare const __TABLEREAD_DESKTOP_OAUTH__: DesktopOAuthClient | null;
const bundledClient = typeof __TABLEREAD_DESKTOP_OAUTH__ === 'undefined' ? null : __TABLEREAD_DESKTOP_OAUTH__;

const SCOPES = [
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/drive.readonly'
];

function getScreenplayReaderCredsDir(): string {
  return joinPath(platform.homeDir(), '.screenplayReader', 'credentials');
}

export function getTableReadCredsDir(): string {
  return joinPath(platform.homeDir(), '.tableread', 'credentials');
}

export class GoogleAuthService {
  private cachedToken: StoredOAuthToken | null = null;
  private initialized = false;

  public async init(): Promise<void> {
    if (this.initialized) return;
    const credsDir = getTableReadCredsDir();
    await platform.mkdir(credsDir);

    // Auto-migrate credentials.json from ScreenplayReader if TableRead doesn't have one yet
    const localCreds = joinPath(credsDir, 'credentials.json');
    const sprCreds = joinPath(getScreenplayReaderCredsDir(), 'credentials.json');
    if (!(await platform.exists(localCreds)) && (await platform.exists(sprCreds))) {
      try {
        await platform.copyFile(sprCreds, localCreds);
      } catch (err) {
        console.warn('Could not auto-import credentials.json from ScreenplayReader:', err);
      }
    }
    this.initialized = true;
  }

  private async findCredentialsPath(): Promise<{ credsPath: string | null; tokenPath: string | null }> {
    await this.init();
    const credsDir = getTableReadCredsDir();
    const localCreds = joinPath(credsDir, 'credentials.json');
    const localToken = joinPath(credsDir, 'token.json');

    let credsPath: string | null = null;
    if (await platform.exists(localCreds)) {
      credsPath = localCreds;
    } else {
      const sprCreds = joinPath(getScreenplayReaderCredsDir(), 'credentials.json');
      if (await platform.exists(sprCreds)) {
        credsPath = sprCreds;
      }
    }

    const tokenPath = (await platform.exists(localToken)) ? localToken : null;
    return { credsPath, tokenPath };
  }

  private async readOAuthClient(credsPath: string | null): Promise<DesktopOAuthClient | null> {
    if (!credsPath) return bundledClient;
    const raw = await platform.readText(credsPath);
    if (!raw) return null;
    const credentials = JSON.parse(raw);
    return credentials.installed || credentials.web || null;
  }

  public async getStatus(): Promise<{
    isAuthenticated: boolean;
    hasCredentialsConfig: boolean;
    source: string;
    credsPath: string | null;
  }> {
    const { credsPath, tokenPath } = await this.findCredentialsPath();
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
    const localToken = joinPath(getTableReadCredsDir(), 'token.json');
    try {
      await platform.remove(localToken);
    } catch (err) {
      console.warn('Could not remove stale token.json:', err);
    }
    this.cachedToken = null;
    await platform.oauthCancelCallback().catch(() => {});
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

  private async exchangeToken(params: Record<string, string>): Promise<StoredOAuthToken> {
    const body = new URLSearchParams(params).toString();
    const res = await platform.httpFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      timeoutMs: 20_000
    });
    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok) {
      const err: any = new Error(
        parsed.error_description || parsed.error || `Google OAuth token error (HTTP ${res.status})`
      );
      err.status = res.status;
      err.response = { status: res.status, data: parsed };
      throw err;
    }
    const expiryDate = typeof parsed.expires_in === 'number'
      ? Date.now() + parsed.expires_in * 1000
      : undefined;
    return { ...parsed, ...(expiryDate ? { expiry_date: expiryDate } : {}) };
  }

  public async getAccessToken(forceRefresh = false): Promise<string> {
    const { credsPath, tokenPath } = await this.findCredentialsPath();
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

    const installed = await this.readOAuthClient(credsPath);
    if (!installed) {
      throw new Error('Invalid credentials.json: Missing "installed" or "web" OAuth client configuration.');
    }

    if (!this.cachedToken) {
      try {
        const raw = await platform.readText(tokenPath);
        if (!raw) throw new Error('Missing token');
        const parsed: StoredOAuthToken = JSON.parse(raw);
        if (parsed.token && !parsed.access_token) {
          parsed.access_token = parsed.token;
        }
        this.cachedToken = parsed;
      } catch {
        await this.resetAuth();
        throw new Error('AUTH_EXPIRED: Stored Google token is invalid or expired. Please sign in again.');
      }
    }

    const token = this.cachedToken;
    const isFresh =
      !forceRefresh &&
      Boolean(token.access_token) &&
      (!token.expiry_date || token.expiry_date > Date.now() + 60_000);

    if (isFresh && token.access_token) {
      return token.access_token;
    }

    if (!token.refresh_token) {
      if (!forceRefresh && token.access_token) {
        return token.access_token;
      }
      await this.resetAuth();
      throw new Error('AUTH_EXPIRED: Google session expired or invalid (no access, refresh token). Please sign in again.');
    }

    const refreshed = await this.exchangeToken({
      client_id: installed.client_id,
      client_secret: installed.client_secret,
      refresh_token: token.refresh_token,
      grant_type: 'refresh_token'
    });
    const merged: StoredOAuthToken = { ...token, ...refreshed };
    this.cachedToken = merged;
    try {
      await platform.writeText(tokenPath, JSON.stringify(merged, null, 2));
    } catch (e) {
      console.error('Failed to save refreshed token:', e);
    }
    if (!merged.access_token) {
      throw new Error('AUTH_EXPIRED: Google token refresh did not return an access token.');
    }
    return merged.access_token;
  }

  public async startAuthFlow(): Promise<{ success: boolean; error?: string }> {
    await this.init();
    let { credsPath } = await this.findCredentialsPath();
    if (!credsPath && !bundledClient) {
      return {
        success: false,
        error: 'Cannot start OAuth flow: credentials.json is missing. Please select your credentials file in Settings.'
      };
    }

    const localCredsPath = joinPath(getTableReadCredsDir(), 'credentials.json');
    if (credsPath && !(await platform.exists(localCredsPath)) && (await platform.exists(credsPath))) {
      try {
        await platform.copyFile(credsPath, localCredsPath);
        credsPath = localCredsPath;
      } catch (err) {
        console.warn('Could not copy credentials.json to local dir:', err);
      }
    }

    const installed = await this.readOAuthClient(credsPath);
    if (!installed) {
      return { success: false, error: 'Invalid credentials.json: Missing "installed" or "web" OAuth client configuration.' };
    }

    const port = 3849;
    const redirectUri = `http://localhost:${port}/oauth2callback`;
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', installed.client_id);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', SCOPES.join(' '));
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');

    try {
      const callback = await platform.oauthWaitCallback(port, authUrl.toString(), 180_000);
      if (callback.error || !callback.code) {
        return {
          success: false,
          error: callback.error || 'No authorization code returned'
        };
      }

      const tokens = await this.exchangeToken({
        code: callback.code,
        client_id: installed.client_id,
        client_secret: installed.client_secret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      });

      const saveTokenPath = joinPath(getTableReadCredsDir(), 'token.json');
      await platform.writeText(saveTokenPath, JSON.stringify(tokens, null, 2));
      this.cachedToken = tokens;
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  }
}

export const googleAuthService = new GoogleAuthService();
