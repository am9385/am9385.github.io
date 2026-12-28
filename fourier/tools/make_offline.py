"""Packs the whole website into one file, Fourier_Live_Demo.html, that works without internet.
Run from the project folder:  python tools/make_offline.py"""
import base64, gzip, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
read = lambda p: (root / p).read_text(encoding="utf-8")
b64 = lambda data: base64.b64encode(data).decode()
raw = lambda p: (root / p).read_bytes()

page = read("index.html")
css = read("css/style.css").replace("../assets/outfit.woff2", "data:font/woff2;base64," + b64(raw("assets/outfit.woff2")))
page = page.replace('<link rel="stylesheet" href="css/style.css">', "<style>\n" + css + "</style>")
page = page.replace("assets/aiu-logo.png", "data:image/png;base64," + b64(raw("assets/aiu-logo.png")), 2)
page = page.replace('<link rel="icon" href="data:', '<link rel="icon" href="data:')

files = {
    "vendor/ort-wasm-simd.wasm": b64(gzip.compress(raw("vendor/ort-wasm-simd.wasm"), 9)),
    "models/voice.onnx": b64(raw("models/voice.onnx")),
    "assets/sample-voice.mp3": b64(raw("assets/sample-voice.mp3")),
}
packed = "<script>window.OFFLINE={" + ",".join(f'"{k}":"{v}"' for k, v in files.items()) + "}</script>\n"
packed += "<script>" + read("vendor/ort.min.js").replace("</script", "<\\/script") + "</script>\n"
page = page.replace('<script src="js/fourier.js">', packed + '<script src="js/fourier.js">')
page = re.sub(r'<script src="(js/[^"]+)"></script>', lambda m: "<script>\n" + read(m[1]) + "</script>", page)

out = root / "Fourier_Live_Demo.html"
out.write_text(page, encoding="utf-8")
print(out.name, round(out.stat().st_size / 1e6, 1), "MB")
