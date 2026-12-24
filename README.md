# Mochi

A soft, round theme for [Pi Roam](https://pi.dev/roam), in light and dark.

## Install

On the Plugins page, choose **Add plugin** and enter this repository's address, or run:

```sh
pi-roam plugin install https://github.com/geminixiang/pi-roam-mochi
```

Needs Pi Roam 1.10 or newer. To get the stock look back, turn Mochi off on the Plugins page.

## What it changes

- **Colours:** from two [Rex](#credits) themes, Merino Light and Ink Meridian (slightly lightened).
- **Shapes:** larger corner radii, no dividing lines, and panes as cards in a frame.
- **Sidebar:** taller rows, a capsule for the current session, and a narrower minimum width.
- **Account:** your initial instead of your full name.
- **Touch:** larger targets, and buttons that respond as soon as you press.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
```

Needs Node 26.15.1 or newer. After an edit, press **Apply** on the Plugins page.

| File                    | What it holds                        |
| ----------------------- | ------------------------------------ |
| `tokens.css`            | Colours and corner sizes             |
| `frame.css`             | Lines, tabs, cards, sidebar, phone   |
| `touch.css`, `press.ts` | Press feedback and touch target size |
| `web.tsx`               | Loads the styles, draws the account  |

Before changing the styles:

- Keep them in the CSS files. The page's security policy silently blocks `<style>` elements added by script.
- Don't use `url()`. It breaks the build.
- Class names contain a build hash, so match the stable part: `[class*="_rail_line"]`. A Pi Roam update may rename one.
- Check a browser, the macOS app and a phone. Each lays out the top of the window differently.

## Credits

Colours and sidebar style come from Rex. Press feedback is adapted from pi-mobile.
