import type { DeviceProfile, InputProfile } from "../types";

const browserName = (userAgent: string) => {
  if (/Edg\//.test(userAgent)) return "Microsoft Edge";
  if (/Chrome\//.test(userAgent)) return "Chrome";
  if (/Safari\//.test(userAgent) && !/Chrome\//.test(userAgent)) return "Safari";
  if (/Firefox\//.test(userAgent)) return "Firefox";
  return "Unknown browser";
};

const osName = (userAgent: string) => {
  if (/Mac OS X/.test(userAgent)) return "macOS";
  if (/Windows/.test(userAgent)) return "Windows";
  if (/Android/.test(userAgent)) return "Android";
  if (/iPhone|iPad/.test(userAgent)) return "iOS/iPadOS";
  if (/Linux/.test(userAgent)) return "Linux";
  return "Unknown OS";
};

export const captureDeviceProfile = (
  inputProfile: InputProfile,
  estimatedRefreshHz: number | null = null,
  refreshSampleCount = estimatedRefreshHz === null ? 0 : 45,
): DeviceProfile => {
  const userAgent = typeof navigator === "undefined" ? "unknown" : navigator.userAgent;
  return {
    id: crypto.randomUUID(),
    capturedAt: new Date().toISOString(),
    browser: browserName(userAgent),
    os: osName(userAgent),
    userAgent,
    screenWidth: typeof screen === "undefined" ? 0 : screen.width,
    screenHeight: typeof screen === "undefined" ? 0 : screen.height,
    devicePixelRatio:
      typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
    estimatedRefreshHz,
    refreshEstimateMethod:
      estimatedRefreshHz === null ? null : "raf-median-v1",
    refreshSampleCount,
    inputProfile,
  };
};
