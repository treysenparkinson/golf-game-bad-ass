# Burger Golf

3D mini-golf in the browser, with a burger for a ball. Nine holes of lava, lasers and black holes.

Your swing starts out shaky. Earn REP on every hole and train it up.

## Play

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8765
```

Then visit `http://localhost:8765`. There is no build step and nothing to install.

To put it online, enable GitHub Pages for this repository (Settings → Pages → deploy from the `main` branch, root folder).

## Controls

| Action | How |
| --- | --- |
| Swing | Drag back anywhere on the course, release to hit |
| Cancel a swing | Right-click or `Esc` |
| Restart the hole | `R` |
| Mute | `M` |

## How it works

**You start out bad.** The aim line shakes, your power is weak, and shots shank at random. Time the release when the wobble swings onto your line.

**REP is hard to earn.** Each hole pays REP based on the score:

| Score | REP |
| --- | --- |
| Double bogey or worse | 0 |
| Bogey | 1 |
| Par | 2 |
| Birdie | 4 |
| Eagle | 6 |
| Hole in one | 8 |

Between holes, spend REP on training. The five levels of a skill cost 1, 1, 2, 2 and 3 REP:

- **Power**: hits it farther. Level 3 unlocks the fire shot.
- **Aim**: calms the shaky hands.
- **Touch**: longer aim line, and the cup grabs faster putts.
- **Grit**: fewer shanks, and better escapes from sand.

You can retry a hole for a better score, but you give up the score you had.

## Hazards

Lava and lasers cost a stroke and send the burger back. Black holes bend shots and swallow anything that gets too close. Bumpers kick, spinners and sliders knock the burger around, boost pads launch it, and portals carry it across the course. Twelve strokes on a hole triggers the mercy rule.

## Files

| File | What it holds |
| --- | --- |
| `index.html`, `style.css` | Page, HUD and menus |
| `levels.js` | The nine holes, as plain data |
| `game.js` | Physics, skills, training, game flow, input and sound |
| `render3d.js` | WebGL renderer and the 2D glow/UI overlay |

Physics run on a flat plane and the renderer draws that plane in 3D, so adding a hole is just a new entry in `levels.js`.

The ball style is set by `BALL_STYLE` in `render3d.js`: `burger` (default) or `classic`.

For testing, the browser console exposes `BAG`: `BAG.goto(5)` jumps to a hole and `BAG.P.rep = 20` hands out REP.
