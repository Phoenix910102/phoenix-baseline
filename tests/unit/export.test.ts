import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildAnalysisZip, importAnalysisZip } from "../../src/lib/export";
import { syntheticSession } from "../fixtures";

const bytesOf = (blob: Blob) => new Promise<Uint8Array>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(reader.error);
  reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
  reader.readAsArrayBuffer(blob);
});

describe("analysis package", () => {
  it("round-trips a valid package with checksums", async () => {
    const blob = await buildAnalysisZip(syntheticSession(), { includeAudio: false, includeKeystrokes: false });
    const imported = await importAnalysisZip(new File([blob], "analysis.zip", { type: "application/zip" }));
    expect(imported.manifest.sessionId).toBe("synthetic-session-001");
    expect(imported.modules["simple-reaction"]?.trials).toHaveLength(1);
  });

  it("rejects a modified package", async () => {
    const blob = await buildAnalysisZip(syntheticSession(), { includeAudio: false, includeKeystrokes: false });
    const files = unzipSync(await bytesOf(blob));
    files["modules.json"] = strToU8("{}");
    const modified = new File([zipSync(files)], "modified.zip", { type: "application/zip" });
    await expect(importAnalysisZip(modified)).rejects.toThrow("校驗失敗");
  });
});
