# Mochi

A soft, round theme for [Pi Roam](https://pi.dev/roam), in light and dark. Short desktop Chat labels stay centered in the tab.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark.png">
  <img src="docs/images/desktop-light.png" alt="Pi Roam with the Mochi theme: a chat and a files pane as cards beside the sidebar">
</picture>

<p>
  <img src="docs/images/phone-chat.png" width="260" alt="A chat on a phone, light">
  <img src="docs/images/phone-sidebar.png" width="260" alt="The sidebar on a phone, dark">
</p>

## Phone sheets

With the shared phone title bar, the sidebar and right-hand menu backdrops each follow the exposed rounded corner of the chat. Below 48rem, standard Pi sheets with a header close button open at the bottom and take only the height their content needs. Long sheets can use the available height and scroll inside. This is a style change: Pi still owns dismissal, Back, focus and the keyboard. It does not replace desktop dialogs, whole pages, sidebar navigation or custom drawers.

## Reading long conversations

The outline floats over the transcript without changing its width or wrapping. Hover over the short marks at the right edge, tap them or use the keyboard to open the outline. Select one of your own messages to jump. Replies, headings, quoted text and other participants’ messages stay out of the outline. Escape or a click outside closes the list. The marks follow the current section. Each pane indexes only its loaded messages, not hidden history. Scrolling back to load earlier messages extends the outline. No model calls or separate copy of the transcript.

The reading styles use relative spacing and a Chinese reading measure without narrowing code blocks or tables. Inspired by [Cuvii’s typography notes](https://cuvii.dev/notes/zh/typography/).

## Install

Mochi comes with [pi-roam-plugins](../../README.md#install). Needs Pi Roam 1.10 or newer.

To get the stock look back, turn Mochi off on the Plugins page.

## What it changes

- **Colours:** warm paper in light mode and blue slate in dark mode, with jade highlights.
- **Shapes:** larger corner radii, no dividing lines, and panes as cards in a frame.
- **Sidebar:** taller rows, a tinted selection for the current session, and a narrower minimum width.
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

The original palette and sidebar were inspired by Rex. Press feedback is adapted from pi-mobile.
