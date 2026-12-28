# Fourier sound cleaner

Record a voice over a whistle or music, see its frequencies, delete the noise, and hear the clean voice.
A live test of the Fourier Transform for MAT312 Differential Equations, Alamein International University.

Live website: https://am9385.github.io/fourier-next/

## Run it in VS Code

1. Open VS Code, choose **File > Open Folder**, and pick this folder.
2. Start a local server in one of these ways:
   - Press **F5**. The server starts and Chrome opens (needs Python).
   - Or install the **Live Server** extension, right-click `index.html`, and choose **Open with Live Server**.
   - Or open **Terminal > New Terminal** and type `python -m http.server 5500`, then open http://localhost:5500
3. Allow the microphone when the browser asks.

Without VS Code: double-click `run.bat` (Windows) or run `sh run.sh` (Mac, Linux).

Use a server. If you open `index.html` directly, the browser blocks the voice model and the sample voice.
The microphone works only on `localhost` or on an `https` address.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page |
| `css/style.css` | Colours, layout, phone and laptop sizes |
| `js/fourier.js` | The mathematics: FFT, removing frequencies, inverse FFT |
| `js/noise.js` | The whistle and the five notes |
| `js/recorder.js` | Microphone, speaker, player, saving a WAV file |
| `js/voice-model.js` | Removes outside music and noise with a small neural network |
| `js/loudness.js` | Makes the Before and After sounds loud and clear |
| `js/stage.js` | Draws the bars and moves them between time and frequency |
| `js/app.js` | The steps, the words and the buttons |
| `models/voice.onnx`, `vendor/` | The neural network and the library that runs it |
| `tools/make_offline.py` | Packs everything into one file that works without internet |

## The three steps in the code

```js
const X = Fourier.transform(sound, rate);              // 1. Transform: X(f) = FFT of x(t)
const tones = Fourier.findTones(X, sound, rate);       //    Find:      which frequencies are a whistle?
const Y = Fourier.removeTones(X, tones.map(t => t.f), 10);   // 2. Remove: X(f) = 0 near those frequencies
const clean = Fourier.goBack(Y);                       // 3. Go back:   inverse FFT
```

You can type these lines in the browser console (F12) after the page opens.

## Recording and files

- Press **Record and clean**, speak as long as you want (up to 5 minutes), then press **Stop**.
- **Upload a recording** takes sound or video files that the browser can read: MP3, M4A, WAV, voice messages, MP4.
  You can also drop a file on the page. The file stays on the device.
- For a longer limit, change `MAX` (seconds) in `js/recorder.js`. A long sound needs more memory and time.

An FFT needs 2^n samples. A short sound gets zeros at the end. A long sound is cut into blocks of about 5 seconds that
overlap by half, and each block goes through the same three steps (`Fourier.Long` in `js/fourier.js`).

## How the page finds a whistle

A voice always moves a little, so its energy spreads around each frequency. A whistle from a phone or a machine
stays on one frequency. `findTones` looks for a very sharp peak that also keeps the same rhythm (phase) during the
whole recording. In a test with 44 computer voices, it found 212 of 220 random whistles and made no mistake on the voices.
It does not find a whistle made with the mouth, because that one moves too. The neural network can remove it instead.

## What the number means

"The noise is 27 dB quieter" compares the quietest moments (the pauses between the words) before and after.
It does not measure the noise that is left while the person speaks.

## Change something

- Another whistle: change `1000` in the `whistle` line of `samples()` in `js/noise.js`. The page finds the new frequency by itself.
- Another melody: change `NOTES` and `TUNE` in `js/noise.js`.
- Louder or softer sound: change `TARGET` in `js/loudness.js`.
- Colours: the first lines of `css/style.css` and of `js/stage.js`.

## Put it online

Copy the folder into a GitHub repository that has Pages on, then push. This version lives in `am9385.github.io/fourier-next`.

## Credits

- `models/voice.onnx`: `dpdfnet2_48khz_hr` from [DPDFNet](https://github.com/ceva-ip/DPDFNet) by Ceva, Apache License 2.0. Changed: the weights are stored as 16-bit numbers.
- `vendor/`: ONNX Runtime Web 1.17.3, Microsoft, MIT License.
- Font: Outfit, SIL Open Font License 1.1.
