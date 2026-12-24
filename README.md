# pi-roam-plugins

Plugins for [Pi Roam](https://pi.dev/roam).

| Plugin                         | What it does                           |
| ------------------------------ | -------------------------------------- |
| [Mochi](plugins/pi-roam-mochi) | A soft, round theme, in light and dark |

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
npm run format
npm run check
pi-roam plugin install "$PWD"
```

After an edit, press **Apply** on the Plugins page. Each plugin lives in its own folder under `plugins/`.

## License

[MIT](LICENSE)
