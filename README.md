# pi-roam-plugins

Plugins for [Pi Roam](https://pi.dev/roam).

| Plugin                                               | What it does                                                                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [Mochi](plugins/pi-roam-mochi)                       | A soft, round theme, in light and dark                                                                                                   |
| [ACP agents](plugins/pi-roam-acp)                    | Claude Code, Codex and Antigravity in Pi's own chat                                                                                      |
| [Connectors](plugins/pi-roam-connectors)             | Notion, Linear, Sentry and more, from cards                                                                                              |
| [Inbox](plugins/pi-roam-inbox)                       | GitHub, mail, chats and your notes in one list. Early, and needs [mgrd](https://github.com/geminixiang/pi-stuff/tree/main/packages/mgrd) |
| [Dictation](plugins/pi-roam-dictation)               | Speak into the message box: Taiwanese Mandarin mixed with English, on your own machine                                                   |
| [IME Enter](plugins/pi-roam-ime)                     | The Enter that picks a word in an input method never sends the message                                                                   |
| [Web Search](plugins/pi-roam-web-search)             | Native web search through CLIProxyAPI                                                                                                    |
| [Background Tasks](plugins/pi-roam-background-tasks) | Run Bash in the background and wake the conversation on completion                                                                       |
| [System Map](plugins/pi-roam-system-map)             | Trace services and inspect shared measurements with an agent                                                                             |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plugins/pi-roam-mochi/docs/images/desktop-dark.png">
  <img src="plugins/pi-roam-mochi/docs/images/desktop-light.png" alt="Pi Roam with the Mochi theme: a chat and a files pane as cards beside the sidebar">
</picture>

## Install

On the Plugins page, choose **Add plugin** and enter `git:github.com/geminixiang/pi-roam-plugins`, or run:

```sh
pi-roam plugin install git:github.com/geminixiang/pi-roam-plugins
```

This adds every plugin above. Turn off the ones you don't want on the Plugins page.

## Develop

Needs Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
git config core.hooksPath .githooks
npm run format
npm run check
npm test
pi-roam plugin install "$PWD"
```

After an edit, press **Apply** on the Plugins page. Each plugin lives in its own folder under `plugins/`.

## License

[MIT](LICENSE)
