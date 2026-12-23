# Heard

**Say it your way. Heard will say it clearly.**

Heard is a voice app for people whose speech others find hard to understand, for example after a stroke or with cerebral palsy. You record a phrase three times, however it comes out. When you attempt it again, Heard recognises *your* sounds and says the phrase clearly.

- **Any language.** It compares sounds with sounds. It has no vocabulary and no language model.
- **Private and offline.** Everything runs in the browser. Recordings never leave the device.
- **Hands-free or one switch.** It can keep listening without a tap, or work from the Space key.
- **Asks when unsure.** It shows choices instead of guessing aloud.
- **Learns from corrections.** Tap the right phrase and that recording joins its examples.

## Try it in one minute

Open **https://garima-shalvi.github.io/heard/** and choose **Try a sample voice**. You need no microphone. The sample voice is computer-made.

## Run it

```bash
npm start            # serves the folder on http://localhost:8080
# or: python3 -m http.server 8080
```

There is nothing to install or build. The microphone works only on `localhost` or over `https`.

**Deploy on GitHub Pages:** push this folder to a public repository, then open Settings > Pages > Deploy from a branch > `main` / root.

## How it works

1. **Find the speech.** Silence is trimmed from both ends. Pauses inside a phrase are kept.
2. **Describe the sound.** Every 10 ms becomes 26 numbers: 13 MFCCs and their rate of change, normalised for each recording.
3. **Line up the timing.** Dynamic time warping matches recordings spoken at different speeds.
4. **Learn the person.** Comparing a person's own takes shows which sound features they keep steady. Those count more.
5. **Match the room.** If there is background noise, the same noise is added to the saved recordings first.
6. **Decide.** Heard speaks only when the best match is clearly ahead of the second and as close as that phrase's own takes usually are. Otherwise it asks, or says it doesn't know.

| File | What it does |
|---|---|
| `js/dsp.js` | Speech detection and sound features |
| `js/engine.js` | Time alignment, personal weighting, decisions, self-check |
| `js/audio.js`, `js/worklet.js` | Microphone, end-of-speech detection, playback |
| `js/store.js` | On-device storage, backup and restore |
| `js/app.js` | Screens |
| `eval/run.js` | Accuracy test |
| `eval/impaired_speech_test.ipynb` | Colab test on real impaired speech, with a neural comparison |

## Results

Tested on the [Free Spoken Digit Dataset](https://github.com/Jakobovski/free-spoken-digit-dataset): 6 speakers, 10 words, 1,200 test recordings the app had not learned from. Each speaker has a separate model.

| Condition | Best guess right | Said the right word aloud | Said a **wrong** word aloud |
|---|---|---|---|
| 5 recordings per word | **97.3%** | 87.8% | 0.4% |
| 3 recordings per word | 95.8% | 87.2% | 0.3% |
| 1 recording per word | 92.0% | 73.0% | 0.7% |
| Hands-free (stricter) | 97.3% | 80.7% | 0.0% |
| Uneven speed (0.6x to 1.6x) | 97.2% | 84.8% | 0.2% |
| Background noise, 20 dB | 95.1% | 81.2% | 0.8% |
| Background noise, 10 dB | 91.4% | 63.9% | 2.3% |
| Speed and pitch both changed | 55.1% | 9.4% | 0.7% |

In the remaining cases it asked, said it didn't know, or heard no speech.

**Words it was never taught** (each pair of words hidden in turn): spoken aloud by mistake 9.4% of the time with three recordings per word and 5.8% with five. Hands-free, that is 3.0% and 2.1%.

**Why the app asks for three:** it keeps setup short for people who tire easily when speaking. More recordings make it more accurate, and corrections add them during use.

**Room matching** adds the noise of the current room to the saved recordings before comparing. At 10 dB it raises best-guess accuracy from 85.8% to 91.4%.

The confidence limits were tuned on 1,500 other recordings from the same six speakers, not on the test recordings.

### Please read this before quoting the numbers

- **These speakers do not have impaired speech.** Accuracy for the people Heard is for may be lower. `eval/impaired_speech_test.ipynb` tests it on EasyCall, a dataset of people with dysarthria.
- Results differ by person: from 90% to 100% across the six speakers.
- In loud noise it says a wrong word aloud 2.3% of the time.
- It is weak when a person's pitch changes a lot between recordings.
- Personal weighting helps only a little here (96.8% to 97.3%).

Reproduce it:

```bash
git clone --depth 1 https://github.com/Jakobovski/free-spoken-digit-dataset ../fsdd
npm run eval -- ../fsdd/recordings
npm test
```

## Safety

Heard is not a medical device and should not be relied on in an emergency. Every phrase can also be spoken by tapping it.

## Credits

Code: MIT. Font: Atkinson Hyperlegible, Braille Institute (licence in `fonts/`). Sample voice made with eSpeak NG. The test dataset is CC BY-SA 4.0 and is not included here.
