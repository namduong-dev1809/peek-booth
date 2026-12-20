#!/usr/bin/env bash
# Post-production helpers. Usage: bash tools.sh <cmd> ...
#   master  in.mp4 out.mp4   loudnorm I=-14 on the audio, video stream copied
#   upload  in.mp4 out.mp4   1280x720 H.264 + AAC, bitrate chosen so the file stays under 10 MB
#   sheet   in.mp4 out.png   contact sheet: one frame / 5 s, 480 px wide, 4 columns (QA: is every text readable, nothing cut off?)
#   info    in.mp4           ffprobe summary: duration, resolution, fps, codecs, size
#   placeholder              testsrc clips for LIVE scenes without a recording (needs rec/words-*.json)
set -euo pipefail
cmd=${1:-}; shift || true
dur() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
case $cmd in
  master) ffmpeg -v error -y -i "$1" -c:v copy -af loudnorm=I=-14:TP=-1.5:LRA=11 -c:a aac -b:a 192k "$2" ;;
  upload)
    d=$(dur "$1")
    kbps=$(awk -v d="$d" 'BEGIN{k=int(9.3e6*8/d/1000)-128; print (k>4000?4000:k)}') # 9.3 MB budget minus 128k audio
    ffmpeg -v error -y -i "$1" -vf scale=1280:720 -c:v libx264 -preset slow -b:v "${kbps}k" -maxrate "${kbps}k" -bufsize "$((kbps*2))k" -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart "$2"
    ls -l "$2" | awk '{printf "%.2f MB\n", $5/1e6}' ;;
  sheet)
    # tile=4x8 holds 32 frames (160 s); the tile filter pads/ends at the video's end, so shorter videos give a shorter sheet via -frames:v 1
    ffmpeg -v error -y -i "$1" -vf "fps=1/5,scale=480:-1,tile=4x8" -frames:v 1 "$2" ;;
  info)
    ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of default=nw=1 "$1" ;;
  placeholder) node "$(dirname "$0")/placeholder.mjs" ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
