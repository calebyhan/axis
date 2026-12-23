# Design System

Axis is dark-only. True black page, one card surface, no outlines, and large figures. Color means data or the primary action.

---

## Tokens

CSS variables live in `src/app/globals.css`; `tailwind.config.ts` exposes them as color classes.

| Class | Variable | Use |
|---|---|---|
| `bg-background` | `--background` `#000000` | Page |
| `bg-surface` (`.card`) | `--surface` `#151515` | Cards |
| `bg-raised` | `--raised` `#1F1F1F` | Sheets, menus and tooltips above cards |
| `bg-fill`, `bg-fill-strong` | `--fill`, `--fill-strong` | Controls and selected states |
| `border-line` | `--line` | Hairlines between rows |
| `text-white` | | Values and titles |
| `text-soft` | `--text-soft` | Body text |
| `text-muted` | `--text-muted` | Labels |
| `text-faint` | `--text-faint` | Least important text, still 4.5:1 on `surface` |
| `text-good`, `text-warn`, `text-bad` | plus `bg-*-fill` | Status |
| `bg-accent`, `text-accent`, `bg-accent-fill` | `--accent` | Data and primary actions |

**Opacity modifiers do not work on these classes.** `bg-surface/50` produces no CSS. The same is true of steps Tailwind does not ship, such as `text-white/38`. Both fail silently, so add a token instead.

`data-accent` on the document sets `--accent`, `--accent-rgb` and `--on-accent` (readable text on an accent background):

```text
blue   #3B82F6
green  #22C55E
orange #F97316
purple #A855F7
```

---

## Typography

- Words use the system font (`--font-text`), in sentence case. No all-caps labels.
- Measured values use `.figure`: Barlow Semi Condensed with tabular numbers, loaded through `next/font` in `src/app/layout.tsx`. Put units in `.figure-unit`.
- `.page-title` names a page. `.section-title` names a card or group of cards.

---

## Layout

- `.page-shell`: max width `72rem`, safe-area top padding, bottom-nav padding.
- One level of card. Inside a card, separate things with space or a `divide-line` hairline, not another box.
- Desktop uses a sidebar and mobile a bottom tab bar. Both read `src/components/nav/tabs.tsx`.

---

## PWA Safe Areas

Global helpers:

- `.pb-nav` prevents bottom sheets and scroll containers from sitting behind the bottom nav.
- `.pt-top` offsets content from mobile safe-area top.
- `.mobile-top-fade` keeps scrolled content readable beneath the iOS status area.

---

## Muscle Heatmap

`src/components/heatmap/MuscleHeatmap.tsx` renders front and back views as inline SVG. The shapes live in `bodyShapes.ts`.

- Only the left half is drawn. It is mirrored at render time, so both sides always match.
- Neighboring muscles leave a gap of about 2 units (in the `200 x 440` view box). There are no outlines; the hovered or focused muscle gets a white one.
- Each muscle group renders as `<g id="{prefix}-{muscle}" data-muscle="{muscle}">` holding both halves.
- Untrained muscles are `#333333`. Trained ones mix from a 30% tint up to full `var(--accent)`, relative to the most-trained muscle in the period, so a single set is still visible.

Interactive heatmaps can show tooltip detail buckets built from recent workout data.

### Muscle IDs

```text
chest, front_delt, lateral_delt, rear_delt, triceps, biceps, forearm,
upper_back, lats, traps, lower_back,
glutes, quads, hamstrings, calves, hip_flexors, adductors,
abs, obliques
```

These IDs must match `exercises.primary_muscles` and `exercises.secondary_muscles`.

### Muscle Tag IDs

```text
biceps_long_head, biceps_short_head, brachialis, brachioradialis
```

These optional tags live in `exercises.muscle_tags` and provide detail inside the coarse heatmap groups without changing primary muscle coverage.

---

## Components And Patterns

- `ui/Stat`: `Stat` is one value with a label; `StatGroup` is a card holding a grid of them.
- `ui/Segmented`: pick exactly one of a few options.
- `ui/Sheet`: full screen on mobile, a centered panel on desktop. Layers inside it use `absolute`, not `fixed`.
- `ui/Select`: longer option lists.
- `ui/MessageScreen`: a full page with only a message and a way forward. `ui/ErrorScreen` builds on it for `error.tsx` files: retry, a dashboard link, and the code that finds the error in the server logs.
- `.btn` with `.btn-primary`, `.btn-danger`, `.btn-sm`; `.icon-btn`; `.chip` (uses `aria-pressed`); `.field`; `.switch`.
- `.row-hover` for tappable rows inside a card.
- Charts take colors, ticks, grid, tooltip and date formatting from `src/components/stats/chartTheme.ts`. Single-series charts use the accent; a second series is neutral.
- When changing `public/offline.html` or other precached files, bump `CACHE_VERSION` in `public/sw.js`.
