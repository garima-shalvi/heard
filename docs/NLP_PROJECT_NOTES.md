# Notes for the NLP course report

**Possible title:** Few-shot, language-independent phrase recognition for atypical speech, running on the device

**Check first:** ask your professor whether a project also entered in a hackathon is allowed, and what you need to declare.

## Question
Can a person-specific matcher, given five or fewer examples per phrase, recognise phrases reliably enough to speak for someone, without a language model or pre-training?

## Method, in the order you would explain it
1. **MFCC features** (`features` in `js/dsp.js`): 25 ms windows, 10 ms steps, 26 mel filters, 13 coefficients plus deltas, mean and variance normalisation per recording.
2. **Dynamic time warping** (`dtw` in `js/engine.js`): symmetric steps, diagonal weight 2, Sakoe-Chiba band of 25%, cost divided by n + m.
3. **Personal weighting** (`learnWeights`): align every pair of takes of the same phrase and measure the variance of each feature along the path. Weight = 1 / (0.7 × variance + 0.3 × average variance).
4. **Phrase score:** mean of the two closest takes.
5. **Room matching** (`inRoom`): average mel energy of the quiet parts around the attempt is added to the saved takes, scaled by loudness, before the logarithm. This is a simple form of noise-matched templates.
6. **Open-set decision** (`match`): doubt = log(best / that phrase's usual spread) + log(best / second). Speak if doubt ≤ 0.07, or ≤ 0 hands-free, with a stricter limit as noise rises. A phrase's spread is half its own leave-one-out distance and half the average over phrases.

Limits were tuned on takes 25 to 49 of each word and tested on takes 0 to 24. The speakers are the same, so say so.

## Experiments already run (`docs/results.txt`)
- Number of examples: 92.0% (1), 94.0% (2), 95.8% (3), 96.7% (4), 97.3% (5)
- Ablations: normalising matters most (93.2% without it). Room matching adds 5.6 points at 10 dB. Personal weighting adds 0.5 points. Deltas made no difference (97.3% either way), so report that honestly.
- Open set: never-taught words wrongly spoken fell from 12.4% (first version) to 5.8%, or 2.1% hands-free
- The cost: in clean audio it now says the right word aloud 87.8% of the time instead of 90.3%, and a wrong one 0.4% instead of 0.1%. In 10 dB noise, wrong words rose from 0.8% to 2.3% while right ones rose from 50.0% to 63.9%.

With 1,200 tests from only six speakers, differences under about 1 point are too small to call an improvement.

## What would make it a stronger project
1. **Run `eval/impaired_speech_test.ipynb` in Colab.** It tests Heard on EasyCall (Italian, people with dysarthria) and compares it with wav2vec 2.0. It was checked on stand-in files, not on EasyCall itself, so the first run may need a small fix.
2. **Pitch robustness.** Try vocal tract length normalisation, since pitch shift is the clearest weakness.
3. **A real user test**, with written consent and your professor's approval.

## Background reading to look up and cite
- Sakoe and Chiba (1978), dynamic programming optimisation for spoken word recognition
- Davis and Mermelstein (1980), comparison of parametric representations (MFCC)
- Turrisi et al. (2021), the EasyCall corpus
- Kim et al. (2008), the UASpeech dysarthric speech database
- Rudzicz et al. (2012), the TORGO database

## Questions you should be able to answer
- Why not use Whisper? It outputs words it knows. If someone's "water" sounds like "wawa", its guess may be wrong or change each time. Heard only needs the sound to be consistent.
- Why DTW and not a trained network? Five examples are too few to train one from scratch, and DTW needs no training data or server.
- When does it fail? Similar-sounding phrases, loud noise, and large pitch changes.
