#!/usr/bin/env python3
"""can_lop2.py <dao-plan.json> <timeline.json> <part> <parts> [frames A-B] → in tên <file>.mp4 / <file>.json mà máy lượt 2 này cần.
Máy part/parts chỉ vẽ khoảng khung của nó (như render.mjs: round(part*total/parts) … round((part+1)*total/parts)-1, hoặc phần của
A-B khi file việc có "frames"); lấy mọi clip mà cảnh (shot) chạm khoảng đó ± 4 s (chuyển cảnh hoà tan, đuôi clip). Trước đây mỗi máy
tải cả 357 clip → 20 máy × 357 lần gọi API vượt giới hạn giờ của token."""
import json, re, sys
plan, tl, P, N = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
FR = sys.argv[5] if len(sys.argv) > 5 and sys.argv[5] else ""
T = json.load(open(tl)); fps = T.get("fps", 30); total = round(T["total"] * fps)
if FR:
    A, B = map(int, FR.split("-")); a = A + (B - A + 1) * P // N; b = A + (B - A + 1) * (P + 1) // N - 1
else:
    a = round(P * total / N); b = round((P + 1) * total / N) - 1
lo, hi = a / fps - 4, (b + 1) / fps + 4
known = {c["file"] for c in json.load(open(plan))["clips"]}
want = set()
for s in T["shots"]:
    if s.get("end", 0) < lo or s.get("start", 0) > hi:
        continue
    for f in re.findall(r"([A-Za-z0-9_]+-[0-9a-f]{8})\.(?:mp4|json)", json.dumps(s)):
        if f in known:
            want.add(f)
for f in sorted(want):
    print(f + ".mp4"); print(f + ".json")
print(f"máy {P}/{N}: khung {a}-{b} → {len(want)} clip", file=sys.stderr)
