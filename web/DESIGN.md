# Ghost Snap design system: "telestrator at primetime"

The site should feel like a primetime NFL broadcast's analysis segment: a live night stadium, with an analyst drawing on the replay. It is for judges and coaches, so clarity beats decoration.

## Tokens (all in `src/styles.css` `:root`)

| Token | Value | Use |
|---|---|---|
| `--bg` / `--bg-2` | `#060e1a` / `#0a1728` | Night-navy stadium sky. Never pure black. |
| `--ink` | `#f2ede3` | Floodlight warm white: main text, active nav pill. |
| `--ink-dim` / `--ink-faint` | `#a9b2c0` / `#67758b` | Body copy and secondary labels. |
| `--ghost` | `#5fe9ff` | Model ghosts and model output ONLY (the same cyan as the 3D holograms). |
| `--tele` | `#ffd23f` | Telestrator yellow: primary buttons, focus rings, and the one number that matters in a view. Use sparingly. |
| `--ember` | `#ff8a4c` | Offense. |
| `--ice` | `#8fb3ff` | Defense accents. |
| `--good` / `--bad` | `#5be3a0` / `#ff5a6e` | Helps / hurts the defense. |
| `--glass`, `--glass-strong`, `--line`, `--line-strong` | | Panels over the 3D scene. |
| `--radius` 8px, `--radius-lg` 14px | | Small controls vs panels; pills (999px) for buttons, segmented controls and nav. |

Type:
- `--display`: Big Shoulders Display (variable, condensed stadium signage). Headlines, big numbers, scorebug. Usually uppercase, weight 700–800, tight line-height (0.85–0.95).
- `--font`: Barlow. Everything else. Labels in sentence case, weight 600. Body 15–17px, line-height ~1.55. Tabular numbers are on globally.

## Principles
1. **One loud thing per view.** On the landing page it's the telestrator loop. In the Theater it's the play itself. In the What-If Lab it's the change in completion probability. Everything else is quiet.
2. **Broadcast vernacular, not SaaS.** A scorebug, lower thirds with a slanted yellow tag (see `.lower-third-2` in `src/hero/story.css`), and telestrator marks. Avoid identical rounded card grids, gradient washes, and drop shadows on everything.
3. **Colour encodes meaning.** Cyan always means "the model". Yellow means "look here". White kit is a real defender, orange is offense.
4. **No all-caps tracked eyebrow labels** above headings (`.eyebrow` is now sentence case; use it rarely). Uppercase only for display type (headlines, scorebug) where it's broadcast typography. Avoid "A · B · C" meta strings in new copy, and don't append "→" to links.
5. **Motion answers the user.** One orchestrated moment per page at most. Hover/press feedback is fine. Respect `prefers-reduced-motion`.
6. **Plain language.** Name things by what a coach understands ("completion chance", "where he should have been"), not by how they're built.
7. **Performance is a feature.** Overlays over the WebGL canvas must not cause layout thrash: avoid per-frame React state, large `backdrop-filter` areas stacked on each other (each one costs GPU every frame; prefer `--glass-strong` without blur for big panels), and box-shadow animations.
8. **Quality floor.** Visible keyboard focus (yellow ring), responsive down to 380px wide, colour contrast ≥ 4.5:1 for text.
