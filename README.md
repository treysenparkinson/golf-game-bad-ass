# Burger Golf: The Wiger Toods Story

A 3D underdog mini-golf game that runs in the browser.

Wiger Toods ran the biggest underground mini-golf betting ring in the city and never once swung a club. Fresh out of County, he lands a groundskeeper job at Crusty Pines Municipal, and he is terrible at golf. Nine holes of lava, lasers and black holes stand between him and the Sterling Cup. Your job is to make him great.

The ball is a burger. Bun, patty, cheese, lettuce, sesame seeds.

*A work of fiction. Every character and event is made up.*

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
| Advance dialog | Click, `Space` or `Enter` |

## How it works

**He starts out bad.** The aim line shakes with his hands, his power is weak, and he shanks shots at random. Time the release when the wobble swings onto your line.

**You train him.** Each hole pays REP based on the score, and REP is stingy:

| Score | REP |
| --- | --- |
| Double bogey or worse | 0 |
| Bogey | 1 |
| Par | 2 |
| Birdie | 4 |
| Eagle | 6 |
| Hole in one | 8 |

Between holes, spend REP at Coach Dot's range. The five levels of a skill cost 1, 1, 2, 2 and 3 REP:

- **Power**: hits it farther. Level 3 unlocks the fire shot.
- **Aim**: calms the shaky hands.
- **Touch**: longer aim line, and the cup grabs faster putts.
- **Grit**: fewer shanks, and he digs out of sand.

You can retry a hole for a better score, but you give up the score you had.

**Three chapters.** Crusty Pines Municipal, the After-Hours League, then the Sterling Cup. The cup is decided on the final three holes: match or beat Chad Sterling III's 13 strokes to win.

## Hazards

Lava and lasers cost a stroke and send the ball back. Black holes bend shots and swallow anything that gets too close. Bumpers kick, spinners and sliders knock the ball around, boost pads launch it, and portals carry it across the course. Twelve strokes on a hole triggers the mercy rule.

## Files

| File | What it holds |
| --- | --- |
| `index.html`, `style.css` | Page, HUD and menus |
| `levels.js` | The nine holes, as plain data |
| `story.js` | Cast, dialog and chapter text |
| `game.js` | Physics, skills, training, game flow, input and sound |
| `render3d.js` | WebGL renderer and the 2D glow/UI overlay |

Physics run on a flat plane and the renderer draws that plane in 3D, so adding a hole is just a new entry in `levels.js`.

For testing, the browser console exposes `BAG`: `BAG.goto(5)` jumps to a hole and `BAG.P.rep = 20` hands out REP.
