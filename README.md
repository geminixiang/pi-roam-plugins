# pi-roam-plugins

Plugins for [Pi Roam](https://pi.dev/roam).

| Plugin                                               | What it does                                                                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [Mochi](plugins/pi-roam-mochi)                       | A soft, round theme, in light and dark                                                                                                   |
| [Companion](plugins/pi-roam-companion)               | Optional personal mascots and live status on session rows                                                                                |
| [Subagent Reuse](plugins/pi-roam-reuse)              | Find native helpers by prior assignments and reports, including archived conversations                                                   |
| [ACP agents](plugins/pi-roam-acp)                    | Built-in and custom local ACP agents in native chat and subagents                                                                        |
| [Connectors](plugins/pi-roam-connectors)             | Notion, Linear, Sentry and more, from cards                                                                                              |
| [Inbox](plugins/pi-roam-inbox)                       | GitHub, mail, chats and your notes in one list. Early, and needs [mgrd](https://github.com/geminixiang/pi-stuff/tree/main/packages/mgrd) |
| [Matrix Reader](plugins/pi-roam-matrix)              | Let private sessions subscribe to permitted Matrix messages, review them and acknowledge locally                                         |
| [Dictation](plugins/pi-roam-dictation)               | Speak into the message box: Taiwanese Mandarin mixed with English, on your own machine                                                   |
| [IME Enter](plugins/pi-roam-ime)                     | The Enter that picks a word in an input method never sends the message                                                                   |
| [Web Search](plugins/pi-roam-web-search)             | Native web search through CLIProxyAPI                                                                                                    |
| [Background Tasks](plugins/pi-roam-background-tasks) | Run Bash in the background and wake the conversation on completion                                                                       |
| [Blender](plugins/pi-roam-blender)                   | Inspect a 3D scene beside chat and render a Cycles still from a selected view                                                            |
| [System Map](plugins/pi-roam-system-map)             | Trace services and inspect shared measurements with an agent                                                                             |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plugins/pi-roam-mochi/docs/images/desktop-dark.png">
  <img src="plugins/pi-roam-mochi/docs/images/desktop-light.png" alt="Pi Roam with the Mochi theme: a chat and a files pane as cards beside the sidebar">
</picture>

## Blender preview

Open a local [Blender](plugins/pi-roam-blender) scene from chat or Files, walk through it at eye level and render a still.

![Studio.blend open in Pi Roam beside the chat, showing an interactive 3D living room](docs/images/studio-desktop.webp)

## Install

For the complete bundle, use Pi Roam 1.12 or newer. On the Plugins page, choose **Add plugin** and enter `git:github.com/geminixiang/pi-roam-plugins`, or run:

```sh
pi-roam plugin install git:github.com/geminixiang/pi-roam-plugins
```

This adds every plugin above. Turn off the ones you don't want on the Plugins page. If you installed Blender or Matrix separately, avoid registering the same plugin twice. Both require local setup; see their guides before use.

## Develop

Needs Node 26.15.1 or newer. The development and test baseline is Pi Roam 1.12.0. Use TypeScript with ES modules for source, scripts and test fixtures. Run scripts directly with Node, for example `node scripts/sync-activity.ts --check`.

```sh
npm install --ignore-scripts
git config core.hooksPath .githooks
npm run format
npm run check
npm test
pi-roam plugin install "$PWD"
```

After an edit, press **Apply** on the Plugins page. For package.json changes, run `npm install --ignore-scripts` first, then apply and restart Pi. Each plugin lives in its own folder under `plugins/`.

## License

[MIT](LICENSE)
