# Cluzn design

Three ideas run through the whole site:

1. **The emblem** (`src/engine/emblem.js`): the logo as a cloud of gold and emerald particles that the cursor stirs like water.
2. **The paper** (`src/engine/tear.js`): a deep green sheet with banknote engraving that rips open to show the gold and emerald underneath.
3. **The voice** (`src/engine/voice.js`): a horizon of square gold dots that talks. It is driven by real output whenever the AI is answering.

Each one appears where it means something. They are never used as wallpaper behind forms or tables.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `--ink-950` | `#050B08` | page background |
| `--ink-900` | `#07140D` | raised background |
| `--ink-800` | `#0C2016` | cards, inputs |
| `--ink-700` | `#143323` | hover, selected rows |
| `--line` | `#1D4431` | hairlines |
| `--gold-300` | `#F6D068` | headings accent, focus ring |
| `--gold-500` | `#F0BE3C` | primary buttons, active state |
| `--gold-700` | `#C98A14` | pressed, chart second tone |
| `--em-300` | `#5FE39B` | positive numbers, links on dark |
| `--em-500` | `#12A150` | confirmed, repaid |
| `--em-700` | `#0B6E37` | fills behind white text |
| `--paper` | `#F4F1E6` | main text on dark, light sections |
| `--paper-dim` | `#C2CEC5` | secondary text on dark |
| `--paper-ink` | `#10231A` | text on paper |
| `--warn` | `#FF9A5A` | due soon, warnings |
| `--bad` | `#FF6B57` | default, destructive, errors |

Body text needs 4.5:1. On gold buttons the text is `--ink-950`. Status is never shown by colour alone: add a word or an icon.

## Type

Self-hosted from `@fontsource-variable`, no external font requests.

- **Newsreader** with optical size, weight 340, for display lines only. `clamp(44px, 5.6vw, 88px)`, line height .96, letter spacing -.035em. Section titles `clamp(34px, 3.8vw, 58px)`.
- **Inter Tight** 400, 500, 600 for everything people read or press. Body 17/1.55, small 14/1.45, nothing under 13 px.
- **JetBrains Mono** 400, 500 for addresses, hashes, amounts in tables, code and the MCP section. Tabular numbers everywhere numbers line up.

Sentence case. No all-caps labels above headings.

## Shape and space

- 12 columns, max width 1320 px, side padding `clamp(20px, 5vw, 72px)`.
- Spacing steps: 4, 8, 12, 16, 24, 32, 48, 72, 112, 168. Home sections breathe with `clamp(96px, 13vw, 200px)` between them.
- The logo is folded metal with cut corners. Primary buttons and the main panels repeat that with one 12 px cut corner (`clip-path`), top right. Everything else is square with a 2 px radius. No pills, no glass cards, no gradient text, no glow shadows.
- Hairlines separate; boxes are used only when something can be acted on.

## Motion

- Easing `cubic-bezier(.2,.8,.2,1)`, 180 ms for controls, 550 ms for panels, 900 ms for section reveals.
- One idea per section. Reveals rise 24 px once and never replay.
- Animate only `transform` and `opacity`. Engines pause off screen by themselves.
- With reduced motion everything is shown in its final state.

## Words

English on the site. Short, plain, exact. Say what happens to the money. No hype words, no exclamation marks. Buttons are verbs that match the result: "Lend USDG" leads to "Lent 50.00 USDG".
