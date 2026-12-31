# Dictation

A microphone in [Pi Roam](https://pi.dev/roam)'s message box. Press it and speak: each sentence is written down as you pause. Nothing is sent until you send it. Made for Taiwanese Mandarin mixed with English.

## Set up

1. On the machine that runs Pi: `brew install whisper-cpp`.
2. Press the microphone and choose **Download it**. The model [Breeze ASR 25](https://huggingface.co/MediaTek-Research/Breeze-ASR-25) takes 1.1 GB, once.
3. Add names and English words you often say. Right-click or hold the microphone to open the list again. The browser loads your words only when you open this panel. Recognition still uses them with the panel closed.

## Good to know

- The sound goes to the machine that runs Pi, over Pi's own link, and is not kept. No speech service is involved.
- While you speak, the words so far float above the message box. They can still change until the sentence is written down.
- The model is loaded when you press the microphone and leaves memory (about 1.5 GB) after ten idle minutes. The next first sentence then takes longer.
- The browser needs https, or Pi's own machine, to allow the microphone.
- Only people who are Admin of Pi can dictate.
- The interaction follows [pi-roam-voice](https://github.com/badlogic/pi-roam-voice), which holds whole conversations by voice.

| Folder       | What it holds                                         |
| ------------ | ----------------------------------------------------- |
| `listen/`    | The microphone, finding sentences, joining their text |
| `recognize/` | whisper.cpp and the model                             |
| `ui/`        | The button, its states and the setup                  |
