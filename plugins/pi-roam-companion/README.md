# Companion

In the Coding sidebar, open **⋯ → Companion** on a session, then tap a mascot to apply it and return to chat. On phones this opens a short bottom drawer. Tap your mascot to change it, change motion or remove it. Click the name to open the original conversation. Pinning and sorting work as before.

在側欄的工作階段選 **⋯ → 對話夥伴**，點選吉祥物就會套用並回到對話。手機使用底部小面板，點頭像即可更換、調整動畫或移除。點名稱照常聊天。釘選和排序不變。第二排新增小狗、貓熊、企鵝、貓頭鷹和六角恐龍。

When the desktop sidebar is collapsed, pinned sessions with companions stay below Search in the order shown by Pi’s loaded Pinned rows. Select a portrait to open its chat, or hover to see its name. Expand the sidebar to change pins or load more rows.

桌面收合側欄時，搜尋下方會依照 Pi 已載入的釘選順序顯示夥伴。點圖案可切換對話，滑鼠移上去可看名稱。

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
