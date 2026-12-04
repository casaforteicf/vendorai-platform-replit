/**
 * Trilha instrumental gerada localmente (sem provedor externo): pads em
 * progressão de acordes + arpejo suave + baixo, renderizados em WAV 44.1 kHz.
 *
 * Não é "música por IA" — é uma cama instrumental determinística e livre de
 * licença, para o usuário ter trilha mesmo sem provedor de música configurado.
 */

export type TrackMood = "calm" | "uplifting" | "elegant";

const SAMPLE_RATE = 44100;

const PROGRESSIONS: Record<TrackMood, number[][]> = {
  calm: [
    [130.81, 164.81, 196.0, 246.94], // C3 E3 G3 B3
    [110.0, 130.81, 164.81, 196.0],  // A2 C3 E3 G3
    [87.31, 110.0, 130.81, 164.81],  // F2 A2 C3 E3
    [98.0, 123.47, 146.83, 174.61],  // G2 B2 D3 F3
  ],
  uplifting: [
    [130.81, 164.81, 196.0, 261.63],
    [98.0, 123.47, 146.83, 196.0],
    [110.0, 130.81, 164.81, 220.0],
    [87.31, 110.0, 130.81, 174.61],
  ],
  elegant: [
    [146.83, 174.61, 220.0, 261.63], // D3 F3 A3 C4
    [130.81, 164.81, 196.0, 246.94],
    [110.0, 130.81, 164.81, 220.0],
    [98.0, 123.47, 146.83, 196.0],
  ],
};

function writeWavHeader(dataLength: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataLength, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataLength, 40);
  return header;
}

type NoteKind = "pad" | "pluck" | "bass" | "kick";

interface NoteEvent {
  start: number;
  duration: number;
  freq: number;
  gain: number;
  pan: number;
  kind: NoteKind;
}

function envelope(kind: NoteKind, time: number, duration: number): number {
  if (time < 0 || time > duration) return 0;
  if (kind === "pad") {
    const attack = Math.min(1, time / 1.1);
    const release = Math.min(1, (duration - time) / 1.3);
    return Math.min(attack, release);
  }
  if (kind === "pluck") return Math.exp(-time * 5.2);
  if (kind === "bass") return Math.exp(-time * 2.4) * Math.min(1, time / 0.02);
  return Math.exp(-time * 16) * Math.min(1, time / 0.004);
}

function voiceSample(event: NoteEvent, time: number): number {
  const t = time;
  if (event.kind === "kick") {
    const sweep = 46 + 64 * Math.exp(-t * 18);
    return Math.sin(2 * Math.PI * sweep * t) * 0.9;
  }
  if (event.kind === "pad") {
    // Três osciladores levemente desafinados + 2ª harmônica discreta: pad largo.
    const detunes = [0.9988, 1, 1.0016];
    let value = 0;
    for (const detune of detunes) {
      const base = event.freq * detune;
      value += Math.sin(2 * Math.PI * base * t) * 0.55
        + Math.sin(2 * Math.PI * base * 2 * t) * 0.07
        + Math.sin(2 * Math.PI * base * 3 * t) * 0.025;
    }
    return (value / detunes.length);
  }
  if (event.kind === "pluck") {
    return Math.sin(2 * Math.PI * event.freq * t) * 0.8
      + Math.sin(2 * Math.PI * event.freq * 2 * t) * 0.18
      + Math.sin(2 * Math.PI * event.freq * 3 * t) * 0.06;
  }
  return Math.sin(2 * Math.PI * event.freq * t) * 0.85
    + Math.sin(2 * Math.PI * event.freq * 2 * t) * 0.12;
}

function buildEvents(mood: TrackMood, chords: number[][], duration: number): NoteEvent[] {
  const segment = duration / chords.length;
  const events: NoteEvent[] = [];
  const arpOrder = [0, 2, 1, 3, 2, 1, 3, 0];
  const arpStep = mood === "uplifting" ? segment / 8 : segment / 6;

  chords.forEach((chord, chordIndex) => {
    const base = chordIndex * segment;
    for (let voice = 0; voice < chord.length; voice += 1) {
      events.push({
        start: base,
        duration: segment + 0.6,
        freq: chord[voice]!,
        gain: 0.16,
        pan: 0.5 + (voice - (chord.length - 1) / 2) * 0.22,
        kind: "pad",
      });
    }
    events.push({ start: base, duration: Math.min(1.6, segment), freq: chord[0]! / 2, gain: 0.34, pan: 0.5, kind: "bass" });
    events.push({ start: base + segment / 2, duration: Math.min(1.2, segment / 2), freq: chord[0]! / 2, gain: 0.22, pan: 0.5, kind: "bass" });

    for (let step = 0; step < Math.floor(segment / arpStep); step += 1) {
      const tone = chord[arpOrder[step % arpOrder.length]! % chord.length]!;
      events.push({
        start: base + step * arpStep,
        duration: Math.min(1.1, arpStep * 3),
        freq: tone * 2,
        gain: 0.09,
        pan: 0.5 + (step % 2 === 0 ? 0.18 : -0.18),
        kind: "pluck",
      });
    }

    if (mood !== "calm") {
      events.push({ start: base, duration: 0.4, freq: 55, gain: mood === "uplifting" ? 0.3 : 0.2, pan: 0.5, kind: "kick" });
      events.push({ start: base + segment / 2, duration: 0.4, freq: 55, gain: mood === "uplifting" ? 0.24 : 0.16, pan: 0.5, kind: "kick" });
    }
  });

  return events;
}

