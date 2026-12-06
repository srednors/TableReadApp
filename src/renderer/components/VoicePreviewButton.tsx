import React, { useState, useEffect } from 'react';
import { Play, Square, Loader2, Volume2 } from 'lucide-react';
import { voicePreviewManager, VoicePreviewParams } from '../services/voicePreviewManager';

interface VoicePreviewButtonProps {
  voiceId?: string;
  prompt?: string;
  baseVoice?: string;
  languageCode?: string;
  sampleText?: string;
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'ghost' | 'secondary' | 'primary';
  className?: string;
  title?: string;
  onError?: (err: Error) => void;
  onBeforePlay?: () => void;
}

export const VoicePreviewButton: React.FC<VoicePreviewButtonProps> = ({
  voiceId,
  prompt,
  baseVoice,
  languageCode,
  sampleText,
  label,
  size = 'sm',
  variant = 'ghost',
  className = '',
  title,
  onError,
  onBeforePlay
}) => {
  // Generate a unique key for this preview button configuration
  const previewKey = [
    voiceId || 'adhoc',
    baseVoice || '',
    (prompt || '').slice(0, 30),
    languageCode || '',
    (sampleText || '').slice(0, 30)
  ].join('_');

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const unsubscribe = voicePreviewManager.subscribe(({ activeKey, loadingKey }) => {
      setIsPlaying(activeKey === previewKey);
      setIsLoading(loadingKey === previewKey);
    });
    return unsubscribe;
  }, [previewKey]);

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (isPlaying) {
      voicePreviewManager.stop();
      return;
    }

    try {
      if (onBeforePlay) {
        onBeforePlay();
      }

      const params: VoicePreviewParams = {
        voiceId,
        prompt,
        baseVoice,
        languageCode,
        sampleText
      };
      await voicePreviewManager.play(previewKey, params);
    } catch (err: any) {
      if (onError) {
        onError(err);
      } else {
        alert(err.message || 'Failed to preview voice.');
      }
    }
  };

  const sizeClasses =
    size === 'xs'
      ? 'p-1 text-[11px]'
      : size === 'md'
      ? 'px-3 py-1.5 text-xs'
      : 'p-1.5 text-xs';

  const iconSize = size === 'xs' ? 'w-3 h-3' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  const variantClasses =
    variant === 'primary'
      ? 'bg-purple-600 hover:bg-purple-500 text-white font-medium rounded-lg shadow-sm'
      : variant === 'secondary'
      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md'
      : 'text-slate-400 hover:text-white hover:bg-slate-800/70 rounded-md';

  const defaultTitle = isPlaying
    ? 'Stop voice preview'
    : isLoading
    ? 'Generating preview...'
    : `Preview voice sample${voiceId ? ` (${voiceId})` : ''}`;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isLoading}
      title={title || defaultTitle}
      className={`inline-flex items-center justify-center space-x-1.5 transition-colors shrink-0 disabled:opacity-60 ${sizeClasses} ${variantClasses} ${
        isPlaying ? 'text-purple-300 bg-purple-950/40 border border-purple-500/50' : ''
      } ${className}`}
    >
      {isLoading ? (
        <Loader2 className={`${iconSize} animate-spin text-purple-400`} />
      ) : isPlaying ? (
        <Square className={`${iconSize} fill-purple-400 text-purple-400`} />
      ) : label ? (
        <Volume2 className={iconSize} />
      ) : (
        <Play className={`${iconSize} fill-current`} />
      )}
      {label && <span>{isPlaying ? 'Stop' : isLoading ? 'Loading...' : label}</span>}
    </button>
  );
};
