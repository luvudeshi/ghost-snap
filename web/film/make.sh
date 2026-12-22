#!/bin/bash
# Renders every shot (four at a time) and assembles the film.
#   film/make.sh shots <work dir> [shot ...]     needs `npx vite --port 5180` running
#   film/make.sh mix <work dir> <python>         score + voice -> <work>/mix.wav
#   film/make.sh join <work dir> <out.mp4>
set -e
cd "$(dirname "$0")/.."; W=$2
case $1 in
shots)
  mkdir -p "$W/shots"; shift 2
  [ $# -gt 0 ] || set -- how whatif ghost open proof board lab theater close limits title glow
  printf '%s\n' "$@" | xargs -P 4 -I{} sh -c "node film/render.mjs {} '$W/shots/{}.mp4' | grep -v DevTools" ;;
mix)
  "$3" film/audio/music.py "$W/score.json" "$W/score.wav"
  # The music steps back whenever he talks.
  ffmpeg -y -loglevel error -i "$W/voice.wav" -i "$W/score.music.wav" -i "$W/score.fx.wav" -filter_complex "
    [0:a]acompressor=threshold=-20dB:ratio=2.6:attack=8:release=140:makeup=1.6,loudnorm=I=-16:TP=-2:LRA=9,aresample=48000,aformat=channel_layouts=stereo,asplit=3[v][k1][k2];
    [1:a]volume=1.5[m];[2:a]volume=1.15[f];
    [m][k1]sidechaincompress=threshold=0.03:ratio=4:attack=25:release=260[md];[f][k2]sidechaincompress=threshold=0.05:ratio=3:attack=15:release=300[fd];
    [v][md][fd]amix=inputs=3:normalize=0,volume=1.8dB,alimiter=limit=0.84:level=disabled[a]" -map "[a]" -ar 48000 "$W/mix.wav"

  ffmpeg -hide_banner -nostats -i "$W/mix.wav" -af ebur128=peak=true:framelog=quiet -f null - 2>&1 | grep -E "I:|LRA:|Peak:" ;;
join)
  python3 -c "import json,sys; [print(f\"file '{sys.argv[1]}/shots/{s[0]}.mp4'\") for s in json.load(open(sys.argv[1]+'/shots.json'))]" "$W" > "$W/list.txt"
  ffmpeg -y -loglevel error -f concat -safe 0 -i "$W/list.txt" -i "$W/mix.wav" -map 0:v -map 1:a -c:v libx264 -preset medium -crf 19 -maxrate 24M -bufsize 48M -pix_fmt yuv420p \
    -color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:a aac -b:a 320k -movflags +faststart -shortest "$3"
  ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of default=nw=1 "$3" ;;
esac
