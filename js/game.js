// Jimmy Bop — side-scrolling lava runner. Physics only; no DOM.

export const VIEW_W = 480;
export const VIEW_H = 270;
export const GROUND_Y = 208;
export const PIT_DEPTH = 18;
export const PLAYER_W = 18;
export const PLAYER_H = 26;
export const GRAVITY = 1900;
export const JUMP_V = -590;
const JUMP_RELEASE_FACTOR = 0.50;
const SHORT_JUMP_FALL_GRAVITY = GRAVITY * 1.2;
export const PIT_JUMP_V = -635;
const PIT_EXIT_CROSSING_TIME = 0.55;
export const MAX_FALL = 900;
export const MELT_TIME = 1.28;
export const STEP = 1 / 120;
export const AIR_TIME = (2 * Math.abs(JUMP_V)) / GRAVITY;

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function jumpReach(speed) {
  return Math.abs(speed) * AIR_TIME;
}

export const LEVEL_METERS = 350;

const LEVEL_NAMES = [
  "Snowfield",
  "Cinder Slope",
  "Ash Flats",
  "Ember Ridge",
  "Magma Coast",
  "Furnace Road",
  "The Caldera",
  "Obsidian Mile",
];

export function levelLook(meters) {
  const m = Math.max(0, meters);
  const index = Math.floor(m / LEVEL_METERS);
  const number = index + 1;
  const name = index < LEVEL_NAMES.length ? LEVEL_NAMES[index] : `Inferno ${number}`;
  return { index, number, name, frac: (m % LEVEL_METERS) / LEVEL_METERS, meters: m };
}

// Keeps climbing with distance. Early on this stays gentle; it does not flatten out.
export function pressureOf(runX) {
  const meters = Math.max(0, (runX - 150) / 8);
  return (meters / LEVEL_METERS) * 0.4;
}

export function difficultyOf(runX) {
  return pressureOf(runX);
}

export function cruiseOf(pressure) {
  return 186 + pressure * 80;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LINES = {
  lava: [
    "The lava gave Jimmy a hug.",
    "Earmuffs: fine. Jimmy: puddle.",
    "That is one warm snowman.",
  ],
  heat: [
    "Too toasty. Even for a daredevil plush.",
    "Jimmy forgot the ice hole.",
    "Melted from sheer enthusiasm.",
  ],
  slug: [
    "The slugs found him first.",
    "Jimmy is not a salad.",
    "That is a rude way to crawl.",
  ],
  fall: [
    "That hole was not ice.",
    "Jimmy tried flying. Briefly.",
    "Straight into the soup.",
  ],
};

function makePlayer(x, y) {
  return {
    x,
    y,
    vx: 150,
    vy: 0,
    onGround: true,
    inPit: false,
    heat: 42,
    lives: 3,
    mercy: 0.35,
    hopping: 0,
    pitExit: null,
    coyote: 0.12,
    jumpBuf: 0,
    jumpPhase: null,
    fallPoolEnd: null,
    squash: 1,
    stretch: 1,
    bonk: 0,
    blink: 0,
    blinkT: 1.4,
    runPhase: 0,
    pop: 0.02,
  };
}

function pushSegment(g, spec) {
  const seg = {
    x: g.genX,
    w: spec.w,
    kind: spec.kind,
    y: GROUND_Y,
    fill: 0,
    sign: spec.sign || null,
    obs: [],
    coins: [],
    slugs: [],
  };
  if (spec.obs) {
    for (const o of spec.obs) {
      seg.obs.push({
        k: o.k,
        x: seg.x + o.at,
        w: o.w,
        h: o.h,
        cleared: false,
        yard: true,
        tip: 0,
        sink: 0,
        spill: false,
      });
    }
  }
  if (spec.coins && spec.kind === "ground") {
    const lift = spec.coinLift || 42;
    let x0 = seg.x + 40;
    let x1 = seg.x + seg.w - 52;
    if (seg.obs.length) {
      const first = seg.obs[0].x - 18;
      const lastObs = seg.obs[seg.obs.length - 1];
      const last = lastObs.x + lastObs.w + 18;
      if (first - x0 > 100) x1 = first;
      else if (seg.x + seg.w - 52 - last > 100) x0 = last;
      else x1 = x0;
      for (const o of seg.obs) {
        const y = GROUND_Y - o.h - 34;
        if (y > GROUND_Y - 112) seg.coins.push({ x: o.x + o.w / 2, y, got: false });
      }
    }
    addCoinArc(seg, x0, x1, 58, lift);
  }
  if (spec.coinArc) {
    const [from, to] = spec.coinArc;
    addCoinArc(seg, seg.x + from, seg.x + to, 48, 46, 5);
  }
  if (spec.slugs && spec.kind === "ground") {
    for (const slug of spec.slugs) {
      seg.slugs.push({
        x: seg.x + slug.at,
        vx: slug.vx || 18,
        minX: seg.x + (slug.minAt ?? 12),
        maxX: seg.x + (slug.maxAt ?? seg.w - 38),
        w: 26,
        h: 11,
        alive: true,
        t: 0,
        gone: 0,
      });
    }
  }
  if (spec.kind === "gap" && spec.arc) {
    for (let i = 0; i < 3; i++) {
      const t = (i + 1) / 4;
      seg.coins.push({
        x: seg.x + seg.w * t,
        y: GROUND_Y - 72 - Math.sin(t * Math.PI) * 28,
        got: false,
      });
    }
  }
  considerMarker(g, seg);
  g.segments.push(seg);
  g.genX += spec.w;
  g.lastKind = spec.kind;
  if (spec.kind === "pit") g.lastPitX = seg.x;
}

const INTRO = [
  { kind: "ground", w: 380, coinArc: [218, 310], obs: [{ k: "fence", w: 28, h: 16, at: 258 }] },
  { kind: "ground", w: 360, obs: [{ k: "crate", w: 22, h: 22, at: 80 }] },
  { kind: "gap", w: 62, arc: true },
  { kind: "ground", w: 320, coins: 4, obs: [{ k: "mailbox", w: 14, h: 26, at: 170 }] },
  { kind: "pit", w: 220, sign: "COOL OFF" },
  { kind: "ground", w: 300, coins: 4, slugs: [{ at: 150, vx: 18 }] },
  {
    kind: "ground",
    w: 460,
    obs: [
      { k: "rock", w: 34, h: 16, at: 140 },
      { k: "pillar", w: 18, h: 40, at: 300 },
    ],
  },
  { kind: "gap", w: 66, arc: true },
  { kind: "ground", w: 240, coins: 3 },
  { kind: "pit", w: 168, sign: "ICE" },
  { kind: "ground", w: 340, coins: 3 },
];

const LEVEL_FEATURES = [
  null, // Snowfield has the hand-built opening above.
  ["gap", "gap", "pit"],
  ["pit", "slug", "slug", "pit"],
  ["pit", "fence", "pillar", "pit"],
  ["gap", "pit", "gap", "pit"],
  ["ice", "ice"],
  ["ice", "pillar", "gap", "ice"],
  ["slug", "gap", "ice", "pillar", "ice"],
];

function addLevelStretch(g, features) {
  const cruise = cruiseOf(pressureOf(g.genX));
  const reach = jumpReach(cruise);
  const runway = Math.ceil(jumpReach(cruiseOf(pressureOf(g.genX + 1400)) * 1.25)) + 24;
  for (const feature of features) {
    if (feature === "gap" || feature === "pit" || feature === "ice") {
      // Give Jimmy a full landing and takeoff between features.
      pushSegment(g, { kind: "ground", w: runway });
      if (feature === "gap") {
        pushSegment(g, { kind: "gap", w: Math.round(reach * 0.48), arc: true });
      } else {
        const w = feature === "ice" ? Math.max(100, Math.round(reach * 0.52)) : Math.round(reach * 0.78);
        pushSegment(g, { kind: "pit", w });
      }
    } else if (feature === "slug") {
      pushSegment(g, {
        kind: "ground",
        w: runway * 2 + 58,
        slugs: [{ at: runway + 16, vx: -22, minAt: runway, maxAt: runway + 32 }],
      });
    } else {
      const tall = feature === "pillar";
      pushSegment(g, {
        kind: "ground",
        w: runway * 2 + 28,
        coins: 1,
        obs: [{ k: feature, at: runway, w: tall ? 18 : 28, h: tall ? 42 : 16 }],
      });
    }
  }
}

function randomObs(rng, pressure) {
  const r = rng();
  if (r < 0.18) return { k: "fence", w: 28, h: 16 };
  if (r < 0.36) return { k: "mailbox", w: 14, h: 26 };
  if (r < 0.52) return { k: "car", w: 36, h: 16 };
  if (r < 0.68) return { k: "crate", w: 22, h: 22 };
  if (r < 0.82) return { k: "rock", w: 32, h: 16 };
  const extra = Math.min(18, Math.floor(pressure * 8));
  const tall = 32 + Math.floor(rng() * (10 + extra));
  return { k: "pillar", w: 18, h: tall };
}

function addCoinArc(seg, x0, x1, base, lift, count = clamp(Math.round((x1 - x0) / 34), 3, 6)) {
  if (x1 - x0 < 80) return;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    seg.coins.push({
      x: Math.round(x0 + (x1 - x0) * t),
      y: Math.round(GROUND_Y - base - Math.sin(t * Math.PI) * lift),
      got: false,
    });
  }
}

