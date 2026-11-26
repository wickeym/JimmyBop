# Jimmy Bop

A side-scrolling lava runner about a snowman plush with no arms, no legs, and a very short fuse.

Jimmy Bop is Phin's best friend. The game was created by Silas.

The lava comes from the left. Jimmy runs, jumps rocks and gaps, and dives into ice holes when he gets too hot. Link coins in one jump for bonus points. Wait in the ice until the lava gets close for a 50-point escape bonus. Three lives. When Jimmy melts, he comes back on nearby solid ground.

Land on a slug while holding Jump to bounce into a trail of four coins. Each named level has its own stretch of hazards, from Cinder Slope's back-to-back gaps to Furnace Road's compact ice holes.

## Play

On a phone or computer: https://wickeym.github.io/JimmyBop/

From this folder:

```bash
python3 -m http.server 5179
```

Open http://localhost:5179

- **Space** or **↑** — tap for a short hop, hold for a higher and longer jump
- **→** or **D** — sprint
- **←** or **A** — brake
- **↓** or **S** — drop faster into an ice hole
- **F** — call Phin (one ride to start, another every 50 coins)
- **P** or **Esc** — pause
- **M** — mute

On a phone, turn sideways. Hold Jump and Sprint, and tap Phin when Jimmy is too hot. Tap the title screen to start.

## Terminal playtest

Run `node test/arcade.mjs 1` with Node.js 22 or newer. The number is the course seed. The ASCII view shows Jimmy, coins, obstacles, ice and lava using the same simulation as the browser.

Enter a duration in milliseconds, then any buttons to hold during that interval. Try `300` to coast into the first fence jump, followed by `620 j` to jump through the coin trail. Use `s` for sprint, `b` for brake, `d` for drop and `f` to call Phin. Enter a command without `j` to release jump before pressing it again.

Use `bot 5000` to let the autoplayer run for five seconds, `reset` to replay the same seed, or `quit` to exit. You can also pipe in a list of commands to replay a run. Run `node test/playtest.js` for the automated gameplay checks.

## Credits

Created by **Silas**.

Jimmy Bop is **Phin**'s best friend.
