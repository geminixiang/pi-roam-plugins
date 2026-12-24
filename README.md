# Mochi

A theme for Pi Roam, soft and round: Rex's colours in light and dark, no dividing lines, panes as cards in a frame, and controls sized for a finger.

## Install

Into a running Pi (Pi Roam 1.10 or newer): **Add plugin** on the Plugins page with this repository's address, or from a terminal on the Pi's machine:

```sh
pi-roam plugin install https://github.com/geminixiang/pi-roam-mochi
```

It has no runtime dependencies.

## What it changes

- **Colours.** Two of Rex's themes, from its app bundle's `themes.json`: Merino Light for the light scheme, Ink Meridian for the dark one (its card a step lighter than Rex's near-black pane).
- **Corners.** The brand's three radii are 8, 12 and 18 px (for 3, 6 and 12). A card's corner is 8 px, as Rex's panes; a dialog and a phone's drawer 18 px.
- **No dividing lines.** Rules between parts are gone; parts stand apart by fill, corner and gap. A card keeps a hairline of its own, as Rex's panes do.
- **Cards in a frame.** In the coding app the title bar and the rail are one frame, and each pane floats in it as a card with a gap around it. On a phone the page is one card under the bar, and the drawer comes out of the bar in the same fill.
- **The rail, after Rex's sidebar.** The row in use is a capsule lifted off the frame; rows are taller than Rex's (40 px, 46 px under a finger). It drags down to 192 px wide.
- **The title bar's end.** The account is the person's initial in a circle instead of their name.
- **Touch.** A finger's press shows at once and springs back (after pi-mobile's `press.ts`), and what can be pressed is at least 36 px, 40 or 44 px where there is room.

Turn the plugin off on the Plugins page to get the stock look back.

## Files

| File         | What                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| `tokens.css` | The colours and corners: the brand's tokens, set again. Start here to change a colour. |
| `frame.css`  | The shapes: the lines taken away, the tabs, the cards, the rail, the phone.            |
| `touch.css`  | Under a finger: the press, and the sizes of what can be pressed.                       |
| `press.ts`   | Marks the control under a finger for `touch.css`.                                      |
| `web.tsx`    | Loads the three stylesheets, replaces the account in the title bar, starts `press.ts`. |

## What to know before changing it

- **Styles must be a stylesheet of the plugin's.** The page's content security policy refuses a `<style>` element added by script, silently: nothing is reported and nothing changes.
- **No `url()` in the stylesheets.** Pi Roam's build reads one as an import and fails the plugin's page code; an apply's answer says so under its web step's `failed`, so read it.
- **Parts are matched by the stable piece of their class** (`[class*="_rail_line"]`): the classes carry a build's hash. A Pi Roam update that renames a part drops that rule and nothing else.
- **Three forms of the window's top.** A browser and the Radius shell share the top row with the page (the tabs lie on the frame there); the macOS app keeps a title bar of its own (the tabs are their card's top); a phone has a bar and a strip. A change to the cards or the tabs wants a look at all three.
- **What a host draws is out of reach**: the macOS window's buttons, the Radius shell's mark, machine switcher and Home.

## Develop

```sh
npm install --ignore-scripts
npm run format   # oxfmt
npm run check    # tsc, oxlint (type-aware), oxfmt --check, pi-roam plugin check
```

`pi-roam plugin check` needs Node 26.15.1 or newer. After an edit, **Apply** on the Plugins page builds the plugin and says what failed.
