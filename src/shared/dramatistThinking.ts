export type DramatistThinkingLevel = 'default' | 'minimal' | 'low' | 'medium' | 'high';

export const DEFAULT_DRAMATIST_THINKING_LEVEL: DramatistThinkingLevel = 'low';

export const DRAMATIST_THINKING_OPTIONS: Array<{ id: DramatistThinkingLevel; label: string }> = [
  { id: 'minimal', label: 'Minimal (fastest, cheapest)' },
  { id: 'low', label: 'Low (recommended)' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High (slowest, most output tokens)' },
  { id: 'default', label: "Model default (Hydrogen and 3.x default to High)" }
];

/**
 * Output-token ceiling for a Dramatist call. Thinking tokens count against it,
 * so it must leave room for a full adapted section after the model has reasoned.
 */
export const DRAMATIST_MAX_OUTPUT_TOKENS = 16384;

function majorVersion(model: string): number {
  const match = model.match(/gemini-(\d+)/i);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Gemini 3 and later take a named thinking level. Older or unversioned ids
 * (e.g. gemini-flash-lite-latest) get no thinking config, so the model's default applies.
 */
export function buildDramatistThinkingConfig(
  model: string,
  level: DramatistThinkingLevel | undefined
): { thinkingLevel: string } | undefined {
  const chosen = level || DEFAULT_DRAMATIST_THINKING_LEVEL;
  if (chosen === 'default') return undefined;
  if (majorVersion(model) < 3) return undefined;
  return { thinkingLevel: chosen };
}

/** True when the API rejected the request because of the thinking setting, so it can be retried without one. */
export function isThinkingConfigRejection(status: number, message: string): boolean {
  return status === 400 && /thinking/i.test(message);
}
