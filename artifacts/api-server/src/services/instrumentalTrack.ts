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

export function renderInstrumentalTrack(input: {
  durationSeconds?: number;
  mood?: TrackMood;
}): Buffer {
  const duration = Math.min(60, Math.max(12, Math.round(input.durationSeconds ?? 24)));
  const mood: TrackMood = input.mood && PROGRESSIONS[input.mood] ? input.mood : "calm";
  const chords = PROGRESSIONS[mood];
  const totalSamples = duration * SAMPLE_RATE;
  const samples = new Float32Array(totalSamples * 2);
  const segment = duration / chords.length;
  const arpNotes = [0, 1, 2, 3, 2, 1];

  for (let index = 0; index < totalSamples; index += 1) {
    const t = index / SAMPLE_RATE;
    const chordIndex = Math.min(chords.length - 1, Math.floor(t / segment));
    const chord = chords[chordIndex]!;
    const local = t - chordIndex * segment;

    // Envelope do pad: ataque suave, sustain, release no fim do segmento.
    const attack = Math.min(1, local / 1.2);
    const release = Math.min(1, Math.max(0, (segment - local) / 1.4));
    const padEnv = Math.min(attack, release) * 0.5;

    let left = 0;
    let right = 0;
    for (let voice = 0; voice < chord.length; voice += 1) {
      const freq = chord[voice]!;
      const detune = 1 + (voice % 2 === 0 ? 0.0015 : -0.0015);
      const pan = 0.5 + (voice - 1.5) * 0.15;
      const wave = Math.sin(2 * Math.PI * freq * detune * t) * 0.6
        + Math.sin(2 * Math.PI * freq * 2 * detune * t) * 0.08;
      left += wave * padEnv * (1 - pan);
      right += wave * padEnv * pan;
    }

    // Baixo suave na fundamental.
    const bass = Math.sin(2 * Math.PI * chord[0]! * 0.5 * t) * 0.16 * padEnv;

    // Arpejo: nota curta a cada 0.55s com decaimento exponencial.
    const arpStep = Math.floor(local / 0.55) % arpNotes.length;
    const arpTime = local - Math.floor(local / 0.55) * 0.55;
    const arpEnv = Math.exp(-arpTime * 4.5) * 0.14;
    const arpFreq = chord[arpNotes[arpStep]!]! * 2;
    const arp = Math.sin(2 * Math.PI * arpFreq * t) * arpEnv;

    const fadeIn = Math.min(1, t / 1.0);
    const fadeOut = Math.min(1, (duration - t) / 1.5);
    const master = Math.min(fadeIn, fadeOut);

    const l = (left + bass + arp * (1 - 0.2)) * master * 0.8;
    const r = (right + bass + arp * (1 + 0.2)) * master * 0.8;
    samples[index * 2] = Math.max(-1, Math.min(1, l));
    samples[index * 2 + 1] = Math.max(-1, Math.min(1, r));
  }

  const pcm = Buffer.alloc(totalSamples * 4);
  for (let index = 0; index < totalSamples * 2; index += 1) {
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[index]! * 32767))), index * 2);
  }
  return Buffer.concat([writeWavHeader(pcm.length), pcm]);
}
