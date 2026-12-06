# Simba media helpers

## `convert-media`

Image → JPEG (long edge ~1050); video → H.264 mp4 + poster JPEG.

```bash
./scripts/convert-media image INPUT -o images/out.jpg
./scripts/convert-media video INPUT -o videos/out.mp4 --poster images/out-poster.jpg
./scripts/convert-media batch a.jpg b.mov --kind outing --date 2026-11-05 --slug walk
```

Uses `/home/box/venvs/simba-media` when present (Pillow + pillow-heif). Needs `ffmpeg` on PATH.
