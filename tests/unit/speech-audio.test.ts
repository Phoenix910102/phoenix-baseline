import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  adaptiveVadCalibration,
  clippingRatioFromTimeDomain,
  codecFromMimeType,
  createAudioMonitor,
  extensionFromAudioMimeType,
  isVoiceActivityCandidate,
  rmsFromTimeDomain,
} from "../../src/lib/audio";

describe("speech audio measurement helpers", () => {
  it("derives an adaptive, explicitly candidate-only VAD threshold", () => {
    const calibration = adaptiveVadCalibration([0.01, 0.011, 0.01, 0.012]);
    expect(calibration).toMatchObject({
      noiseFloorRms: 0.0105,
      sampleCount: 4,
      algorithmVersion: "median-mad-v1",
    });
    expect(calibration.thresholdRms).toBeGreaterThan(calibration.noiseFloorRms);
    expect(isVoiceActivityCandidate(calibration.thresholdRms, calibration)).toBe(false);
    expect(isVoiceActivityCandidate(calibration.thresholdRms + 0.01, calibration)).toBe(true);
  });

  it("measures RMS and clipping without treating silence as speech", () => {
    expect(rmsFromTimeDomain(new Uint8Array([128, 128, 128, 128]))).toBe(0);
    expect(clippingRatioFromTimeDomain(new Uint8Array([0, 128, 255, 128]))).toBe(0.5);
  });

  it("extracts codecs and safe audio extensions", () => {
    expect(codecFromMimeType('audio/webm;codecs="opus"')).toBe("opus");
    expect(extensionFromAudioMimeType("audio/mp4;codecs=mp4a.40.2")).toBe("m4a");
    expect(extensionFromAudioMimeType("audio/ogg;codecs=opus")).toBe("ogg");
  });

  it("disconnects nodes and closes the AudioContext exactly once", async () => {
    const source = { connect: vi.fn(), disconnect: vi.fn() };
    const analyser = {
      fftSize: 0,
      disconnect: vi.fn(),
      getByteTimeDomainData: vi.fn((values: Uint8Array) => values.fill(128)),
    };
    const close = vi.fn(async () => undefined);
    class FakeAudioContext {
      state: AudioContextState = "running";
      resume = vi.fn(async () => undefined);
      createMediaStreamSource = vi.fn(() => source);
      createAnalyser = vi.fn(() => analyser);
      close = async () => {
        this.state = "closed";
        await close();
      };
    }
    Object.defineProperty(globalThis, "AudioContext", {
      value: FakeAudioContext,
      configurable: true,
    });
    const monitor = await createAudioMonitor({} as MediaStream);
    expect(monitor.read()).toEqual({ rms: 0, clippingRatio: 0 });
    await monitor.close();
    await monitor.close();
    expect(source.disconnect).toHaveBeenCalledOnce();
    expect(analyser.disconnect).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  describe("setup failure", () => {
    const close = vi.fn(async () => undefined);

    beforeEach(() => {
      close.mockClear();
      class FailingAudioContext {
        state: AudioContextState = "running";
        resume = vi.fn(async () => undefined);
        createMediaStreamSource = vi.fn(() => {
          throw new Error("no graph");
        });
        createAnalyser = vi.fn();
        close = async () => {
          this.state = "closed";
          await close();
        };
      }
      Object.defineProperty(globalThis, "AudioContext", {
        value: FailingAudioContext,
        configurable: true,
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("closes a context when graph creation throws", async () => {
      await expect(createAudioMonitor({} as MediaStream)).rejects.toThrow("no graph");
      expect(close).toHaveBeenCalledOnce();
    });
  });
});
