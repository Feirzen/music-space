# Music Space 🎸

Campfire guitar, in one app that works with no signal.

**Live:** https://feirzen.github.io/music-space/ (add it to your Home Screen)

- **Library:** songs in Sets that unlock as you nail them. Transpose, capo, "fit my range", autoscroll, tap any chord for its fingering, strum or fingerpick view, and a button to hear the original on Spotify.
- **Practice:** mic tuner, metronome, chord library, Chord Flash, Chord Rush and a shape quiz.
- **Path:** short Duolingo-style lessons with boss levels.

Built-in songs are public domain. Your own songs, PDFs and progress sync to the **private** repo `music-space-library` using a token that stays on your device.

## Updating the app on phones

Phones keep a saved copy of the app so it opens with no signal. After changing any app file, run this from the `music-space` folder before committing:

```
python3 tools/stamp_sw.py
```

It stamps a fingerprint of the app files onto `VERSION` in `sw.js` (like `ms-v2.6.0-1a2b3c4d`), so phones see "New version ready · Refresh". Running it again with no changes does nothing. `python3 tools/stamp_sw.py --check` only checks.
