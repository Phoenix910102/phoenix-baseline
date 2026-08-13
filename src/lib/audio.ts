import { median, medianAbsoluteDeviation } from "./time";

export const SPEECH_CALIBRATION_MS = 2_500;
export const DEFAULT_VAD_THRESHOLD_RMS = 0.035;

export type AudioFrameMeasurement = {
  rms: number;
  clippingRatio: number;
};

export type AdaptiveVadCalibration = {
  noiseFloorRms: number;
  thresholdRms: number;
  sampleCount: number;
  algorithmVersion: "median-mad-v1";
};

export type AudioMonitor = {
  context: AudioContext;
  read: () => AudioFrameMeasurement;
  close: () => Promise<void>;
};

const round = (value: number, digits = 6) =>
  Number(value.toFixed(digits));

export const rmsFromTimeDomain = (values: Uint8Array) => {
  if (!values.length) return 0;
  const sum = values.reduce((total, value) => {
    const normalized = (value - 128) / 128;
    return total + normalized * normalized;
  }, 0);
  return Math.sqrt(sum / values.length);
};

export const clippingRatioFromTimeDomain = (values: Uint8Array) => {
  if (!values.length) return 0;
  const clipped = values.reduce(
    (total, value) => total + (value <= 1 || value >= 254 ? 1 : 0),
    0,
  );
  return clipped / values.length;
};

export const adaptiveVadCalibration = (
  samples: number[],
): AdaptiveVadCalibration => {
  if (!samples.length)
    return {
      noiseFloorRms: 0,
      thresholdRms: DEFAULT_VAD_THRESHOLD_RMS,
      sampleCount: 0,
      algorithmVersion: "median-mad-v1",
    };
  const noiseFloorRms = median(samples);
  const mad = medianAbsoluteDeviation(samples);
  const thresholdRms = Math.min(
    0.35,
    Math.max(
      0.012,
      noiseFloorRms * 2.5,
      noiseFloorRms + Math.max(0.012, mad * 4),
    ),
  );
  return {
    noiseFloorRms: round(noiseFloorRms),
    thresholdRms: round(thresholdRms),
    sampleCount: samples.length,
    algorithmVersion: "median-mad-v1",
  };
};

export const isVoiceActivityCandidate = (
  rms: number,
  calibration: Pick<AdaptiveVadCalibration, "thresholdRms">,
) => rms > calibration.thresholdRms;

export const codecFromMimeType = (mimeType: string | null) => {
  if (!mimeType) return null;
  const match = /codecs?\s*=\s*["']?([^;"']+)/i.exec(mimeType);
  return match?.[1]?.trim() ?? null;
};

export const extensionFromAudioMimeType = (mimeType: string | null) => {
  const normalized = mimeType?.toLowerCase() ?? "";
  if (normalized.includes("ogg")) return "ogg";
  if (normalized.includes("mp4") || normalized.includes("m4a")) return "m4a";
  if (normalized.includes("wav")) return "wav";
  if (normalized.includes("mpeg")) return "mp3";
  return "webm";
};

export const createAudioMonitor = async (
  mediaStream: MediaStream,
): Promise<AudioMonitor> => {
  const context = new AudioContext();
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  try {
    if (context.state === "suspended") await context.resume();
    source = context.createMediaStreamSource(mediaStream);
    analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
  } catch (error) {
    if (context.state !== "closed") await context.close();
    throw error;
  }
  const connectedSource = source;
  const connectedAnalyser = analyser;
  const values = new Uint8Array(connectedAnalyser.fftSize);
  let closed = false;

  return {
    context,
    read: () => {
      connectedAnalyser.getByteTimeDomainData(values);
      return {
        rms: rmsFromTimeDomain(values),
        clippingRatio: clippingRatioFromTimeDomain(values),
      };
    },
    close: async () => {
      if (closed) return;
      closed = true;
      try {
        connectedSource.disconnect();
      } catch {
        // A browser may already have disconnected a node after its track ended.
      }
      try {
        connectedAnalyser.disconnect();
      } catch {
        // Closing the graph remains best-effort; closing the context is mandatory.
      }
      if (context.state !== "closed") await context.close();
    },
  };
};
