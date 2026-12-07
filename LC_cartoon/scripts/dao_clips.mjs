// dao_clips.mjs — LƯỢT 1 của video mô phỏng đảo: render mọi clip cảnh đảo của một tập (bundle MỘT lần).
//   node scripts/dao_clips.mjs <plan.json> [--gl angle|swangle] [--concurrency 1] [--crf 18] [--only S012,S020] [--frames-max 0] [--still]
//   Chia nhiều máy: --part i --parts n [--seg 600] → cắt clip dài thành đoạn ≤ seg khung, chia đều (LPT) cho n máy, máy i làm phần của nó.
//     Clip trọn → <file>.mp4 ; clip bị cắt → <file>__s<khung đầu 5 số>.mp4 (lượt 2 ghép lại bằng ffmpeg concat trước khi dùng).
// plan.json (do tools/dao_plan.py của máy sim-video sinh):
//   { "tap": "T01", "run_src": "<đường dẫn run json>", "run": "dao/T01/run.json", "out_dir": "<thư mục clip>",
//     "clips": [ { "id": "S012", "file": "S012-1a2b3c4d", "year": 600, "frames": 240, "cam": {...}, "light": "day" }, … ] }
// Ra: <out_dir>/<file>.mp4 + <file>.json (DAO_CAM: điểm nhìn, khoảng cách, toạ độ khu định cư — lượt 2 dùng để đặt nhãn).
// Clip đã có (mp4 + json) thì bỏ qua → chạy lại lệnh là chạy tiếp; sửa cảnh nào thì chỉ clip đó đổi tên (hash) và được render lại.
// Dòng "TIEN_DO <n>" cho trạm render đọc tiến độ. --still: chỉ chụp ảnh tĩnh đầu / giữa / cuối mỗi clip (soát nhanh).
import { bundle } from "@remotion/bundler";
// 06/12/2026: mặc định 1 luồng — 2 luồng (swiftshader) ở cảnh nặng (161 làng) cho khung lặp 3×3 hỏng; 1 luồng lại chỉ dựng làng một lần/clip.
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : d; };
const flag = (k) => argv.includes("--" + k);
const planPath = path.resolve(argv[0]);
const plan = JSON.parse(fs.readFileSync(planPath, "utf8"));
const base = path.dirname(planPath);
const GL = arg("gl", process.platform === "win32" ? "angle" : "swangle");
const CONC = +arg("concurrency", 1), CRF = +arg("crf", 18), FMAX = +arg("frames-max", 0), STILL = flag("still");
const ONLY = arg("only", "") ? new Set(arg("only", "").split(",")) : null;
const browserExecutable = fs.existsSync("/usr/bin/google-chrome") && process.platform !== "win32" ? "/usr/bin/google-chrome" : null;
const outDir = path.resolve(base, plan.out_dir); fs.mkdirSync(outDir, { recursive: true });

// chép run của tập vào public/ TRƯỚC khi bundle (bundle chép public/ vào gói)
const runDst = path.resolve("public", plan.run); fs.mkdirSync(path.dirname(runDst), { recursive: true });
if (plan.run_src) fs.copyFileSync(path.resolve(base, plan.run_src), runDst);

const t0 = Date.now();
const ENTRY = fs.existsSync(path.resolve("src/index-dao.ts")) ? "src/index-dao.ts" : "src/index.ts"; // gốc riêng cho đảo (tránh lỗi hai file chỉ khác hoa/thường trên Windows)
const serveUrl = await bundle({ entryPoint: path.resolve(ENTRY), publicDir: path.resolve("public"), onProgress: () => {} });
const clips = plan.clips.filter((c) => !ONLY || ONLY.has(c.id));
const comp0 = await selectComposition({ serveUrl, id: "DaoClip", inputProps: { run: plan.run, ...clips[0] }, chromiumOptions: { gl: GL }, browserExecutable });
console.log(`bundle ${((Date.now() - t0) / 1000).toFixed(0)} s · ${clips.length} clip · gl ${GL} · ${CONC} luồng`);