function considerMarker(g, seg) {
  if (seg.kind === "gap") return;
  const span = LEVEL_METERS * 8;
  const bx = 150 + g.nextMarkerN * span;
  if (seg.x + seg.w < bx + 24) return;
  if (seg.kind !== "ground") return;
  const x = clamp(Math.max(bx, seg.x + 36), seg.x + 36, seg.x + seg.w - 36);
  if (x <= seg.x || x >= seg.x + seg.w) return;
  const look = levelLook(g.nextMarkerN * LEVEL_METERS);
  seg.marker = { x, level: look.number, name: look.name };
  g.nextMarkerN += 1;
}

function addProcedural(g) {
  const d = pressureOf(g.genX);
  const cruise = cruiseOf(d);
  const reach = jumpReach(cruise);
  const sincePit = g.genX - g.lastPitX;
  const roll = g.rng();
  const pitEvery = cruise * 3.35;
  let kind = "ground";
  if (sincePit > pitEvery) kind = "pit";
  else if (sincePit > pitEvery * 0.55 && roll < 0.36) kind = "pit";
  else if (roll > 0.78 - Math.min(d, 1.4) * 0.06) kind = "gap";

  if ((kind === "gap" || kind === "pit") && (g.lastKind === "gap" || g.lastKind === "pit")) {
    kind = "ground";
  }

  if (kind === "gap") {
    const widen = Math.min(d, 2) * 0.035;
    const w = Math.round(clamp(reach * (0.5 + widen + g.rng() * 0.12), 56, reach * 0.8));
    pushSegment(g, { kind, w, arc: g.rng() < 0.75 });
    return;
  }

  if (kind === "pit") {
    const w = Math.round(clamp(reach * (0.7 + g.rng() * 0.1), 84, reach * 0.9));
    pushSegment(g, { kind, w, sign: g.rng() < 0.35 ? "ICE" : null });
    return;
  }

  let w = Math.round(280 + g.rng() * 180 + d * 70);
  const runway = Math.ceil(jumpReach(cruiseOf(pressureOf(g.genX + w)) * 1.25)) + 24;
  let pad = 110;
  if (g.lastKind === "pit") {
    w = Math.max(w, 380);
    pad = Math.max(270, runway);
  } else if (g.lastKind === "gap") {
    w = Math.max(w, 280);
    pad = Math.max(150, runway);
  }
  const spec = { kind: "ground", w, obs: [] };
  const endPad = Math.max(180, runway);
  if (w > pad + endPad + 40 && g.rng() < 0.48 + Math.min(d, 2) * 0.22) {
    let cursor = pad;
    const limit = w - endPad;
    const spacing = runway;
    let guard = 0;
    while (cursor < limit - 30 && guard < 3) {
      guard += 1;
      const o = randomObs(g.rng, d);
      if (cursor + o.w > limit) break;
      spec.obs.push({ ...o, at: Math.round(cursor) });
      cursor += o.w + spacing + Math.floor(g.rng() * 40);
      if (g.rng() > 0.38 + Math.min(d, 1.6) * 0.2) break;
    }
  }
  if (!spec.obs.length) delete spec.obs;
  if (g.rng() < 0.42 && w > 240) {
    const position = g.rng();
    const lastObstacle = spec.obs?.at(-1);
    const minAt = Math.max(pad, lastObstacle ? lastObstacle.at + lastObstacle.w + runway : 0);
    const maxAt = w - runway - 26;
    if (maxAt - minAt >= 32) {
      const at = Math.round(minAt + position * (maxAt - minAt));
      const vx = (g.rng() < 0.5 ? 1 : -1) * (14 + g.rng() * 12);
      spec.slugs = [{ at, vx, minAt, maxAt }];
    }
  }
  if (g.rng() < 0.88) {
    spec.coins = 1;
    spec.coinLift = 40 + Math.min(d, 1.4) * 10;
  }
  pushSegment(g, spec);
}

