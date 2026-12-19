#!/usr/bin/env python3
"""chia.py — chia clip của một tập Godot (manifest.json của gói dữ liệu) thành ĐƠN VỊ việc rồi chia cho các máy.

  python3 chia.py manifest.json --parts 20 [--xong xong.txt] [--seg 360] [--gap 12] [--bo D082-S147,…] [--chi D082-S147,S150,…]
                  [--frames-max 0] [--may laptop=0.3] [--ra chia.json]

- Một đơn vị = một lần mở Godot trên MỘT cảnh: các clip liền nhau (hở ≤ gap khung) gộp lại tới ≤ seg khung
  (dựng cảnh + 10 khung chạy đà tốn ~3 phút, gộp clip đỡ dựng lại). Clip không bao giờ bị cắt (dài nhất ep02: 334 khung).
- --xong: danh sách tên file đã có (mỗi dòng một tên, vd asset của Release kết quả) → clip có cả <file>.mp4 và <file>.json thì bỏ.
- --bo: cảnh / clip để dành cho máy khác (laptop); --chi: chỉ làm các cảnh / clip này (chạy thử).
- --may tên=tỉ lệ: tách TRỌN CẢNH (cùng một máy vẽ cả cảnh — tránh lệch hình giữa hai clip liền nhau) cho máy đó, phần còn lại chia --parts.
- LPT: đơn vị nặng trước, vào máy nhẹ nhất; chi phí = số khung × độ nặng của cảnh + 18 khung (dựng cảnh).
  Độ nặng ước từ số đồ kho + người của cảnh (cảnh làng lớn vẽ chậm hơn), chuẩn hoá trung bình 1.
Ra JSON: {"parts": [[đơn vị…], …], "may": {tên: [đơn vị…]}, "tai": [chi phí từng máy], "con": số clip còn, "khung": số khung còn}
đơn vị = {"u": "<cảnh>_k<k0>", "s": cảnh, "k0": khung đầu, "n": số khung, "clips": [{"id","file","f0","frames"}]}
"""
import argparse, json, sys

ap = argparse.ArgumentParser()
ap.add_argument("manifest")
ap.add_argument("--parts", type=int, default=20)
ap.add_argument("--xong", default="")
ap.add_argument("--seg", type=int, default=360)
ap.add_argument("--gap", type=int, default=12)
ap.add_argument("--bo", default="")
ap.add_argument("--chi", default="")
ap.add_argument("--frames-max", type=int, default=0, help="chạy thử: mỗi clip chỉ N khung đầu")
ap.add_argument("--may", action="append", default=[], help="tên=tỉ lệ (vd laptop=0.3)")
ap.add_argument("--ra", default="")
a = ap.parse_args()

M = json.load(open(a.manifest))
done = set()
if a.xong:
    done = {l.strip() for l in open(a.xong) if l.strip()}
bo = {x for x in a.bo.split(",") if x}
chi = {x for x in a.chi.split(",") if x}

def keep(s, c):
    if s in bo or c["id"] in bo or c["file"] in bo:
        return False
    if chi and not (s in chi or c["id"] in chi or c["file"] in chi):
        return False
    return not (c["file"] + ".mp4" in done and c["file"] + ".json" in done)

# độ nặng của cảnh: số đồ kho + người (xấp xỉ thời gian vẽ một khung), chuẩn hoá trung bình theo khung
w = {}
for s, v in M["scenes"].items():
    w[s] = 1.0 + (v.get("n_kit", 0) + 0.5 * v.get("n_dv", 0)) / 1000.0
fr = {s: sum(c["frames"] for c in v["clips"]) for s, v in M["scenes"].items()}
mean = sum(w[s] * fr[s] for s in w) / max(1, sum(fr.values()))
for s in w:
    w[s] = 0.6 + 0.4 * w[s] / mean   # nén về 0,6–… (chưa đo đủ: không tin số đồ quá mức)

units = []
for s, v in sorted(M["scenes"].items()):
    cl = [dict(c, frames=min(c["frames"], a.frames_max) if a.frames_max else c["frames"]) for c in v["clips"] if keep(s, c)]
    cl.sort(key=lambda c: c["f0"])
    cur = None
    for c in cl:
        e = c["f0"] + c["frames"]
        if cur and c["f0"] - (cur["k0"] + cur["n"]) <= a.gap and max(e, cur["k0"] + cur["n"]) - cur["k0"] <= a.seg and not a.frames_max:
            cur["n"] = max(e, cur["k0"] + cur["n"]) - cur["k0"]
            cur["clips"].append(c)
        else:
            cur = {"u": f"{s}_k{c['f0']}", "s": s, "k0": c["f0"], "n": c["frames"], "clips": [c]}
            units.append(cur)
for u in units:
    u["cost"] = round(u["n"] * w[u["s"]] + 18, 1)

out = {"may": {}, "parts": [], "tai": []}
rest = units
total = sum(u["cost"] for u in units)
for spec in a.may:
    name, frac = spec.split("=")
    want = float(frac) * total
    # trọn cảnh, cảnh nặng trước cho tới đủ phần
    by_s = {}
    for u in rest:
        by_s.setdefault(u["s"], []).append(u)
    got, take = 0.0, set()
    for s in sorted(by_s, key=lambda s: -sum(u["cost"] for u in by_s[s])):
        c = sum(u["cost"] for u in by_s[s])
        if got + c <= want * 1.05:
            take.add(s)
            got += c
    out["may"][name] = [u for u in rest if u["s"] in take]
    rest = [u for u in rest if u["s"] not in take]

load = [0.0] * a.parts
parts = [[] for _ in range(a.parts)]
for u in sorted(rest, key=lambda u: (-u["cost"], u["u"])):
    i = load.index(min(load))
    load[i] += u["cost"]
    parts[i].append(u)
for p in parts:
    p.sort(key=lambda u: u["u"])
out["parts"] = [p for p in parts if p]
out["tai"] = [round(x) for x in load if x]
out["con"] = sum(len(u["clips"]) for u in units)
out["khung"] = sum(c["frames"] for u in units for c in u["clips"])
out["don_vi"] = len(units)
js = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
if a.ra:
    open(a.ra, "w").write(js)
else:
    print(js)
print(f"{out['don_vi']} đơn vị · {out['con']} clip · {out['khung']} khung · {len(out['parts'])} máy, tải {min(out['tai'] or [0])}–{max(out['tai'] or [0])}"
      + "".join(f" · {k}: {len(v)} đơn vị {sum(u['n'] for u in v)} khung" for k, v in out["may"].items()), file=sys.stderr)
