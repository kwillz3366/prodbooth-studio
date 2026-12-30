import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createDefaultProject, LOOP_LIBRARY } from '../src/data/presets';
import { getExpandedLoopCatalog } from '../src/data/samplePackGenerator';
import { exportNotesToMidiBlob, exportProjectToMidiBlob, parseMidiBytes } from '../src/audio/midiFileCodec';
import { audioBufferToMp3Blob } from '../src/audio/mp3Encoder';
import { extractVocalNoteBlobs, renderAutoTunedVocalBuffer } from '../src/audio/autoTuneEngine';
import {
  detectAudioTransients,
  extractSliceAudioBuffer,
  renderPitchAndTimeBuffer,
  sliceAudioBufferEqual,
  transcribeAudioBufferToMidi,
} from '../src/audio/dspProcessors';
import { splitAudioBufferIntoSixNeuralStems } from '../src/audio/neuralStemEngine';
import { audioEngine } from '../src/audio/audioEngine';
import { SampleChopperView } from '../src/components/SampleChopperView';
import { MixerView } from '../src/components/MixerView';
import { FxVocalRackView } from '../src/components/FxVocalRackView';
import { PianoRollView } from '../src/components/PianoRollView';
import { TimelineArrangement } from '../src/components/TimelineArrangement';
import { TopTransportBar } from '../src/components/TopTransportBar';
import { SocialMusicHubView } from '../src/components/SocialMusicHubView';
import { EcosystemHubView } from '../src/components/EcosystemHubView';
import { LoopLibraryView } from '../src/components/LoopLibraryView';
import { AiToolsView } from '../src/components/AiToolsView';

function createMockAudioContext(sr = 44100): AudioContext {
  return {
    sampleRate: sr,
    createBuffer(ch: number, len: number, rate: number) {
      const channels = Array.from({ length: ch }, () => new Float32Array(len));
      return {
        numberOfChannels: ch,
        length: len,
        sampleRate: rate,
        duration: len / rate,
        getChannelData: (c: number) => channels[c],
        copyToChannel: (src: Float32Array, c: number) => channels[c].set(src),
      } as unknown as AudioBuffer;
    },
  } as unknown as AudioContext;
}