export function generate(g, ahead = 1700) {
  const target = Math.max(g.player.x, 0) + ahead;
  let guard = 0;
  while (g.genX < target && guard < 80) {
    guard += 1;
    if (g.introI < INTRO.length) pushSegment(g, INTRO[g.introI++]);
    else if (g.nextStretch < LEVEL_FEATURES.length && g.genX >= 150 + g.nextStretch * LEVEL_METERS * 8) {
      addLevelStretch(g, LEVEL_FEATURES[g.nextStretch]);
      g.nextStretch += 1;
    } else addProcedural(g);
  }
  const keep = Math.min(g.lavaX, g.player.x) - 900;
  while (g.segments.length > 8 && g.segments[0].x + g.segments[0].w < keep) {
    g.segments.shift();
  }
}

export function createGame(seed = 7) {
  const g = {
    seed,
    rng: mulberry32(seed || 1),
    mode: "demo",
    state: "title",
    player: makePlayer(150, GROUND_Y),
    lavaX: 12,
    segments: [],
    genX: 0,
    introI: 0,
    nextStretch: 1,
    lastPitX: -9999,
    lastKind: "ground",
    particles: [],
    floaters: [],
    toasts: [],
    sfx: [],
    coins: 0,
    airCoins: 0,
    helps: 1,
    helpMarks: 0,
    helpNag: 0,
    phin: null,
    style: 0,
    runX: 150,
    meters: 0,
    score: 0,
    best: 0,
    time: 0,
    camX: 0,
    shake: 0,
    meltT: 0,
    meltReason: "",
    line: "",
    deathX: 0,
    wasClose: false,
    spicy: false,
    banner: "",
    bannerSub: "",
    bannerT: 0,
    levelNumber: 1,
    levelName: "Snowfield",
    announcedLevel: 1,
    nextMarkerN: 1,
    trail: [],
    needsReset: false,
    jumps: 0,
    pitVisits: 0,
    pitEscapes: 0,
    heatMax: 42,
    heatMin: 42,
    minLead: Infinity,
    closeCalls: 0,
    deathLog: [],
    meltBits: [],
  };
  generate(g);
  g.player.y = GROUND_Y;
  return g;
}

export function startRun(best = 0, seed = 1) {
  const g = createGame(seed || 1);
  g.best = best || 0;
  g.mode = "run";
  g.state = "play";
  g.player.mercy = 1.05;
  g.player.heat = 36;
  g.heatMin = 36;
  g.heatMax = 36;
  g.banner = "RUN!";
  g.bannerT = 1.25;
  g.player.pop = 0.02;
  return g;
}

export function segmentAt(g, x) {
  for (const s of g.segments) {
    if (s.x > x) break;
    if (x >= s.x && x <= s.x + s.w) return s;
  }
  return null;
}

export function pitAt(g, x) {
  // The player's feet can land inside a pond while their center is still over the lip.
  return g.segments.find((s) => s.kind === "pit" && x > s.x - 4 && x < s.x + s.w + 4) ?? null;
}

function nearSegments(g, x) {
  const out = [];
  for (const s of g.segments) {
    if (s.x > x + 70) break;
    if (s.x + s.w >= x - 70) out.push(s);
  }
  return out;
}

function solidWalls(s) {
  if (s.kind !== "ground") return [];
  const rects = [{ x: s.x, y: s.y, w: s.w, h: 640 }];
  for (const o of s.obs) {
    if ((o.sink || 0) > 0.4) continue;
    rects.push({ x: o.x, y: s.y - o.h, w: o.w, h: o.h });
  }
  return rects;
}

function floorsOf(s) {
  if (s.kind === "gap") return [];
  if (s.kind === "pit") return [{ x: s.x + 1, w: Math.max(4, s.w - 2), y: s.y + PIT_DEPTH, pit: true }];
  const list = [{ x: s.x, w: s.w, y: s.y, pit: false }];
  for (const o of s.obs) {
    if ((o.sink || 0) > 0.4) continue;
    list.push({ x: o.x, w: o.w, y: s.y - o.h, pit: false });
  }
  return list;
}

function feetOverlap(x, f) {
  return x + 5 > f.x && x - 5 < f.x + f.w;
}

function stepProps(g, dt) {
  for (const s of g.segments) {
    if (s.kind !== "ground") continue;
    for (let i = s.obs.length - 1; i >= 0; i--) {
      const o = s.obs[i];
      if (!o.yard || g.lavaX < o.x + 2) continue;
      if (!o.spill) {
        o.spill = true;
        o.melt = 0;
        g.sfx.push("splash");
        burst(g, o.x + o.w * 0.5, GROUND_Y - o.h * 0.4, 10, "#ffd36a", 160);
      }
      o.melt = Math.min(1, (o.melt || 0) + dt * 0.55);
      o.tip = Math.min(0.22, o.melt * 0.28);
      o.sink = o.melt;
      if (g.particles.length < 280 && Math.random() < dt * 14) {
        const cut = GROUND_Y - o.h * (1 - o.melt);
        g.particles.push({
          x: o.x + Math.random() * o.w,
          y: cut,
          vx: 20 + Math.random() * 40,
          vy: -10 - Math.random() * 30,
          life: 0.45,
          max: 0.45,
          color: Math.random() < 0.4 ? "#fff1c2" : "#ff6a1a",
          r: 1.4 + Math.random() * 1.6,
          grav: 420,
        });
      }
      if (o.melt > 0.97) s.obs.splice(i, 1);
    }
  }
}

function resolveX(g, p) {
  if (p.hopping > 0) return;
  for (let n = 0; n < 2; n++) {
    const left = p.x - PLAYER_W / 2;
    const right = p.x + PLAYER_W / 2;
    const top = p.y - PLAYER_H;
    const bottom = p.y;
    let hit = null;
    for (const s of nearSegments(g, p.x)) {
      for (const r of solidWalls(s)) {
        if (right <= r.x || left >= r.x + r.w) continue;
        if (bottom <= r.y + 5) continue;
        if (top >= r.y + r.h) continue;
        const pushLeft = right - r.x;
        const pushRight = r.x + r.w - left;
        hit = pushLeft < pushRight ? -pushLeft : pushRight;
        break;
      }
      if (hit !== null) break;
    }
    if (hit === null) break;
    p.x += hit;
    p.vx = 0;
    if (Math.abs(hit) > 1.15 && !p.inPit) {
      p.bonk = 0.09;
      p.squash = Math.max(p.squash, 1.14);
      g.sfx.push("bonk");
    }
  }
}

