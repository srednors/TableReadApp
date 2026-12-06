import type { ScreenplayChunk } from '../types/screenplay';

export function summarizeScreenplayRuntime(
  chunks: Pick<ScreenplayChunk, 'rawText'>[],
  durations: readonly (number | null)[]
) {
  let completed = 0;
  let knownSeconds = 0;
  let knownCharacters = 0;
  let totalCharacters = 0;

  chunks.forEach((chunk, index) => {
    const characters = chunk.rawText.trim().length;
    totalCharacters += characters;
    const seconds = durations[index];
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return;
    completed++;
    knownSeconds += seconds;
    knownCharacters += characters;
  });

  const complete = chunks.length > 0 && completed === chunks.length;
  const seconds = complete
    ? knownSeconds
    : knownCharacters > 0 ? knownSeconds * totalCharacters / knownCharacters : null;
  return { completed, complete, seconds };
}

export function formatScreenplayRuntime(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const remaining = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remaining}` : `${minutes}:${remaining}`;
}
