import { describe, expect, it } from "vitest";
import { renderInstrumentalTrack } from "./instrumentalTrack";

function pcmPeak(buffer: Buffer): number {
  let peak = 0;
  for (let index = 44; index + 1 < buffer.length; index += 2) {
    peak = Math.max(peak, Math.abs(buffer.readInt16LE(index)) / 32767);
  }
  return peak;
}

describe("trilha instrumental (v2)", () => {
  it("gera WAV estéreo 44.1 kHz com a duração pedida", () => {
    const buffer = renderInstrumentalTrack({ durationSeconds: 12, mood: "calm" });
    expect(buffer.subarray(0, 4).toString()).toBe("RIFF");
    expect(buffer.readUInt32LE(24)).toBe(44100);
    expect(buffer.readUInt16LE(22)).toBe(2);
    // 44 bytes de header + 12s * 44100 * 2 canais * 2 bytes
    expect(buffer.length).toBe(44 + 12 * 44100 * 4);
  });

  it("não estoura e tem headroom", () => {
    for (const mood of ["calm", "uplifting", "elegant"] as const) {
      const buffer = renderInstrumentalTrack({ durationSeconds: 12, mood });
      const peak = pcmPeak(buffer);
      expect(peak).toBeGreaterThan(0.2);
      expect(peak).toBeLessThanOrEqual(0.8);
    }
  });

  it("é determinística e muda por humor", () => {
    const a = renderInstrumentalTrack({ durationSeconds: 12, mood: "calm" });
    const b = renderInstrumentalTrack({ durationSeconds: 12, mood: "calm" });
    const c = renderInstrumentalTrack({ durationSeconds: 12, mood: "uplifting" });
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
  });

  it("respeita limites de duração e humor inválido", () => {
    const short = renderInstrumentalTrack({ durationSeconds: 1, mood: "calm" });
    expect(short.length).toBe(44 + 12 * 44100 * 4);
    const weird = renderInstrumentalTrack({ durationSeconds: 90, mood: "metal" as never });
    expect(weird.length).toBe(44 + 60 * 44100 * 4);
  });
});
