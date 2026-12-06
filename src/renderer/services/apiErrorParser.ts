export interface RetryDelayInfo {
  hours: number;
  minutes: number;
  seconds: number;
  totalSeconds: number;
  formattedDuration: string;
  targetDate: Date;
  formattedTargetTime: string;
  friendlyMessage: string;
}

export interface ParsedApiError {
  isQuotaExceeded: boolean;
  isRateLimit: boolean;
  quotaScope?: 'rpm_tpm' | 'daily_free' | 'daily_paid' | 'unknown';
  httpStatus?: number;
  model?: string;
  metric?: string;
  quotaLimit?: string;
  retryDelay?: RetryDelayInfo;
  detectedTier?: 'free' | 'paid';
  isGoogleAuth?: boolean;
  title: string;
  summary: string;
  details?: string;
  links: Array<{ title: string; url: string }>;
  rawMessage: string;
}

/**
 * Format a future target Date into a human-readable local time string.
 * Examples:
 * - "17:28 BST" (if today)
 * - "tomorrow at 01:04 BST" (if tomorrow)
 * - "Thu, Oct 8 at 14:00 BST" (if further in the future)
 */
export function formatTargetTime(targetDate: Date): string {
  const now = new Date();
  const isToday = targetDate.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getTime() + 24 * 3600 * 1000);
  const isTomorrow = targetDate.toDateString() === tomorrow.toDateString();

  let timeStr = '';
  try {
    timeStr = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
      hour12: false
    }).format(targetDate);
  } catch {
    timeStr = targetDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  if (isTomorrow) {
    return `tomorrow at ${timeStr}`;
  } else if (!isToday) {
    const dayStr = targetDate.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    return `${dayStr} at ${timeStr}`;
  }
  return timeStr;
}

/**
 * Format hours, minutes, seconds into a clean human duration phrase.
 * Examples:
 * - "23 hours and 57 minutes"
 * - "5 hours and 2 minutes"
 * - "45 seconds"
 * - "1 minute and 30 seconds"
 */
export function formatDuration(hours: number, minutes: number, seconds: number): string {
  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  }
  if (minutes > 0) {
    parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
  }
  if (parts.length === 0) {
    parts.push(`${seconds} ${seconds === 1 ? 'second' : 'seconds'}`);
  } else if (hours === 0 && minutes < 5 && seconds > 0) {
    parts.push(`${seconds} ${seconds === 1 ? 'second' : 'seconds'}`);
  }
  return parts.join(' and ');
}

/**
 * Parses retry delays from Google Cloud / Gemini API error strings.
 * Handles both Google duration format: e.g. "Please retry in 23h57m0.611591784s."
 * and word format: e.g. "Please retry after 5 hours and 2 minutes".
 */
