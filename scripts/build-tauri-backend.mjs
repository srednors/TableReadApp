import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const credentialsFile = process.env.TABLEREAD_GOOGLE_OAUTH_FILE;
let oauthClient = null;
if (credentialsFile) {
  const { installed } = JSON.parse(fs.readFileSync(credentialsFile, 'utf8'));
  if (!installed?.client_id || !installed?.client_secret) {
    throw new Error('TABLEREAD_GOOGLE_OAUTH_FILE must point to a Google Desktop OAuth client file.');
  }
  oauthClient = { client_id: installed.client_id, client_secret: installed.client_secret };
}

buildSync({
  absWorkingDir: root,
  entryPoints: ['src/tauri/backend.ts'],
  outfile: 'src-tauri/generated/backend.cjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  define: { __TABLEREAD_DESKTOP_OAUTH__: JSON.stringify(oauthClient) }
});