function addStompCoins(g, p, target) {
  // Lay the trail along the rebound at the player's current running pace.
  for (const t of [0.16, 0.28, 0.4, 0.52]) {
    const x = p.x + target * t + (p.vx - target) * (1 - Math.exp(-4.6 * t)) / 4.6;
    const y = p.y - 14 + p.vy * t + 0.5 * GRAVITY * t * t;
    segmentAt(g, x)?.coins.push({ x, y, got: false });
  }
}

function stepSlugs(g, dt, prevY, jumpHeld, target) {
  const p = g.player;
  for (const s of g.segments) {
    if (!s.slugs || !s.slugs.length) continue;
    for (let i = s.slugs.length - 1; i >= 0; i--) {
      const slug = s.slugs[i];
      if (!slug.alive) {
        slug.gone += dt;
        if (slug.gone > 0.66) s.slugs.splice(i, 1);
        continue;
      }
      slug.t += dt;
      slug.x += slug.vx * dt;
      const left = slug.minX ?? s.x + 12;
      const right = slug.maxX ?? s.x + s.w - 12 - slug.w;
      if (slug.x < left) {
        slug.x = left;
        slug.vx = Math.abs(slug.vx);
      } else if (slug.x > right) {
        slug.x = right;
        slug.vx = -Math.abs(slug.vx);
      }
      for (const o of s.obs) {
        if (slug.x + slug.w > o.x - 2 && slug.x < o.x + o.w + 2) {
          slug.vx *= -1;
          slug.x += Math.sign(slug.vx) * 4;
        }
      }
    }
  }
  if (p.mercy > 0 || p.inPit || (g.phin && g.phin.phase !== "leap")) return;
  if (g.state !== "play" && g.state !== "title") return;
  for (const s of nearSegments(g, p.x)) {
    if (!s.slugs) continue;
    for (const slug of s.slugs) {
      if (!slug.alive) continue;
      const top = GROUND_Y - slug.h;
      const overlapX = p.x + 7 > slug.x + 2 && p.x - 7 < slug.x + slug.w - 2;
      if (!overlapX) continue;
      const stomping = p.vy > 40 && prevY <= top + 3 && p.y >= top - 4;
      if (stomping) {
        slug.alive = false;
        p.vy = jumpHeld ? -700 : -360;
        p.jumpPhase = null;
        p.y = Math.min(p.y, top - 1);
        p.onGround = false;
        p.squash = 1.35;
        p.stretch = 0.67;
        g.shake = Math.max(g.shake, 3.6);
        g.coins += 1;
        g.style += 15;
        g.sfx.push("squish");
        if (jumpHeld) {
          addStompCoins(g, p, target);
          g.sfx.push("boing");
        }
        g.floaters.push({ text: "+1", x: slug.x + slug.w + 9, y: top - 16, life: 0.7, max: 0.7 });
        refreshHelps(g);
        return;
      }
      if (p.y > top + 3 && p.y - PLAYER_H < GROUND_Y - 1) {
        kill(g, "slug");
        return;
      }
    }
  }
}

function tryLand(g, p, prevY) {
  if (p.vy < 0) return false;
  let best = null;
  for (const s of nearSegments(g, p.x)) {
    for (const f of floorsOf(s)) {
      if (!feetOverlap(p.x, f)) continue;
      if (prevY <= f.y + 1.4 && p.y >= f.y - 0.2) {
        if (!best || f.y < best.y) best = f;
      }
    }
  }
  if (!best) return false;
  const impact = p.vy;
  p.y = best.y;
  p.vy = 0;
  p.onGround = true;
  p.inPit = !!best.pit;
  p.coyote = 0.12;
  if (best.pit && impact > 40) {
    g.sfx.push("splash");
    burst(g, p.x, p.y - 8, 8, "#d7f6ff", 90);
  } else if (impact > 300) {
    p.squash = 1.3;
    p.stretch = 0.76;
    g.sfx.push("land");
    g.shake = Math.max(g.shake, Math.min(3.5, impact / 340));
    burst(g, p.x, p.y, 5, "#ffffff", 50);
    if (p.x - g.lavaX < 96) burst(g, p.x - 10, p.y - 4, 6, "#ff8a3c", 90);
  }
  return true;
}

function burst(g, x, y, n, color, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.35 + Math.random() * 0.75);
    g.particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - Math.abs(speed) * 0.15,
      life: 0.35 + Math.random() * 0.35,
      max: 0.7,
      color,
      r: 1.2 + Math.random() * 1.8,
      grav: 280,
    });
  }
  if (g.particles.length > 220) g.particles.splice(0, g.particles.length - 220);
}

function toast(g, text, color = "#fff7e8") {
  g.toasts.unshift({ text, color, life: 1.2, max: 1.2 });
  if (g.toasts.length > 3) g.toasts.pop();
}

function canRespawnAt(g, x, runway = 0) {
  const s = segmentAt(g, x);
  if (!s || s.kind !== "ground") return false;
  if (x < s.x + 18 || x > s.x + s.w - Math.max(72, runway)) return false;
  const ahead = Math.max(58, runway);
  for (const o of s.obs) {
    if (o.sink <= 0.4 && x > o.x - ahead && x < o.x + o.w + 18) return false;
  }
  for (const slug of s.slugs || []) {
    if (slug.alive && x > slug.x - ahead && x < slug.x + slug.w + 18) return false;
  }
  return true;
}

function kill(g, reason) {
  if (g.player.mercy > 0 && reason !== "fall") return;
  if (g.state !== "play" && g.state !== "title") return;
  const p = g.player;
  g.meltReason = reason;
  g.meltT = 0;
  g.deathX = p.x;
  g.line = LINES[reason][g.deathLog.length % LINES[reason].length];
  g.shake = reason === "lava" ? 7 : 5;
  g.state = "melt";
  g.sfx.push(reason === "slug" ? "squelch" : "melt");
  if (g.mode === "run") p.lives = Math.max(0, p.lives - 1);
  g.deathLog.push({ reason, x: p.x, t: g.time, lives: p.lives });
  g.phin = null;
  g.meltBits = [
    { k: "nose", x: p.x + 6, y: p.y - 16, vx: 110, vy: -260, rot: 0 },
    { k: "muff", x: p.x - 14, y: p.y - 22, vx: -90, vy: -200, rot: 0 },
    { k: "muff", x: p.x + 16, y: p.y - 22, vx: 140, vy: -180, rot: 0 },
    { k: "coal", x: p.x - 1, y: p.y - 12, vx: -40, vy: -120, rot: 0 },
    { k: "coal", x: p.x + 2, y: p.y - 8, vx: 70, vy: -80, rot: 0 },
    { k: "coal", x: p.x, y: p.y - 5, vx: 10, vy: -40, rot: 0 },
  ];
  const word = reason === "heat" ? "TOO TOASTY!" : reason === "fall" ? "YIKES!" : "CAUGHT!";
  toast(g, word, reason === "heat" ? "#ffd56a" : "#ffe08a");
}