export function renderInstrumentalTrack(input: {
  durationSeconds?: number;
  mood?: TrackMood;
}): Buffer {
  const duration = Math.min(60, Math.max(12, Math.round(input.durationSeconds ?? 24)));
  const mood: TrackMood = input.mood && PROGRESSIONS[input.mood] ? input.mood : "calm";
  const totalSamples = duration * SAMPLE_RATE;
  const dry = new Float32Array(totalSamples * 2);
  const events = buildEvents(mood, PROGRESSIONS[mood], duration);

  for (const event of events) {
    const startSample = Math.max(0, Math.floor(event.start * SAMPLE_RATE));
    const endSample = Math.min(totalSamples, Math.ceil((event.start + event.duration) * SAMPLE_RATE));
    const leftGain = Math.cos((event.pan ?? 0.5) * Math.PI / 2) * event.gain;
    const rightGain = Math.sin((event.pan ?? 0.5) * Math.PI / 2) * event.gain;
    for (let index = startSample; index < endSample; index += 1) {
      const time = index / SAMPLE_RATE - event.start;
      const env = envelope(event.kind, time, event.duration);
      if (env <= 0) continue;
      const value = voiceSample(event, time) * env;
      dry[index * 2] += value * leftGain;
      dry[index * 2 + 1] += value * rightGain;
    }
  }

  // Reverb curto (combs em paralelo + allpass), para o pad não soar "seco".
  const combDelays = [Math.round(0.037 * SAMPLE_RATE), Math.round(0.051 * SAMPLE_RATE)];
  const allpassDelay = Math.round(0.013 * SAMPLE_RATE);
  const wet = new Float32Array(totalSamples * 2);
  for (const delay of combDelays) {
    const bufferL = new Float32Array(delay);
    const bufferR = new Float32Array(delay);
    for (let index = 0; index < totalSamples; index += 1) {
      const write = index % delay;
      const readL = bufferL[write]!;
      const readR = bufferR[write]!;
      bufferL[write] = (dry[index * 2]! + readL * 0.32);
      bufferR[write] = (dry[index * 2 + 1]! + readR * 0.32);
      wet[index * 2] += readL * 0.5;
      wet[index * 2 + 1] += readR * 0.5;
    }
  }
  const apL = new Float32Array(allpassDelay);
  const apR = new Float32Array(allpassDelay);
  for (let index = 0; index < totalSamples; index += 1) {
    const write = index % allpassDelay;
    const readL = apL[write]!;
    const readR = apR[write]!;
    const inL = wet[index * 2]!;
    const inR = wet[index * 2 + 1]!;
    apL[write] = inL + readL * 0.4;
    apR[write] = inR + readR * 0.4;
    wet[index * 2] = readL - inL * 0.4;
    wet[index * 2 + 1] = readR - inR * 0.4;
  }

  // Mixagem, fade global e limiter suave (tanh) para não estourar.
  const out = new Float32Array(totalSamples * 2);
  let peak = 0;
  for (let index = 0; index < totalSamples; index += 1) {
    const time = index / SAMPLE_RATE;
    const fadeIn = Math.min(1, time / 0.8);
    const fadeOut = Math.min(1, (duration - time) / 1.6);
    const master = Math.max(0, Math.min(fadeIn, fadeOut));
    for (let channel = 0; channel < 2; channel += 1) {
      const dryValue = dry[index * 2 + channel]!;
      const wetValue = wet[index * 2 + channel]!;
      const mixed = (dryValue * 0.82 + wetValue * 0.26) * master;
      const limited = Math.tanh(mixed * 1.15) * 0.92;
      out[index * 2 + channel] = limited;
      const abs = Math.abs(limited);
      if (abs > peak) peak = abs;
    }
  }

  // Normaliza para ~ -3 dBFS preservando headroom.
  const normalize = peak > 0 ? 0.72 / peak : 1;
  const pcm = Buffer.alloc(totalSamples * 4);
  for (let index = 0; index < totalSamples * 2; index += 1) {
    const value = Math.max(-1, Math.min(1, out[index]! * normalize));
    pcm.writeInt16LE(Math.round(value * 32767), index * 2);
  }
  return Buffer.concat([writeWavHeader(pcm.length), pcm]);
}
