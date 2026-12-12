import { Console } from 'node:console';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { registerIpcHandlers } from '../main/ipc/handlers';
import { AUDIO_CACHE_DIR } from '../main/services/cacheManager';
import { connectHost, dispatch, WebContents } from './desktopHost';

type Message = {
  kind: 'call' | 'host-reply';
  id: number;
  channel?: string;
  args?: unknown[];
  result?: string | null;
  error?: string;
};
const pending = new Map<number, {
  resolve: (result: string | null) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}>();
let nextId = 1;
globalThis.console = new Console(process.stderr);

function send(message: object) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

const sender = new WebContents((channel, payload) => send({ kind: 'event', channel, payload }));
connectHost((channel, options) => new Promise((resolve, reject) => {
  const id = nextId++;
  const timer = setTimeout(() => {
    pending.delete(id);
    reject(new Error('The file dialog did not respond.'));
  }, 5 * 60_000);
  pending.set(id, { resolve, reject, timer });
  send({ kind: 'host-call', id, channel, options });
}));

function resolveAudioUrl(url: string) {
  const parsed = new URL(url);
  const name = decodeURIComponent(parsed.pathname.slice(1));
  if (parsed.protocol !== 'audio:' || parsed.hostname !== 'localhost' ||
      !/^[\w.-]+\.(?:wav|mp3|ogg)$/i.test(name)) {
    throw new Error('Invalid TableRead audio file.');
  }
  return path.join(AUDIO_CACHE_DIR, name);
}

async function handle(message: Message) {
  if (message.kind === 'host-reply') {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(message.error));
    else request.resolve(message.result ?? null);
    return;
  }
  try {
    const channel = message.channel ?? '';
    let result = await dispatch(channel, sender, message.args ?? []);
    if (channel === 'cache:getAudioUrl' && typeof result === 'string') result = resolveAudioUrl(result);
    if ((channel === 'ai:generateTTS' || channel === 'voices:preview') && result && typeof result === 'object' &&
        'audioUrl' in result && typeof result.audioUrl === 'string') {
      result = { ...result, audioUrl: resolveAudioUrl(result.audioUrl) };
    }
    send({ kind: 'reply', id: message.id, result: result ?? null });
  } catch (error) {
    send({ kind: 'reply', id: message.id, error: error instanceof Error ? error.message : String(error) });
  }
}

function stop() {
  sender.close();
  const error = new Error('The TableRead desktop connection closed.');
  for (const { reject, timer } of pending.values()) {
    clearTimeout(timer);
    reject(error);
  }
  pending.clear();
  // Let close listeners cancel any outstanding work before exiting.
  const deadline = setTimeout(() => process.exit(0), 2000);
  deadline.unref();
}

registerIpcHandlers();
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', (line) => {
  try {
    void handle(JSON.parse(line));
  } catch (error) {
    console.warn('Invalid desktop message:', error);
  }
});
lines.on('close', stop);
process.stdin.on('error', stop);
process.stdout.on('error', stop);
