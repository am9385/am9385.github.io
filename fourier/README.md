# Fourier sound cleaner

Record or upload a voice, a lecture or a video, see its frequencies, delete the noise, and hear the clean voice. Live mode does it while you speak.
A live test of the Fourier Transform for MAT312 Differential Equations, Alamein International University.

Live website: https://am9385.github.io/fourier/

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
| `js/voice-model.js` | Splits the work between the processor cores and joins the parts again |
| `js/worker.js` | One helper on one core |
| `engine/engine.c`, `engine/voice.wasm` | Our own small C program that runs the neural networks. `sh engine/build.sh` builds it again (needs clang and lld) |
| `js/loudness.js` | Measures how loud a sound is |
| `js/live.js` | Live mode: the three steps while you speak |
| `js/scribe.js`, `js/scribe-worker.js` | Writes the text of a recording |
| `js/terms.js`, `models/terms.txt` | Puts English terms back that were written in Arabic letters |
| `js/words.js` | Every sentence in English and Arabic |
| `sw.js`, `manifest.webmanifest` | The page works without internet and can be installed like an app |
| `js/stage.js` | Draws the bars and moves them between time and frequency |
| `js/app.js` | The steps, the words and the buttons |
| `models/` | The numbers of the two neural networks |
| `vendor/` | Reads voice messages on older iPhones |
| `tools/make_offline.py` | Packs everything into one file that works without internet |

## The three steps in the code

```js
const rate = 48000, sound = Noise.samples('whistle', 4, rate);   // or any other sound
const X = Fourier.transform(Fourier.pad(sound), rate);             // 1. Transform: X(f) = FFT of x(t)
const tones = Fourier.findTones(X, sound, rate);       //    Find:      which frequencies are a whistle?
const Y = Fourier.removeTones(X, tones.map(t => t.f), 10);   // 2. Remove: X(f) = 0 near those frequencies
const clean = Fourier.goBack(Y);                       // 3. Go back:   inverse FFT
```

You can type these lines in the browser console (F12) after the page opens.

## Live mode

Press **Live mode**, speak, and play a tone from another phone. The page finds the tone, and **Remove one bar** deletes it
while you speak. To hear the result, use headphones. Without them the sound goes back into the microphone and squeals;
the page then turns the sound off.

## Add to the Home Screen
The **Install app** button is at the top of the page.
- Android and laptops (Chrome, Edge): the browser opens its own install window.
- iPhone and iPad: a website cannot open such a window, so the page shows the steps: Share, Add to Home Screen, Add.
- The button hides when the page is already open as an app.

## Recording and files

- Press **Record and clean**, speak as long as you want (up to 5 minutes), then press **Stop**.
- **Upload a recording** takes sound or video files that the browser can read: MP3, M4A, WAV, voice messages, MP4.
  You can also drop a file on the page. The file stays on the device.
- For a longer limit, change `MAX` (seconds) in `js/recorder.js`. A long sound needs more memory and time.

An FFT needs 2^n samples. A short sound gets zeros at the end. A long sound is cut into blocks of about 5 seconds that
overlap by half, and each block goes through the same three steps (`Fourier.Long` in `js/fourier.js`).

## Long recordings and videos
A file longer than 5 minutes, or a video, goes another way (`js/long.js`):
1. `vendor/media.js` reads the file in parts. The file is never opened as a whole, so two hours fit in the memory of a phone.
2. 16 short looks tell how loud the voice is and which whistles are there.
3. Every processor core takes a part of 20 seconds to 2 minutes (`js/long-worker.js`): Fourier transform, a light neural network (GTCRN), inverse transform, one loudness, MP3. Every part starts 4.6 seconds early, and the MP3 parts fit together without a gap.
4. In a video the pictures are copied as they are; only the sound changes.

Measured with a lecture of two hours (M4A): 31 to 43 seconds in Chrome on a laptop with an Intel i7-10750H (6 cores). A phone needs longer.
The light network is nearly as good as the big one: in a test with ten noisy computer voices its PESQ score was 0.04 lower on average.

## Write the text of a lecture
Press **Write the text** after the cleaning. The page writes Arabic and English, saves a text file or subtitles (SRT), and you can correct every line.
- It needs a laptop with WebGPU (Chrome or Edge). The sound stays on the computer. The button does not show on phones.
- **Fast** downloads 400 MB the first time. **Most accurate** downloads 1.7 GB and takes about twice as long.
- `js/scribe.js` cuts the sound at quiet moments into pieces of up to 30 seconds. The text comes from the original sound: in our test, cleaned sound gave more mistakes, also in noise.
- A lecturer says "sample space" and the model may write it in Arabic letters. `js/terms.js` compares the sounds and puts the English word back.
- The page also learns from the recording: a term that was written well in English twice is corrected in the rest of the lecture.
- **Special words**: type the terms of your lecture, for example `head, tail, coin`. `wrong = right` changes one word everywhere.

