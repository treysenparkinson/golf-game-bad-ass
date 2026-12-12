# Burger Golf

3D mini-golf in the browser, with a burger for a ball. Nine holes of lava, lasers and black holes. Play solo, or online with up to 8 friends.

Your swing starts out shaky. Earn REP on every hole and train it up.

## Play

Run the game server (needs [Node.js](https://nodejs.org) 18 or newer, nothing to install):

```bash
node server/server.js
```

Then visit `http://localhost:3000`. That gives you solo play and online rooms.

For solo play alone you can skip the server and just open `index.html` in a browser.

## Play online

1. One player picks **PLAY ONLINE**, then **CREATE A ROOM**, and gets a four-letter room code and a link.
2. Everyone else opens the link, or picks **PLAY ONLINE** and types the code.
3. The host starts the round.

Everyone plays each hole at the same time. You see the other burgers move, each on a ring in its player's colour, but they pass through each other. Once the first player holes out, the rest have 75 seconds to finish or they take the 12-stroke mercy score. Between holes everyone gets up to 60 seconds on the range, and the next hole starts as soon as all players are ready. Lowest total after nine holes wins.

Things to know:

- Nobody can join once a round has started, and a player who disconnects can't rejoin that round.
- There are no retries online. Each hole counts the first time.
- Each browser reports its own score, so this is for playing with friends, not strangers.

### Put it on the internet

Friends outside your network need the server running somewhere public. `server/server.js` serves the game and the rooms together, so one small Node host is all it takes. On [Render](https://render.com), for example:

1. Create a new **Web Service** from this GitHub repository.
2. Leave the build command empty (there is nothing to install) and set the start command to `node server/server.js`.
3. Pick the free instance type and deploy. Share the address Render gives you.

The server reads the port from the `PORT` environment variable, which hosts like Render set for you. Free instances usually go to sleep when idle, so the first visit after a quiet spell can take a minute to load.

If you would rather host the page somewhere else (GitHub Pages, say) and only run rooms on the server, set the server's address in `config.js`.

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
| `server/server.js` | Serves the game and runs online rooms. No dependencies |
| `config.js` | Address of the room server, if the page is hosted elsewhere |
| `levels.js` | The nine holes, as plain data |
| `game.js` | Physics, skills, training, game flow, online play, input and sound |
| `render3d.js` | WebGL renderer and the 2D glow/UI overlay |

Physics run on a flat plane and the renderer draws that plane in 3D, so adding a hole is just a new entry in `levels.js`.

The ball style is set by `BALL_STYLE` in `render3d.js`: `burger` (default) or `classic`.

For testing, the browser console exposes `BAG`: `BAG.goto(5)` jumps to a hole and `BAG.P.rep = 20` hands out REP.
