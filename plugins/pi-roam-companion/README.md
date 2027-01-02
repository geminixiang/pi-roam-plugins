# Companion

In the Coding sidebar, open **⋯ → Companion** on a session, then tap a mascot to apply it and return to chat. On phones this opens a short bottom drawer. Tap your mascot to change it, change motion or remove it. Click the name to open the original conversation. Pinning and sorting work as before.

在側欄的工作階段選 **⋯ → 對話夥伴**，點選吉祥物就會套用並回到對話。手機使用底部小面板，點頭像即可更換、調整動畫或移除。點名稱照常聊天。釘選和排序不變。第二排新增小狗、貓熊、企鵝、貓頭鷹和六角恐龍。

When the desktop sidebar is collapsed, pinned sessions with companions stay below Search in the order shown by Pi’s loaded Pinned rows. Select a portrait to open its chat, or hover to see its name. Expand the sidebar to change pins or load more rows.

桌面收合側欄時，搜尋下方會依照 Pi 已載入的釘選順序顯示夥伴。點圖案可切換對話，滑鼠移上去可看名稱。

## Nicknames · 暱稱

在側欄 **⋯ → 對話夥伴** 為任何對話取暱稱。這是個人設定，不會改變原名，也不需要吉祥物或語音服務。將滑鼠移到頭像上可查看暱稱和原名。

Set or clear a personal **Nickname** in **⋯ → Companion**. The original chat title stays unchanged. Hover over a mascot to see both names. A nickname remains when you change or remove the mascot. Companion owns this per-person, per-session mark. Voice reads it alongside other ways to address an agent; call-specific words do not restrict what you can save.

## Voice calls · 語音通話

從新對話或主對話按輸入列的**波形**，選擇語音服務，儲存金鑰後開始通話。不用先選吉祥物。收起面板或切換畫面不會掛斷，也不會更改預設對象。收起或靜音仍可能計費。

- **跨對話傳話：**「狐狸，進度如何？」、「阿橘，幫我整理今天的待辦。」每次說一個收件人，等回覆期間仍能問另一個。可以用暱稱、吉祥物或完整對話名稱。重名、找不到或收件人不明時不傳送，請改用唯一的稱呼再說一次。
- **預設對象：** 從主對話開始時，「Pi」指發起通話的主 Agent。從新對話開始時沒有預設，請直接點名。「再問他」指本次通話上一次指定的對象，不是最新回覆的人。GPT-Live 或 Gemini 手動轉交請以「狐狸，……」或「Pi，……」開頭，確認逐字稿中的稱呼後有逗號或冒號。

As Pi owner, use the waveform in a new chat (no default recipient) or in a main conversation (its agent is the default “Pi”). Use HTTPS or localhost, allow the microphone, and keep the page open. An existing tab may need a reload for the audio security policy. No key or microphone is needed for mascots. Dictation is separate.

**Routing.** Try “Fox, what changed?” then “Rabbit, please check the build.” Use one recipient per request. Gemini, Grok and Qwen receive a tool with a recipient field. GPT-Live transcript delegation and manual Gemini forwarding need an explicit name prefix with a comma or colon; a missing or unclear address can require repetition. An explicit reference to the previous contact follows the last addressed session ID, not whichever agent answered most recently. The panel shows who is being contacted and separate reply receipts.

The browser resolves the spoken name locally against visible, unarchived session titles, personal nicknames and mascot names. It does not upload a roster or use fuzzy matching. Matching ignores case and whitespace. Duplicate or unknown names do not fall back to the default. The server checks the recipient’s current access before sending and again before returning results. Use unique names: a voice provider can still misrecognize speech or select the wrong name. A single voice provider can hear replies from different conversations within this call. End the call before changing privacy contexts.