function respawnX(g) {
  const poolEnd = g.player.fallPoolEnd;
  if (poolEnd !== null && (g.meltReason === "fall" || g.meltReason === "lava")) {
    const runway = cruiseOf(difficultyOf(g.runX)) * 0.45;
    for (let x = poolEnd + 18; x < g.genX; x += 4) {
      if (canRespawnAt(g, x, runway)) return x;
    }
    for (let x = poolEnd + 18; x < g.genX; x += 4) {
      if (canRespawnAt(g, x)) return x;
    }
  }
  // A rescue or a long jump chain can leave the last landing far behind the
  // camera, and the world can already have discarded that part of the course.
  const from = Math.max(g.deathX - 16, g.segments[0].x + 18);
  for (let x = from; x >= g.segments[0].x + 18; x -= 4) {
    if (canRespawnAt(g, x)) return x;
  }
  for (let x = from + 4; x < g.genX; x += 4) {
    if (canRespawnAt(g, x)) return x;
  }
  return from;
}

function respawn(g) {
  const p = g.player;
  p.x = respawnX(g);
  p.y = GROUND_Y;
  p.vx = cruiseOf(difficultyOf(g.runX)) * 0.55;
  p.vy = 0;
  p.onGround = true;
  p.inPit = false;
  p.heat = 22;
  p.mercy = 1.45;
  p.hopping = 0;
  p.pitExit = null;
  p.jumpBuf = 0;
  p.jumpPhase = null;
  p.fallPoolEnd = null;
  g.airCoins = 0;
  p.coyote = 0.12;
  p.pop = 0.02;
  p.squash = 1.35;
  p.stretch = 0.62;
  const pull = p.x - 430;
  if (g.lavaX > pull) g.lavaX = pull;
  g.shake = 3;
  g.sfx.push("respawn");
  toast(g, "BACK IN THE SNOW");
  burst(g, p.x, p.y - 16, 14, "#f4fbff", 120);
}

function advanceMelt(g, dt) {
  g.meltT += dt;
  g.time += dt;
  const ground = GROUND_Y;
  for (const b of g.meltBits) {
    b.vy += 1700 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += dt * 6;
    if (b.y > ground) {
      b.y = ground;
      b.vy *= -0.38;
      b.vx *= 0.62;
    }
  }
  stepDecor(g, dt);
  if (g.meltT < MELT_TIME) return;
  if (g.mode === "demo") {
    g.needsReset = true;
    return;
  }
  if (g.player.lives <= 0) {
    g.state = "over";
    if (g.score > g.best) g.best = g.score;
    return;
  }
  respawn(g);
  g.state = "play";
}

function stepDecor(g, dt) {
  if (Math.random() < 0.55) {
    g.particles.push({
      x: g.camX - 10 + Math.random() * (VIEW_W + 30),
      y: -6,
      vx: -18 - Math.random() * 16,
      vy: 22 + Math.random() * 18,
      life: 4,
      max: 4,
      color: "#ffffff",
      r: Math.random() < 0.5 ? 1 : 1.6,
      grav: 0,
      snow: true,
    });
  }
  for (let i = g.particles.length - 1; i >= 0; i--) {
    const q = g.particles[i];
    q.life -= dt;
    q.vy += (q.grav || 0) * dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    if (q.life <= 0 || q.y > VIEW_H + 20) g.particles.splice(i, 1);
  }
  if (g.particles.length > 300) {
    for (let i = 0; i < g.particles.length && g.particles.length > 300; i++) {
      if (g.particles[i].snow) {
        g.particles.splice(i, 1);
        i -= 1;
      }
    }
    if (g.particles.length > 300) g.particles.splice(0, g.particles.length - 300);
  }
  for (let i = g.floaters.length - 1; i >= 0; i--) {
    const f = g.floaters[i];
    f.life -= dt;
    f.y -= 22 * dt;
    if (f.life <= 0) g.floaters.splice(i, 1);
  }
  for (const t of g.toasts) t.life -= dt;
  g.toasts = g.toasts.filter((t) => t.life > 0);
  if (g.trail) {
    for (let i = g.trail.length - 1; i >= 0; i--) {
      g.trail[i].life -= dt;
      if (g.trail[i].life <= 0) g.trail.splice(i, 1);
    }
  }
}

function syncPlace(g) {
  g.runX = Math.max(g.runX, g.player.x);
  g.meters = Math.max(0, Math.floor((g.runX - 150) / 8));
  const place = levelLook(g.meters);
  g.levelNumber = place.number;
  g.levelName = place.name;
  if (g.mode === "run" && place.number > g.announcedLevel) {
    g.announcedLevel = place.number;
    g.banner = `LEVEL ${place.number}`;
    g.bannerSub = place.name;
    g.bannerT = 1.7;
    g.style += 40;
    g.sfx.push("level");
  }
  g.score = g.meters + g.coins * 25 + g.style;
  if (g.mode === "run" && g.score > g.best) g.best = g.score;
}

function refreshHelps(g) {
  const marks = Math.floor(g.coins / 50);
  if (marks <= g.helpMarks) return;
  g.helps += marks - g.helpMarks;
  g.helpMarks = marks;
  if (g.mode === "run") {
    toast(g, "PHIN CAN HELP");
    g.sfx.push("phin");
  }
}

function findRescuePit(g) {
  generate(g, 2800);
  const p = g.player;
  for (const s of g.segments) {
    if (s.kind !== "pit") continue;
    const mid = s.x + s.w * 0.5;
    if (mid < p.x + 64) continue;
    if (s.fill > 0.3) continue;
    return s;
  }
  return null;
}

function rescueFloor(g, x, pitLeft) {
  if (x >= pitLeft - 6) return null;
  const s = segmentAt(g, x);
  if (!s || s.kind !== "ground") return null;
  let y = s.y;
  for (const o of s.obs) {
    if (x > o.x - 4 && x < o.x + o.w + 8) y = Math.min(y, s.y - o.h);
  }
  return y;
}