// đơn vị việc: cả clip, hoặc đoạn [a,b] của clip khi chia nhiều máy
const PART = arg("part", null), PARTS = +arg("parts", 1), SEG = +arg("seg", 600);
let units = clips.map((c) => ({ c, a: 0, b: (FMAX ? Math.min(FMAX, c.frames) : c.frames) - 1, name: c.file }));
if (PART !== null) {
  units = [];
  for (const c of clips) { const n = Math.ceil(c.frames / SEG); for (let k = 0; k < n; k++) { const a = Math.round((k * c.frames) / n), b = Math.round(((k + 1) * c.frames) / n) - 1; units.push({ c, a, b, name: n === 1 ? c.file : `${c.file}__s${String(a).padStart(5, "0")}` }); } }
  const load = Array(PARTS).fill(0), mine = []; // LPT: đoạn dài trước, đưa vào máy đang nhẹ nhất; chi phí = số khung + ~10 khung cho lần dựng làng
  for (const u of [...units].sort((x, y) => (y.b - y.a) - (x.b - x.a) || x.name.localeCompare(y.name))) { const i = load.indexOf(Math.min(...load)); load[i] += u.b - u.a + 1 + 10; if (i === +PART) mine.push(u); }
  units = mine.sort((x, y) => x.name.localeCompare(y.name));
  console.log(`máy ${PART}/${PARTS}: ${units.length} đoạn · ${units.reduce((s, u) => s + u.b - u.a + 1, 0)} khung (tải các máy ${Math.min(...load)}–${Math.max(...load)})`);
}
const todo = units.filter((u) => STILL || !(fs.existsSync(path.join(outDir, u.name + ".mp4")) && fs.existsSync(path.join(outDir, u.c.file + ".json"))));
const totalF = todo.reduce((s, u) => s + u.b - u.a + 1, 0);
let doneF = 0; const log = [];
for (const [k, u] of todo.entries()) {
  const c = u.c, frames = u.b - u.a + 1, seg = PART !== null;
  const props = { run: plan.run, year: c.year, frames: c.frames, cam: c.cam, light: c.light ?? "day", t: c.t ?? 0, ev: c.ev ?? [], mua: c.mua, luat: plan.luat ?? {} }; // v2 07/12: chủ đề cảnh + mùa + luật phe (cảnh động)
  const composition = { ...comp0, durationInFrames: seg ? c.frames : frames, props, defaultProps: props };
  let cam = null, dong = null;
  const onBrowserLog = (l) => { if (l.text.startsWith("DAO_CAM ")) cam = JSON.parse(l.text.slice(8)); else if (l.text.startsWith("DAO_DONG ")) dong = JSON.parse(l.text.slice(9)); else if (l.type === "error") console.log("  [trình duyệt]", l.text.slice(0, 240)); };
  const tc = Date.now();
  if (STILL) {
    for (const [nm, fr] of [["dau", 0], ["giua", Math.floor(frames / 2)], ["cuoi", frames - 1]]) {
      await renderStill({ composition, serveUrl, output: path.join(outDir, `${c.file}-${nm}.jpg`), frame: fr, inputProps: props, imageFormat: "jpeg", jpegQuality: 90,
        chromiumOptions: { gl: GL }, browserExecutable, timeoutInMilliseconds: 300000, onBrowserLog });
    }
  } else {
    for (let attempt = 1; ; attempt++) {
      try {
        await renderMedia({ composition, serveUrl, codec: "h264", crf: CRF, x264Preset: "veryfast", outputLocation: path.join(outDir, u.name + ".mp4"),
          inputProps: props, ...(seg ? { frameRange: [u.a, u.b] } : {}), muted: true, imageFormat: "jpeg", jpegQuality: 92, concurrency: CONC, chromiumOptions: { gl: GL }, browserExecutable,
          timeoutInMilliseconds: 300000, onBrowserLog,
          onProgress: ({ renderedFrames }) => { const pct = Math.round(((doneF + renderedFrames) / totalF) * 100); if (pct !== log.pct) { log.pct = pct; console.log("TIEN_DO " + pct); } } });
        break;
      } catch (e) {
        console.log(`✗ ${c.id} lần ${attempt}: ${String(e.message || e).slice(0, 240)}`);
        if (attempt >= 3) process.exit(1);
      }
    }
  }
  if (cam) fs.writeFileSync(path.join(outDir, c.file + ".json"), JSON.stringify({ id: c.id, year: c.year, frames: c.frames, cam: c.cam, ...cam, ...(dong ? { dong } : {}) }));
  doneF += frames;
  const s = (Date.now() - tc) / 1000;
  log.push({ id: c.id, file: u.name, frames, s: +s.toFixed(1), s_per_frame: +(s / frames).toFixed(3), build_ms: cam?.info?.ms });
  console.log(`✓ ${k + 1}/${todo.length} ${c.id}${u.name !== c.file ? " [" + u.a + "-" + u.b + "]" : ""} năm ${c.year} · ${frames} khung · ${s.toFixed(0)} s (${(s / frames).toFixed(2)} s/khung) · dựng làng ${cam?.info?.ms ?? "?"} ms`);
}
fs.writeFileSync(path.join(outDir, `_dao-clips-log-${Date.now()}.json`), JSON.stringify({ gl: GL, concurrency: CONC, clips: log, total_s: (Date.now() - t0) / 1000 }, null, 1));
console.log(`XONG ${todo.length} clip trong ${((Date.now() - t0) / 60000).toFixed(1)} phút`);
