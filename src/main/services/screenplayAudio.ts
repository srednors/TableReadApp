import { platform } from '../../tauri/platform';

const WAV_HEADER_BYTES = 44;

type PcmFormat = { sampleRate: number; numChannels: number };

export function getAudioDuration(filePath: string): Promise<number | null> {
  return platform.getAudioDuration(filePath);
}

export function createPcmWavHeader(format: PcmFormat, dataSize: number): Uint8Array {
  const header = new Uint8Array(WAV_HEADER_BYTES);
  const view = new DataView(header.buffer);
  const blockAlign = format.numChannels * 2;
  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      header[offset + i] = value.charCodeAt(i);
    }
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, format.numChannels, true);
  view.setUint32(24, format.sampleRate, true);
  view.setUint32(28, format.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);
  return header;
}

/** Streams the PCM payloads in screenplay order and publishes only a complete WAV. */
export function exportScreenplayWav(sourcePaths: string[], destination: string, stop?: AbortSignal): Promise<void> {
  return platform.exportScreenplayWav(sourcePaths, destination, stop);
}
