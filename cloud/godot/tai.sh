#!/bin/bash
# tai.sh — tài sản (asset) của một Release qua REST, có phân trang (gh release view/download chỉ thấy tối đa ~100 asset qua GraphQL;
# một tập Godot có ~720 asset: <file>.mp4 + <file>.json mỗi clip + log).
#   tai.sh ds  <chủ/repo> <tag>                     → in tên các asset (mỗi dòng một tên); Release chưa có thì in rỗng
#   tai.sh get <chủ/repo> <tag> <thư mục> <file tên> → tải các asset có tên trong file (song song 8, thử lại 4 lần)
# Cần GH_TOKEN đọc được repo.
set -uo pipefail
cmd=$1; R=$2; TAG=$3
rid=""
for i in 1 2 3 4 5; do   # 20 máy hỏi cùng lúc có thể vấp giới hạn API: thử lại thay vì coi là "không có Release"
  out=$(gh api "repos/$R/releases/tags/$TAG" -q .id 2>&1) && { rid=$out; break; }
  echo "$out" | grep -q "Not Found" && break
  echo "hỏi Release $TAG lần $i hỏng: $(echo "$out" | head -1)" >&2; sleep $((i * 10 + RANDOM % 10))
done
case $cmd in
  ds)
    [ -n "$rid" ] || exit 0
    gh api --paginate "repos/$R/releases/$rid/assets?per_page=100" -q '.[].name' ;;
  get)
    D=$4; L=$5; mkdir -p "$D"
    [ -n "$rid" ] || { echo "::error::Không thấy Release"; exit 1; }
    gh api --paginate "repos/$R/releases/$rid/assets?per_page=100" -q '.[] | "\(.id)\t\(.name)"' > "$D/.ds.tsv"
    awk -F'\t' 'NR==FNR {want[$0]=1; next} ($2 in want)' "$L" "$D/.ds.tsv" > "$D/.lay.tsv"
    export R D
    tr '\t' ' ' < "$D/.lay.tsv" | xargs -P 8 -n 2 sh -c '
      for i in 1 2 3 4; do
        gh api -H "Accept: application/octet-stream" "repos/$R/releases/assets/$0" > "$D/$1.part" 2>/dev/null && mv "$D/$1.part" "$D/$1" && exit 0
        sleep $((i * 5))
      done
      echo "tải hỏng: $1" >&2; exit 1'
    rc=$?
    echo "Tải $(wc -l < "$D/.lay.tsv") / $(wc -l < "$L") asset"
    rm -f "$D/.ds.tsv" "$D/.lay.tsv"; exit $rc ;;
esac
