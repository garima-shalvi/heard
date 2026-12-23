# Devpost entry: Heard

Text in [square brackets] is for you to fill in. Delete anything that isn't true for you.

**Tagline:** Say it your way. Heard will say it clearly.

## Inspiration
Some people know exactly what they want to say, but a stroke, cerebral palsy or another condition makes their speech hard for others to follow. Voice assistants are trained mostly on typical speech, so they often fail the people who could gain most from them. [Add your own reason for caring about this.]

## What it does
You record a phrase about five times, however it comes out. When you attempt it again, Heard recognises your sounds and says the phrase clearly. If it isn't sure, it asks. It can listen hands-free, because many people who need it can't easily tap a screen. A relative can record the clear version, so it works even in languages the device has no voice for.

Judges: choose **Try a sample voice** on the first screen. It needs no microphone or account.

## How we built it
Heard does not turn speech into text. It compares new recordings with the person's own examples, using MFCC sound features and dynamic time warping. It also learns which features that person keeps steady and gives them more weight. It is plain JavaScript with no framework, server or API key, and it works offline.

## Challenges
- **Knowing when to stay quiet.** Saying the wrong thing for someone is worse than asking. Heard learns how much each person's own recordings vary and speaks only inside that range.
- **Ignoring everyone else.** Our first version spoke for 12.4% of words it had never been taught. Judging each phrase by its own natural variation cut that to 5.8%, and to 2.1% in hands-free mode.
- **Noisy rooms.** Heard adds the room's noise to its saved recordings before comparing. In heavy noise that raised accuracy from 85.8% to 91.4%.

## Accomplishments
- 97.3% best-guess accuracy from five recordings per word, on typical speakers
- It said a wrong word aloud in 0.4% of those tests, and in none of them hands-free
- Accuracy held at 97.2% when speed varied from 0.6x to 1.6x inside a word

## Limits
Our test speakers do not have impaired speech, so we cannot yet claim accuracy for the people Heard is for. [If you run the Colab notebook, replace this sentence with the EasyCall result.] It is weaker in loud rooms and when pitch changes a lot. It is not a medical device.

## What's next
Testing with people who have speech impairments and with speech therapists, with consent. Then more languages for the starter phrases.

## Built with
JavaScript, Web Audio API, AudioWorklet, Web Speech API, IndexedDB, Service Worker, HTML, CSS.