| Service                      | Setup                                                                                                                                          | Audio path                          | Charges                                                                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Gemini Live 1                | [Google AI Studio](https://aistudio.google.com/api-keys)                                                                                       | Live WebSocket, single-use token    | [Free tier and usage pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-live-1). Review data-use terms before using a free project. |
| GPT-Live 1.2                 | [OpenAI API keys](https://platform.openai.com/api-keys)                                                                                        | WebRTC, client delegation           | [Live duration](https://developers.openai.com/api/docs/pricing#live-session-duration), billed separately from ChatGPT.                         |
| Grok Voice 3.0               | [xAI API keys](https://console.x.ai/team/default/api-keys)                                                                                     | Realtime WebSocket, temporary token | [Speech-to-speech and text input](https://docs.grok.com/developers/pricing#voice-pricing).                                                     |
| Qwen 3.8 Omni Flash Realtime | [Alibaba Cloud Model Studio](https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key) and matching Singapore workspace ID | WebRTC                              | [Model Studio](https://www.alibabacloud.com/help/en/model-studio/model-pricing) bills audio, text and repeated context.                        |

Save one key per provider in the call panel, never in chat. Pi Secrets stores it on the host. **Manage key** replaces or removes the saved key; this does not revoke it at the provider. Saving does not test access or launch a call. Credentials, region, quota and model availability are provider-specific. Switching providers ends the call. Start again to use the new provider; the plugin does not transfer the previous voice transcript.

**Troubleshooting:** The microphone belongs to the device running the browser, not necessarily the Pi server. If no input is detected on a remote desktop, open Pi directly in a browser on a device with a microphone. Check browser and OS permissions for access errors. Reload the page if the audio processor cannot load after an update. Gemini and Grok use the browser’s native output sample rate and convert capture to the provider’s requested rate.

For WebSocket calls, an error reports the phase and close code without echoing the provider’s raw message. [Gemini’s codes](https://ai.google.dev/api/live#websocket-close-codes) are not unique diagnoses: 1006 means no close frame, 1007 may indicate unsupported setup, 1008 includes model access or authentication, and 1011 includes service or quota failures. The Gemini setup leaves the optional locale unset and requests Taiwanese Mandarin in its instructions.

**Checking a handoff:** In an existing chat, ask “Pi, what did we just change?” Watch for the pending status and then the reply indicator. The voice model’s spoken acknowledgment is not a delivery receipt. If Gemini did not request a handoff, the panel can offer the transcribed speech at the end of a turn. Review it before tapping send: speech recognition can be partial or late. Only the displayed text is relayed. A new utterance or an automatic handoff invalidates the previous button. No caption is sent just because it exists.

The microphone streams directly to the chosen provider. The server exchanges SDP for WebRTC or obtains a temporary token; it does not proxy audio. The provider receives the agent’s final text for relayed requests. It is not given machine tools, tool results or a copy of the session history. A reply can still contain details from that history. Use a separate unshared session and non-sensitive tasks to try it. Partial or incorrect speech recognition is possible, including missing negations. GPT-Live sends delegation IDs, not a complete task, so the bridge aligns transcript fragments by time and may ask for repetition. Captions are for this call only; relayed messages and agent answers stay in the normal Pi conversation.

The bridge sends a plugin-authored follow-up to the addressed main agent, not an approval. That agent retains its existing capabilities, including any automatic approvals already enabled. Wait for real results; if Pi asks for approval, use its normal controls. Shared or archived conversations, subagent tabs, and ambiguous combined answers are not supported. You can keep speaking while the agent works. **Mute** silences the microphone, not billing. **Minimize**, Close, Escape or Back dismisses the panel without ending the call. Navigation does not change the default recipient. Open the call from the session name on the call bar or any main waveform to see captions. Use **End call** to disconnect. Reloading or closing the page ends the call; mobile browsers may suspend it when backgrounded. This does not cancel submitted work. Dropped connections require a new call; no automatic replay or paid reconnect. The host agent’s normal model charges are separate.

The provider protocols are tested with fixtures. Mock tests do not certify live account access, accent quality, latency or actual spend.

## In a chat

On phones the mascot floats in the Chat tab strip above the messages. With additional tabs it moves beside the controls to keep them usable. On desktop it floats over the top center of the main chat. It stays the same size while scrolling (44 px on desktop, 46 px on phones), without reserving a row. Tap the face to open its profile, then the large portrait to greet it. Sessions without a mascot and subagent tabs are unchanged.

The face falls asleep immediately at rest, works when busy, perks up and hops for unread replies, and shakes its head on failure. Idle sidebar portraits stay still. The accessible label gives the status in words. The animation switch applies immediately to this browser; system reduced motion takes priority. Hidden tabs and offscreen portraits stop sampling frames.

手機上夥伴浮在「聊天」分頁列中央，多分頁時讓到右側；電腦上浮在主對話頂端中央。捲動時維持原來的大小。閒置時直接閉眼睡覺，工作時專注地移動視線，有未讀回覆時輕跳，失敗時搖頭。點頭像開啟面板，再點大頭像跟牠打招呼。動畫開關會立即套用到這個瀏覽器；系統的「減少動態效果」優先。

## Activity

The floating portrait follows the main conversation's native run and work step. The large portrait follows the open conversation when available. The sidebar uses the lighter session summary. Idle sidebar portraits do not subscribe to conversation state.

| Signal                                            | Motion                                         |
| ------------------------------------------------- | ---------------------------------------------- |
| Idle / resume                                     | Closed eyes and floating Zs / wake and stretch |
| Composer input / dictation active / transcription | Look over / lean in / think and nod            |
| Generating / writing a visible reply              | Look up / move the mouth                       |
| Generic tool / recognizable search / Bash         | Wrench / magnifier / laptop                    |
| Compacting / waiting for input                    | Tilt while thinking / peek                     |
| Background work / unread reply                    | Glance aside / hop                             |
| Read / edit or reply / compact                    | Book / pencil / folder                         |
| Stopped / failed                                  | Tilt once / shake the head                     |

Typing, streaming, voice, actionable requests and task chips use local UI cues, not message contents. These cues depend on the corresponding controls being present. The writing pose follows updates to a rendered answer, not every generated token. A search wrapped in a generic tool such as Code Mode looks like tool use. Tap the sleeping profile to wake it briefly for its greeting. Disabling motion keeps the props still. No extra microphone access, polling or model calls.

## Character design

The ten original SVGs in `avatar.tsx` define the characters. Keep their silhouettes, proportions, colors and expressions. Build motion on these drawings, so turning motion off shows the original artwork. The SVGs are the foundation, not a fallback for another avatar library.

[Bloub Core](https://github.com/meowsora/bloub) 3.0.0 ([MIT](BLOUB-LICENSE)) supplies movement and gaze, not the artwork. The player transforms the SVG and its eyes and mouth directly, without WebGL, a canvas or network requests. Motion is a visual cue, not an authorization or task result.

## Scope

- Ten original icons: Sprout, Fox, Cat, Bunny, Bear, Puppy, Panda, Penguin, Owl and Axolotl. The choice is a personal mark on the session in Pi, not a shared role or a machine preference. It follows the same person across devices. Removing it does not delete or stop anything.
- Working, unread and failed gestures use Pi's session summary; idle rows keep their time. No transcript content reads, model calls, new permissions, memory or schedules. Existing automation is independent.
- The action uses the Coding menu; React portals attach to native rows and the main transcript. The floating portrait does not read or alter the scroll position. A different sidebar without those hooks will not show them. A person without access to the global selection may not be able to edit choices.
