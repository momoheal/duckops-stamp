#!/bin/bash
# 实机操作录屏剪辑版 —— 1.0x 原速、保留原声、保留翻车镜头
set -e
cd "$(dirname "$0")"
RAW="raw-实机完整一局.webm"
OUT="cut-real"
mkdir -p "$OUT"

clip() {
  local name="$1" start="$2" dur="$3"
  ffmpeg -y -v error -ss "$start" -t "$dur" -i "$RAW" \
    -r 25 -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p \
    -vf "scale=1280:720,fps=25" -c:a aac -b:a 128k "$OUT/$name.mp4"
}

# 1) 冷启动菜单 + 选角色/配装/战区（真实点击）
clip s01 3 8
# 2) 空降进场
clip s02 15.5 4
# 3) 搜刮移动、靠近箱子
clip s03 19.5 5
# 4) 交火、血量下滑
clip s04 24.5 4
# 5) 翻车：被围、血量见底、阵亡瞬间
clip s05 28.5 6
# 6) 阵亡结算页（物资全丢）
clip s06 34 4

printf "file 's01.mp4'\nfile 's02.mp4'\nfile 's03.mp4'\nfile 's04.mp4'\nfile 's05.mp4'\nfile 's06.mp4'\n" > "$OUT/list.txt"

ffmpeg -y -v error -f concat -safe 0 -i "$OUT/list.txt" \
  -c copy "鸭鸭鸭行动3D-实机操作版-翻车真实记录.mp4"

echo "=== DONE ==="
ffprobe -v error -show_entries format=duration,size -of default=nw=1 "鸭鸭鸭行动3D-实机操作版-翻车真实记录.mp4"
