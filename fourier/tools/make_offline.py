"""Packs the whole website into one file, Fourier_Live_Demo.html, that works without internet.
Run from the project folder:  python tools/make_offline.py"""
import base64, json, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
read = lambda p: (root / p).read_text(encoding="utf-8")
b64 = lambda data: base64.b64encode(data).decode()
raw = lambda p: (root / p).read_bytes()

page = read("index.html")
css = read("css/style.css").replace("../assets/outfit.woff2", "data:font/woff2;base64," + b64(raw("assets/outfit.woff2")))
for n in ("400", "600"):
    css = css.replace(f"../assets/arabic-{n}.woff2", "data:font/woff2;base64," + b64(raw(f"assets/arabic-{n}.woff2")))
page = page.replace('<link rel="manifest" href="manifest.webmanifest">', "").replace('<link rel="apple-touch-icon" href="assets/icon-180.png">', "").replace("assets/icon-192.png", "data:image/png;base64," + b64(raw("assets/icon-192.png")))
page = page.replace('<link rel="stylesheet" href="css/style.css">', "<style>\n" + css + "</style>")
page = page.replace("assets/aiu-logo.png", "data:image/png;base64," + b64(raw("assets/aiu-logo.png")), 2)
page = page.replace('<link rel="icon" href="data:', '<link rel="icon" href="data:')

files = {
    "engine/voice.wasm": b64(raw("engine/voice.wasm")),
    "models/voice.bin": b64(raw("models/voice.bin")),
    "models/bands.bin": b64(raw("models/bands.bin")),
    "assets/sample-voice.mp3": b64(raw("assets/sample-voice.mp3")),
    **{n: b64(raw(n)) for n in ("vendor/media.js", "js/fourier.js", "js/long-worker.js", "engine/fast.wasm", "engine/mp3.wasm", "models/fast.bin")},
}
helpers = json.dumps(read("js/fourier.js") + "\n" + read("js/worker.js")).replace("</", "<\\/")
packed = "<script>window.OFFLINE={" + ",".join(f'"{k}":"{v}"' for k, v in files.items()) + ',"code":' + helpers + "}</script>\n"
page = page.replace('<script src="js/fourier.js">', packed + '<script src="js/fourier.js">')
page = re.sub(r'<script src="(js/[^"]+)"></script>', lambda m: "<script>\n" + read(m[1]) + "</script>", page)

out = root / "Fourier_Live_Demo.html"
out.write_text(page, encoding="utf-8")
print(out.name, round(out.stat().st_size / 1e6, 1), "MB")
