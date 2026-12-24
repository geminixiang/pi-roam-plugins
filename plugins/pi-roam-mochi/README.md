# Mochi

A soft, round theme for [Pi Roam](https://pi.dev/roam), in light and dark.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark.png">
  <img src="docs/images/desktop-light.png" alt="Pi Roam with the Mochi theme: a chat and a files pane as cards beside the sidebar">
</picture>

<p>
  <img src="docs/images/phone-chat.png" width="260" alt="A chat on a phone, light">
  <img src="docs/images/phone-sidebar.png" width="260" alt="The sidebar on a phone, dark">
</p>

## Install

Mochi comes with [pi-roam-plugins](../../README.md#install). Needs Pi Roam 1.10 or newer.

To get the stock look back, turn Mochi off on the Plugins page.

## What it changes

- **Colours:** from two [Rex](#credits) themes, Merino Light and Ink Meridian (slightly lightened).
- **Shapes:** larger corner radii, no dividing lines, and panes as cards in a frame.
- **Sidebar:** taller rows, a capsule for the current session, and a narrower minimum width.
- **Account:** your initial instead of your full name.
- **Touch:** larger targets, and buttons that respond as soon as you press.

## Develop

See [Develop](../../README.md#develop) for setup.

| Path                            | What it holds                        |
| ------------------------------- | ------------------------------------ |
| `styles/tokens.css`             | Colours and corner sizes             |
| `styles/frame.css`              | Lines, tabs, cards, sidebar, phone   |
| `styles/touch.css`              | Press feedback and touch target size |
| `interaction/press-feedback.ts` | Touch press state tracking           |
| `web.tsx`                       | Loads the styles, draws the account  |

Before changing the styles:

- Keep them in the CSS files. The page's security policy silently blocks `<style>` elements added by script.
- Don't use `url()`. It breaks the build.
- Class names contain a build hash, so match the stable part: `[class*="_rail_line"]`. A Pi Roam update may rename one.
- Check a browser, the macOS app and a phone. Each lays out the top of the window differently.

## Credits

Colours and sidebar style come from Rex. Press feedback is adapted from pi-mobile.
