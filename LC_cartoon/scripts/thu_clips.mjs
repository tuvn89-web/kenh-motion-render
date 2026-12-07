// thử chuyển động: render cửa sổ N khung (cuối hoặc đầu clip) ở scale 0.5 — đo giây/khung, soát nhịp
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import fs from "node:fs"; import path from "node:path";
const [planPath, outDir, which, N = "150", scaleS = "0.5"] = process.argv.slice(2);
const plan = JSON.parse(fs.readFileSync(planPath, "utf8")), base = path.dirname(path.resolve(planPath));
fs.mkdirSync(outDir, { recursive: true });
const runDst = path.resolve("public", plan.run); fs.mkdirSync(path.dirname(runDst), { recursive: true }); fs.copyFileSync(path.resolve(base, plan.run_src), runDst);
const ENTRY = fs.existsSync("src/index-dao.ts") ? "src/index-dao.ts" : "src/index.ts";
const serveUrl = await bundle({ entryPoint: path.resolve(ENTRY), publicDir: path.resolve("public"), onProgress: () => {} });
const be = "/usr/bin/google-chrome", gl = "swangle", out = [];
for (const spec of which.split(",")) {
  const [id, where] = spec.split(":"); const c = plan.clips.find((x) => x.id === id); if (!c) continue;
  const props = { run: plan.run, year: c.year, frames: c.frames, cam: c.cam, light: c.light ?? "day", t: c.t ?? 0, ev: c.ev ?? [], mua: c.mua, luat: plan.luat ?? {} };
  const comp0 = await selectComposition({ serveUrl, id: "DaoClip", inputProps: props, chromiumOptions: { gl }, browserExecutable: be });
  const n = Math.min(+N, c.frames), a = where === "dau" ? 0 : c.frames - n, b = a + n - 1;
  const t0 = Date.now(); let tb = 0;
  await renderMedia({ composition: { ...comp0, durationInFrames: c.frames, props, defaultProps: props }, serveUrl, codec: "h264", crf: 20, x264Preset: "veryfast", scale: +scaleS,
    outputLocation: path.join(outDir, `${id}-${where}.mp4`), inputProps: props, frameRange: [a, b], muted: true, imageFormat: "jpeg", jpegQuality: 90, concurrency: 1,
    chromiumOptions: { gl }, browserExecutable: be, timeoutInMilliseconds: 600000, onStart: () => { tb = Date.now(); } });
  const s = (Date.now() - t0) / 1000; out.push({ id, where, n, giay: +s.toFixed(1), giay_khung: +(s / n).toFixed(2) }); console.log("XONG", JSON.stringify(out[out.length - 1]));
}
fs.writeFileSync(path.join(outDir, "do.json"), JSON.stringify(out, null, 1));
