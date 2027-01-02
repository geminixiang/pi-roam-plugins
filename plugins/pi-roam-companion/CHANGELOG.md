# Changelog

## [0.7.1]

- Make Nickname a personal Companion setting. Show it alongside the original title on mascot hover. Handle conflicts with terms like “Pi” in voice routing, not when naming a companion.

## [0.7.0]

- Start a global voice call from a new or existing chat. Address unshared agents by personal nickname, mascot or full title in the same call. Show routing and reply receipts and refuse ambiguous destinations. Keep the original voice contract and existing keys.

## [0.6.4]

- Make Pi handoffs explicit in the voice instructions and display reply status. Support Gemini tool calls without provider IDs and let the owner forward reviewed speech when no tool was called.

## [0.6.3]

- Keep voice calls connected to their original session when the panel closes or you switch chats. Reopen captions, mute or hang up from the call bar. Minimized calls still use the microphone and may incur charges.

## [0.6.2]

- Let Gemini detect speech without forcing a locale. Distinguish WebSocket handshake, setup and in-call disconnects with the close code and a safe explanation.

## [0.6.1]

- Identify microphone, playback, worklet and connection failures separately. Use the browser’s audio device rate for Gemini and Grok instead of forcing 48 kHz.

## [0.6.0]

- Add optional voice calls to an unshared main conversation. Choose Gemini, OpenAI, Grok or Qwen, use Pi Secrets for credentials, and relay requests to the existing agent without granting the voice model machine tools.

## [0.5.2]

- Keep pinned companions below Search when the desktop sidebar is collapsed. Select one to open its session.

## [0.5.1]

- Sleep immediately at rest and use animated tools for searches, commands, reading and writing.

## [0.5.0]

- Add Puppy, Panda, Penguin, Owl and Axolotl to the second row of the picker. Existing personal choices keep their original marks.

## [0.4.1]

- Move the phone mascot to the chat tab strip so messages remain readable.

## [0.4.0]

- Map every native main run and step to motion, with extra cues for typing, dictation, requests, background work, replies and rest.

## [0.3.2]

- Pick a mascot in a short bottom drawer on phones. A single tap applies the choice and returns to chat on all screens.

## [0.3.1]

- Float a fixed-size mascot over the chat and show activity through motion instead of labels. Tap to open the profile.

## [0.2.0]

- Animate the original SVGs while working. Tap the larger mascot for a greeting. Motion respects the system setting and can be turned off locally.

## [0.1.0]

- Personal session mascots in the native sidebar.
