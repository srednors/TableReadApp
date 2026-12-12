import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Settings,
  X,
  RefreshCw,
  Sparkles,
  LogIn
} from 'lucide-react';
import { parseApiError, ParsedApiError, formatDuration } from '../services/apiErrorParser';
import { bridge } from '../services/desktopBridge';

const api = typeof window !== 'undefined' && (window as any).desktopAPI ? (window as any).desktopAPI : bridge;

interface ApiErrorModalProps {
  error: unknown | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenSettings?: () => void;
  onRetry?: () => void;
  onConnectGoogle?: () => void;
}

export const ApiErrorModal: React.FC<ApiErrorModalProps> = ({
  error,
  isOpen,
  onClose,
  onOpenSettings,
  onRetry,
  onConnectGoogle
}) => {
  const [parsed, setParsed] = useState<ParsedApiError | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (error && isOpen) {
      const p = parseApiError(error);
      setParsed(p);
      if (p.retryDelay) {
        setRemainingSeconds(p.retryDelay.totalSeconds);
      } else {
        setRemainingSeconds(null);
      }
      setShowTechnicalDetails(false);
      setCopied(false);
    }
  }, [error, isOpen]);

  // Live countdown timer ticking every second
  useEffect(() => {
    if (!isOpen || remainingSeconds === null || remainingSeconds <= 0) return;

    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null || prev <= 1) return 0;
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, remainingSeconds]);

  if (!isOpen || !parsed) return null;

  const handleOpenLink = (url: string) => {
    if (api.openExternal) {
      api.openExternal(url);
    } else {
      window.open(url, '_blank');
    }
  };

  const handleCopyRaw = () => {
    if (parsed.rawMessage) {
      navigator.clipboard.writeText(parsed.rawMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const formatCountdown = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) {
      return `${h}h ${m}m ${s}s`;
    }
    if (m > 0) {
      return `${m}m ${s}s`;
    }
    return `${s}s`;
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-gray-900 border border-gray-800 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden text-gray-200 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-5 border-b border-gray-800 flex items-start justify-between bg-gray-950/50">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                parsed.isGoogleAuth
                  ? 'bg-blue-500/10 border border-blue-500/30 text-blue-400'
                  : parsed.isQuotaExceeded
                  ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400'
                  : parsed.httpStatus === 503
                  ? 'bg-blue-500/10 border border-blue-500/30 text-blue-400'
                  : 'bg-red-500/10 border border-red-500/30 text-red-400'
              }`}
            >
              {parsed.isGoogleAuth ? (
                <LogIn className="w-5 h-5" />
              ) : parsed.isQuotaExceeded ? (
                <Clock className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-gray-100 text-base">{parsed.title}</h3>
                {parsed.httpStatus && (
                  <span
                    className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded-full ${
                      parsed.isQuotaExceeded
                        ? 'bg-amber-950/80 text-amber-300 border border-amber-500/40'
                        : 'bg-red-950/80 text-red-300 border border-red-500/40'
                    }`}
                  >
                    HTTP {parsed.httpStatus}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400 mt-0.5">
                {parsed.isGoogleAuth
                  ? 'Google Drive Connection'
                  : parsed.model
                  ? `Model: ${parsed.model}`
                  : 'Google Gemini API'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-gray-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Highlighted Retry Delay Banner */}
          {parsed.retryDelay && (
            <div className="bg-gradient-to-br from-amber-950/50 via-amber-900/20 to-gray-900/60 border border-amber-500/40 rounded-xl p-4 shadow-inner">
              <div className="flex items-center justify-between text-amber-300 text-xs font-semibold mb-1">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-400" />
                  Estimated Quota Reset
                </span>
                {remainingSeconds !== null && remainingSeconds > 0 ? (
                  <span className="font-mono bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded border border-amber-500/30 text-[11px]">
                    ⏳ {formatCountdown(remainingSeconds)}
                  </span>
                ) : remainingSeconds === 0 ? (
                  <span className="font-mono bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded border border-emerald-500/30 text-[11px]">
                    ✓ Reset time reached
                  </span>
                ) : null}
              </div>

              <div className="text-sm font-medium text-gray-100 mt-2">
                {parsed.retryDelay.friendlyMessage}
              </div>

              {remainingSeconds === 0 && (
                <p className="text-xs text-emerald-400 mt-2 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  The quota window has likely reset now. You can try generating again.
                </p>
              )}
            </div>
          )}

          {/* Explanation Summary */}
          <div className="text-xs text-gray-300 space-y-2">
            <p className="leading-relaxed">{parsed.summary}</p>

            {parsed.isQuotaExceeded && (
              <div className="bg-gray-800/60 rounded-xl p-3 border border-gray-750 space-y-2 mt-3">
                <p className="text-[11px] font-medium text-gray-200">Tips & Workarounds:</p>
                <ul className="list-disc list-inside space-y-1 text-[11px] text-gray-400">
                  {parsed.quotaScope === 'rpm_tpm' ? (
                    <>
                      <li>
                        <strong className="text-gray-300">Per-Minute Burst Limit:</strong> Gemini Tier 1 audio models limit requests/tokens per minute. Pausing briefly and retrying usually clears it.
                      </li>
                      <li>
                        <strong className="text-gray-300">Lower Lookahead:</strong> Setting Lookahead Pre-Buffering to 1 section in Settings reduces burst traffic during read-throughs.
                      </li>
                    </>
                  ) : parsed.quotaScope === 'daily_paid' ? (
                    <>
                      <li>
                        <strong className="text-gray-300">Daily TTS Request Cap:</strong> Some Tier 1 TTS models enforce a daily request ceiling (e.g. 100 req/day). Switching between Flash TTS and Flash-Lite TTS in Settings uses a separate model quota.
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        <strong className="text-gray-300">Free Tier Limit:</strong> Google AI Studio free tier limits audio models to ~10 requests per day.
                      </li>
                      <li>
                        <strong className="text-gray-300">Pay-As-You-Go:</strong> Attaching a billing account in Google AI Studio lifts the 10 request/day ceiling to Tier 1 quota limits.
                      </li>
                    </>
                  )}
                  <li>
                    <strong className="text-gray-300">Offline Cache:</strong> Any sections already dramatized and generated are cached on disk and can continue to be played freely without making API calls.
                  </li>
                </ul>
              </div>
            )}
          </div>

          {/* External Links */}
          {parsed.links.length > 0 && (
            <div className="pt-1">
              <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block mb-2">
                Helpful Resources
              </span>
              <div className="space-y-1.5">
                {parsed.links.map((link, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleOpenLink(link.url)}
                    className="w-full text-left text-xs text-amber-400 hover:text-amber-300 bg-gray-800/40 hover:bg-gray-800 px-3 py-2 rounded-lg border border-gray-800 flex items-center justify-between transition group"
                  >
                    <span>{link.title}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-gray-500 group-hover:text-amber-300 transition" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Technical Details Accordion */}
          <div className="pt-2 border-t border-gray-800/80">
            <button
              onClick={() => setShowTechnicalDetails(!showTechnicalDetails)}
              className="text-xs text-gray-400 hover:text-gray-200 flex items-center justify-between w-full py-1"
            >
              <span>Technical details</span>
              {showTechnicalDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showTechnicalDetails && (
              <div className="mt-2 space-y-2">
                <div className="relative">
                  <pre className="bg-black/60 p-3 rounded-lg text-[11px] font-mono text-gray-400 max-h-40 overflow-x-auto overflow-y-auto whitespace-pre-wrap border border-gray-800/70 select-text">
                    {parsed.rawMessage}
                  </pre>
                  <button
                    onClick={handleCopyRaw}
                    className="absolute top-2 right-2 bg-gray-800/80 hover:bg-gray-700 text-gray-300 px-2 py-1 rounded text-[10px] flex items-center gap-1 border border-gray-700 transition"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-gray-950/60 border-t border-gray-800 flex items-center justify-between gap-3">
          {onOpenSettings ? (
            <button
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-300 bg-gray-800 hover:bg-gray-750 border border-gray-700 flex items-center gap-1.5 transition"
            >
              <Settings className="w-3.5 h-3.5 text-gray-400" />
              <span>Open Settings</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            {parsed.isGoogleAuth ? (
              <button
                onClick={() => {
                  onClose();
                  if (onConnectGoogle) {
                    onConnectGoogle();
                  } else if (onRetry) {
                    onRetry();
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 transition flex items-center gap-1.5 shadow-sm"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Connect to Google Drive</span>
              </button>
            ) : (
              onRetry && (
                <button
                  onClick={() => {
                    onClose();
                    onRetry();
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-gray-200 bg-amber-600 hover:bg-amber-500 transition flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )
            )}
            <button
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg text-xs font-medium text-gray-300 bg-gray-800 hover:bg-gray-700 transition"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