Measured on real lectures from Egyptian universities (word error rate, so a lower number is better):

| Test | Fast | Most accurate |
| --- | --- | --- |
| 60 clips from three courses, the model alone | 34.6% | 28.6% |
| The same clips with the English terms put back | 28.5% | 22.2% |
| 15 minutes of a probability lecture, on the website | 15.9% | 14.1% |
| Time for these 15 minutes (Intel i7-10750H, Intel graphics) | 4 to 5 minutes | about 9 minutes |

The rules for the terms were improved while looking at these lectures, so a new lecture may give a little more mistakes. Read the text again before you study from it.

Some graphics cards give wrong numbers without an error: a GTX 1650 Ti with an NVIDIA driver from 2021 wrote nonsense in our test. So the page first writes one sentence that it knows. If that is wrong, it stops and says which Windows setting to change.

## Share from WhatsApp (Android)
Install the app first. Then press Share on a voice message and choose Fourier. iPhones do not give this to websites: save the message in Files, then upload it.

## How the page finds a whistle

A voice always moves a little, so its energy spreads around each frequency. A whistle from a phone or a machine
stays on one frequency. `findTones` looks for a very sharp peak that also keeps the same rhythm (phase) during the
whole recording. In a test with 44 computer voices, it found 212 of 220 random whistles and made no mistake on the voices.
It does not find a whistle made with the mouth, because that one moves too. The neural network can remove it instead.

## Speed

The first version gave the neural network 10 ms at a time on one core: 5 minutes of sound took 190 seconds.
Now `engine.c` takes many frames together, and every core cleans its own part of the sound. On a computer with only 2 cores,
the same 5 minutes take 29 seconds. More cores are faster. The answer is the same (difference below -130 dB).

## Weak recordings

A phone call has no sound above 3.5 kHz and a voice message has none above 8 kHz. A very small network (59 KB) looks at the
bands that exist and guesses how loud the missing bands should be. This is a guess that sounds natural, not the original sound.
The page also balances low, middle and high tones.

## What the number means

"The noise is 27 dB quieter" compares the quietest moments (the pauses between the words) before and after.
It does not measure the noise that is left while the person speaks.

## Change something

- Another whistle: change `1000` in the `whistle` line of `samples()` in `js/noise.js`. The page finds the new frequency by itself.
- Another melody: change `NOTES` and `TUNE` in `js/noise.js`.
- Louder or softer sound: change `LOUD` in `js/voice-model.js`.
- Colours: the first lines of `css/style.css` and of `js/stage.js`.

## Put it online

Copy the folder into a GitHub repository that has Pages on, then push. This version lives in `am9385.github.io/fourier`.

## Credits
- `models/fast.bin`: the weights of [GTCRN](https://github.com/Xiaobin-Rong/gtcrn) by Xiaobin Rong, MIT License. Changed: stored as 16-bit numbers, and it runs in our own program (`engine/fast.c`).
- `engine/mp3.wasm`: [LAME](https://lame.sourceforge.io) 3.99, LGPL. `sh engine/build.sh /path/to/lame` builds it again.
- `vendor/media.js`: [Mediabunny](https://mediabunny.dev), MPL 2.0, not changed.

- Text: [Cohere Transcribe 2](https://huggingface.co/onnx-community/cohere-transcribe-2.0-ONNX) and [Nano](https://huggingface.co/onnx-community/cohere-transcribe-2.0-nano-ONNX), Apache License 2.0, and [Transformers.js](https://github.com/huggingface/transformers.js), Apache License 2.0. Both are downloaded when you press Start, not stored here.
- `models/terms.txt`: words counted in [Egyptian Arabic Lectures](https://huggingface.co/datasets/ismaeeelxd/Egyptian-Arabic-Lectures) (MIT License), with sounds from the CMU Pronouncing Dictionary. The tests used other lectures of the same dataset; two limits in `js/terms.js` were chosen with some of these test clips.
- `models/voice.bin`: the weights of `dpdfnet2_48khz_hr` from [DPDFNet](https://github.com/ceva-ip/DPDFNet) by Ceva, Apache License 2.0. Changed: stored as 16-bit numbers, and it runs in our own program (`engine/engine.c`).
- `models/bands.bin`: trained for this project on computer voices.
- `vendor/ogg-opus-decoder.min.js`: [wasm-audio-decoders](https://github.com/eshaz/wasm-audio-decoders), MIT License.
- Font: Outfit, SIL Open Font License 1.1.
