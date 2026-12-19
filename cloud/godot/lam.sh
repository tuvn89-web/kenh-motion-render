#!/bin/bash
# lam.sh — một máy render clip Godot: đọc danh sách đơn vị (chia.py), mỗi đơn vị mở Godot một lần, ghép khung thành
# <file>.mp4 cho từng clip + chép <file>.json (meta lượt 1), đẩy ngay lên Release kết quả (chạy lại = làm tiếp phần còn thiếu).
# Biến môi trường:
#   UNITS  file JSON: [đơn vị…]          DATA  thư mục dữ liệu (canh/ meta/ prep_<cảnh>/)   PROJ  thư mục dự án godot-dao
#   OUTD   thư mục ra tạm                 REL   tag Release kết quả    REPO  chủ/repo của Release (để trống = không đẩy)
#   RES    1920x1080 (mặc định)           FPS   30                     HAN   giờ epoch: không mở đơn vị mới nếu ước không kịp
#   SPF    ước s / khung lúc đầu (14)     CRF   17                     GODOT lệnh godot (mặc định godot)   EXTRA thêm đối số cho cảnh
set -uo pipefail
RES=${RES:-1920x1080}; FPS=${FPS:-30}; SPF=${SPF:-14}; CRF=${CRF:-17}; GODOT=${GODOT:-godot}; HAN=${HAN:-0}; EXTRA=${EXTRA:-}
W=${W:-${RUNNER_TEMP:-/tmp}/khung_$$}
mkdir -p "$OUTD" "$W"
STAT="$OUTD/_thong-ke-${MAY:-0}-${DOT:-1}.tsv"; : > "$STAT"
up() {  # đẩy file lên Release, thử 4 lần (biến riêng: trước đây "i" chung với vòng đơn vị → bỏ sót đơn vị sau)
  local i
  [ -n "${REPO:-}" ] || return 0
  for i in 1 2 3 4; do gh release upload "$REL" -R "$REPO" "$@" --clobber >/dev/null 2>&1 && return 0; sleep $((i * 10)); done
  echo "::warning::đẩy hỏng: $*"; return 1
}
have=""; [ -n "${REPO:-}" ] && have=$(bash "$(dirname "$0")/tai.sh" ds "$REPO" "$REL")
n_u=$(jq length "$UNITS"); seen=0; fail=0; stop=0; done_f=0; done_s=0
for ((i = 0; i < n_u; i++)); do
  seen=$((seen + 1)); U=$(jq -c ".[$i]" "$UNITS"); s=$(jq -r .s <<<"$U"); k0=$(jq -r .k0 <<<"$U"); n=$(jq -r .n <<<"$U"); uid=$(jq -r .u <<<"$U")
  # đã có đủ trên Release (máy khác / laptop / lần trước làm rồi) → bỏ; đọc lại danh sách trước mỗi đơn vị
  [ -n "${REPO:-}" ] && [ $i -gt 0 ] && { h2=$(bash "$(dirname "$0")/tai.sh" ds "$REPO" "$REL") && [ -n "$h2" ] && have=$h2; }
  miss=0; for f in $(jq -r '.clips[].file' <<<"$U"); do grep -qx "$f.mp4" <<<"$have" && grep -qx "$f.json" <<<"$have" || miss=1; done
  [ $miss = 0 ] && { echo "= $uid đã có, bỏ"; continue; }
  spf=$SPF; [ $done_f -gt 0 ] && spf=$(( done_s / done_f + 1 ))
  if [ "$HAN" -gt 0 ] && [ $(( $(date +%s) + n * spf + 240 )) -gt "$HAN" ]; then
    echo "… dừng trước $uid ($n khung × ${spf} s không kịp hạn giờ) — lượt sau làm tiếp"; stop=1; break
  fi
  ok=0
  for attempt in 1 2; do
    rm -f "$W"/f_*.png; mkdir -p "$OUTD/_log"; log="$OUTD/_log/$uid.txt"; t0=$(date +%s)
    setsid timeout $(( n * 60 + 1800 )) xvfb-run -a -s "-screen 0 ${RES}x24" "$GODOT" --path "$PROJ" --rendering-driver vulkan --resolution "$RES" -- \
      --out="$W/f_%04d.png" --canh="$DATA/canh/$s" --prep="$DATA/prep_$s" --frames=$n --khung0=$k0 $EXTRA > "$log" 2>&1 &
    pid=$!
    while kill -0 $pid 2>/dev/null; do
      if grep -q -E "SCRIPT ERROR|SHADER ERROR|Parse Error" "$log"; then
        sleep 1; kill -TERM -- -$pid 2>/dev/null; sleep 2; kill -KILL -- -$pid 2>/dev/null
        grep -A4 -E "SCRIPT ERROR|SHADER ERROR|Parse Error" "$log" | head -20; break
      fi
      sleep 5
    done
    wait $pid 2>/dev/null
    dt=$(( $(date +%s) - t0 )); nf=$(ls "$W"/f_*.png 2>/dev/null | wc -l)
    [ "$nf" -eq "$n" ] && { ok=1; break; }
    echo "✗ $uid lần $attempt: $nf/$n khung sau $dt s"; tail -5 "$log"
  done
  if [ $ok = 0 ]; then fail=1; up "$log"; continue; fi
  ms=$(grep -o 'clip ms/frame mean [0-9.]*' "$log" | tail -1 | awk '{printf "%d", $4}'); b=$(grep -o 'built in [0-9]*' "$log" | tail -1 | awk '{print $3}')
  files=()
  for c in $(jq -c '.clips[]' <<<"$U"); do
    f=$(jq -r .file <<<"$c"); off=$(( $(jq -r .f0 <<<"$c") - k0 )); m=$(jq -r .frames <<<"$c")
    ffmpeg -v error -y -framerate "$FPS" -start_number $off -i "$W/f_%04d.png" -frames:v $m \
      -c:v libx264 -preset medium -crf "$CRF" -pix_fmt yuv420p -movflags +faststart "$OUTD/$f.mp4" || { fail=1; continue; }
    got=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$OUTD/$f.mp4")
    [ "$got" = "$m" ] || { echo "✗ $f: $got/$m khung trong mp4"; fail=1; continue; }
    cp "$DATA/meta/$f.json" "$OUTD/$f.json"
    files+=("$OUTD/$f.mp4" "$OUTD/$f.json")
  done
  # ảnh soát: khung giữa của đơn vị (gói chung với log ở cuối, Release giới hạn số file)
  ffmpeg -v error -y -i "$W/f_$(printf %04d $(( n / 2 ))).png" -q:v 3 "$OUTD/_log/$uid.jpg"
  [ "${KEEP_PNG:-0}" = 1 ] && cp "$W/f_$(printf %04d $(( n / 2 ))).png" "$OUTD/_log/$uid.png"
  up "${files[@]}" || fail=1
  [ -n "${REPO:-}" ] && rm -f "${files[@]}"; rm -f "$W"/f_*.png
  done_f=$(( done_f + n )); done_s=$(( done_s + dt ))
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$uid" "$n" "$dt" "${b:-}" "${ms:-}" "$(( dt / n ))" | tee -a "$STAT"
  echo "✓ $((i + 1))/$n_u $uid · $n khung · $dt s (dựng ${b:-?} ms, ${ms:-?} ms/khung)"
done
[ $stop = 0 ] && [ $seen -ne $n_u ] && { echo "::error::chỉ duyệt $seen/$n_u đơn vị"; fail=1; }
tar -C "$OUTD" -czf "$OUTD/_log-${MAY:-0}-${DOT:-1}.tar.gz" _log "$(basename "$STAT")" 2>/dev/null; up "$OUTD/_log-${MAY:-0}-${DOT:-1}.tar.gz"
echo "XONG máy ${MAY:-0}: $done_f khung trong $done_s s · dừng hạn giờ=$stop · lỗi=$fail"
exit $fail
