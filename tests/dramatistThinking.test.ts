import { describe, it, expect } from 'vitest';
import {
  buildDramatistThinkingConfig,
  isThinkingConfigRejection
} from '../src/shared/dramatistThinking';

describe('Dramatist thinking config', () => {
  it('sends a thinking level to Gemini 3 and later', () => {
    expect(buildDramatistThinkingConfig('gemini-4-hydrogen', 'low')).toEqual({ thinkingLevel: 'low' });
    expect(buildDramatistThinkingConfig('gemini-3.8-flash', 'medium')).toEqual({ thinkingLevel: 'medium' });
  });

  it('defaults to low when no level is configured', () => {
    expect(buildDramatistThinkingConfig('gemini-3.8-flash', undefined)).toEqual({ thinkingLevel: 'low' });
  });

  it('sends nothing for the model default or for older and unversioned models', () => {
    expect(buildDramatistThinkingConfig('gemini-4-hydrogen', 'default')).toBeUndefined();
    expect(buildDramatistThinkingConfig('gemini-2.5-flash', 'low')).toBeUndefined();
    expect(buildDramatistThinkingConfig('gemini-flash-lite-latest', 'low')).toBeUndefined();
  });

  it('recognises an API rejection of the thinking setting', () => {
    expect(isThinkingConfigRejection(400, 'Invalid value for thinking_level: minimal')).toBe(true);
    expect(isThinkingConfigRejection(400, 'API key not valid')).toBe(false);
    expect(isThinkingConfigRejection(503, 'thinking overloaded')).toBe(false);
  });
});
