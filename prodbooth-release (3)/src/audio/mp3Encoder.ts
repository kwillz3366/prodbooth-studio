import { Mp3Encoder } from '@breezystack/lamejs';

/**
 * Pure-JS 320 kbps Stereo MP3 Encoder from any Web Audio AudioBuffer.
 * Runs 100% client-side with zero WASM/network requirement.
 */
export function audioBufferToMp3Blob(buffer: AudioBuffer, kbps = 320): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);

  const floatToInt16 = (f32: Float32Array): Int16Array => {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
      const s = Math.max(-1, Math.min(1, f32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  };

  const left = floatToInt16(buffer.getChannelData(0));
  const right = numChannels > 1 ? floatToInt16(buffer.getChannelData(1)) : left;

  const mp3Chunks: Uint8Array[] = [];
  const blockSize = 1152;
  for (let i = 0; i < left.length; i += blockSize) {
    const lSlice = left.subarray(i, i + blockSize);
    const rSlice = right.subarray(i, i + blockSize);
    const encoded =
      numChannels === 1 ? encoder.encodeBuffer(lSlice) : encoder.encodeBuffer(lSlice, rSlice);
    if (encoded.length > 0) mp3Chunks.push(new Uint8Array(encoded));
  }
  const flushed = encoder.flush();
  if (flushed.length > 0) mp3Chunks.push(new Uint8Array(flushed));

  return new Blob(mp3Chunks as BlobPart[], { type: 'audio/mpeg' });
}