function rescueHop(g, x, pitLeft) {
  const speed = 340;
  for (const s of g.segments) {
    if (s.x + s.w < x) continue;
    if (s.x > x + 200) break;
    if (s.kind === "pit" && s.x >= pitLeft - 8) break;
    if (s.kind === "gap" || s.kind === "pit") {
      const lip = s.x - x;
      const far = s.x + s.w + 18 - x;
      if (lip < 32 && lip > -8) {
        const vy = Math.min(740, Math.max(420, (far / speed) * GRAVITY * 0.5));
        return -vy;
      }
    }
    if (s.kind === "ground") {
      for (const o of s.obs) {
        if (o.x + o.w < x + 2) continue;
        if (o.h > 8 && o.x - x < 42 && o.x - x > -4) return -560;
      }
    }
  }
  return 0;
}

function tryRescue(g) {
  if (g.mode !== "run" || g.state !== "play" || g.phin) return;
  if (g.helps <= 0) {
    if (g.helpNag <= 0) {
      g.helpNag = 1.4;
      toast(g, "50 COINS FOR PHIN");
    }
    return;
  }
  const pit = findRescuePit(g);
  if (pit == null) {
    if (g.helpNag <= 0) {
      g.helpNag = 1.2;
      toast(g, "NO ICE NEARBY");
    }
    return;
  }
  const p = g.player;
  g.helps -= 1;
  p.fallPoolEnd = null;
  g.airCoins = 0;
  g.style += 25;
  g.phin = {
    phase: "drop",
    t: 0,
    x: p.x - 8,
    y: 78,
    fromX: p.x - 8,
    fromY: 78,
    pitX: pit.x + pit.w * 0.5,
    pitLeft: pit.x,
    vy: 0,
  };
  p.vx = 0;
  p.vy = 0;
  if (g.banner === "RUN!") g.bannerT = 0;
  g.sfx.push("phin");
  toast(g, "PHIN!");
}

function stepLeap(g, dt) {
  const r = g.phin;
  if (!r || r.phase !== "leap") return;
  r.t += dt;
  const u = r.t / 0.48;
  r.x = r.fromX + 80 * u;
  r.y = r.fromY - 40 * u - 220 * u * u;
  if (u >= 1) g.phin = null;
}

function stepRescue(g, dt) {
  const p = g.player;
  const r = g.phin;
  r.t += dt;
  p.mercy = Math.max(p.mercy, 0.25);
  p.vx = 0;
  p.vy = 0;

  if (r.phase === "drop") {
    const u = Math.min(1, r.t / 0.34);
    const aimY = p.y - 30;
    r.x = r.fromX + (p.x - r.fromX) * u;
    r.y = r.fromY + (aimY - r.fromY) * (u * u);
    if (u >= 1) {
      r.phase = "carry";
      r.t = 0;
      r.x = p.x - 16;
      const floor = rescueFloor(g, r.x, r.pitLeft);
      r.y = floor == null ? Math.min(p.y, GROUND_Y) : floor;
      r.vy = floor == null ? -480 : 0;
      g.sfx.push("boing");
    }
  } else if (r.phase === "carry") {
    const speed = 340;
    r.x += speed * dt;
    if (r.x > r.pitLeft - 20) r.x = r.pitLeft - 20;
    r.vy = Math.min(MAX_FALL, (r.vy || 0) + GRAVITY * dt);
    r.y += r.vy * dt;
    const floor = rescueFloor(g, r.x, r.pitLeft);
    if (floor != null && r.vy >= 0 && r.y >= floor) {
      if (r.vy > 80) g.sfx.push("land");
      r.y = floor;
      r.vy = 0;
    }
    if (r.vy === 0 && floor != null) {
      const hop = rescueHop(g, r.x, r.pitLeft);
      if (hop) {
        r.vy = hop;
        r.y -= 1;
        g.sfx.push("jump");
      } else {
        p.runPhase += dt * 16;
      }
    }
    p.x = r.x + 18;
    p.y = r.y;
    p.onGround = r.vy === 0 && r.y >= GROUND_Y - 2;
    p.inPit = false;
    p.heat = Math.max(24, p.heat - 8 * dt);
    g.lavaX += 64 * dt;
    const atLip = r.x >= r.pitLeft - 22 && r.vy >= 0 && r.y >= GROUND_Y - 6;
    if (atLip || r.t > 6.5) {
      r.phase = "land";
      r.t = 0;
      r.vy = 0;
      r.x = r.pitLeft - 14;
      r.y = GROUND_Y;
    }
  } else if (r.phase === "land") {
    const u = Math.min(1, r.t / 0.24);
    const floor = GROUND_Y + PIT_DEPTH;
    r.x = r.pitLeft - 14;
    r.y = GROUND_Y;
    r.vy = 0;
    p.x = r.pitX;
    p.y = GROUND_Y + (floor - GROUND_Y) * u;
    if (u >= 1) {
      p.x = r.pitX;
      p.y = floor;
      p.vx = 20;
      p.vy = 0;
      p.onGround = true;
      p.inPit = true;
      p.hopping = 0;
      p.pitExit = null;
      p.heat = Math.min(p.heat, 42);
      p.mercy = 0.45;
      g.lavaX = p.x - 188;
      g.pitVisits += 1;
      g.sfx.push("splash");
      burst(g, p.x, p.y - 6, 8, "#d7f6ff", 90);
      r.phase = "leap";
      r.t = 0;
      r.fromX = r.x;
      r.fromY = floor - 8;
    }
  }

  for (const s of g.segments) {
    if (s.kind === "pit") s.fill = clamp((g.lavaX - s.x) / s.w, 0, 1);
    for (const c of s.coins) {
      if (c.got) continue;
      if (Math.abs(c.x - p.x) < 28 && Math.abs(c.y - (p.y - 14)) < 36) {
        c.got = true;
        g.coins += 1;
        g.sfx.push("coin");
      }
    }
  }
  syncPlace(g);
  refreshHelps(g);
}

