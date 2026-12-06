#!/usr/bin/env python3
"""Convert Simba life-journal media: images → JPEG (long edge), videos → H.264 mp4 + poster.

Usage:
  convert-media.py image INPUT -o images/out.jpg [--max 1050]
  convert-media.py video INPUT -o videos/out.mp4 [--poster images/out-poster.jpg] [--poster-time 0.3]
  convert-media.py batch INPUT [INPUT ...] --out-dir /workspace/simba-life \\
      --kind outing|diary --date YYYY-MM-DD --slug SLUG [--start-n 1]

Prints one JSON object per created file to stdout (and a final summary).
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path


def _try_heif():
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
        return True
    except Exception:
        return False


HEIF_OK = _try_heif()


def die(msg: str, code: int = 1) -> None:
    print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False), file=sys.stderr)
    sys.exit(code)


def emit(obj: dict) -> None:
    print(json.dumps(obj, ensure_ascii=False))


def ensure_parent(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)



def convert_image_tracked(src: Path, dest: Path, max_edge: int = 1050, quality: int = 85) -> dict:
    from PIL import Image, ImageOps

    original = str(src)
    if not src.is_file():
        die(f"missing image: {src}")

    work = src
    tmp = None
    if src.suffix.lower() in {".heic", ".heif"} and not HEIF_OK:
        tmp = dest.with_suffix(".heic-tmp.jpg")
        ensure_parent(tmp)
        r = subprocess.run(
            ["ffmpeg", "-y", "-i", str(src), "-frames:v", "1", str(tmp)],
            capture_output=True,
            text=True,
        )
        if r.returncode != 0 or not tmp.is_file():
            die(f"HEIC decode failed (pillow-heif missing and ffmpeg failed): {r.stderr[-400:]}")
        work = tmp

    ensure_parent(dest)
    with Image.open(work) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode != "RGB":
            im = im.convert("RGB")
        w, h = im.size
        long_edge = max(w, h)
        if long_edge > max_edge:
            scale = max_edge / float(long_edge)
            im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
        dest = dest.with_suffix(".jpg")
        im.save(dest, "JPEG", quality=quality, optimize=True)
        out_w, out_h = im.size

    if tmp and tmp.exists():
        tmp.unlink(missing_ok=True)

    return {
        "ok": True,
        "kind": "image",
        "src": original,
        "out": str(dest),
        "width": out_w,
        "height": out_h,
    }


def convert_video(src: Path, dest: Path, poster: Path | None = None, poster_time: float = 0.3) -> dict:
    if not src.is_file():
        die(f"missing video: {src}")
    if shutil.which("ffmpeg") is None:
        die("ffmpeg not found")

    dest = dest.with_suffix(".mp4")
    ensure_parent(dest)
    if poster is None:
        poster = dest.parent.parent / "images" / f"{dest.stem}-poster.jpg"
        if dest.parent.name == "videos":
            poster = dest.parent.parent / "images" / f"{dest.stem.replace('.mp4','')}-poster.jpg"
        # Prefer sibling images/ when site root layout
        site_images = dest.resolve().parent.parent / "images"
        if site_images.is_dir():
            poster = site_images / f"{dest.stem}-poster.jpg"
        else:
            poster = dest.with_name(dest.stem + "-poster.jpg")

    ensure_parent(poster)
    poster = poster.with_suffix(".jpg")

    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(src),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        str(dest),
    ]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 or not dest.is_file():
        die(f"ffmpeg video failed: {r.stderr[-600:]}")

    # poster frame
    pc = [
        "ffmpeg",
        "-y",
        "-ss",
        str(poster_time),
        "-i",
        str(dest),
        "-frames:v",
        "1",
        "-q:v",
        "2",
        str(poster),
    ]
    pr = subprocess.run(pc, capture_output=True, text=True)
    if pr.returncode != 0 or not poster.is_file():
        # retry at 0
        pc[4] = "0"
        pr = subprocess.run(pc, capture_output=True, text=True)
        if pr.returncode != 0 or not poster.is_file():
            die(f"poster extract failed: {pr.stderr[-400:]}")

    # optional: downscale poster long edge via pillow
    try:
        from PIL import Image, ImageOps

        with Image.open(poster) as im:
            im = ImageOps.exif_transpose(im)
            if im.mode != "RGB":
                im = im.convert("RGB")
            w, h = im.size
            max_edge = 1050
            if max(w, h) > max_edge:
                scale = max_edge / float(max(w, h))
                im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
                im.save(poster, "JPEG", quality=85, optimize=True)
                w, h = im.size
            pw, ph = w, h
    except Exception:
        pw = ph = None

    return {
        "ok": True,
        "kind": "video",
        "src": str(src),
        "out": str(dest),
        "poster": str(poster),
        "poster_width": pw,
        "poster_height": ph,
    }


IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".tif", ".tiff", ".bmp", ".gif"}
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".webm", ".3gp"}


def cmd_batch(args: argparse.Namespace) -> None:
    out_root = Path(args.out_dir)
    images_dir = out_root / "images"
    videos_dir = out_root / "videos"
    images_dir.mkdir(parents=True, exist_ok=True)
    videos_dir.mkdir(parents=True, exist_ok=True)

    n = args.start_n
    v_n = 1
    results = []
    for raw in args.inputs:
        src = Path(raw)
        ext = src.suffix.lower()
        if ext in IMAGE_EXT:
            if args.kind == "outing":
                name = f"outing-{args.date}-{args.slug}-{n}.jpg"
            else:
                name = f"simba-{args.slug}-{args.date}-{n}.jpg" if n > 1 or len(args.inputs) > 1 else f"simba-{args.slug}-{args.date}.jpg"
                if len([p for p in args.inputs if Path(p).suffix.lower() in IMAGE_EXT]) == 1:
                    name = f"simba-{args.slug}-{args.date}.jpg"
            dest = images_dir / name
            info = convert_image_tracked(src, dest, max_edge=args.max)
            info["index"] = n
            results.append(info)
            emit(info)
            n += 1
        elif ext in VIDEO_EXT:
            if args.kind == "outing":
                stem = f"outing-{args.date}-{args.slug}" + (f"-v{v_n}" if v_n > 1 else "")
            else:
                stem = f"simba-{args.slug}-{args.date}" + (f"-v{v_n}" if v_n > 1 else "")
            dest = videos_dir / f"{stem}.mp4"
            poster = images_dir / f"{stem}-poster.jpg"
            info = convert_video(src, dest, poster=poster, poster_time=args.poster_time)
            info["index"] = v_n
            results.append(info)
            emit(info)
            v_n += 1
        else:
            die(f"unsupported extension: {src}")

    emit({"ok": True, "kind": "summary", "count": len(results), "files": [r.get("out") for r in results]})


def main() -> None:
    ap = argparse.ArgumentParser(description="Simba life media converter")
    sub = ap.add_subparsers(dest="cmd", required=True)

    pi = sub.add_parser("image", help="Convert one image to JPEG")
    pi.add_argument("input")
    pi.add_argument("-o", "--output", required=True)
    pi.add_argument("--max", type=int, default=1050)
    pi.add_argument("--quality", type=int, default=85)

    pv = sub.add_parser("video", help="Convert one video to mp4 + poster")
    pv.add_argument("input")
    pv.add_argument("-o", "--output", required=True)
    pv.add_argument("--poster")
    pv.add_argument("--poster-time", type=float, default=0.3)

    pb = sub.add_parser("batch", help="Convert many inputs with site naming")
    pb.add_argument("inputs", nargs="+")
    pb.add_argument("--out-dir", default="/workspace/simba-life")
    pb.add_argument("--kind", choices=["outing", "diary"], required=True)
    pb.add_argument("--date", required=True)
    pb.add_argument("--slug", required=True)
    pb.add_argument("--start-n", type=int, default=1)
    pb.add_argument("--max", type=int, default=1050)
    pb.add_argument("--poster-time", type=float, default=0.3)

    args = ap.parse_args()
    if args.cmd == "image":
        info = convert_image_tracked(Path(args.input), Path(args.output), max_edge=args.max, quality=args.quality)
        emit(info)
    elif args.cmd == "video":
        poster = Path(args.poster) if args.poster else None
        info = convert_video(Path(args.input), Path(args.output), poster=poster, poster_time=args.poster_time)
        emit(info)
    elif args.cmd == "batch":
        cmd_batch(args)


if __name__ == "__main__":
    main()
