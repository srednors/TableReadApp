import { describe, it, expect } from 'vitest';
import { parseApiError, parseRetryDelay, formatDuration } from '../src/renderer/services/apiErrorParser';

describe('apiErrorParser', () => {
  it('parses Google 429 quota error with duration string', () => {
    const rawError = `Audio playback error: Error invoking remote method 'ai:generateTTS': Error: Gemini TTS API error (HTTP 429): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 10, model: gemini-3.8-flash-tts
Please retry in 23h57m0.611591784s.`;

    const parsed = parseApiError(rawError);
    expect(parsed.isQuotaExceeded).toBe(true);
    expect(parsed.httpStatus).toBe(429);
    expect(parsed.model).toBe('gemini-3.8-flash-tts');
    expect(parsed.quotaLimit).toBe('10');
    expect(parsed.metric).toBe('generativelanguage.googleapis.com/generate_content_free_tier_requests');
    expect(parsed.detectedTier).toBe('free');
    expect(parsed.retryDelay).toBeDefined();
    expect(parsed.retryDelay?.hours).toBe(23);
    expect(parsed.retryDelay?.minutes).toBe(57);
    expect(parsed.retryDelay?.formattedDuration).toBe('23 hours and 57 minutes');
    expect(parsed.retryDelay?.friendlyMessage).toContain('Try again in 23 hours and 57 minutes');
    expect(parsed.links.length).toBeGreaterThanOrEqual(2);
  });

  it('parses word-based retry string e.g. "5 hours and 2 minutes"', () => {
    const delay = parseRetryDelay('Please retry after 5 hours and 2 minutes.');
    expect(delay).toBeDefined();
    expect(delay?.hours).toBe(5);
    expect(delay?.minutes).toBe(2);
    expect(delay?.formattedDuration).toBe('5 hours and 2 minutes');
    expect(delay?.friendlyMessage).toContain('Try again in 5 hours and 2 minutes');
  });

  it('parses short second-based retry string e.g. "45s"', () => {
    const delay = parseRetryDelay('Please retry in 45s.');
    expect(delay).toBeDefined();
    expect(delay?.hours).toBe(0);
    expect(delay?.minutes).toBe(0);
    expect(delay?.seconds).toBe(45);
    expect(delay?.formattedDuration).toBe('45 seconds');
  });

  it('formats duration correctly', () => {
    expect(formatDuration(23, 57, 1)).toBe('23 hours and 57 minutes');
    expect(formatDuration(5, 2, 0)).toBe('5 hours and 2 minutes');
    expect(formatDuration(1, 0, 0)).toBe('1 hour');
    expect(formatDuration(0, 10, 0)).toBe('10 minutes');
    expect(formatDuration(0, 0, 45)).toBe('45 seconds');
  });

  it('handles HTTP 503 high demand error gracefully', () => {
    const rawError = "Gemini Dramatist API error (HTTP 503): This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.";
    const parsed = parseApiError(rawError);
    expect(parsed.httpStatus).toBe(503);
    expect(parsed.isQuotaExceeded).toBe(false);
    expect(parsed.title).toContain('Servers Busy');
  });

  it('detects Google Drive authentication errors', () => {
    const authExpiredErr = 'AUTH_EXPIRED: Google session expired or invalid (invalid_grant). Please sign in again.';
    const parsed1 = parseApiError(authExpiredErr);
    expect(parsed1.isGoogleAuth).toBe(true);
    expect(parsed1.title).toBe('Google Drive Connection Required');
    expect(parsed1.summary).toContain('Google session expired or invalid');

    const notAuthErr = 'Google Drive connection is required to refresh this script. Please sign in to Google Drive to reconnect.';
    const parsed2 = parseApiError(notAuthErr);
    expect(parsed2.isGoogleAuth).toBe(true);
    expect(parsed2.title).toBe('Google Drive Connection Required');
  });

  it('classifies short-window Tier 1 RPM/TPM 429 separately from daily free-tier limits', () => {
    const rpmErr =
      'Gemini TTS API error (HTTP 429): Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_requests_per_minute, limit: 10, model: gemini-3.8-flash-lite-tts. Please retry in 14s.';
    const parsedRpm = parseApiError(rpmErr);
    expect(parsedRpm.isQuotaExceeded).toBe(true);
    expect(parsedRpm.quotaScope).toBe('rpm_tpm');
    expect(parsedRpm.title).toContain('Rate Limit Reached');

    const dailyPaidErr =
      'Gemini TTS API error (HTTP 429): Quota exceeded for metric: generativelanguage.googleapis.com/generate_requests_per_model_per_day, limit: 100, model: gemini-3.8-flash-tts. Please retry in 8h10m.';
    const parsedDaily = parseApiError(dailyPaidErr);
    expect(parsedDaily.isQuotaExceeded).toBe(true);
    expect(parsedDaily.quotaScope).toBe('daily_paid');
    expect(parsedDaily.title).toContain('Daily Quota Exceeded');
  });
});
