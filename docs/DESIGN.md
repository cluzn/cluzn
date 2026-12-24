# Cluzn design

Three ideas run through the whole site:

1. **The agents, the network and the mind** (`src/scenes/`), three live scenes that always move and open wide while the visitor scrolls.
   - The agents: small robots carry blocks of glass from one stack to another and lock them in.
   - The network: one agent is wired to four stations, one for each way to a line.
   - The mind: a brain of light in six parts floats above a chip and works harder while the AI answers.
2. **The paper** (`src/engine/tear.js`): a deep green sheet with banknote engraving that rips open to show the gold and emerald underneath.
3. **The voice** (`src/engine/voice.js`): a horizon of square gold dots that talks. It is driven by real output whenever the AI is answering.

Each one appears where it means something. They are never used as wallpaper behind forms or tables.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `--ink-950` | `#0D2F20` | page background |
| `--ink-900` | `#113A28` | raised background |
| `--ink-800` | `#174A34` | cards, inputs |
| `--ink-700` | `#1F5E43` | hover, selected rows |
| `--line` | `#2F7A59` | hairlines |
| `--gold-300` | `#F6D068` | headings accent, focus ring |
| `--gold-500` | `#F0BE3C` | primary buttons, active state |
| `--gold-700` | `#C98A14` | pressed, chart second tone |
| `--em-300` | `#7DF5B4` | positive numbers, links on dark |
| `--em-500` | `#12A150` | confirmed, repaid |
| `--em-700` | `#0B6E37` | fills behind white text |
| `--paper` | `#F4F1E6` | main text on dark, light sections |
| `--paper-dim` | `#D3DFD6` | secondary text on dark |
| `--paper-ink` | `#10231A` | text on paper |
| `--warn` | `#FFB07A` | due soon, warnings |
| `--bad` | `#FF9D8E` | default, destructive, errors |

Body text needs 4.5:1. On gold the text is `--gold-ink`, `#0A2418`. Status is never shown by colour alone: add a word or an icon.

Behind the scenes the page paints one soft light each: `--behind-agents`, `--behind-network` and `--behind-mind`.

## Logo

`public/logo.png` appears only here:

- in the header, 52 px, 42 px on phones, next to the name
- in the footer, 72 px
- in the wallet window, the favicon, the app icons and the share image

It is never animated, never recoloured, and never used as a background, a loading animation or decoration.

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