function stepPlay(g, dt, input) {
  const p = g.player;
  const wasPit = p.inPit;
  g.time += dt;
  if (g.bannerT > 0) g.bannerT -= dt;
  g.helpNag = Math.max(0, g.helpNag - dt);
  if (input.help) tryRescue(g);
  if (g.phin && g.phin.phase !== "leap") {
    stepRescue(g, dt);
    let cam = p.x - 206;
    if (cam < 0) cam = 0;
    g.camX += (cam - g.camX) * Math.min(1, dt * 9);
    g.shake = Math.max(0, g.shake - dt * 10);
    generate(g);
    stepDecor(g, dt);
    return;
  }
  if (g.phin) stepLeap(g, dt);

  const d = difficultyOf(g.runX);
  const cruise = cruiseOf(d);

  p.hopping = Math.max(0, p.hopping - dt);
  p.mercy = Math.max(0, p.mercy - dt);
  p.bonk = Math.max(0, p.bonk - dt);
  if (p.blink > 0) p.blink -= dt;
  p.blinkT -= dt;
  if (p.blinkT <= 0) {
    p.blink = 0.1;
    p.blinkT = 1.8 + Math.random() * 2.4;
  }
  if (p.pop < 1) p.pop = Math.min(1, p.pop + dt * 2.6);
  p.squash += (1 - p.squash) * Math.min(1, dt * 12);
  p.stretch += (1 - p.stretch) * Math.min(1, dt * 12);

  if (input.jumpPressed) p.jumpBuf = 0.12;
  else p.jumpBuf = Math.max(0, p.jumpBuf - dt);

  const jumping = p.jumpBuf > 0 && (p.onGround || p.coyote > 0);
  if (jumping) {
    p.jumpPhase = p.inPit ? null : "rising";
    if (p.inPit) {
      const pit = pitAt(g, p.x);
      if (pit && !pit.clutch && p.x - g.lavaX < 72) {
        pit.clutch = true;
        g.style += 50;
        g.pitEscapes += 1;
        g.sfx.push("clutch");
        g.floaters.push({ text: "+50", x: p.x, y: p.y - PLAYER_H - 10, life: 0.8, max: 0.8 });
      } else {
        g.sfx.push("boing");
      }
      p.x += 8;
      p.y -= 8;
      p.vy = PIT_JUMP_V;
      if (pit) {
        // Carry Jimmy past the far lip before the lower arc drops back to ground level.
        const edge = pit.x + pit.w + 8;
        p.pitExit = { edge, speed: (edge - p.x) / PIT_EXIT_CROSSING_TIME };
      }
      p.vx = Math.max(cruise, p.pitExit?.speed ?? 0);
      p.hopping = 0.12;
      p.squash = 0.68;
      p.stretch = 1.38;
      burst(g, p.x, p.y, 10, "#e7fbff", 110);
    } else {
      p.vy = JUMP_V;
      p.squash = 0.8;
      p.stretch = 1.24;
      g.sfx.push("jump");
      g.jumps += 1;
      burst(g, p.x, p.y, 4, "#ffffff", 40);
    }
    p.onGround = false;
    p.inPit = false;
    p.coyote = 0;
    p.jumpBuf = 0;
  }
  // Jump cut: take off immediately, then trim the remaining rise once on release.
  if (p.jumpPhase === "rising" && (!input.jumpHeld || (!jumping && input.jumpReleased) || p.vy >= 0)) {
    p.jumpPhase = null;
    if (p.vy < 0) {
      p.vy *= JUMP_RELEASE_FACTOR;
      p.jumpPhase = "cut";
    }
  }

  const sprinting = !!(input.sprint && !input.brake && !p.inPit);
  let target = cruise;
  if (p.inPit && p.onGround) target = 0;
  else if (sprinting) target = cruise * 1.25;
  else if (input.brake && !p.inPit) target = cruise * 0.64;
  if (p.pitExit) {
    if (p.x >= p.pitExit.edge) p.pitExit = null;
    else target = Math.max(target, p.pitExit.speed);
  }
  const accel = p.inPit ? 14 : 4.6;
  p.vx += (target - p.vx) * Math.min(1, dt * accel);

  p.x += p.vx * dt;
  resolveX(g, p);

  const gravity = p.jumpPhase === "cut" && p.vy >= 0 ? SHORT_JUMP_FALL_GRAVITY : GRAVITY;
  p.vy = Math.min(MAX_FALL, p.vy + gravity * dt);
  if (input.drop && !p.onGround && p.vy > -20) p.vy = Math.min(MAX_FALL, p.vy + 2500 * dt);

  const prevY = p.y;
  p.y += p.vy * dt;
  stepSlugs(g, dt, prevY, input.jumpHeld, target);
  if (g.state === "melt") {
    stepDecor(g, dt);
    return;
  }
  const landed = tryLand(g, p, prevY);
  if (landed) {
    p.pitExit = null;
    p.jumpPhase = null;
    p.fallPoolEnd = null;
  }
  if (!landed) {
    p.onGround = false;
    // Keep the pool even if the fall carries Jimmy's center under the far bank.
    if (p.y > GROUND_Y && p.fallPoolEnd === null) {
      const underneath = segmentAt(g, p.x);
      if (underneath?.kind === "gap") p.fallPoolEnd = underneath.x + underneath.w;
    }
    if (!(p.inPit && p.y < GROUND_Y + PIT_DEPTH - 1)) p.inPit = false;
    if (p.vy >= 0) p.coyote = Math.max(0, p.coyote - dt);
  }

  if (p.onGround && !p.inPit) p.runPhase += dt * (9 + Math.abs(p.vx) * 0.045);
  else p.runPhase += dt * 3;

  let lead = p.x - g.lavaX;
  let rate = 6.2 + Math.min(d, 3) * 3.6;
  if (lead < 190) rate += ((190 - Math.max(0, lead)) / 190) * 16;
  if (sprinting) rate += 2.6;
  if (p.inPit && p.onGround) rate = -48;
  if (p.mercy > 0) rate = Math.min(0, rate);
  p.heat = clamp(p.heat + rate * dt, 0, 100);
  g.heatMax = Math.max(g.heatMax, p.heat);
  g.heatMin = Math.min(g.heatMin, p.heat);

  const desired = Math.max(168, 240 - d * 34);
  let lspd = 120 + Math.min(d, 3) * 16;
  if (p.inPit && p.onGround) lspd = 100 + Math.min(d, 2.6) * 18;
  else if (lead > desired) {
    const extra = Math.min(p.mercy > 0 ? 70 : 150, (lead - desired) * 0.8);
    lspd = Math.max(lspd, p.vx + extra);
  } else if (p.mercy > 0) lspd *= 0.7;
  g.lavaX += lspd * dt;
  lead = p.x - g.lavaX;
  stepProps(g, dt);

  for (const s of g.segments) {
    if (s.kind === "pit") s.fill = clamp((g.lavaX - s.x) / s.w, 0, 1);
  }

  if (p.inPit && !wasPit) g.pitVisits += 1;

  if (p.y > VIEW_H + 36) kill(g, "fall");
  else if (p.mercy <= 0) {
    if (p.x - PLAYER_W * 0.4 < g.lavaX) kill(g, "lava");
    else if (p.heat >= 100) kill(g, "heat");
  }
  if (g.state === "melt") {
    stepDecor(g, dt);
    return;
  }

  if (p.mercy <= 0) g.minLead = Math.min(g.minLead, lead);

  if (p.onGround) g.airCoins = 0;
  for (const s of nearSegments(g, p.x)) {
    for (const c of s.coins) {
      if (c.got) continue;
      const dx = c.x - p.x;
      const dy = c.y - (p.y - 14);
      if (dx * dx + dy * dy < 24 * 24) {
        c.got = true;
        g.coins += 1;
        if (!p.onGround) g.airCoins += 1;
        const bonus = Math.max(0, g.airCoins - 1) * 5;
        g.style += bonus;
        g.sfx.push(bonus > 0 ? `coin-${Math.min(g.airCoins, 6)}` : "coin");
        g.floaters.push({ text: `+${25 + bonus}`, x: c.x, y: c.y, life: 0.7, max: 0.7 });
        refreshHelps(g);
      }
    }
    if (s.kind === "ground") {
      for (const o of s.obs) {
        if (!o.cleared && p.x > o.x + o.w + 4 && p.y < s.y - 2) {
          o.cleared = true;
          g.style += 5;
        }
      }
    }
  }

  syncPlace(g);
  refreshHelps(g);

  const close = lead < 58 && lead > 6 && !p.inPit && p.mercy <= 0;
  if (close && !g.wasClose) {
    g.style += 20;
    g.closeCalls += 1;
    g.sfx.push("close");
    toast(g, "SPICY!");
  }
  g.wasClose = close;
  g.spicy = close;

  const wet = p.inPit ? 0 : clamp((p.heat - 36) / 48, 0, 1);
  if (wet > 0 && p.mercy <= 0) {
    if (Math.random() < dt * (8 + wet * 34)) {
      g.particles.push({
        drip: true,
        x: p.x - 1 + (Math.random() - 0.5) * 7,
        y: p.y - 7 - Math.random() * 8,
        vx: -22 - wet * 70,
        vy: 16 + Math.random() * 36,
        life: 0.62,
        max: 0.62,
        color: wet > 0.6 ? "rgba(150,214,255,0.95)" : "rgba(214,242,255,0.92)",
        r: 1.15 + wet * 1.7,
        grav: 780,
      });
    }
    if (wet > 0.45 && Math.random() < dt * 10) {
      g.particles.push({
        drip: true,
        x: p.x + 3,
        y: p.y - 4,
        vx: -40 - wet * 30,
        vy: 8,
        life: 0.5,
        max: 0.5,
        color: "rgba(186,230,255,0.85)",
        r: 1 + wet,
        grav: 900,
      });
    }
    if (p.onGround) {
      const last = g.trail[g.trail.length - 1];
      if (!last || p.x - last.x > 4) {
        g.trail.push({
          x: p.x - 7,
          y: p.y - 1,
          life: 0.42 + wet * 0.7,
          w: 1.5 + wet * 5,
        });
        if (g.trail.length > 56) g.trail.shift();
      }
    }
  }
  if (p.inPit && Math.random() < dt * 10) {
    g.particles.push({
      x: p.x + (Math.random() - 0.5) * 10,
      y: p.y - 4,
      vx: (Math.random() - 0.5) * 8,
      vy: -16 - Math.random() * 10,
      life: 0.45,
      max: 0.45,
      color: "#f4fbff",
      r: 1.2,
      grav: -30,
    });
  }

  let cam = p.x - 206;
  if (lead < 340) cam = Math.min(cam, g.lavaX - 8);
  if (cam < 0) cam = 0;
  g.camX += (cam - g.camX) * Math.min(1, dt * 5.5);
  g.shake = Math.max(0, g.shake - dt * 10);
  if (lead < 78 && lead > 0 && p.mercy <= 0) g.shake = Math.max(g.shake, ((78 - lead) / 78) * 1.6);

  generate(g);
  stepDecor(g, dt);
  if (g.sfx.length > 10) g.sfx.splice(0, g.sfx.length - 10);
}

