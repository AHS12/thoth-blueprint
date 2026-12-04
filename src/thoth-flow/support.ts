/** Detects whether this device can run the GPU canvas with real hardware acceleration. */

export interface GpuSupport {
  /** True when WebGL2 works and is backed by a hardware GPU (integrated ones included). */
  available: boolean;
  reason: "ok" | "no-webgl2" | "software-renderer";
  /** Driver's renderer name when the browser exposes it, otherwise "". */
  renderer: string;
}

/**
 * Renderer names used when WebGL is emulated on the CPU. Browsers' own
 * `failIfMajorPerformanceCaveat` flag does not reliably catch these, so the
 * name is checked instead.
 */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render|warp/i;

let cached: GpuSupport | null = null;

export function detectGpuSupport(): GpuSupport {
  if (cached) return cached;
  let result: GpuSupport = { available: false, reason: "no-webgl2", renderer: "" };
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = String((info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? "");
      result = SOFTWARE_RENDERER.test(renderer)
        ? { available: false, reason: "software-renderer", renderer }
        : { available: true, reason: "ok", renderer };
      // The probe context is not needed again; give it back straight away.
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    // Treat any failure to create a context as "not available".
  }
  cached = result;
  return result;
}
