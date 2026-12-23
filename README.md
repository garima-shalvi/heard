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
6. **Decide.** Heard speaks only when the best match is clearly ahead of the second (by about 4%) and as close as that phrase's own takes usually are. Otherwise it asks, or says it doesn't know.

| File | What it does |
|---|---|
| `js/dsp.js` | Speech detection and sound features |
| `js/engine.js` | Time alignment, personal weighting, decisions, self-check |
| `js/audio.js`, `js/worklet.js` | Microphone, end-of-speech detection, playback |
| `js/store.js` | On-device storage, backup and restore |
| `js/app.js` | Screens |
| `eval/run.js` | Accuracy test |
| `eval/impaired_speech_test.ipynb` | Colab test on real impaired speech, with a neural comparison |

## Results on impaired speech

Tested on [EasyCall](https://huggingface.co/datasets/changelinglab/easycall-dysarthria), recordings of Italian phone commands: 26 speakers with dysarthria and 24 healthy speakers, 10 commands, three recordings to learn from, and the rest of each speaker's sessions for testing. Nobody's voice was used to train anything beforehand.

| | With dysarthria | Healthy |
|---|---|---|
| Best guess right (chance is 10%) | **83.3%** | 94.6% |
| Neural baseline (wav2vec 2.0 XLS-R, frozen) | 68.1% | 92.8% |
| Said the right phrase aloud | 63.6% | 89.1% |
| Right phrase spoken, or offered as a choice | 92.1% | 95.8% |
| Said a **wrong** phrase aloud | 2.2% | 0.8% |

| Severity of dysarthria | Speakers | Heard | Neural baseline |
|---|---|---|---|
| 1 (mildest) | 16 | 89.6% | 79.7% |
| 2 | 6 | 79.7% | 53.1% |
| 3 | 4 | 63.3% | 44.2% |

Heard scored higher than the baseline for 23 of the 26 speakers with dysarthria. Accuracy is averaged over speakers and ranges from 43.3% to 100%. Results for each speaker are in `eval/easycall_by_speaker.csv`.

**What this test changed.** At first Heard said a wrong phrase aloud 13.2% of the time, because it spoke even when two phrases were almost tied. It now needs a clear lead, or it asks. The size of that lead was chosen on ten other commands from the same speakers, then checked once on these ten.

**Limits**
- It is much weaker for severe dysarthria, and only four speakers had it.
- The baseline is a simple one: averaged features with no fine-tuning. A trained model could do better.
- The commands include near-identical ones, such as `cancella`, `cancella-contatto` and `cancella-tutto`.
- When a command was never saved, Heard still spoke for about 18% of attempts by speakers with dysarthria (an estimate from the saved scores).
- This is one language and one dataset. It has not been tried with real users yet.

## Results on typical speech

Tested on the [Free Spoken Digit Dataset](https://github.com/Jakobovski/free-spoken-digit-dataset): 6 speakers without impaired speech, 10 words, 1,200 test recordings.

| Condition | Best guess right | Said the right word aloud | Said a **wrong** word aloud |
|---|---|---|---|
| 5 recordings per word | 97.3% | 87.3% | 0.3% |
| 3 recordings per word | 95.8% | 86.5% | 0.3% |
| 1 recording per word | 92.0% | 73.0% | 0.7% |
| Hands-free (stricter) | 97.3% | 80.7% | 0.0% |
| Uneven speed (0.6x to 1.6x) | 97.2% | 84.0% | 0.2% |
| Background noise, 20 dB | 95.1% | 81.1% | 0.6% |
| Background noise, 10 dB | 91.4% | 63.8% | 2.3% |
| Speed and pitch both changed | 55.1% | 9.3% | 0.6% |

Words it was never taught were spoken aloud by mistake 8.6% of the time with three recordings per word and 5.7% with five. Hands-free, that is 3.0% and 2.1%.

**Why the app asks for three recordings:** it keeps setup short for people who tire easily when speaking. More recordings make it more accurate, and corrections add them during use.

Reproduce it:

```bash
git clone --depth 1 https://github.com/Jakobovski/free-spoken-digit-dataset ../fsdd
npm run eval -- ../fsdd/recordings
npm test
```

For EasyCall, run `eval/impaired_speech_test.ipynb` in Colab.

## Safety

Heard is not a medical device and should not be relied on in an emergency. Every phrase can also be spoken by tapping it.

## Credits

Code: MIT. Font: Atkinson Hyperlegible, Braille Institute (licence in `fonts/`). Sample voice made with eSpeak NG. Test data is not included: Free Spoken Digit Dataset (CC BY-SA 4.0) and EasyCall (Turrisi et al., 2021, CC BY-NC 2.0).