export function update(g, dt, input) {
  const none = input || {
    jumpHeld: false,
    jumpPressed: false,
    sprint: false,
    brake: false,
    drop: false,
  };
  if (g.state === "pause" || g.state === "over") return;
  if (g.state === "melt") {
    advanceMelt(g, dt);
    return;
  }
  if (g.state === "title" || g.state === "play") stepPlay(g, dt, none);
}

export function expression(g) {
  const p = g.player;
  if (g.state === "melt") return "melt";
  if (p.inPit) return "chill";
  const lead = p.x - g.lavaX;
  if (p.heat > 86 || (lead < 64 && p.mercy <= 0)) return "panic";
  if (p.heat > 64) return "warm";
  if (!p.onGround) return "jump";
  if (p.vx > cruiseOf(difficultyOf(g.runX)) + 36) return "zoom";
  return "happy";
}

export function lookAhead(g) {
  const p = g.player;
  const d = difficultyOf(g.runX);
  const cruise = cruiseOf(d);
  const reach = jumpReach(Math.max(cruise, 1));
  let gap = null;
  let pit = null;
  let obs = null;
  let slug = null;
  for (const s of g.segments) {
    if (s.x + s.w < p.x - 30) continue;
    if (s.x > p.x + 260) break;
    if (s.kind === "gap" && !gap) {
      const dist = s.x - (p.x + PLAYER_W * 0.5);
      if (dist > -20) gap = { dist, w: s.w, x: s.x };
    } else if (s.kind === "pit" && !pit) {
      const dist = s.x - (p.x + PLAYER_W * 0.5);
      if (dist > -s.w) {
        pit = {
          dist,
          w: s.w,
          x: s.x,
          fill: s.fill,
          skippable: s.w < reach - 8,
        };
      }
    }
    if (s.kind === "ground") {
      for (const o of s.obs) {
        const dist = o.x - (p.x + PLAYER_W * 0.5);
        if (!obs && dist > -o.w && dist < 160) {
          obs = { dist, w: o.w, h: o.h, x: o.x, top: s.y - o.h };
        }
      }
      for (const enemy of s.slugs || []) {
        if (!enemy.alive || slug) continue;
        const dist = enemy.x - (p.x + 6);
        if (dist > -enemy.w && dist < 150) slug = { dist, w: enemy.w, x: enemy.x };
      }
    }
  }
  const pitHere = p.inPit ? pitAt(g, p.x) : null;
  return {
    gap,
    pit,
    obs,
    pitHere,
    slug,
    lead: p.x - g.lavaX,
    cruise,
    reach,
  };
}

export function pullSfx(g) {
  if (!g.sfx.length) return [];
  const out = g.sfx.slice();
  g.sfx.length = 0;
  return out;
}
