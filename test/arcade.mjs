import { createInterface } from "node:readline";
import { createBot } from "../js/bot.js";
import { GROUND_Y, PIT_DEPTH, PLAYER_H, STEP, startRun, update, pullSfx } from "../js/game.js";

let seed = Number(process.argv[2] ?? 1);
if (!validSeed(seed)) {
  console.error("Use an integer seed from 1 to 4294967295.");
  process.exit(1);
}

const controls = "Enter a duration in ms (default 100), then any controls: j jump, s sprint, b brake, d drop, f Phin. Example: 400 js. Use bot 5000 to watch, reset [seed] to replay, or quit.";
const interactive = Boolean(process.stdin.isTTY);
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: interactive });
let game = startRun(0, seed);
let bot = createBot();
let jumpHeld = false;

function validSeed(value) {
  return Number.isInteger(value) && value >= 1 && value <= 0xffffffff;
}

// Sample the same coordinates and surfaces the canvas and physics use.
function screen(g) {
  const p = g.player;
  const width = 72;
  const height = 21;
  const dx = 8;
  const dy = 8;
  const left = Math.max(0, Math.round((p.x - 184) / dx) * dx);
  const top = 96;
  const rows = Array.from({ length: height }, () => Array(width).fill(" "));
  const mark = (x, y, symbol) => {
    const col = Math.round((x - left) / dx);
    const row = Math.round((y - top) / dy);
    if (row >= 0 && row < height && col >= 0 && col < width) rows[row][col] = symbol;
  };
  const ground = Math.round((GROUND_Y - top) / dy);
  const ice = Math.round((GROUND_Y + PIT_DEPTH - top) / dy);
  const solid = { fence: "F", crate: "C", mailbox: "M", rock: "R", pillar: "T", car: "A" };
  for (let col = 0; col < width; col++) {
    const x = left + col * dx;
    const s = g.segments.find((seg) => x >= seg.x && x < seg.x + seg.w);
    if (!s) continue;
    for (let row = ground; row < height; row++) {
      if (x < g.lavaX || (s.kind === "gap" && row > ice + 1)) rows[row][col] = "~";
      else if (s.kind === "ground") rows[row][col] = row === ground ? "_" : ".";
      else if (s.kind === "pit" && row >= ice) rows[row][col] = row === ice ? "=" : ".";
    }
  }
  const nearby = [];
  for (const s of g.segments) {
    if (s.x > left + dx * width || s.x + s.w < left) continue;
    if (s.kind !== "ground") nearby.push([s.x, `${s.kind} ${s.w}px`]);
    for (const o of s.obs) {
      if (o.sink > 0.4) continue;
      nearby.push([o.x, o.k]);
      for (let x = o.x; x < o.x + o.w; x += dx) {
        for (let y = s.y - o.h; y < s.y; y += dy) mark(x, y, solid[o.k] || "#");
      }
    }
    for (const slug of s.slugs) {
      if (!slug.alive) continue;
      nearby.push([slug.x, `slug (${slug.vx > 0 ? ">" : "<"})`]);
      for (let x = slug.x; x < slug.x + slug.w; x += dx) mark(x, s.y - slug.h, "s");
    }
    for (const coin of s.coins) if (!coin.got) mark(coin.x, coin.y, "o");
  }
  if (g.phin) mark(g.phin.x, g.phin.y - 22, "P");
  mark(p.x, p.y - PLAYER_H / 2, g.state === "play" ? "J" : "x");
  console.log(rows.map((row) => "|" + row.join("") + "|").join("\n"));
  const hazards = nearby.sort(([a], [b]) => a - b)
    .filter(([x]) => x >= p.x - 15)
    .map(([x, name]) => `${name} @ ${Math.round(x - p.x)}px`).join(", ");
  console.log(`Seed ${seed} | ${g.levelName} | ${g.time.toFixed(2)}s | ${g.meters}m | ${g.score} pts | ${g.coins} coins | ${p.lives} lives | ${g.helps} Phin`);
  console.log(`${g.state === "play" ? p.inPit ? "cooling" : p.onGround ? "ground" : "air" : g.state} | x ${p.x.toFixed(1)} | speed ${Math.round(p.vx)} | heat ${Math.round(p.heat)}% | lava ${Math.round(p.x - g.lavaX)}px behind`);
  if (hazards) console.log(`Ahead: ${hazards}`);
}

console.log("J Jimmy  P Phin  o coin  s slug  = ice  ~ lava\n" + controls);
screen(game);
rl.setPrompt("> ");
if (interactive) rl.prompt();

rl.on("line", (line) => {
  const command = line.trim();
  if (command === "quit" || command === "q") return rl.close();

  const reset = /^reset(?: (\d+))?$/.exec(command);
  const manual = /^(?:(\d+)\s*)?([jsbdf]*)$/.exec(command);
  const auto = /^bot (\d+)$/.exec(command);
  if (reset && (reset[1] === undefined || validSeed(Number(reset[1])))) {
    seed = Number(reset[1] ?? seed);
    game = startRun(0, seed);
    bot = createBot();
    jumpHeld = false;
    screen(game);
  } else if (manual || auto) {
    const duration = Number((manual || auto)[1] ?? 100);
    if (duration < 1 || duration > 60000) {
      console.log("Enter a duration from 1 to 60000 ms.");
    } else {
      const buttons = manual?.[2] ?? "";
      const steps = Math.max(1, Math.round(duration / (STEP * 1000)));
      const events = new Set();
      if (!auto) bot = createBot();
      for (let i = 0; i < steps && game.state !== "over"; i++) {
        const input = auto ? bot(game, STEP) : {
          jumpHeld: buttons.includes("j"),
          jumpPressed: !jumpHeld && buttons.includes("j"),
          sprint: buttons.includes("s"),
          brake: buttons.includes("b"),
          drop: buttons.includes("d"),
          help: i === 0 && buttons.includes("f"),
        };
        if (auto) input.jumpPressed = input.jumpHeld && !jumpHeld;
        update(game, STEP, input);
        jumpHeld = input.jumpHeld;
        for (const event of pullSfx(game)) events.add(event);
      }
      if (events.size) console.log("Events: " + [...events].join(", "));
      if (game.deathLog.length) console.log("Melts: " + game.deathLog.map((d) => `${d.reason} @ ${Math.floor((d.x - 150) / 8)}m`).join(", "));
      screen(game);
    }
  } else {
    console.log(controls);
  }
  if (interactive) rl.prompt();
});