async function runSuite() {
  const ctx = createMockAudioContext(44100);
  const project = createDefaultProject();

  // 1. Project & 496-loop catalog
  assert.ok(project.tracks.length >= 4, 'Starter project has >=4 tracks');
  const catalog = getExpandedLoopCatalog(LOOP_LIBRARY);
  assert.ok(catalog.length >= 490, `Loop catalog has ${catalog.length} >= 490 loops`);

  // 2. Standard MIDI (.mid) round-trip
  const projMid = exportProjectToMidiBlob(project);
  const projBytes = new Uint8Array(await projMid.arrayBuffer());
  assert.equal(String.fromCharCode(...projBytes.slice(0, 4)), 'MThd');
  const parsedProj = parseMidiBytes(projBytes);
  assert.ok(parsedProj.tracks.some((t) => t.notes.length > 0));

  const chordMid = exportNotesToMidiBlob(
    [
      { id: 'c1', pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 },
      { id: 'c2', pitch: 64, startBeat: 1, durationBeats: 1, velocity: 95 },
    ],
    120,
    'TestChord'
  );
  const parsedChord = parseMidiBytes(new Uint8Array(await chordMid.arrayBuffer()));
  assert.equal(parsedChord.tracks[0].notes.length, 2);

  // 3. 320 kbps MP3 Encoder
  const sine = ctx.createBuffer(2, 44100, 44100);
  for (let ch = 0; ch < 2; ch++) {
    const d = sine.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 44100);
  }
  const mp3 = audioBufferToMp3Blob(sine, 320);
  const mp3Bytes = new Uint8Array(await mp3.arrayBuffer());
  assert.ok(mp3Bytes.length > 10000);
  assert.equal(mp3Bytes[0], 0xff);
  assert.equal(mp3Bytes[1] & 0xe0, 0xe0);

  // 4. Auto-Tune Pro + Flex-Pitch blobs & manual per-note override
  const sharpA4 = ctx.createBuffer(1, 44100, 44100);
  const dA4 = sharpA4.getChannelData(0);
  for (let i = 0; i < dA4.length; i++) dA4[i] = 0.6 * Math.sin((2 * Math.PI * 452 * i) / 44100);
  const tuned = renderAutoTunedVocalBuffer(ctx, sharpA4, {
    strength: 100,
    retuneSpeedMs: 0,
    humanize: 0,
    formantShift: 0,
    globalKey: 'C',
    globalScale: 'Major',
  });
  const blobs = extractVocalNoteBlobs(tuned.telemetry);
  assert.ok(blobs.length >= 1 && blobs[0].noteName === 'A4');

  const shifted = renderAutoTunedVocalBuffer(ctx, sharpA4, {
    strength: 100,
    retuneSpeedMs: 0,
    humanize: 0,
    formantShift: 0,
    globalKey: 'C',
    globalScale: 'Major',
    noteOverrides: [{ id: 'ov', startSec: 0, endSec: 1, semitoneOffset: 2 }],
  });
  const midPt = shifted.telemetry[Math.floor(shifted.telemetry.length / 2)];
  assert.ok(Math.abs(midPt.correctedMidi - 71) < 0.25);

  // 5. MPC Sample Chopper DSP
  const drumLoop = ctx.createBuffer(2, 44100 * 2, 44100);
  for (let hit = 0; hit < 4; hit++) {
    const startSample = hit * 22050 + 500;
    for (let k = 0; k < 2500; k++) {
      const env = Math.exp(-k / 450);
      const val = 0.85 * env * Math.sin((2 * Math.PI * 180 * k) / 44100);
      drumLoop.getChannelData(0)[startSample + k] = val;
      drumLoop.getChannelData(1)[startSample + k] = val;
    }
  }
  const transientSlices = detectAudioTransients(drumLoop, 0.7, 16);
  assert.ok(transientSlices.length >= 3, `Detected ${transientSlices.length} transients`);
  const equalSlices = sliceAudioBufferEqual(drumLoop, 8);
  assert.equal(equalSlices.length, 8);
  const slicedBuf = extractSliceAudioBuffer(ctx, drumLoop, equalSlices[0].startSec, equalSlices[0].endSec);
  assert.ok(slicedBuf.length > 1000);

  // 6. OLA Pitch/Time-Stretch & Audio-to-MIDI
  const stretched = renderPitchAndTimeBuffer(ctx, sine, 0, 1.5);
  assert.ok(Math.abs(stretched.length - Math.round(44100 * 1.5)) < 10);
  const midiOut = transcribeAudioBufferToMidi(sharpA4, 120, 'C', 'Major');
  assert.ok(midiOut.length >= 1);

  // 7. 6-Stem STFT-HPSS
  const stems = await splitAudioBufferIntoSixNeuralStems(ctx, drumLoop);
  assert.ok(stems.vocals && stems.drums && stems.bass && stems.guitar && stems.piano && stems.other);

  // 8. Automation Interpolation & Overlap Crossfade
  const autoTrack = {
    ...project.tracks[0],
    automation: [
      { id: 'a1', param: 'volume' as const, beat: 0, value: 0.25 },
      { id: 'a2', param: 'volume' as const, beat: 4, value: 0.75 },
    ],
    clips: [
      { id: 'c1', trackId: project.tracks[0].id, name: 'A', startBeat: 0, durationBeats: 4, color: '#fff', kind: 'audio' as const, fadeInBeats: 0, fadeOutBeats: 0 },
      { id: 'c2', trackId: project.tracks[0].id, name: 'B', startBeat: 3, durationBeats: 4, color: '#fff', kind: 'audio' as const, fadeInBeats: 0, fadeOutBeats: 0 },
    ],
  };
  const v = audioEngine.evaluateTrackAutomation(autoTrack, 'volume', 2);
  assert.ok(v !== null && Math.abs(v - 0.5) < 0.01);
  assert.equal(audioEngine.getEffectiveClipFades(autoTrack, autoTrack.clips[0]).fadeOutBeats, 1);

  // 8b. Left-Only USB Interface Recording -> Centered Mono Normalization
  const leftOnlyBuf = ctx.createBuffer(2, 4410, 44100);
  const lCh = leftOnlyBuf.getChannelData(0);
  for (let i = 0; i < lCh.length; i++) lCh[i] = 0.75 * Math.sin((2 * Math.PI * 220 * i) / 44100);
  const normalizedMono = (audioEngine as unknown as {
    normalizeMonoCenteredBuffer: (c: AudioContext, b: AudioBuffer, f: boolean) => AudioBuffer;
  }).normalizeMonoCenteredBuffer(ctx, leftOnlyBuf, false);
  assert.equal(normalizedMono.numberOfChannels, 1, 'Left-only stereo recording centered to 1-ch Mono');
  assert.ok(Math.abs(normalizedMono.getChannelData(0)[100] - lCh[100]) < 1e-5, 'Active channel level preserved 1:1');

  // 9. SSR UI Sanity Check across key DAW views
  const noop = () => {};
  const views = [
    React.createElement(TopTransportBar, {
      project,
      isProSubscriber: false,
      onOpenProCheckout: noop,
      isPlaying: false,
      isRecording: false,
      playheadBeat: 0,
      canUndo: false,
      canRedo: false,
      undoCount: 0,
      lastSavedText: 'Saved',
      masterLevel: 0,
      isExporting: false,
      onTogglePlay: noop,
      onStop: noop,
      onRewind: noop,
      onToggleRecord: noop,
      onUndo: noop,
      onRedo: noop,
      onManualSave: noop,
      onExportWav: noop,
      onUpdateProject: noop,
    }),
    React.createElement(TimelineArrangement, {
      project,
      playheadBeat: 0,
      selectedTrackId: project.tracks[0].id,
      selectedClipId: null,
      copiedClip: null,
      onSelectTrack: noop,
      onSelectClip: noop,
      onSeek: noop,
      onAddTrack: noop,
      onDuplicateTrack: noop,
      onUpdateTrack: noop,
      onDeleteTrack: noop,
      onAddMidiClip: noop,
      onAddPatternClip: noop,
      onUploadAudioToTrack: noop,
      onImportInstrumental: noop,
      isProSubscriber: false,
      onUpdateClip: noop,
      onReverseAudioClip: noop,
      onSplitClipAtPlayhead: noop,
      onDuplicateClip: noop,
      onCopyClip: noop,
      onPasteClip: noop,
      onDeleteClip: noop,
      onUpdateLoopRange: noop,
      onAddTempoPoint: noop,
      onRemoveTempoPoint: noop,
    }),
    React.createElement(SampleChopperView, { project, onInsertChoppedTrack: noop, onNotify: noop }),
    React.createElement(MixerView, {
      project,
      selectedTrackId: project.tracks[0].id,
      masterLevel: 0,
      isPlaying: false,
      onSelectTrack: noop,
      onOpenFxRack: noop,
      onExportStem: noop,
      onUpdateTrack: noop,
      onUpdateProject: noop,
    }),
    React.createElement(FxVocalRackView, {
      project,
      brandName: 'ProdBooth',
      selectedTrack: project.tracks[0],
      isProSubscriber: false,
      ownedChainIds: [],
      onToggleProSubscription: noop,
      onBuyProChain: noop,
      onUpdateTrack: noop,
      onUpdateProject: noop,
      onNotify: noop,
    }),
    React.createElement(PianoRollView, {
      project,
      selectedTrack: project.tracks[1],
      selectedClip: project.tracks[1].clips[0] ?? null,
      onUpdateClip: noop,
      onUpdateProject: noop,
      onCreateMidiClipOnTrack: noop,
    }),
    React.createElement(SocialMusicHubView, {
      project,
      brandName: 'ProdBooth',
      playheadBeat: 0,
      onAddComment: noop,
      onForkBeatToStudio: noop,
      onNotify: noop,
    }),
    React.createElement(EcosystemHubView, {
      mode: 'distribute',
      brandName: 'ProdBooth',
      project,
      playheadBeat: 0,
      onAddComment: noop,
      onForkBeatToStudio: noop,
      onNotify: noop,
    }),
    React.createElement(LoopLibraryView, { project, onAddLoopToProject: noop }),
    React.createElement(AiToolsView, {
      project,
      onInsertGeneratedBeat: noop,
      onInsertStemTracks: noop,
      onApplyAiMaster: noop,
      onNotify: noop,
    }),
  ];

  for (let i = 0; i < views.length; i++) {
    const html = renderToString(views[i]);
    assert.ok(html.length > 50, `SSR view ${i} rendered non-empty HTML`);
  }

  console.log(`ALL 10 PRODBOOTH RELEASE SUITE CHECKS PASSED (${catalog.length} loops, ${views.length} views, DSP/MIDI/MP3/Chopper/Bus/Automation/MonoCenter)`);
}

runSuite().catch((err) => {
  console.error('Studio Suite Failed:', err);
  process.exit(1);
});
