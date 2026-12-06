// render.mjs — dựng video theo TỪNG KHÚC (mỗi khúc một trình duyệt mới) để tránh treo GPU khi render dài,
// có canh chừng: khúc nào đứng im quá 90 giây thì huỷ và chạy lại. Cuối cùng nối khúc + trộn tiếng bằng ffmpeg.
//   node tools/render.mjs --out out/video.mp4 [--chunk 600] [--gl swiftshader] [--browser /usr/bin/google-chrome] [--concurrency 2] [--crf 20] [--frames 0-299]
//        [--lufs -14] [--tp -1] [--public <thư mục dữ liệu tập, mặc định public>]
//   Chia nhiều máy (v6c): --part i --parts n → chỉ render phần i/n của video, KHÔNG tiếng, ghi ra --out;
//                         --mix <video không tiếng đã ghép> → bỏ qua render, chỉ trộn tiếng + chuẩn −14 LUFS ra --out.
// v6c (06/12/2026): --part/--parts + --mix để chia render cho nhiều máy GitHub.
// v6 (06/12/2026): chạy được trên Windows — gl mặc định angle, tự tìm ffmpeg (hệ thống → bản kèm Remotion); thiếu ebur128/alimiter thì chuẩn hoá bằng loudnorm.
// v5 (06/12/2026): tiếng cuối (giọng + nhạc + SFX) được chuẩn hoá CHUẨN YOUTUBE: −14 LUFS tích hợp, true peak ≤ −1 dBTP (đo 2 lượt, giới hạn đỉnh).
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition, openBrowser, makeCancelSignal } from '@remotion/renderer';
import path from 'path'; import fs from 'fs'; import { execFileSync, spawnSync } from 'child_process';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const WIN = process.platform === 'win32';
const OUT = path.resolve(arg('out', 'out/video.mp4')); const CH = +arg('chunk', 600); const GL = arg('gl', WIN ? 'angle' : 'swangle'); // Linux: swangle (Chrome mới bỏ WebGL qua 'swiftshader' — máy GitHub báo "Error creating WebGL context")
const BROWSER = arg('browser', !WIN && fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : null);
// ffmpeg: biến môi trường FFMPEG → ffmpeg hệ thống → bản kèm Remotion (thiếu ebur128/alimiter)
const findFF = () => {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  if (spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0) return 'ffmpeg';
  const base = path.resolve('node_modules/@remotion');
  for (const d of fs.existsSync(base) ? fs.readdirSync(base) : []) if (d.startsWith('compositor-')) { const f = path.join(base, d, WIN ? 'ffmpeg.exe' : 'ffmpeg'); if (fs.existsSync(f)) return f; }
  throw new Error('Không tìm thấy ffmpeg — chạy setup.bat của trạm hoặc đặt biến FFMPEG');
};
const FF = findFF(); const FULL = / ebur128 /.test(spawnSync(FF, ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout || '');
console.log(`🎞 ffmpeg: ${FF}${FULL ? '' : ' (bản kèm Remotion — chuẩn hoá tiếng bằng loudnorm)'}`);
const CONC = +arg('concurrency', 2); const CRF = +arg('crf', 20); const FR = arg('frames', null);
const LUFS = +arg('lufs', -14); const TP = +arg('tp', -1);
// v6b: thư mục khúc RIÊNG cho từng file ra + tên khúc mang khoảng khung → không dùng nhầm khúc của lần render khác
const tmp = path.join(path.dirname(OUT), '_chunks', path.basename(OUT, path.extname(OUT))); fs.mkdirSync(tmp, { recursive: true });

const t0 = Date.now();
const PUB = path.resolve(arg('public', 'public'));
const T = JSON.parse(fs.readFileSync(path.join(PUB, 'timeline.json'), 'utf8'));
const PART = arg('part', null), PARTS = +arg('parts', 1), MIX = arg('mix', null);
let fps = T.fps || 30, f0 = 0, f1 = 0, silent = MIX ? path.resolve(MIX) : null;
if (MIX) { const d = +spawnSync(FF.replace(/ffmpeg(\.exe)?$/, (m) => m.replace('ffmpeg', 'ffprobe')), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', silent], { encoding: 'utf8' }).stdout; f1 = Math.round(d * fps) - 1; }
if (!MIX) {
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.js'), publicDir: PUB });
let b0 = await openBrowser('chrome', { browserExecutable: BROWSER, chromiumOptions: { gl: GL } });
const comp = await selectComposition({ serveUrl, id: 'SimVideo', puppeteerInstance: b0, chromiumOptions: { gl: GL } });
await b0.close({ silent: true });
const total = comp.durationInFrames; fps = comp.fps;
[f0, f1] = PART !== null ? [Math.round((+PART * total) / PARTS), Math.round(((+PART + 1) * total) / PARTS) - 1] : FR ? FR.split('-').map(Number) : [0, total - 1];
const parts = [];
for (let a = f0; a <= f1; a += CH) parts.push([a, Math.min(f1, a + CH - 1)]);
console.log(`📦 bundle ${((Date.now() - t0) / 1000).toFixed(0)}s · ${f1 - f0 + 1} khung · ${parts.length} khúc`);

const files = [];
for (const [k, [a, b]] of parts.entries()) {
  const file = path.join(tmp, `c${String(k).padStart(3, '0')}-${a}-${b}.mp4`); files.push(file);
  if (fs.existsSync(file) && fs.statSync(file).size > 1000) { console.log(`↷ khúc ${k} đã có`); continue; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const browser = await openBrowser('chrome', { browserExecutable: BROWSER, chromiumOptions: { gl: GL } });
    const { cancelSignal, cancel } = makeCancelSignal();
    let last = Date.now(), done = 0;
    const dog = setInterval(() => { if (Date.now() - last > 90000) { console.log(`⚠ khúc ${k} đứng im 90s — huỷ, thử lại`); cancel(); } }, 5000);
    const tc = Date.now();
    try {
      await renderMedia({
        composition: comp, serveUrl, codec: 'h264', outputLocation: file, frameRange: [a, b], muted: true,
        crf: CRF, x264Preset: 'veryfast', imageFormat: 'jpeg', jpegQuality: 92, concurrency: CONC,
        puppeteerInstance: browser, chromiumOptions: { gl: GL }, cancelSignal, timeoutInMilliseconds: 120000,
        onProgress: ({ renderedFrames }) => { if (renderedFrames !== done) { done = renderedFrames; last = Date.now(); } },
      });
      clearInterval(dog); await browser.close({ silent: true });
      const s = (Date.now() - tc) / 1000;
      console.log(`✓ khúc ${k + 1}/${parts.length} [${a}-${b}] ${s.toFixed(0)}s (${(s / (b - a + 1)).toFixed(2)} s/khung)`);
      break;
    } catch (e) {
      clearInterval(dog); try { await browser.close({ silent: true }); } catch (_) {}
      try { fs.unlinkSync(file); } catch (_) {}
      console.log(`✗ khúc ${k} lần ${attempt}: ${String(e.message || e).slice(0, 200)}`);
      if (attempt === 3) process.exit(1);
    }
  }
}

// nối khúc
const list = path.join(tmp, 'list.txt'); fs.writeFileSync(list, files.map((f) => `file '${f}'`).join('\n'));
silent = path.join(tmp, 'video_only.mp4');
execFileSync(FF, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
if (PART !== null) { fs.copyFileSync(silent, OUT); console.log(`✅ đoạn ${PART}/${PARTS} [${f0}-${f1}] (chưa có tiếng) → ${OUT} · ${((Date.now() - t0) / 60000).toFixed(1)} phút`); process.exit(0); }
}
// trộn tiếng: giọng (trễ theo lead) + nhạc + SFX
const A = T.audio || {}; const ins = [], flt = []; let n = 0;
const lead = Math.round((A.lead || 0) * 1000); const off = f0 / fps;
const add = (rel, vol, delay) => { if (!rel) return; const p = path.resolve(PUB, rel); if (!fs.existsSync(p)) return; ins.push('-i', p);
  n++; flt.push(`[${n}:a]${delay ? `adelay=${delay}|${delay},` : ''}atrim=start=${off},asetpts=PTS-STARTPTS,volume=${vol}[a${n}]`); };
add(A.voice, 1.0, lead); add(A.music, A.music_volume ?? 0.55, 0); add(A.sfx, A.sfx_volume ?? 0.8, 0);
if (n) {
  const mix = flt.join(';') + ';' + Array.from({ length: n }, (_, i) => `[a${i + 1}]`).join('') + `amix=inputs=${n}:normalize=0:duration=longest[aout]`;
  const mixWav = path.join(tmp, 'mix.wav');
  execFileSync(FF, ['-y', '-loglevel', 'error', '-i', silent, ...ins, '-filter_complex', mix, '-map', '[aout]', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', mixWav]);
  // v5: chuẩn YouTube — đo độ to, chỉnh mức + giới hạn đỉnh, đo lại tới khi đạt ±0,3 LU
  const ln = (file, af) => { const r = spawnSync(FF, ['-hide_banner', '-nostats', '-i', file, '-af', (af ? af + ',' : '') + `loudnorm=I=${LUFS}:TP=${TP}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const m = r.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/); const j = m ? JSON.parse(m[0]) : {}; return [j.input_i != null ? +j.input_i : null, j.input_tp != null ? +j.input_tp : null]; };
  const ebur = (file, af) => { if (!FULL) return ln(file, af); const r = spawnSync(FF, ['-hide_banner', '-nostats', '-i', file, '-af', (af ? af + ',' : '') + 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const I = [...r.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop(); const P = [...r.stderr.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].pop();
    return [I ? +I[1] : null, P ? +P[1] : null]; };
  let lim = Math.pow(10, (TP - 0.8) / 20); let [I0] = ebur(mixWav); let g = LUFS - I0; let af = '';
  if (FULL) for (let k = 0; k < 4; k++) {
    af = `volume=${g.toFixed(2)}dB,alimiter=limit=${lim.toFixed(4)}:attack=0.5:release=40:level=false`;
    const [I, P] = ebur(mixWav, af);
    if (Math.abs(I - LUFS) <= 0.3 && P <= TP) break;
    g += LUFS - I; if (P > TP) lim *= Math.pow(10, (TP - P - 0.2) / 20);
  } else af = `loudnorm=I=${LUFS}:TP=${TP}:LRA=11,aresample=48000`;
  execFileSync(FF, ['-y', '-loglevel', 'error', '-i', silent, '-i', mixWav, '-af', af, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', OUT]);
  const [If, Pf] = ebur(OUT);
  console.log(`🔊 tiếng cuối: ${If} LUFS · true peak ${Pf} dBTP (mục tiêu ${LUFS} / ≤ ${TP}) · trộn gốc ${I0} LUFS → ${g >= 0 ? '+' : ''}${g.toFixed(1)} dB`);
} else fs.copyFileSync(silent, OUT);
const s = (Date.now() - t0) / 1000; const vs = (f1 - f0 + 1) / fps;
console.log(`✅ ${OUT} · ${vs.toFixed(1)}s video trong ${(s / 60).toFixed(1)} phút (${(s / vs).toFixed(1)}× thời gian thực)`);