export function parseRetryDelay(msg: string): RetryDelayInfo | null {
  if (!msg) return null;

  // 1. Google duration format: 23h57m0.611s, 45s, 1h30m, etc.
  let match = msg.match(/retry (?:in|after) (?:(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?)/i);
  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  let matched = false;

  if (match && (match[1] || match[2] || match[3])) {
    hours = parseInt(match[1] || '0', 10);
    minutes = parseInt(match[2] || '0', 10);
    seconds = Math.round(parseFloat(match[3] || '0'));
    matched = true;
  } else {
    // 2. Word format: "retry in 5 hours and 2 minutes" or "retry after 45 seconds"
    match = msg.match(
      /retry (?:in|after) (?:(\d+)\s*(?:hours?|hrs?|h))?\s*(?:and\s*)?(?:(\d+)\s*(?:minutes?|mins?|m))?\s*(?:and\s*)?(?:([\d.]+)\s*(?:seconds?|secs?|s))?/i
    );
    if (match && (match[1] || match[2] || match[3])) {
      hours = parseInt(match[1] || '0', 10);
      minutes = parseInt(match[2] || '0', 10);
      seconds = Math.round(parseFloat(match[3] || '0'));
      matched = true;
    }
  }

  if (!matched) return null;

  const totalSeconds = hours * 3600 + minutes * 60 + seconds;
  if (totalSeconds <= 0) return null;

  const formattedDuration = formatDuration(hours, minutes, seconds);
  const targetDate = new Date(Date.now() + totalSeconds * 1000);
  const formattedTargetTime = formatTargetTime(targetDate);
  const friendlyMessage = `Try again in ${formattedDuration} (${formattedTargetTime})`;

  return {
    hours,
    minutes,
    seconds,
    totalSeconds,
    formattedDuration,
    targetDate,
    formattedTargetTime,
    friendlyMessage
  };
}

/**
 * Main parser that translates raw errors into user-friendly structure.
 */
export function parseApiError(error: unknown): ParsedApiError {
  const rawMsg =
    typeof error === 'string'
      ? error
      : error instanceof Error
      ? error.message
      : String(error || 'Unknown error');

  // Strip Electron IPC wrapper prefixes
  let cleanMsg = rawMsg
    .replace(/^Audio playback error:\s*/i, '')
    .replace(/^Audio generation error:\s*/i, '')
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim();

  // Extract HTTP status
  const httpMatch = cleanMsg.match(/HTTP\s+(\d{3})/i);
  const httpStatus = httpMatch ? parseInt(httpMatch[1], 10) : undefined;

  // Extract model name
  const modelMatch = cleanMsg.match(/model:\s*([a-zA-Z0-9_.-]+)/i);
  const model = modelMatch ? modelMatch[1] : undefined;

  // Extract quota metric & limit
  const metricMatch = cleanMsg.match(/metric:\s*([^,\s\n]+)/i);
  const metric = metricMatch ? metricMatch[1] : undefined;
  const limitMatch = cleanMsg.match(/limit:\s*(\d+)/i);
  const quotaLimit = limitMatch ? limitMatch[1] : undefined;

  // Extract retry delay
  const retryDelay = parseRetryDelay(cleanMsg) || undefined;

  const isQuota =
    httpStatus === 429 ||
    /quota exceeded/i.test(cleanMsg) ||
    /RESOURCE_EXHAUSTED/i.test(cleanMsg) ||
    /exceeded your current quota/i.test(cleanMsg);

  const isRateLimit =
    isQuota ||
    /rate limit/i.test(cleanMsg) ||
    /too many requests/i.test(cleanMsg);

  // Extract documentation and quota links
  const links: Array<{ title: string; url: string }> = [];
  const urlMatches = cleanMsg.match(/https?:\/\/[^\s)\],]+/g) || [];
  urlMatches.forEach((url) => {
    const cleanUrl = url.replace(/[.,;]+$/, '');
    if (cleanUrl.includes('rate-limits') || cleanUrl.includes('gemini-api/docs')) {
      if (!links.some((l) => l.url === cleanUrl)) {
        links.push({ title: 'Google Gemini Rate Limits Guide', url: cleanUrl });
      }
    } else if (cleanUrl.includes('rate-limit') || cleanUrl.includes('ai.dev')) {
      if (!links.some((l) => l.url === cleanUrl)) {
        links.push({ title: 'Google AI Studio Quota Dashboard', url: cleanUrl });
      }
    } else {
      if (!links.some((l) => l.url === cleanUrl)) {
        links.push({ title: 'Google Documentation', url: cleanUrl });
      }
    }
  });

  // Always provide standard helpful links for 429 errors if not already in message
  if (isRateLimit || isQuota) {
    if (!links.some((l) => l.url.includes('rate-limits'))) {
      links.push({
        title: 'Gemini Rate Limits Documentation',
        url: 'https://ai.google.dev/gemini-api/docs/rate-limits'
      });
    }
    if (!links.some((l) => l.url.includes('ai.dev/rate-limit'))) {
      links.push({
        title: 'Google AI Studio Quota Dashboard',
        url: 'https://ai.dev/rate-limit'
      });
    }
  }

  // Google Drive & OAuth detection
  const isGoogleAuth =
    /AUTH_EXPIRED/i.test(cleanMsg) ||
    /NOT_AUTHENTICATED/i.test(cleanMsg) ||
    /invalid_grant/i.test(cleanMsg) ||
    /Google account is not connected/i.test(cleanMsg) ||
    /sign in (?:with|to) Google/i.test(cleanMsg) ||
    /Google Drive connection/i.test(cleanMsg) ||
    /log back into drive/i.test(cleanMsg);

  // Determine quota scope (short per-minute RPM/TPM vs daily free vs daily paid RPD)
  let quotaScope: ParsedApiError['quotaScope'] = 'unknown';
  if (isRateLimit) {
    if (metric?.includes('free_tier_requests') || /free_tier/i.test(cleanMsg)) {
      quotaScope = 'daily_free';
    } else if (
      (retryDelay && retryDelay.totalSeconds > 120) ||
      /PerDay|per_day|RequestsPerDay|daily/i.test(cleanMsg)
    ) {
      quotaScope = 'daily_paid';
    } else if (
      (retryDelay && retryDelay.totalSeconds <= 120) ||
      /PerMinute|per_minute|RPM|TPM|tokens_per_minute|requests_per_minute/i.test(cleanMsg)
    ) {
      quotaScope = 'rpm_tpm';
    }
  }

  // Construct title and summary
  let title = 'Generation Error';
  let summary = cleanMsg;

  if (isGoogleAuth) {
    title = 'Google Drive Connection Required';
    summary = cleanMsg
      .replace(/^Error:\s*/i, '')
      .replace(/^AUTH_EXPIRED:\s*/i, '')
      .replace(/^NOT_AUTHENTICATED:\s*/i, '')
      .trim();
  } else if (isQuota) {
    if (quotaScope === 'rpm_tpm') {
      title = 'Gemini API Rate Limit Reached (HTTP 429)';
      summary = `Too many requests or tokens were sent in a short window for ${model || 'this model'}. Wait a few seconds and retry.`;
    } else if (quotaScope === 'daily_free') {
      title = 'Gemini API Quota Exceeded (HTTP 429)';
      summary = quotaLimit
        ? `You have reached the free tier limit of ${quotaLimit} requests/day for ${model || 'this model'}.`
        : `You have reached the free tier daily request limit for ${model || 'this model'}.`;
    } else if (quotaScope === 'daily_paid') {
      title = 'Gemini Daily Quota Exceeded (HTTP 429)';
      summary = quotaLimit
        ? `You have reached the daily limit of ${quotaLimit} requests/day for ${model || 'this model'}.`
        : `The daily request quota for ${model || 'this model'} has been exceeded.`;
    } else {
      title = 'Gemini API Quota Exceeded (HTTP 429)';
      summary = model
        ? `The request quota for ${model} has been exceeded.`
        : 'Your current API quota limit for Google Gemini has been exceeded.';
    }
  } else if (httpStatus === 503) {
    title = 'Gemini Servers Busy (HTTP 503)';
    summary =
      'Google is currently experiencing high demand spikes for this model. These spikes are usually brief—retrying in a moment typically resolves it.';
  } else if (httpStatus === 400) {
    title = 'Gemini Request Error (HTTP 400)';
    summary = cleanMsg;
  } else if (httpStatus === 401 || httpStatus === 403) {
    title = 'Authentication / API Key Error (HTTP ' + httpStatus + ')';
    summary =
      'The Gemini API key appears invalid or lacks permissions for this model. Please check your API key in Settings.';
  }

  let detectedTier: 'free' | 'paid' | undefined = undefined;
  if (metric?.includes('free_tier_requests') || /free_tier/i.test(cleanMsg)) {
    detectedTier = 'free';
  } else if (metric?.includes('generate_content_requests') || /paid_tier/i.test(cleanMsg)) {
    detectedTier = 'paid';
  }

  return {
    isQuotaExceeded: isQuota,
    isRateLimit,
    quotaScope,
    httpStatus,
    model,
    metric,
    quotaLimit,
    retryDelay,
    detectedTier,
    isGoogleAuth,
    title,
    summary,
    links,
    rawMessage: cleanMsg
  };
}
