"""Package a mock mp-weixin build compiled with empty VITE_MEDIA_ORIGIN. Requires Pillow."""
import argparse
import io
import json
from pathlib import Path
import zipfile

from PIL import Image


def thumbnail(path, group):
    if path.suffix == ".mp3" or (group == "observatory" and path.suffix == ".png"):
        return path.read_bytes()
    if path.suffix not in {".jpg", ".png", ".webp"}:
        return path.read_bytes()
    if path.stem.startswith(("c5_01", "c5_02")):
        size = (264, 340)
    elif group in {"pools", "observatory"}:
        size = (368, 400)
    elif group == "cards":
        size = (164, 208)
    else:
        size = (176, 226)
    with Image.open(path) as image:
        image.thumbnail(size, Image.Resampling.LANCZOS)
        out = io.BytesIO()
        if path.suffix == ".jpg":
            image.convert("RGB").save(out, "JPEG", quality=48, optimize=True)
        elif path.suffix == ".png":
            image.quantize(colors=64).save(out, "PNG", optimize=True)
        else:
            image.save(out, "WEBP", quality=45, method=6)
    return out.getvalue()


def package(source, output):
    config = json.loads((source / "app.json").read_text("utf-8"))
    bundles = {entry["root"]: 0 for entry in config.get("subPackages", [])}
    bundles["main"] = 0
    files = {}
    for path in sorted(source.rglob("*")):
        if not path.is_file() or path.name == "project.private.config.json":
            continue
        rel = path.relative_to(source)
        key = rel.as_posix()
        data = thumbnail(path, rel.parts[1]) if rel.parts[0] == "static" else path.read_bytes()
        if key == "project.config.json":
            project = json.loads(data)
            if project.get("appid") == "touristappid":
                # DevTools' import dialog lets the tester select their own built-in test account.
                project["appid"] = ""
                data = json.dumps(project, ensure_ascii=False, indent=2).encode("utf-8")
        bundle = next((root for root in bundles if key.startswith(root + "/")), "main")
        bundles[bundle] += len(data)
        files[key] = data
    for name, size in bundles.items():
        print(f"{name}: {size:,} bytes")
        if size >= 2 * 1024 * 1024:
            raise ValueError(f"{name} exceeds the 2 MiB package budget")
    tmp = output.with_suffix(".tmp")
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for key, data in files.items():
            archive.writestr(key, data)
    with zipfile.ZipFile(tmp) as archive:
        if archive.testzip():
            raise ValueError("Archive verification failed")
    tmp.replace(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    package(args.source, args.output)
