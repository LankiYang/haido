globalThis.blockCharacters=new Set(["Garen","XinZhao","Yasuo","Ashe","Lux","MasterYi","Jax","Nasus","Ahri","Ekko","Ryze","Veigar","Karthus","Vayne","Tristana","Teemo","Malphite","DrMundo","Alistar","Yuumi"])

;
"use strict";
var FrostBridge = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // render/braziers.ts
  var braziers_exports = {};
  __export(braziers_exports, {
    actor: () => actor,
    animateBraziers: () => animateBraziers,
    animateBrush: () => animateBrush,
    cover: () => cover,
    draw: () => draw,
    preview: () => preview
  });

  // <define:TARGET_RULES>
  var define_TARGET_RULES_default = { book: { range: 179.21865437184968, guided: 415.892700880557, width: 25.301457087790542 }, chapter: { range: 231.93002330474664, behind: 42.169095146317574, width: 94.88046407921453 }, impacts: { Tristana1: { range: 189.760928, radius: 73.79591650605575 }, Malphite3: { range: 210.845476, radius: 68.52477961276605 } }, rays: { Ahri0: { range: 189.76092815842907, width: 42.169095146317574 }, Ahri2: { range: 210.84547573158784, width: 25.301457087790542 }, Ekko0: { range: 147.5918330121115, width: 25.301457087790542 }, Ryze0: { range: 210.84547573158784, width: 23.193002330474663 }, Veigar0: { range: 221.38774951816725, width: 29.518366602422297 }, DrMundo0: { range: 221.38774951816725, width: 25.301457087790542 }, Lux0: { range: 274.0991184510642, width: 29.518366602422297 }, Lux1: { range: 247.74343398461573, width: 46.386004660949325 }, Lux3: { range: 716.8746174873987, width: 42.169095146317574 }, Ashe3: { range: 5271.136893289697, width: 54.81982369021284 } }, grenade: { distance: 40.06064038900169, radius: 44.27754990363345 }, orb: { range: 231.930023, radius: 65.36209747679223 }, volley: { range: 253.0145708779054 }, stab: { range: 94.88046407921453, width: 16.867638058527028 }, wind: { range: 242.47229709132603, width: 37.952185631685815 }, spin: 45.33177728229139, wall: { range: 84.33819, width: [67.47055223410811, 82.22973553531926, 96.98891883653042, 111.74810213774155, 126.5072854389527], thickness: 21.084547573158787 } };

  // shared/volley.ts
  function volleyRays(rank) {
    const n = 6 + Math.max(1, Math.min(5, rank));
    const half = Math.floor(n / 2) * 4.625 * Math.PI / 180;
    const offsets = Array.from({ length: n }, (_, i) => {
      const j = i - (n - 1) / 2, k = Math.abs(j);
      const x = n % 2 === 0 ? k === 0.5 ? 10 : 12.5 * (k + 0.5) : 12.5 * k;
      return Math.sign(j) * Math.min(x, 61.5);
    });
    return { angle: 2 * half, offsets, angles: offsets.map((x) => half * x / offsets[n - 1]) };
  }

  // render/indicators.ts
  function aimPlan(player, slot, aim, native, data) {
    const id = player.hero.id, rank = (player.spellRanks?.[slot] ?? 1) - 1;
    if (rank < 0 || !Number.isFinite(aim.x + aim.y)) return;
    let spec = native;
    const key = id + slot;
    const ray = data.rays[key];
    if (ray) spec = { shape: "line", ...ray };
    if (key === "Yuumi0") spec = { shape: "line", range: player.yuumiAttachedTo != null ? data.book.guided : data.book.range, width: data.book.width };
    if (key === "Yuumi3") spec = { shape: "line", ...data.chapter };
    if (key === "Tristana1" || key === "Malphite3") spec = { shape: "area", ...data.impacts[key] };
    if (key === "Lux2") spec = { shape: "area", ...data.orb };
    if (key === "Ashe1") {
      const { angle, angles } = volleyRays(rank + 1);
      spec = { shape: "fan", range: data.volley.range, angle, angles };
    }
    if (key === "Yasuo0" && player.dash) {
      const end = player.dash.to ?? player;
      const distance2 = Math.hypot(end.x - player.x, end.y - player.y);
      const direction2 = distance2 > 0 ? { x: (end.x - player.x) / distance2, y: (end.y - player.y) / distance2 } : { x: 1, y: 0 };
      return {
        spec: { shape: "area", range: distance2, radius: data.spin },
        origin: { x: player.x, y: player.y },
        point: end,
        direction: direction2,
        distance: distance2,
        clamped: false
      };
    }
    if (key === "Yasuo0") spec = { shape: "line", ...(player.yasuoStacks ?? 0) >= 2 ? data.wind : data.stab };
    if (key === "Yasuo1") spec = { shape: "wall", ...data.wall, width: data.wall.width[rank] };
    if (!spec || !(spec.range > 0)) return;
    if (spec.shape === "line" && (!spec.width || (spec.angles?.length ?? 0) > 1)) return;
    if (spec.shape === "area" && !spec.radius || spec.shape === "wall" && (!spec.width || !spec.thickness)) return;
    if (!["line", "area", "wall", "range", "fan"].includes(spec.shape)) return;
    const dx = aim.x - player.x, dy = aim.y - player.y, len = Math.hypot(dx, dy);
    const direction = len > 1e-3 ? { x: dx / len, y: dy / len } : { x: Math.sin(player.facing || 0), y: Math.cos(player.facing || 0) };
    const distance = spec.offset ?? Math.min(len, spec.range);
    return {
      spec,
      origin: { x: player.x, y: player.y },
      direction,
      distance,
      clamped: len > spec.range,
      point: { x: player.x + direction.x * distance, y: player.y + direction.y * distance }
    };
  }
  function preview(game, pending, aim, native) {
    if (!pending || !game.player.alive || !native || game.player.hero.id === "XinZhao" && pending.index < 4) return;
    return aimPlan(game.player, pending.index, aim, native, define_TARGET_RULES_default);
  }
  var tau = Math.PI * 2;
  function draw(ctx, g, project, view) {
    const player = g.player;
    if (!player) return;
    const map = (p, h = 2) => project(p.x, p.y, h);
    const path = (pts, color, width, fill, closed = false) => {
      ctx.beginPath();
      for (const p of pts) ctx.lineTo(p.x, p.y);
      if (closed) ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    const segment = (from, to, color, width) => path([from, to], color, width);
    const halo = (p, size, color) => {
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, size);
      glow.addColorStop(0, color + "c0");
      glow.addColorStop(0.35, color + "56");
      glow.addColorStop(1, color + "00");
      ctx.fillStyle = glow;
      ctx.fillRect(p.x - size, p.y - size, size * 2, size * 2);
    };
    const arc = (o, r, from = 0, span = tau, n = 64) => Array.from({ length: n + 1 }, (_, i) => {
      const a = from + i * span / n;
      return project(o.x + r * Math.cos(a), o.y + r * Math.sin(a), 2);
    });
    const ink = "#09243be0", cyan = "#6df2ff", white = "#e2ffff", blue = "#1fbff82b";
    function contour(points, color, fill) {
      path(points, ink, 4, fill, true);
      path(points, color, 1.8, void 0, true);
    }
    function diamond(p, r, c) {
      path([{ x: p.x, y: p.y - r }, { x: p.x + r, y: p.y }, { x: p.x, y: p.y + r }, { x: p.x - r, y: p.y }], ink, 1.3, c, true);
    }
    const local = (o, d) => (l, w = 0) => project(o.x + d.x * l - d.y * w, o.y + d.y * l + d.x * w, 2);
    const ring = (o, r, color) => {
      const points = arc(o, r);
      ctx.setLineDash([9, 5]);
      path(points, ink, 3);
      path(points, color, 1.5);
      ctx.setLineDash([]);
    };
    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.lineJoin = "round";
      for (const z of g.zones ?? []) {
        if (!z.source || !(z.r > 0)) continue;
        const foe = z.source.team !== player.team;
        const color2 = foe ? "#ff7453" : "#78deff";
        if (z.kind === "lux") {
          const f = Math.max(0, 1 - z.age / z.duration);
          const c = map(z, 12);
          path(arc(z, z.r), color2 + "a0", 1.6, color2 + "12");
          path(arc(z, z.r, -Math.PI / 2, f * tau), foe ? "#ffb174" : "#ffeb99", 2.4);
          halo(c, 19 + 3 * Math.sin(g.time * 6), color2);
          for (let j = 0; j < 4; j++) {
            const a = g.time * 1.1 + j * tau / 4;
            diamond(project(z.x + z.r * 0.83 * Math.cos(a), z.y + z.r * 0.83 * Math.sin(a), 4), 3, white);
          }
        }
        if (z.kind === "windwall" && z.dir) {
          const w = define_TARGET_RULES_default.wall.width[(z.source.spellRanks?.[1] || 1) - 1] / 2;
          const at2 = local(z, z.dir);
          segment(at2(0, -w), at2(0, w), color2 + "4f", 7);
          segment(at2(0, -w), at2(0, w), color2, 2);
          for (const s of [-1, 1]) diamond(at2(0, s * w), 4, white);
        }
      }
      for (const shot of g.projectiles ?? []) {
        const u = shot.source;
        if (!u || shot.missileEffect || view.records.get(u.id)?.root.visible === false) continue;
        const bolt = u.kind === "minion" && u.caster;
        if (!(bolt || !shot.basic && u.id === player.id) || !Number.isFinite(shot.vx + shot.vy + shot.fromX + shot.fromY + shot.speed)) continue;
        const f = Math.min(bolt ? 0.045 : 0.06, Math.hypot(shot.x - shot.fromX, shot.y - shot.fromY) / Math.max(1, shot.speed));
        if (f <= 0) continue;
        const p = map(shot, bolt ? 12 : 14), color2 = bolt ? u.team === 0 ? "#47caff" : "#ff6855" : u.hero?.id === "Lux" ? "#ffe795" : "#80ecff";
        const tail = project(shot.x - f * shot.vx, shot.y - f * shot.vy, bolt ? 12 : 14);
        segment(tail, p, color2 + "99", bolt ? 3 : 5);
        segment(tail, p, white, 1.2);
        halo(p, bolt ? 7 : 11, color2);
        diamond(p, bolt ? 2.8 : 3.7, white);
      }
      for (const event of g.combatEvents ?? []) {
        const t = (g.time - event.time) / 0.24;
        if (event.phase !== "hit" || event.source?.id !== player.id || event.state === "attack" || !(t >= 0 && t < 1) || !Number.isFinite(event.x + event.y)) continue;
        const c = map(event, 17);
        ctx.globalAlpha = (1 - t) ** 1.5;
        const color2 = event.state === "r" ? "#ffbd64" : "#99faff";
        halo(c, 20 + t * 10, color2);
        for (let i = 0; i < 6; i++) {
          const a = i * tau / 6 + 0.45, d2 = 5 + (1 - (1 - t) ** 2) * (i % 2 ? 16 : 28);
          ctx.fillStyle = i % 2 ? color2 : white;
          ctx.fillRect(c.x + Math.cos(a) * d2 - 2, c.y + Math.sin(a) * d2 - 6 * t + 6 * t * t, 4, 4);
        }
        ctx.globalAlpha = 1;
      }
      const active = view.targeting?.preview;
      if (!active || !player.alive) return;
      const { origin, point, direction: d, spec, distance, clamped } = active;
      const at = local(origin, d), color = clamped ? "#ffcf79" : cyan;
      if (spec.shape === "range" || spec.shape === "wall" || spec.shape === "area") ring(origin, spec.range, cyan + "ca");
      if (spec.shape === "line") {
        const r = Math.min(spec.range, 1400), w = spec.width / 2;
        const cap = Math.min(r * 0.24, w * 1.7);
        const rear = -(spec.behind ?? 0);
        contour([at(rear, -w), at(r, -w), at(r, w), at(rear, w)], cyan, blue);
        segment(at(0), at(r - cap), white + "85", 1);
        path([at(r - cap, -w * 0.76), at(r), at(r - cap, w * 0.76), at(r - cap * 0.75)], white, 1.8, "#69e4ffd0", true);
        for (let f = 0.25; f < 1; f += 0.25) for (const s of [-1, 1]) segment(at(f * r, s * w), at(f * r, s * w * 0.65), white, 2);
        if (player.hero.id === "Ekko" && view.controlState?.pending?.index === 0) {
          const end = { x: origin.x + d.x * (r + define_TARGET_RULES_default.grenade.distance), y: origin.y + d.y * (r + define_TARGET_RULES_default.grenade.distance) };
          ring(end, define_TARGET_RULES_default.grenade.radius, cyan);
        }
      } else if (spec.shape === "fan") {
        const r = spec.range, start = Math.atan2(d.y, d.x);
        contour([at(0), ...arc(origin, r, start - spec.angle / 2, spec.angle, 24)], cyan, blue);
        for (const a of spec.angles) {
          const tip = at(r * Math.cos(a), r * Math.sin(a));
          segment(at(0), tip, white + "91", 1.25);
          diamond(tip, 3, white);
        }
      } else if (spec.shape === "area") {
        const r = spec.radius;
        ctx.setLineDash([3, 5]);
        segment(at(0), at(distance), color, 1.4);
        ctx.setLineDash([]);
        contour(arc(point, r), color, blue);
        for (let k = 0; k < 4; k++) {
          const a = k * tau / 4;
          path(arc(point, r * 0.9, a - 0.16, 0.32, 8), white, 2.4);
          segment(
            project(point.x + Math.cos(a) * r * 0.78, point.y + Math.sin(a) * r * 0.78, 2),
            project(point.x + Math.cos(a) * r, point.y + Math.sin(a) * r, 2),
            white,
            2
          );
        }
        diamond(at(distance), 5, white);
      } else if (spec.shape === "wall") {
        const w = spec.width / 2, h = spec.thickness / 2;
        contour([at(distance - h, -w), at(distance + h, -w), at(distance + h, w), at(distance - h, w)], color, blue);
        segment(at(distance, -w), at(distance, w), white, 1.3);
        for (const s of [-1, 1]) diamond(at(distance, s * w), 4, white);
      } else {
        const r = spec.range;
        path(arc(origin, r, Math.atan2(d.y, d.x) - 0.1, 0.2, 8), white, 3);
        diamond(at(distance), 4, color);
      }
    } finally {
      ctx.restore();
    }
  }

  // render/cover.ts
  var scenes = /* @__PURE__ */ new WeakMap();
  function cover(view, game) {
    if (!view.world || !view.map.navigation) return;
    let state = scenes.get(view.world);
    if (!state) {
      state = { guns: [], lastCheck: -1, time: game.time };
      scenes.set(view.world, state);
    }
    if (state.guns.length < 2 && (game.time < state.lastCheck || game.time - state.lastCheck >= 1)) {
      state.lastCheck = game.time;
      state.guns = [];
      for (const root of view.world.children) {
        if (root.userData.baseY === void 0) continue;
        const mesh = root.getObjectByName("cannon");
        if (!mesh?.isMesh || Array.isArray(mesh.material)) continue;
        const entry = view.map.navigation.snap(root.rotation.y ? 3010 : 190, 100);
        if (entry) state.guns.push({ material: mesh.material, entry });
      }
    }
    const dt = Math.max(0, Math.min(0.15, game.time - state.time));
    state.time = game.time;
    for (const { entry, material } of state.guns) {
      const { x, y } = entry;
      const center = view.map.project(x, y, 34);
      const edge = view.map.project(x + 32, y, 34);
      const reach = Math.hypot(edge.x - center.x, edge.y - center.y);
      let occluded = false;
      for (const u of game.units) {
        if (!u.alive || u.kind !== "minion" && u.kind !== "hero" || Math.abs(u.x - x) > 90 || Math.abs(u.y - y) > 90) continue;
        if (!view.records.get(u.id)?.root.visible) continue;
        const head = view.map.project(u.x, u.y, u.kind === "hero" ? 25 : 14);
        if (Math.hypot(head.x - center.x, head.y - center.y) < reach) {
          occluded = true;
          break;
        }
      }
      const opacity = occluded ? Math.max(0.115, material.opacity - 8 * dt) : Math.min(1, material.opacity + 4 * dt);
      if (material.transparent !== opacity < 1) {
        material.transparent = opacity < 1;
        material.depthWrite = !material.transparent;
        material.needsUpdate = true;
      }
      material.opacity = opacity;
    }
  }

  // shared/brush.ts
  var moteVertices = 20;
  var driftCount = 4;
  var burstCount = 9;

  // render/brush.ts
  var scenes2 = /* @__PURE__ */ new WeakMap();
  function readPatches(terrain) {
    const patches = [];
    terrain.traverse((node) => {
      const bed = node.userData?.brush;
      if (!bed?.spans?.length || !node.isMesh) return;
      const position = node.geometry.getAttribute("position");
      if (!position || position.count !== bed.spans.at(-1)[2] + (driftCount + burstCount) * moteVertices) return;
      const units = bed.units || 1;
      const crowns = bed.spans.map(([x, z, end]) => ({ x, z, end, bendX: 0, bendZ: 0, press: 0, touched: false, released: -Infinity, kickX: 0, kickZ: 0 }));
      const base = new Float32Array(3 * position.count);
      for (let i = 0; i < position.count; i++) {
        base[i * 3] = position.getX(i) / units;
        base[i * 3 + 1] = position.getY(i) / units;
        base[i * 3 + 2] = position.getZ(i) / units;
      }
      const motes = Array.from({ length: burstCount }, () => ({ start: -Infinity, x: 0, z: 0, dx: 0, dz: 0, lift: 0 }));
      const xs = crowns.map((c) => c.x + bed.x), zs = crowns.map((c) => c.z + bed.z);
      const interleaved = "data" in position;
      patches.push({
        units,
        x: bed.x,
        z: bed.z,
        width: Math.max(...crowns.map((c) => c.x)),
        position,
        base,
        crowns,
        left: Math.min(...xs) - 33,
        right: Math.max(...xs) + 33,
        near: Math.min(...zs) - 33,
        far: Math.max(...zs) + 33,
        nearby: [],
        stride: interleaved ? position.data.stride : position.itemSize,
        offset: interleaved ? position.offset : 0,
        motes,
        pool: 0,
        lastBurst: -Infinity,
        lastTime: -Infinity
      });
    });
    return patches;
  }
  function disturbs(view, game, u) {
    return u.alive && (u.kind === "hero" || u.kind === "minion") && (u.classicRealmId || 0) === (game.player?.classicRealmId || 0) && !(u.teemoStealth && u.team !== game.player?.team) && !u.tahmDevouredBy && !u.yuumiAttachedTo && !((u.yiUntargetableUntil ?? 0) > game.time || (u.tahmWLandAt ?? 0) > game.time) && view.records.get(u.id)?.root.visible === true;
  }
  function scatter(patch, c, time) {
    patch.lastBurst = time;
    for (let k = 0; k < 3; k++) {
      const m = patch.motes[patch.pool];
      patch.pool = (patch.pool + 1) % burstCount;
      const angle = c.x * 0.79 + k * 2.1 + patch.pool * 0.31;
      m.x = c.x + 3 * Math.cos(angle);
      m.z = c.z + 3 * Math.sin(angle);
      m.start = time;
      m.dx = Math.cos(angle) * (14 + 4 * k);
      m.dz = Math.sin(angle) * (14 + 4 * k);
      m.lift = 12 + k * 4;
    }
  }
  function mote(p, start, x, y, z, size) {
    const { position, base, units } = p;
    for (let i = start; i < start + moteVertices; i++) {
      const j = i * 3;
      position.setXYZ(i, (x + base[j] * size) * units, (y + (base[j + 1] - 1) * size) * units, (z + base[j + 2] * size) * units);
    }
  }
  function snow(p, time, still) {
    let start = p.crowns.at(-1).end;
    if (still) {
      for (let i = 0; i < driftCount + burstCount; i++) mote(p, start + i * moteVertices, 0, 0, 0, 0);
      return;
    }
    for (let i = 0; i < driftCount; i++) {
      const phase = time * 0.34 + i * 0.618 + p.x * 0.017;
      const t = phase - Math.floor(phase);
      const c = p.crowns[(i * 3 + Math.floor(phase) * 7 + p.x) % p.crowns.length];
      const size = i % 2 === 0 ? 1.52 * Math.sin(t * Math.PI) ** 9 : 1.55 * Math.sin(t * Math.PI) ** 2;
      mote(p, start, c.x + 18 * t - 6, 21 + t * 26, c.z + 8 * Math.sin(phase * 4), size);
      start += moteVertices;
    }
    for (const m of p.motes) {
      const t = (time - m.start) / 0.64;
      if (t < 0 || t >= 1) mote(p, start, 0, 0, 0, 0);
      else mote(p, start, m.x + t * m.dx, 16 + 4 * t * (1 - t) * m.lift - 6 * t, m.z + t * m.dz, 2.1 * Math.sin(Math.PI * t) ** 0.6);
      start += moteVertices;
    }
  }
  function movePatch(p, actors2, time, still) {
    const dt = time - p.lastTime;
    const reset = dt < 0 || dt > 0.3 || p.still !== still;
    const active = p.nearby;
    const wasActive = active.length > 0;
    active.length = 0;
    for (const u of actors2) if (u.x >= p.left && u.x <= p.right && u.y >= p.near && u.y <= p.far) active.push(u);
    if (!reset && !still && !active.length && !wasActive && time - p.lastBurst > 0.65 && Math.floor(time * 15) === Math.floor(p.lastTime * 15)) return;
    p.lastTime = time;
    if (reset) {
      p.lastBurst = -Infinity;
      for (const m of p.motes) m.start = -Infinity;
    }
    const { base, position, units, stride, offset } = p;
    const packed = position.array;
    let start = 0, dirty = false;
    for (const c of p.crowns) {
      const x = p.x + c.x, z = p.z + c.z;
      let push = 0, dx = 0, dz = 0;
      for (const u of active) {
        const ux = x - u.x, uz = z - u.y;
        const hero = u.kind === "hero", reach = hero ? 33 : 19;
        const d2 = ux * ux + uz * uz;
        if (d2 >= reach * reach) continue;
        const distance = Math.sqrt(d2);
        const f = 1 - distance / reach;
        const strength = f * f * (3 - 2 * f) * (hero ? 1 : 0.62);
        if (strength > push) {
          push = strength;
          const scale = strength / Math.max(5, distance);
          dx = ux * scale;
          dz = uz * scale;
        }
      }
      if (still && p.still && push === c.press && dx === c.bendX && dz === c.bendZ) {
        start = c.end;
        continue;
      }
      dirty = true;
      if (!reset && !still && !c.touched && push > 0.24 && time - p.lastBurst > 0.145) scatter(p, c, time);
      if (reset || push > 0.24) c.released = -Infinity;
      else if (c.touched && push <= 0.08) {
        c.released = time;
        c.kickX = c.bendX;
        c.kickZ = c.bendZ;
      }
      c.touched = push > (c.touched ? 0.08 : 0.24);
      const response = reset || still ? 1 : 1 - Math.exp(-dt * (push > c.press ? 22 : 6.2));
      c.press = push + (c.press - push) * (1 - response);
      c.bendX = dx + (c.bendX - dx) * (1 - response);
      c.bendZ = dz + (c.bendZ - dz) * (1 - response);
      const phase = time * 2.6 - x * 0.027 - z * 0.018;
      const swell = (0.5 + 0.5 * Math.sin(time * 1.24 - x * 9e-3 + z * 4e-3)) ** 3;
      const ripple = Math.sin(phase) * 0.034 + Math.sin(phase * 2.35 + c.x * 0.39) * 0.013;
      const wind = still ? 0 : (0.021 + ripple + swell * 0.082) * (1 - c.press);
      const sway = still ? 0 : Math.sin(phase * 0.84) * 0.032 * (1 - c.press);
      const age = time - c.released;
      const spring = still || age > 0.55 ? 0 : 0.62 * Math.sin(14 * age) * Math.exp(-age * 5.2);
      const bendX = c.bendX * 0.46 - c.kickX * spring, bendZ = c.bendZ * 0.46 - c.kickZ * spring;
      const spread = c.press * 0.011;
      for (let i = start; i < c.end; i++) {
        const j = i * 3, bx = base[j], by = base[j + 1], bz = base[j + 2];
        const h = Math.max(0, by - 3);
        const flex = h * 0.03;
        const k = i * stride + offset;
        packed[k] = (bx + h * (wind * flex + bendX + spread * (bx - c.x))) * units;
        packed[k + 1] = (by - h * (c.press * 0.72 + wind * wind * 0.56 * flex)) * units;
        packed[k + 2] = (bz + h * (sway * flex + bendZ + spread * (bz - c.z))) * units;
      }
      start = c.end;
    }
    if (!dirty) return;
    if (!still || !p.still) snow(p, time, still);
    p.still = still;
    position.needsUpdate = true;
  }
  var motion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  function animateBrush(view, game, still = motion?.matches ?? false) {
    const map = view.map, terrain = map?.terrain, time = game.time;
    if (!terrain || !Number.isFinite(time) || !view.records) return;
    let state = scenes2.get(terrain);
    if (!state) {
      state = { patches: readPatches(terrain), actors: [], time: -Infinity };
      scenes2.set(terrain, state);
    }
    if (state.still === still && time >= state.time && Math.floor(time * 45) === Math.floor(state.time * 45)) return;
    state.time = time;
    state.still = still;
    const actors2 = state.actors;
    actors2.length = 0;
    for (const u of game.units) if (disturbs(view, game, u)) actors2.push(u);
    for (const patch of state.patches) {
      const center = map.project(patch.x + patch.width * 0.5, patch.z, 18);
      const pad = map.h * map.cameraZoom * 0.26;
      if (center.x < -pad || center.x > map.w + pad || center.y < -pad || center.y > map.h + pad) continue;
      movePatch(patch, actors2, time, still);
    }
  }

  // render/braziers.ts
  var scenes3 = /* @__PURE__ */ new WeakMap();
  function animateBraziers(terrain, time, items) {
    if (!terrain || !Number.isFinite(time)) return;
    let state = scenes3.get(terrain);
    if (!state) {
      const flames = [];
      const relics = /* @__PURE__ */ new Map();
      terrain.traverse((node) => {
        if (node.name.startsWith("Stonework_Relic_")) relics.set(Number(node.name.split("_").at(-1)), node);
        if (!node.name.startsWith("Brazier_")) return;
        const position = node.geometry.getAttribute("position");
        if (!position || position.count % 20 !== 0) return;
        const base = new Float32Array(position.count * 3);
        for (let i = 0; i < position.count; i++) base.set([position.getX(i), position.getY(i), position.getZ(i)], 3 * i);
        flames.push({ position, base, phase: flames.length * 2.39 });
      });
      state = { flames, relics, tick: -1 };
      scenes3.set(terrain, state);
    }
    for (const [index, node] of state.relics) {
      node.visible = !!items?.[index] && items[index].ready <= time;
      if (node.visible) node.position.y = 12 * Math.sin(time * 2 + index);
    }
    const tick = Math.floor(time * 20);
    if (tick === state.tick) return;
    state.tick = tick;
    for (const { position, base, phase } of state.flames) {
      for (let start = 0; start < position.count; start += 20) {
        const part = start / 20, t = phase + part * 1.93;
        const lift = (tick * 0.037 + t) % 1;
        const spark = part >= 5;
        const rise = spark ? lift * 112 : Math.sin(t + tick * 0.63) * 32 + Math.sin(t * 3 + tick * 1.31) * 13;
        const sway = Math.cos(t + tick * 0.42) * (spark ? 19 : 8);
        for (let i = start; i < start + 20; i++) {
          const j = i * 3;
          if (!spark && base[j + 1] < 10) continue;
          position.setXYZ(i, base[j] + sway, base[j + 1] + rise, base[j + 2] + sway * 0.4);
        }
      }
      position.needsUpdate = true;
    }
  }
  var actors = /* @__PURE__ */ new Set(["BlueMelee", "RedMelee", "BlueCaster", "RedCaster", "BlueSiege", "RedSiege", "Poro", "LargePoro", "Viking", "Hermit"]);
  function actor(name, gzip) {
    return actors.has(name) ? "./game-static/map12/actors/" + name + ".glb" + (gzip ? ".gz" : "") : void 0;
  }
  return __toCommonJS(braziers_exports);
})();

;
"use strict";(()=>{var O={sweep:275,halfAngle:80*Math.PI/180,inner:125,range:1e3,width:80,speed:6250,windup:.5},ae=O.range/O.speed,ie=.11,se=.32;function Z(a,u,g,P){let R;if(a==="XinZhao"&&u==="w")R=P*(1-(g-ae)/O.windup);else if(a==="Yasuo"&&(u==="q"||u==="q2"||u==="q3"))R=.3+ie-g;else if(a==="Yasuo"&&u==="qdash")R=.18+se-g;else return;return Math.max(0,Math.min(P,R))}function $(a,u,g){let P=a.current;if(!P||a.state!==u.animation||!(u.animUntil>g)||a.name!=="XinZhao"&&a.name!=="Yasuo")return;let R=P.getClip();if(R.name!==u.animation)return;let f=Z(a.name,R.name,u.animUntil-g,R.duration);f!==void 0&&(P.paused=!0,P.time=f)}var oe=["sustainAt","guiding","yuumiQ","yuumiR","bestFriend","friendPoints","yuumiQBuffUntil","yuumiEUntil","triumph","headbutt","pulverize","resistReady","canister","granite","slamAt","clapUntil","stoneRush","teemoStealth","hunting","surpriseEnd","evilStacks","essenceCount","essenceAt","rushCount","doubleCount","windShield","windTargets","yasuoStackUntil","breath","sweepCount","yasuoFlow","witherEnd","sandEnd","crescentRadius","jaxAura","jaxStacks","jaxLampUntil","jaxRUntil","empowerEnd","pulseRadius","toxic","blindEnd","spearStrikes","counterRadius","jaxWUntil","alphaPath","foxOrbit","realmWarp","fluxUntil","silverMark","bombMark","runeMark","requiemEnd","nextHitEnd"];function ee(a,u,g){if(a==="units")for(let P of oe)P in u&&!(P in g)&&delete u[P]}var re={turn:75.92*Math.PI/180,speed:1400};function G(a,u,g,P){let R=P*Math.PI*2/3-(g-u.start)*re.turn;return{x:a.x+Math.cos(R)*u.radius,y:a.y+Math.sin(R)*u.radius}}function H(a,u){let g=u.x-a.x,P=u.y-a.y,R=Math.hypot(g,P);if(!(!(R>1e-5)||!Number.isFinite(R)))return{x:g/R,y:P/R}}var c=2*Math.PI,w=(a,u,g)=>({x:a.x+(u.x-a.x)*g,y:a.y+(u.y-a.y)*g}),p=(a,u,g)=>({x:a.x+u*Math.cos(g),y:a.y+u*Math.sin(g)}),C=new Map,j=new Set,W=new Set,te,V;function fe(a,u){let g=a.player,P=g?.alphaPath;if(!g?.alive||!P||P.at<=a.time||!u||!a.steer)return!1;let R=a.units.find(A=>A.id===P.targets[0]),f=R&&H(R,u);return f&&a.steer(u.x,u.y)!==!1&&(V={id:g.id,start:P.start,direction:f}),!0}function le(a,u,g,P){let R=P?.vfx;if(!R||!u.player)return;if(te!==u){for(let e of C.values())e.stopped=!0;C.clear(),W.clear(),V=void 0,te=u}j.clear();let f=u.time,A=e=>e.alive&&P.records.get(e.id)?.root.visible,r=(e,o=2)=>g(e.x,e.y,o),S=(e,o,h)=>{j.add(e);let l=C.get(e);l&&o==="Jax_base_W_buf"&&l.age>=5.8&&(l.stopped=!0),(!l||l.stopped)&&(l=R.emit(o,{angle:0,...h,classicPersistent:!0,seedParticles:!0,sampleBirth:!0},.5),l&&C.set(e,l)),l&&(Object.assign(l.host,h),l.duration=l.age+.5)},b=(e,o,h,l)=>{a.beginPath(),a.moveTo(e.x,e.y),a.lineTo(o.x,o.y),a.strokeStyle=h,a.lineWidth=l,a.stroke()},x=(e,o,h)=>{let l=a.createRadialGradient(e.x,e.y,0,e.x,e.y,o);l.addColorStop(0,"white"),l.addColorStop(.22,h),l.addColorStop(1,h+"00"),a.fillStyle=l,a.fillRect(e.x-o,e.y-o,2*o,2*o)};function F(e,o,h){a.save(),a.translate(e.x,e.y),a.rotate(h),a.fillStyle="#49372e",a.fillRect(-o,-o*.8,2*o,1.65*o),a.fillStyle="#97806c",a.fillRect(-o*.83,-o*.66,o*1.48,o*1.18),a.fillStyle="#ebc499",a.fillRect(-o*.77,-o*.65,o*1.5,o*.36),a.fillStyle="#ff8428",a.fillRect(o*.16,-o*.32,o*.23,o*.85),a.restore()}function d(e,o,h,l,M,y,s=2){let t=Math.max(4,Math.ceil(Math.abs(l-h)*12));a.beginPath();for(let n=0;n<=t;n++){let i=r(p(e,o,h+(l-h)*n/t),s);n===0?a.moveTo(i.x,i.y):a.lineTo(i.x,i.y)}a.lineWidth=y,a.strokeStyle=M,a.stroke()}function J(e,o,h,l){let M=h*c*l;d(e,o,0,c,"#312bb0ab",7),a.fillStyle="#4334c933",a.fill(),d(e,o,0,c,"#96dfff",1.5),d(e,o*.88,0,c,"#af96ffab",1.5),d(e,o*.82,-c/4,h*c-c/4,"#bbfdff",3);for(let y=0;y<8;y++){let s=M*.36+y*c/8,t=r(p(e,o*.94,s));if(b(r(p(e,o*.87,s-.055)),t,"#e3fdff",1.5),b(r(p(e,o*.87,s+.055)),t,"#e3fdff",1.5),y%2===0){let n=p(e,o*.73,s);b(r(n),r(n,10+35*h*h),"#7ddcff99",2),x(r(n),9,"#8d80ff")}}}a.save();try{for(let e of u.zones){if((e.classicRealmId??0)!==(u.player.classicRealmId??0))continue;let o=e.source?.team===u.player.team,h={x:e.x,y:e.y,height:0};if(e.kind==="teemoTrap"&&o&&(e.arm??0)>e.age){let l=e.age/(e.arm||1);d(e,e.r,0,c,"#3d47377c",3),d(e,e.r,-c/4,l*c-c/4,"#cfff84",2)}if(e.kind==="spiritFire"){let l=e.arm??0;if(d(e,e.r,0,c,o?"#51e5db":"#ff9178",2),e.age>=l){let M=e.age-l;d(e,e.r*(M%1),0,c,"#6bf9ec88",2);for(let y=0;y<12;y++){let s=p(e,e.r*(.64+.21*Math.sin(y*7)),y*c/12+.1*M),t=12+6*Math.sin(4*M+y);b(r(s),r(s,t),"#4cddd793",3),x(r(s,t),7,"#94ffe4")}}}if(e.kind==="meteor"&&S("meteor"+e.id,"Veigar_Base_W_warning",h),e.kind==="layWaste"&&S("waste"+e.id,o?"Karthus_Base_Q_Ring":"Karthus_Base_Q_Ring_red",h),e.kind==="karthusWall"&&e.ax!=null&&e.ay!=null&&e.bx!=null&&e.by!=null){let l={x:e.ax,y:e.ay},M={x:e.bx,y:e.by},y=Math.min(1,Math.max(0,(f-(e.activeAt??0))/.14)),s=o?"#00525b":"#932b53",t=o?"#54ffe1":"#ff8677",n=o?"#dbffff":"#fff0d8";if(b(r(l),r(M),s+"b8",6),b(r(l),r(M),t,2.2),y){for(let i=0;i<9;i++){let m=(3+i*3.1)*y;b(r(l,m),r(M,m),s+(i<4?"56":"33"),3)}for(let i=1;i<22;i++){let m=w(l,M,i/22),_=(f*1.1+i*.618)%1;b(r(m,2+15*_*y),r(m,(14+12*_)*y),t+"8a",1.3)}for(let i of[l,M]){let m=r(i,43*y);b(r(i),m,s+"dc",7),b(r(i),m,t,3),b(r(i),m,n,1.3),x(m,9,t)}}}if(e.kind==="cage"){let l=e.age>=(e.arm??0),M=l?o?"Veigar_Base_E_cage_green":"Veigar_Base_E_cage_red":o?"Veigar_Base_E_Warning_Green":"Veigar_Base_E_Warning_Red";S(M+e.id,M,h);let y=o?"#b575ff":"#ff527b",s=o?"#ebdcff":"#ffe4b3",t=l?Math.min(1,(e.age-(e.arm??0))/.16):0;d(e,e.r,0,c,l?"#281343cf":"#492c7580",l?8:4),d(e,e.r,0,c,y,l?3:1.5);for(let n=0;n<8;n++){let i=n*c/8+Math.PI/8,m=p(e,e.r,i),_=r(m);if(x(_,l?12:6,y),!l)continue;let E=t*(39+3*Math.sin(f*3+i)),k=r(m,E);b(_,k,"#24113dd9",9),b(_,k,y,4),b(_,k,s,1.5);for(let v of[-1,1]){let U=r(p(e,e.r,i+v*.044),E);b(r(m,E-8),U,y,3),b(U,r(m,E+8),s,2)}x(k,8,y),d(e,e.r,i+.04,i+c/8-.04,y+"77",3,E*.52)}}}for(let e of u.units){if((e.classicRealmId??0)!==(u.player.classicRealmId??0))continue;let o=(e.karthusSpiritUntil??0)>f;if(!e.alive&&!o||e.teemoStealth&&e.team!==u.player.team)continue;if(e.bestFriend&&e.yuumiAttachedTo!=null&&u.player.team===e.team){let t=u.units.find(n=>n.id===e.yuumiAttachedTo);t&&S("friend"+e.id,"Yuumi_Base_P_BestFriend_Mark",{follow:t,x:t.x,y:t.y,height:95})}if(o&&e.karthusDefile){let t=115.96475000000001;d(e,t,0,c,"#55ccb08c",1.5),d(e,t,-c/4,-c/4+c*(e.karthusSpiritUntil-f)/7,"#c4fff1",2.5)}let h=e.alphaPath;if(h&&h.at>f){let t=Math.max(0,(f-h.start)/(h.at-h.start))*h.targets.length,n=B=>u.units.find(I=>I.id===h.targets[B]),i=n(0);if(e===u.player&&i&&A(i))if(Math.hypot(i.x-e.x,i.y-e.y)>h.followRange)d(e,h.exitRadius,0,c,"#f9b36b",2);else{let B=V?.id===e.id&&V.start===h.start,I=B?V.direction:H(i,e)??{x:1,y:0},Q=h.exitRadius,z=Math.atan2(I.y,I.x),N=B?"#ffe797":"#c7ffac",D=r(p(i,Q,z));d(i,Q,0,c,"#102611ce",4),d(i,Q,0,c,"#b3eb9188",1.5),d(i,Q,z-.52,z+.52,N,3.5);for(let ne of[-1,1]){let X=r(p(i,Q+12,z+ne*.22));b(D,X,"#152616",5),b(D,X,N,2.5)}x(D,5,B?"#ffd478":"#adff92")}let m=Math.floor(t),_=n(m);if(!_||!A(_))continue;let E=n(m-1)??e,k=m*2.39+.6,v=p(_,33,k),U=p(_,33,k+Math.PI),T=t-m,K=T<.28?w(E,v,T/.28):w(v,U,(T-.28)/.72),Y=r(K,20);if(m>0&&T<.76){let B=n(m-1);if(B&&A(B)){let I=k-2.39;b(r(p(B,33,I),20),r(p(B,33,I+Math.PI),20),"#c4ffab88",2)}}S("alpha"+e.id,"MasterYi_Base_Q_Mis",{...K,height:95});let q="cut"+e.id+"-"+m;j.add(q),T>=.52&&!W.has(q)&&(W.add(q),R.emit("MasterYi_Base_Q_Hit",{x:_.x,y:_.y,follow:_,angle:k,seedParticles:!0},.18));let L=r(T<.28?E:v,20);b(L,Y,"#65f99f77",9),b(L,Y,"#fff7b8",2.5),x(Y,15,"#caff6d");continue}if(!A(e)&&!o)continue;if(e.runeMark&&e.runeMark.until>f)for(let t=0;t<e.runeMark.count;t++){let n=r(p(e,22,f*2+t*Math.PI),17);x(n,9,"#b7b0ff"),b({x:n.x-2,y:n.y+3},{x:n.x+2,y:n.y-3},"#dfe8ff",2)}let l=(t,n=e,i)=>{S(t+":"+e.id+":"+n.id,t,{x:n.x,y:n.y,follow:n,bone:i})};if((e.yiMeditateUntil??0)>f&&l("MasterYi_Base_W_Buf"),(e.yiEUntil??0)>f&&l("MasterYi_Base_E_Sword1_buf",e,"Sword"),e.essenceCount&&e===u.player&&d(e,20,1,1+.15*e.essenceCount,"#5ecdee",2),e.essenceAt!=null&&f-e.essenceAt<.6){let t=(f-e.essenceAt)/.6;for(let n=0;n<5;n++){let i=p(e,18*(1-t),n*c/5+t*3);x(r(i,t*41),7,"#53ffd9")}}if(e.rushCount&&e===u.player)for(let t=0;t<e.rushCount;t++)d(e,24,1.25+t*.26,1.41+t*.26,"#fface3",3);if(e.doubleCount&&e===u.player)for(let t=0;t<e.doubleCount;t++)d(e,22,1.28+t*.21,1.43+t*.21,e.doubleCount===3?"#ecff8c":"#86db82",3);if((e.windShield??0)>f?(l("Yasuo_Base_Passive_Burst"),d(e,24,0,c,"#95ecffcc",2)):e.yasuoFlow&&e===u.player&&d(e,20,1,1+e.yasuoFlow*.012,"#92d8ff",2),e.sweepCount&&e===u.player)for(let t=0;t<e.sweepCount;t++)d(e,24,1.14+.24*t,1.3+.24*t,"#eedda4",2);if(u.player.windTargets?.includes(e.id)){let t=(1+Math.cos(f*11))*.5,n=r(e,19),i=Math.max(19,Math.abs(r({x:e.x+23,y:e.y},19).x-n.x))+3*t;for(let m of[-1,1]){let _={x:n.x+m*i,y:n.y},E={x:_.x+m*9,y:_.y};x(_,10,"#6cdaff");for(let k of[-1,1]){let v={x:E.x+m*3,y:E.y+k*9};b(_,v,"#173b4b",4),b(_,v,"#bff8ff",2)}b(_,E,"#ffe4ac",2)}for(let m of[0,Math.PI])d(e,22,m+f*2,m+f*2+1.55,"#84edffdc",2)}if(e.breath&&f<e.breath.end)for(let t of e.breath.targets){let n=u.units.find(U=>U.id===t);if(!n||!A(n))continue;let i=1-e.breath.end+f,m=Math.floor(i*6)*2.4,_=i*6%1,E=r(p(n,28,m),20),k=r(p(n,28,m+Math.PI),43),v=w(E,k,Math.min(1,2*_));b(w(E,k,Math.max(0,2*_-1)),v,"#9cdfffcc",4),x(v,7,"#97ddff")}if((e.yasuoStacks??0)>=2&&l("Yasuo_Base_Q_wind_ready_buff"),e.granite)for(let t=0;t<5;t++){let n=t*c/5+f*.34;d(e,20,n,n+.8,"#2b2932b5",4),d(e,20,n,n+.8,"#e7c28b",1.6)}if((e.clapUntil??0)>f)for(let t of[-1,1]){let n=Math.PI/2-(e.facing??0),i=p(p(e,7,n),14*t,n+Math.PI/2);x(r(i,20),8,"#ff8828")}if(e.stoneRush){let t=Math.PI/2-(e.facing??0);for(let n of[-1,1]){let i=p(e,14*n,t+Math.PI/2);b(r(p(i,-45,t),4),r(i,8),"#57392285",9),b(r(p(i,-33,t),4),r(i,8),"#ffb75d",2.5)}}if((e.slamAt??0)>f&&d(e,400*.210845,0,c,"#ffa139ae",1.8),e.sustainAt!=null&&f-e.sustainAt<.48){let t=Math.max(0,(f-e.sustainAt)/.48),n=e.hero?.id==="Nasus"?"#84f9ca":"#adfa77";a.save(),a.globalAlpha=Math.sin(t*Math.PI)**.6;for(let i=0;i<4;i++){let m=i*c/4+.6+f*.9,_=t*27+4,E=r(p(e,17-t*4,m),_);b(r(p(e,18-t*4,m-.08),_-6),E,n,1.7),x(E,5,n)}a.restore()}if((e.nasusQUntil??0)>f&&(d(e,20,f*3,f*3+2,"#fff3ab",2),d(e,20,f*3+Math.PI,f*3+Math.PI+2,"#fff3ab",2)),(e.witherEnd??0)>f){let t=13+2*(e.witherEnd-f);for(let n=0;n<5;n++){let i=n*c/5-f*1.2;d(e,t,i,i+.8,"#d8a2f5",2,4)}}if((e.sandEnd??0)>f){d(e,84.34,0,c,"#ffcc7877",1.5);for(let n=0;n<12;n++){let i=n*c/12+f*2.4;d(e,84.34*(.77+.12*Math.sin(n*5)),i,i+.28,"#f5b3548f",3,3+n%4*3)}}if(e.crescentRadius){let t=e.crescentRadius;d(e,t,0,c,e.team===u.player.team?"#9fe9ffad":"#ff9065b0",1.5);for(let n=0;n<6;n++)d(e,t,n*c/6+f,n*c/6+f+.22,"#fff3c1",2)}if((e.jaxRUntil??0)>f){l("Jax_base_R_buf");let t=23+3*Math.min(5,e.jaxAura??1);d(e,t,0,c,"#ffb23d66",3.5),d(e,t,f*2,f*2+1.8,"#ffeaac",1.5)}if((e.jaxLampUntil??0)>f&&l("Jax_Base_R_3rd_Hit_Ready",e,"Weapon_Head"),e.jaxStacks&&e===u.player)for(let t=0;t<e.jaxStacks;t++){let n=Math.PI/2+(t-3.5)*.118;d(e,23,n-.043,n+.043,"#f5cb7a",2.5)}if((e.empowerEnd??0)>f&&(e.hero?.id==="Vayne"&&l("Vayne_Base_R_buf_grnd"),e.hero?.id==="DrMundo"&&l("DrMundo_Base_E_Buf")),e.triumph&&e===u.player)for(let t=0;t<e.triumph;t++)d(e,22,.93+t*.2,1.07+t*.2,"#85ffa3",3);if((e.alistarEUntil??0)>f){let n=1-(e.alistarEUntil-f)%.5*2;d(e,73.79575,0,c,"#dbbaffbc",1.6),a.save(),a.globalAlpha=1-n;for(let i=0;i<8;i++){let m=c*i/8+.07;d(e,73.79575*(.37+.61*n),m,m+.63,"#a285fb88",5),d(e,73.79575*(.37+.61*n),m,m+.63,"#f5dbff",1.6)}a.restore()}if((e.alistarEUntil??0)>f||(e.alistarEChargedUntil??0)>f){let t=(e.alistarEChargedUntil??0)>f;for(let n=0;n<5;n++){let i=1.05+n*.26;d(e,29,i-.095,i+.095,"#351c4c",5),n<(e.alistarEStacks??0)&&d(e,29,i-.086,i+.086,t?"#ffdd78":"#ebb1ff",3)}t&&d(e,30,0,c,"#f5da8690",1.8)}if((e.alistarRUntil??0)>f&&l("Alistar_Base_R_Glow"),e.headbutt)for(let t of[-1,1]){let n=Math.PI/2-(e.facing??0),i=p(e,15*t,n+Math.PI/2);b(r(p(i,-38,n),13),r(i,22),"#b28aff80",6),b(r(p(i,-26,n),16),r(i,22),"#fcf0ff",1.8)}if((e.pulverize??0)>f&&d(e,375*.210845,0,c,"#b387f58c",1.5),e.resistReady&&d(e,20,1.11,2.06,"#82f596",2.3),e.canister){let t=e.canister,n=Math.max(0,Math.min(1,1-(t.land-f)/.65)),i=w(t.from,t,n),m=r(i,5+(1-n)*15+Math.sin(Math.PI*n)*38);n>=1&&(d(t,115*.210845,0,c,"#452e65b2",4),d(t,115*.210845,-Math.PI/2,(t.until-f)/7*c-Math.PI/2,"#7affb0",2)),x(m,16,"#7afe7c"),a.save(),a.translate(m.x,m.y),a.rotate((n-1)*c),a.fillStyle="#442753",a.fillRect(-5,-7,10,14),a.fillStyle="#bb8cdb",a.fillRect(-4,-6,8,12),a.fillStyle="#69ed53",a.fillRect(-3,-4,6,8),a.fillStyle="#f2ffdb",a.fillRect(-2,-4,2,5),a.restore()}if((e.mundoRUntil??0)>f&&l("DrMundo_Base_R_Buf"),e.pulseRadius){if(e.mundoWStored&&e===u.player){let t=r(e,53);a.font="bold 12px sans-serif",a.fillStyle="#1e213c",a.fillRect(t.x-21,t.y-6,49,16),a.fillStyle="#bbeaff",a.textAlign="center",a.fillText("\u50A8 "+Math.floor(e.mundoWStored),t.x+3,t.y+6)}d(e,e.pulseRadius,0,c,"#dd88ff91",1.5),l("DrMundo_Base_W_2")}e.hunting&&l((e.empowerEnd??0)>f?"Vayne_Base_R_speed_buf":"Vayne_Base_P_speed_buf"),(e.surpriseEnd??0)>f&&l("Teemo_Base_P_Buf"),e.teemoStealth&&e.team===u.player.team&&d(e,17,0,c,"#9cf1ff99",1.75),e.toxic&&l("Teemo_Base_E_Poison"),(e.blindEnd??0)>f&&l("Teemo_Base_Q_debuf"),(e.teemoWUntil??0)>f&&l("Teemo_Base_W_buf2"),e.hero?.id==="Vayne"&&(e.nextHitEnd??0)>f&&l("Vayne_Base_Q_buf");let M=e.silverMark;if(M&&M.until>f){let t=u.units.find(n=>n.id===M.id);t&&A(t)&&l(M.count===1?"vayne_base_W_ring1":"vayne_base_W_ring2",t)}let y=e.bombMark;if(y&&y.until>f){let t=u.units.find(n=>n.id===y.id);if(t&&A(t)){let n=["","_2","_3","_max"][y.count]??"_max";l("Tristana_Base_E_charge_buff"+n,t)}}if(e.spearStrikes){let t=r(e,0);for(let n=0;n<e.spearStrikes;n++){let i=t.x+(n-1)*9;b({x:i-2,y:t.y+16},{x:i+2,y:t.y+9},"#ffdb8c",2.6)}}if(e.requiemEnd&&e.requiemEnd>f)for(let t of u.units)!t.hero||t.team===e.team||!A(t)||(t.classicRealmId??0)!==(e.classicRealmId??0)||(l("Karthus_Base_R_Target",t),d(t,28,0,c,"#76dbc899",1.5),d(t,28,-c/4,-c/4+c*(1-(e.requiemEnd-f)/3),"#c3fff5",3));if((e.jaxWUntil??0)>f&&S("empower"+e.id,"Jax_base_W_buf",{x:e.x,y:e.y,follow:e,bone:"Weapon_Head"}),e.counterRadius&&(e.jaxEUntil??0)>f){let t=e.counterRadius,n=f*8.5;S("dodge"+e.id,"Jax_base_E_buf",{x:e.x,y:e.y,follow:e,height:0}),d(e,t,0,c,"#f1b35199",1.5);for(let i of[n,n+Math.PI])d(e,t*.82,i-1.8,i,"#ffba4366",6,8),d(e,t*.82,i-1,i,"#fff2b9",1.8,8),x(r(p(e,t*.82,i),8),10,"#ffc850")}if(e.foxOrbit){let t=e.foxOrbit;for(let n=0;n<3;n++){if(!(t.mask&1<<n))continue;let i=G(e,t,f,n),m=r(i,25),_=r(G(e,t,f-.085,n),25);b(_,m,"#713ffd91",6),b(w(_,m,.4),m,"#d6feff",2),x(m,11,"#2adfff"),S("fire"+e.id+"-"+n,"Ahri_Base_W_mis_02",{...i,height:118})}}if((e.fluxUntil??0)>f){S("flux"+e.id,"Ryze_Base_E_Debuff",{x:e.x,y:e.y,follow:e});for(let t=0;t<3;t++){let n=f*2+t*c/3;d(e,24,n,n+1.62,"#6feaff",2,4),x(r(p(e,24,n),4),7,"#787dff")}}let s=e.realmWarp;if(s&&s.at>f){let t=Math.max(0,(f-s.start)/(s.at-s.start));S("gateFrom"+e.id,"Ryze_Base_R_Start_Ally",{...s.origin,height:0}),S("gateTo"+e.id,"Ryze_Base_R_Portal_Arrival",{x:s.x,y:s.y,height:0}),J(s.origin,s.radius,t,1),J(s,s.radius,t,-1)}}for(let e of u.combatEvents){let o=f-e.time;if(o<0||o>Math.max(1.5,(e.flight??0)+1)||e.source&&(e.source.classicRealmId??0)!==(u.player.classicRealmId??0))continue;if(e.phase==="spear"&&e.from&&e.flight&&o<e.flight+.13){let s=r(w(e.from,e,Math.min(1,o/e.flight)),15),t=r(w(e.from,e,Math.max(0,(o-.13)/e.flight)),15),n=e.source?.team===u.player.team;a.save(),a.globalAlpha=Math.min(1,(e.flight+.13-o)/.1),b(t,s,n?"#3cbbf589":"#ff854faa",9),b(t,s,n?"#edffff":"#fff0c6",2.4),x(s,13,n?"#a7ffff":"#ffb555"),a.restore()}if(e.hero==="Yasuo"&&e.phase==="whirl"&&e.radius&&o<.3){let s=o/.3;a.save(),a.globalAlpha=1-s*s;for(let t of[0,Math.PI]){let n=t+s*5;d(e,e.radius,n,n+2.5,"#48abde94",6),d(e,e.radius,n+.32,n+2.5,"#d7ffff",2),x(r(p(e,e.radius,n+2.5)),8,"#83d9ff")}a.restore()}if(e.hero==="Yasuo"&&e.phase==="thrust"&&e.from&&o<.18){let s=o/.18,t=r(w(e.from,e,Math.min(1,.7+s)),17),n=r(w(e.from,e,s),16);b(n,t,"#56b1df89",5*(1-s)),b(n,t,"#e7ffff",1.6*(1-s))}if(e.phase==="zap"&&e.radius&&o<.32){let s=o/.32;d(e,e.radius*(.5+.5*s),0,c,"#d04eebb0",7*(1-s)),d(e,e.radius*(.5+.5*s),0,c,"#ffeaff",3*(1-s))}if(e.phase==="trauma"&&e.from&&e.flight&&o<e.flight){let s=o/e.flight,t=w(e.from,e,s),n=r(t,9+16*Math.sin(s*Math.PI));b(r(w(e.from,e,Math.max(0,s-.22)),10),n,"#c56ded8a",8),F(n,8,o*12)}if(e.phase==="roar"&&e.from&&e.target&&e.flight&&o<e.flight){let s=w(e.from,e.target,o/e.flight);S("roar"+e.id,"Alistar_Base_P_Heal_mis_01",{...s,height:70}),x(r(s,16),8,"#91ffba")}if(e.hero==="Alistar"&&e.phase==="slam"&&e.radius&&o<.32){let s=o/.32;a.save(),a.globalAlpha=1-s*s,d(e,e.radius*(1-(1-s)**3),0,c,"#4f268ab2",6),d(e,e.radius*(1-(1-s)**3),0,c,"#efcafe",2);for(let t=0;t<10;t++){let n=p(e,e.radius*.91,c*t/10);b(r(n,1),r(n,18*Math.sin(s*Math.PI)),"#ceaaffbf",2)}a.restore()}if(e.hero==="Malphite"&&e.radius&&["slam","crash","clap"].includes(e.phase)&&o<.38){let s=o/.38,t=e.radius,n=e.phase==="clap",i=n?(e.angle??0)-Math.PI/6:0,m=n?Math.PI/3:c;a.save(),a.globalAlpha=1-s*s;let _=t*(1-(1-s)**3);d(e,_,i,i+m,"#643d2dad",7),d(e,_,i,i+m,"#ffcb70",2);let E=n?6:15;for(let k=0;k<E;k++){let v=i+m*k/E,U=p(e,_*(.74+.24*Math.cos(7*k)),v);b(r(p(e,_*.29,v)),r(U),"#72412ab0",2),F(r(U,(e.phase==="crash"?29:16)*Math.sin(s*Math.PI)+3),3.5+k%3,3*s+k)}a.restore()}if((e.phase==="toss"||e.phase==="bounce")&&e.hero==="Teemo"&&e.from&&e.flight){let s=(o-(e.delay??0))/e.flight;if(s>=0&&s<1){let t=w(e.from,e,s),n=(e.phase==="toss"?17*(1-s):2)+Math.sin(s*Math.PI)*27,i=r(t,n);S("trap"+e.id,e.phase==="toss"?"Teemo_Base_R_Mis":"Teemo_Base_R_Mis_Bounce",{...t,height:n*4.74}),x(i,10,"#9bea42"),b({x:i.x,y:i.y+3},i,"#fff0ac",3),b({x:i.x-3,y:i.y-2},{x:i.x+3,y:i.y-2},"#bf5cda",4)}}if(e.phase==="scout"&&e.hero==="Ashe"&&e.from&&e.flight){let s=(o-(e.delay??0))/e.flight,t="hawk"+e.id;if(s>=0&&s<1){let n=w(e.from,e,s),i=27+18*Math.sin(s*Math.PI);S(t,"Ashe_Base_E_mis",{...n,height:i*4.74}),b(r(w(e.from,e,Math.max(0,s-.15)),i),r(n,i),"#b9faffaa",3),x(r(n,i),13,"#7cdcff")}}if(e.phase==="wave"&&e.hero==="Yuumi"&&e.from&&o<(e.flight??.42)){let s=w(e.from,e,o/(e.flight??.42)),t=Math.atan2(e.y-e.from.y,e.x-e.from.x),n=(i,m)=>r(p(p(s,-10*(i/47)**2,t),i,t+Math.PI/2),m);S("wave"+e.id,"Yuumi_Base_R_wave_mis",{...s,height:65,angle:t}),a.save(),a.globalAlpha=Math.min(1,((e.flight??.42)-o)/.085);for(let i of[-1,1]){for(let m=0;m<8;m++){let _=m*47/8*i,E=(m+1)*47/8*i,k=n(_,12+Math.abs(_)*.21),v=n(E,12+Math.abs(E)*.21);b(k,v,"#8555f070",15),b(k,v,"#f8b2ffbf",6),b(k,v,"#fff7bf",2)}x(n(47*i,22),10,"#ffd27f")}x(r(s,12),15,"#fbc0ff"),a.restore()}if(e.phase==="release"&&e.hero==="Jax"&&e.radius&&o<.23){let s=o/.23;a.globalAlpha=1-s,d(e,e.radius*(.6+.4*s),0,c,"#ffd786",7-5*s,6),a.globalAlpha=1}if(e.phase==="flux"&&e.from&&o<.18&&e.target&&A(e.target)){let s=w(e.from,e,Math.min(1,o/.12));S("fluxArc"+e.id,"Ryze_Base_E_mis_bounce",{...s,height:88}),b(r(e.from,19),r(s,19),e.state==="q"?"#78e5ff":"#ae94ff",2),x(r(s,19),9,"#7db8ff")}let h=e.missile;if(e.phase==="launch"&&h&&!h.basic&&h.missileEffect&&e.from&&h.target&&o<.18&&A(h.target)){let s="shot"+h.id;if(j.add(s),u.projectiles.some(t=>t.id===h.id)&&W.add(s),!W.has(s)&&Math.hypot(h.target.x-e.x,h.target.y-e.y)<140){let t=Math.min(1,o/.14),n=w(e.from,h.target,t);S(s,h.missileEffect,{...n,height:100}),b(r(w(e.from,h.target,Math.max(0,t-.45)),21),r(n,21),"#8bbfff99",3)}}if(e.hero!=="Ryze"||e.state!=="w"||e.phase!=="hit"||!e.target||!A(e.target))continue;let l=e.target,M=(l.root??0)>0;if(!(M||(l.slow??0)>0)||f-e.time>1.5)continue;let y=23;if(d(l,y,0,c,M?"#d0a7ff":"#60e5ff",2),M)for(let s=0;s<6;s++){let t=p(l,y,s*c/6);b(r(t),r(t,35),"#956cff99",5),b(r(t),r(t,35),"#e2d5ff",1.4)}}for(let e of u.projectiles){let o=e.missileEffect;if(e.source?.hero?.id==="Malphite"&&e.effectState==="q"){let y=Math.atan2(e.vy,e.vx),s=r(e,13);b(r(p(e,-21,y),11),s,"#5d3116a6",7),b(r(p(e,-16,y),11),s,"#ffd071",3),F(s,7,f*13)}if(o==="DrMundo_Base_Q_mis_01"){let y=Math.atan2(e.vy,e.vx),s=r(e,18);b(r(p(e,-26,y),18),s,"#8144c469",6),b(r(p(e,-20,y),18),s,"#cdf8ffe6",1.65),a.save(),a.translate(s.x,s.y),a.rotate(f*18+y),a.fillStyle="#381d42",a.fillRect(-15,-3,17,6),a.fillStyle="#d7b181",a.fillRect(-13,-2,13,3),a.beginPath(),a.moveTo(-2,-7),a.lineTo(13,-7),a.lineTo(13,3),a.lineTo(9,8),a.lineTo(-2,8),a.closePath(),a.strokeStyle="#241736",a.lineWidth=2.5,a.stroke(),a.fillStyle="#b9d3e9",a.fill(),a.fillStyle="#fbfffa",a.fillRect(-1,4,11,3),a.fillStyle="#444a60",a.fillRect(7,-4,3,3),a.restore()}if(o==="Ashe_Base_Q_mis"){let y=Math.atan2(e.vy,e.vx);for(let s=-2;s<=2;s++){let t=p(p(e,-Math.abs(s)*3,y),s*3.7,y+Math.PI/2),n=p(t,-18,y);b(r(n,20),r(t,20),"#238aceb8",3.5),b(r(n,20),r(t,20),"#d1ffff",1.3),x(r(t,20),4,"#6df3ff")}}if(o==="Ekko_Base_Q_Mis"&&e.r&&e.r>8&&(S("dilation"+e.id,"Ekko_Base_Q_Aoe_Dilation",{x:e.x,y:e.y,height:3}),d(e,e.r,0,c,"#79ffdf99",1.6),d(e,e.r*.8,f*3,f*3+2,"#aefff5",2.4)),!o||!["Ryze_Base_Q_Mis","Ryze_Base_E_mis","Ahri_Base_W_mis","Ahri_Base_R_mis_02","Ekko_Base_Q_Mis_Return"].includes(o))continue;let h=r(e,22),l=g(e.x-e.vx*.044,e.y-e.vy*.044,22),M=o==="Ryze_Base_E_mis"?"#9659ff":"#4bdcff";b(l,h,M+"80",6),b(w(l,h,.3),h,"#e0fcff",1.8),x(h,10,M)}}finally{a.restore();for(let[e,o]of C)j.has(e)||(o.stopped=!0,C.delete(e));for(let e of W)j.has(e)||W.delete(e)}}function ue(a,u){let g=a.player,P,R=1/0;for(let f of a.units){if(f.id===g.id||f.id===g.yuumiAttachedTo||f.kind!=="hero"||f.team!==g.team||!f.alive||f.yuumiRider)continue;let A=Math.hypot(f.x-u.x,f.y-u.y);A<R&&A<(f.radius??14)+12&&(R=A,P=f)}return P??u}Object.assign(globalThis,{drawSpellPhases:le,__hxAimAlpha:fe,__hxSyncPose:$,__hxSyncPhases:ee,__hxAimAnchor:ue});})();

;
// HUD 投影使用游戏内坐标。只给缺少资源的阶段补画，并按服务器时间消退。
(() => {
  const colors = { q: '#78eaff', w: '#80ffc9', e: '#d7acff', r: '#ffbf65' };
  const resolve = (game, ref) => ref && game.units.find(u => u.id === (ref.id ?? ref.$unit ?? ref));
  function selection(game, view) {
    const player = game.player;
    if (!player?.alive) return;
    const locked = resolve(game, player.target);
    const unit = locked || resolve(game, view?.controlState?.selected);
    if (!unit?.alive || unit === player || view?.records?.get(unit.id)?.root.visible === false ||
        unit.tahmDevouredBy || (player.team !== unit.team &&
        (unit.teemoStealth || unit.classicUntargetableUntil > game.time || unit.yiUntargetableUntil > game.time))) return;
    return { unit, color:locked ? '#ff542c' : '#ffe077', locked:!!locked };
  }

  // 在原模型的骨骼变形后扩张背面，宽度用屏幕像素，避免拉远镜头后描边消失。
  let outlined, material, shells = [], outlineError = false;
  function removeShells() {
    for (const mesh of shells) mesh.removeFromParent();
    shells = [];
    outlined = null;
  }
  // 模型和血条共用模板比例，每个加载的模板只调整一次。
  const scaled = new WeakSet();
  const bossScale = { ElderDragon: .34, BaronNashor: .48, RiftHerald: .58 };
  function scaleBosses(view, game) {
    if (!view?.templates || !game?.units) return;
    for (const u of game.units) {
      const id = u.hero?.id;
      const factor = bossScale[id];
      if (!factor || u.kind !== 'hero') continue;
      const template = view.templates.get(id);
      if (!template || scaled.has(template) || !Number.isFinite(template.skinScale)) continue;
      template.skinScale *= factor;
      scaled.add(template);
      view.records.get(u.id)?.model?.scale.setScalar(template.skinScale * (u.augmentSize || 1));
    }
  }
  function outlineMaterial(Material) {
    if (!material) {
      material = new Material({ side:1, depthWrite:false, toneMapped:false });
      material.onBeforeCompile = shader => {
        shader.uniforms.hxPixel = material.userData.pixel;
        shader.vertexShader = 'uniform vec2 hxPixel;\n' + shader.vertexShader.replace(
          '#include <project_vertex>', `#include <project_vertex>
          vec3 hxN = normal;
          #ifdef USE_SKINNING
            mat4 hxSkin = boneMatX * skinWeight.x + boneMatY * skinWeight.y +
                          boneMatZ * skinWeight.z + boneMatW * skinWeight.w;
            hxN = mat3(bindMatrixInverse * hxSkin * bindMatrix) * hxN;
          #endif
          vec2 hxDir = (normalMatrix * hxN).xy;
          gl_Position.xy += hxPixel * gl_Position.w * hxDir / max(length(hxDir), 0.00001);`);
      };
      material.userData.pixel = { value:[0,0] };
    }
    return material;
  }
  globalThis.__hxOutlineMaterial = outlineMaterial;
  globalThis.__hxOutline = (view, game, Material) => {
    try {
      scaleBosses(view, game);
      globalThis.FrostBridge?.cover?.(view,game);
      globalThis.FrostBridge?.animateBrush?.(view,game);
      if (outlineError) return;
      const active = selection(game, view);
      const model = active && view.records.get(active.unit.id)?.model;
      if (outlined !== model) removeShells();
      if (!model) return;
      outlineMaterial(Material);
      const size = active.locked ? 5.6 : 4.4;
      material.userData.pixel.value[0] = size / (view.map?.w || view.renderer.domElement.clientWidth || innerWidth);
      material.userData.pixel.value[1] = size / (view.map?.h || view.renderer.domElement.clientHeight || innerHeight);
      material.color.set(active.color);
      if (outlined === model) return;
      outlined = model;
      const meshes = [];
      model.traverse(m => {
        if (m.isMesh && m.geometry?.attributes?.normal && !m.isInstancedMesh) meshes.push(m);
      });
      for (const original of meshes) {
        const shell = original.clone(false);
        shell.name = 'SelectionOutline';
        shell.material = material;
        shell.layers.set(0);
        shell.position.set(0,0,0);
        shell.quaternion.identity();
        shell.scale.setScalar(1);
        shell.updateMatrix();
        shell.raycast = () => {};
        shell.castShadow = shell.receiveShadow = false;
        shell.renderOrder = 10;
        original.add(shell);
        shells.push(shell);
      }
    } catch (error) {
      removeShells();
      outlineError = true;
      console.warn('目标描边绘制失败', error);
    }
  };

  function ground(ctx, project, game, view, stroke) {
    const player = game.player;
    const path = (points, color, fill, width=1.6) => {
      ctx.beginPath();
      for (const [i,p] of points.entries()) i ? ctx.lineTo(p.x,p.y) : ctx.moveTo(p.x,p.y);
      ctx.closePath();
      if (fill) { ctx.fillStyle=fill; ctx.fill(); }
      ctx.strokeStyle=color;
      ctx.lineWidth=width;
      ctx.stroke();
    };
    const ring = (u, r, color, fill, width) => path(Array.from({length:64},(_,i) => {
      const a = i*Math.PI/32;
      return project(u.x+r*Math.cos(a),u.y+r*Math.sin(a),2);
    }),color,fill,width);
    for(const z of game.zones || []){
      if(!['meteor','layWaste','parallel','cage','spiritFire'].includes(z.kind))continue;
      const friendly=resolve(game,z.source)?.team===player?.team;
      const ready=z.age>=z.arm, progress=ready?1:Math.max(0,z.age/z.arm);
      const color=friendly?'#70e2ff':'#ff8668';
      ring(z,z.r,'#100e2299',null,4);
      ring(z,z.r,color,z.kind==='cage'?null:color+'1f',ready?2.6:1.3);
      if(!ready)ring(z,z.r*progress,color+'aa',null,1.6);
    }
    // 叠层跟随实际目标。目标被隐藏、死亡或换层时不留旧标记。
    if(player?.alive){
      function stacks(mark,max,color){
        if(!mark||mark.until<=game.time)return;
        const t=mark.id==null?player:resolve(game,mark.id);
        if(!t?.alive||!view?.records?.get(t.id)?.root.visible)return;
        const p=project(t.x,t.y,0);
        const y=p.y+17;
        for(let i=0;i<max;i++){
          const x=p.x+(i-(max-1)/2)*10;
          path([{x,y:y-4},{x:x+4,y},{x,y:y+4},{x:x-4,y}],'#061023',i<mark.count?color:'#405060',1.5);
        }
      }
      stacks(player.silverMark,3,'#e5f6ff');
      stacks(player.bombMark,4,'#ff9348');
      stacks(player.runeMark,2,'#78efff');
      if(player.alistarEStacks)stacks({count:player.alistarEStacks,until:player.alistarEChargedUntil||player.alistarEUntil},5,'#edc47b');
      const channel=player.requiemEnd>game.time;
      if(channel||player.nextHitEnd>game.time||player.siphonStacks){
        const p=project(player.x,player.y,0);
        const x=p.x,y=p.y+26;
        ctx.save();
        if(channel||player.nextHitEnd>game.time){
          const seconds=(channel?player.requiemEnd:player.nextHitEnd)-game.time;
          const progress=channel?1-seconds/3:Math.min(1,seconds/3);
          ctx.fillStyle='#071323';ctx.fillRect(x-35,y-3,70,6);
          ctx.fillStyle=channel?'#6fe4f8':'#ffd478';ctx.fillRect(x-34,y-2,68*progress,4);
          ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#081226';
          const text=(channel?'引导 ':'强化 ')+seconds.toFixed(1);
          ctx.strokeText(text,x,y-7);ctx.fillText(text,x,y-7);
        }
        if(player.siphonStacks){
          ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#081226';ctx.fillStyle='#f9df99';
          ctx.strokeText('Q +'+player.siphonStacks,x,y+15);ctx.fillText('Q +'+player.siphonStacks,x,y+15);
        }
        ctx.restore();
      }
    }
    const selected = selection(game,view);
    if (selected) {
      const {unit:u, color, locked} = selected;
      const radius = Math.max(u.radius || 12,12)+4;
      ring(u,radius,'#39100bec',null,4);
      ring(u,radius,color,color+'1c',2);
      const top = project(u.x,u.y,view?.labelHeight?.(u) || 85);
      const y = top.y-29+Math.sin(game.time*6)*2;
      const at = (dx,dy) => ({x:top.x+dx,y:y+dy});
      path([at(-10,-7),at(0,-3),at(10,-7),at(0,6)],'#321006',color,2);
      if (locked) stroke(at(-5,-8),at(5,-8),'#fff0bf',2);
    }
    const {pending,aim} = view?.controlState || {};
    if (!player?.alive || !player.xinW) return;
    const scale = 1/(game.mapConfig?.scale || 1/player.nativeUnitsMultiplier);
    if (player.classic?.rUntil > game.time) ring(player,450*scale,'#ffe7adbd','#ffae1909');
    if (pending?.index === 2) {
      ring(player,650*scale+player.radius,'#77ebff','#39aff013');
      let extended=false;
      for (const u of game.units) {
        if (!u.alive || !(player.classicXinMarked?.[u.id] > game.time) || view.records.get(u.id)?.root.visible===false) continue;
        const range=1100*scale+player.radius;
        if (!extended) {
          ctx.setLineDash([7,6]);
          ring(player,range,'#ffd379');
          ctx.setLineDash([]);
          extended=true;
        }
        const ready=Math.hypot(u.x-player.x,u.y-player.y)<=range+u.radius;
        ring(u,u.radius+3,ready?'#ffe069':'#9e8862',ready?'#ffcb2428':null,2.5);
      }
    }
    function spear(origin,to,stage,alpha) {
      const dx=to.x-origin.x, dy=to.y-origin.y, len=Math.hypot(dx,dy);
      const x=len?dx/len:Math.sin(player.facing||0), y=len?dy/len:Math.cos(player.facing||0);
      const p=(l,w) => project(origin.x+x*l-y*w,origin.y+y*l+x*w,3);
      const {range:r,width:w,inner,halfAngle}=player.xinW[stage];
      ctx.globalAlpha=alpha;
      if(!stage&&halfAngle&&inner){
        const sector=Array.from({length:33},(_,i)=>{
          const a=halfAngle*(i/16-1);
          return p(r*Math.cos(a),r*Math.sin(a));
        });
        const surround=Array.from({length:23},(_,i)=>{
          const a=halfAngle+(2*Math.PI-2*halfAngle)*i/22;
          return p(inner*Math.cos(a),inner*Math.sin(a));
        });
        path([...sector,...surround],'#60eaff','#179aff30');
        stroke(p(0,0),p(r,0),'#e1ffff66',1);
      }else{
        path([p(0,-w),p(r,-w),p(r,w),p(0,w)],stage?'#b1ffff':'#52dcff',stage?'#33dafa44':'#179aff24');
      }
      if (stage) {
        stroke(p(0,0),p(r,0),'#e5ffffa0',1);
        path([p(r,0),p(r-w*1.8,w*.7),p(r-w*1.8,-w*.7)],'#e1ffff','#74f7ff');
      }
      ctx.globalAlpha=1;
    }
    if (pending?.index===1 && aim) {
      spear(player,aim,0,1);
      spear(player,aim,1,1);
    }
    for (const e of game.combatEvents || []) {
      if (e.phase!=='cast' || e.state!=='w' || !e.from || !e.aim || resolve(game,e.source)!==player) continue;
      const age=game.time-e.time;
      const end=player.xinW[1]?.windup??.5;
      if (age>=0 && age<end) {
        const to={x:player.x+e.aim.x-e.from.x,y:player.y+e.aim.y-e.from.y};
        if(age<.24)spear(player,to,0,age<.15?.8:1-(age-.15)/.09);
        spear(player,to,1,.3+.25*age/end);
      }
    }
  }

  function towerFire(ctx,project,game,view,stroke) {
    const tip = tower => Math.max(45,(view?.labelHeight?.(tower) || 130)*.82);
    const orb = (p,r,color) => {
      const glow=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
      glow.addColorStop(0,'#ffffff');
      glow.addColorStop(.2,'#fff9d6');
      glow.addColorStop(.38,color);
      glow.addColorStop(1,color+'00');
      ctx.fillStyle=glow;
      ctx.fillRect(p.x-r,p.y-r,r*2,r*2);
    };
    const tint = tower => tower.team===game.player.team?'#29ceff':'#ff4923';
    const visible = tower => tower?.kind==='tower' && view?.records?.get(tower.id)?.root.visible!==false;
    function streak(a,b,color) {
      stroke(a,b,color+'38',14);
      stroke(a,b,color,6);
      stroke(a,b,'#fff5c4',2.4);
      orb(b,21,color);
    }
    for (const p of game.projectiles || []) {
      if (p.spellName!=='TurretShot') continue;
      const tower=resolve(game,p.source), target=resolve(game,p.target);
      if (!visible(tower) || !target) continue;
      const total=Math.hypot(p.x-p.fromX,p.y-p.fromY)+Math.hypot(p.x-target.x,p.y-target.y);
      const t=Math.min(1,Math.hypot(p.x-p.fromX,p.y-p.fromY)/Math.max(total,1));
      const h=tip(tower), height=f=>h*(1-f)+16*f+Math.sin(f*Math.PI)*12;
      const f=Math.max(0,t-.32);
      const k=t>0?f/t:0;
      const tail=project(p.fromX+(p.x-p.fromX)*k,p.fromY+(p.y-p.fromY)*k,height(f));
      streak(tail,project(p.x,p.y,height(t)),tint(tower));
    }
    for (const e of game.combatEvents || []) {
      const age=game.time-e.time;
      if (age<0 || age>.29 || e.state!=='attack' || !['launch','hit'].includes(e.phase)) continue;
      const tower=resolve(game,e.source);
      if (!visible(tower)) continue;
      const color=tint(tower), launch=e.phase==='launch';
      const start=project(tower.x,tower.y,tip(tower));
      const center=launch?start:project(e.x,e.y,16);
      const t=age/.29;
      ctx.globalAlpha=(1-t)**1.5;
      if (!launch && age<.11) {
        // 近身时塔弹可能在同一帧出膛并命中，补一条迅速消退的尾迹。
        const k=.45+age*5;
        streak({x:start.x+(center.x-start.x)*k,y:start.y+(center.y-start.y)*k},center,color);
      }
      orb(center,launch?28:34,color);
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4+.23;
        const point=r=>({x:center.x+r*Math.cos(a),y:center.y+r*Math.sin(a)});
        const r=(launch?6:10)+t*(launch?14:27);
        stroke(point(r),point(r+(i%2?5:12)),i%2?'#fff9da':color,2.5);
      }
      ctx.globalAlpha=1;
    }
  }
  // 合成很短的接触音，复用游戏的音效开关和并发限制。已有英雄命中音时只补暴击和受击。
  const sounds = new Map();
  function contactSound(kind) {
    if (sounds.has(kind)) return sounds.get(kind);
    const [pitch, tail, noise] = {
      shield: [780, .045, .08], crit: [228, .045, .6], hurt: [123, .04, .33],
      melee: [205, .03, .48], ranged: [395, .023, .34],
    }[kind];
    const rate = 22050, count = Math.floor(rate * .16);
    const bytes = new Uint8Array(44 + count * 2);
    const data = new DataView(bytes.buffer);
    const label = (i, s) => bytes.set(new TextEncoder().encode(s), i);
    const word = (i, n) => data.setUint32(i, n, true);
    label(0, 'RIFF'); word(4, bytes.length - 8); label(8, 'WAVEfmt '); word(16, 16);
    word(20, 65537); word(24, rate); word(28, rate * 2); word(32, 16 * 65536 + 2);
    label(36, 'data'); word(40, count * 2);
    let phase = 0, seed = 363;
    for (let i = 0; i < count; i++) {
      const t = i / rate;
      seed = Math.imul(1664525, seed) + 1013904223 | 0;
      phase += 2 * Math.PI * pitch * (1 + .9 * Math.exp(-115 * t)) / rate;
      const tone = (.56 * Math.sin(phase) + .24 * Math.sin(phase * 2.72)) * Math.exp(-t / tail);
      const crack = noise * (seed / 2147483648) * Math.exp(-t * 75);
      const fade = Math.min(1, i / 18, (count - i) / 120);
      data.setInt16(44 + i * 2, 22000 * (tone + crack) * fade, true);
    }
    const url = 'data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes));
    sounds.set(kind, url);
    return url;
  }

  // 滚动快照会重复携带同一个事件。按局、玩家和事件号去重，短时缓存以免团战时被后续事件挤掉。
  const fights = new WeakMap();
  function attackFeedback(ctx, game, project, view, audio, stroke) {
    const player = game.player;
    if (!player) return;
    let state = fights.get(game);
    if (!state || state.player !== player.id || game.time < state.time - .5) {
      state = { player:player.id, last:0, hits:[], lastSound:-1, time:game.time };
      fights.set(game, state);
    }
    const now = game.time;
    state.time = now;
    const visible = u => u && !u.tahmDevouredBy && !(u.teemoStealth && u.team !== player.team) &&
      (!u.alive || view?.records?.get(u.id)?.root?.visible !== false);

    // 普攻离手后才显示拖尾，攻击者此时已经可以走位。
    for (const p of game.projectiles || []) {
      if (!p.basic || p.spellName !== 'BasicAttack' || p.source?.kind !== 'hero' ||
          (p.source.id !== player.id && p.target?.id !== player.id) || !visible(p.source) || !visible(p.target) ||
          !Number.isFinite(p.speed + p.vx + p.vy + p.fromX + p.fromY)) continue;
      const d = Math.hypot(p.x - p.fromX, p.y - p.fromY);
      const seconds = Math.min(.043, d / Math.max(1, p.speed));
      const a = project(p.x - p.vx * seconds, p.y - p.vy * seconds, 19);
      const b = project(p.x, p.y, 19);
      const color = p.source.id === player.id ? (p.critical ? '#ffb43d' : '#91ecff') : '#ff7358';
      stroke(a, b, color + '55', 6);
      stroke(a, b, color, 2.2);
      stroke(b, { x:b.x + .1, y:b.y }, '#fff9e3', 3.5);
    }

    for (const event of game.combatEvents || []) {
      if (event.id <= state.last) continue;
      state.last = event.id;
      const miss = event.phase === 'miss' || event.phase === 'dodge' || event.phase === 'block';
      if (event.state !== 'attack' || (!event.impact && !miss) || now - event.time > .45) continue;
      const incoming = event.target?.id === player.id;
      if (!incoming && event.source?.id !== player.id) continue;
      if (!visible(event.target)) continue;
      const hit = event.impact;
      const hp = Math.round(hit?.health || 0), shield = Math.round(hit?.absorbed || 0);
      const critical = event.critical && hp > 0;
      const blocked = !miss && !hp && !shield;
      const light = incoming && event.source?.kind === 'minion';
      const targetId = event.target.id;
      const slot = state.hits.filter(h => h.targetId === targetId && now - h.time < .45).length % 3;
      const label = event.phase === 'miss' ? '未命中' : event.phase === 'dodge' ? '闪避' : miss || blocked ? '格挡' : '';
      state.hits.push({ targetId, x:event.x, y:event.y, time:event.time, hp, shield, critical,
        incoming, light, label, hit, slot, tower:event.source?.kind === 'tower' });
      if (audio?.enabled && !label && !light && now - event.time < .25 && now - state.lastSound >= .065) {
        const type = !hp ? 'shield' : critical ? 'crit' : incoming ? 'hurt' :
          audio.data?.[event.hero]?.sfx?.['attack-hit'] ? null : hit.ranged ? 'ranged' : 'melee';
        if (type) {
          state.lastSound = now;
          audio.play(contactSound(type), critical ? .22 : .14);
        }
      }
    }
    if (!state.hits.length) return;
    state.hits = state.hits.filter(h => now - h.time < .72).slice(-16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const h of state.hits) {
      const age = Math.max(0, now - h.time);
      const target = resolve(game, h.targetId);
      if (target && !visible(target)) continue;
      const high = target?.kind === 'hero';
      const height = high ? 26 : target?.kind === 'minion' ? 12 : 32;
      const p = project(h.x, h.y, height);
      const color = h.label ? '#e4ebe8' : !h.hp ? '#78eaff' : h.incoming ? '#ff6858' :
        h.critical ? '#ffb127' : '#ff9952';
      if (age < .23 && !h.label && !h.tower) {
        const t = age / .23;
        const source = project(h.hit.fromX, h.hit.fromY, height);
        const angle = Math.atan2(source.y - p.y, source.x - p.x);
        const scale = h.light ? .48 : h.critical ? 1.35 : 1;
        const radius = (high ? 27 : 16) + 7 * t;
        const point = (a, r) => ({ x:p.x + r * Math.cos(a), y:p.y + r * Math.sin(a) });
        ctx.globalAlpha = (1 - t) ** 1.4;
        // 受击弧朝向来袭方向，不移动模型，也不打断施法或攻击动作。
        if (h.incoming || h.shield) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 7, angle - .91, angle + .91);
          ctx.strokeStyle = h.shield ? '#8eeeff' : color;
          ctx.lineWidth = h.light ? 1.5 : 3.5;
          ctx.stroke();
        }
        const center = point(angle, radius * .48);
        const spark = (a, r) => ({x:center.x + Math.cos(a) * r, y:center.y + Math.sin(a) * r});
        const axis = angle + (h.hit.ranged ? 0 : 1.05);
        for (let i = 0; i < (h.critical ? 10 : 6); i++) {
          const a = axis + 2 * Math.PI * i / (h.critical ? 10 : 6);
          const len = (i === 0 || i === (h.critical ? 5 : 3) ? 25 : 9 + (i * 7 % 6)) * scale;
          const start = spark(a, 2 + t * len);
          const end = spark(a, len * (1 + .7 * t));
          stroke(start, end, color, 3 * scale);
          stroke(start, end, '#fff8d7', 1.35 * scale);
        }
      }
      const sign = h.incoming ? -1 : 1;
      const size = h.light ? 14 : h.critical ? 29 : h.label ? 17 : 21;
      const x = p.x + sign * (22 + 42 * age + h.slot * 14);
      const y = p.y - (high ? 16 : 12) - 36 * Math.sin(age * 3.3) - h.slot * 23;
      ctx.globalAlpha = Math.min(1, (.72 - age) / .27);
      const text = (value, pos, fill, px) => {
        ctx.font = '900 ' + px + 'px "LoL Title", "Microsoft YaHei", sans-serif';
        ctx.lineWidth = 3.8;
        ctx.strokeStyle = '#160f15';
        ctx.fillStyle = fill;
        ctx.strokeText(value, x, pos);
        ctx.fillText(value, x, pos);
      };
      const pop = 1 + .27 * Math.max(0, 1 - age / .16);
      if (h.label || h.hp) text(h.label || (h.incoming ? '−' : '') + h.hp + (h.critical ? '!' : ''), y, color, size * pop);
      if (h.shield) text('盾 ' + h.shield, y + (h.hp ? size + 1 : 0), '#87eaff', 16 * pop);
    }
  }

  let warned = false;
  globalThis.__hxFeedback = (ctx, game, project, view, audio) => {
    ctx.save();
    try {
      ctx.lineCap = 'round';
      const stroke = (a, b, color, width) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      };
      globalThis.FrostBridge?.animateBraziers(view?.map?.terrain, game.time, game.relics);
      globalThis.FrostBridge?.draw?.(ctx,game,project,view);
      ground(ctx,project,game,view,stroke);
      globalThis.drawSpellPhases?.(ctx,game,project,view);
      towerFire(ctx,project,game,view,stroke);
      ctx.save();
      try {
        ctx.globalAlpha = 1;
        attackFeedback(ctx, game, project, view, audio, stroke);
      } finally {
        ctx.restore();
      }
      for (const e of game.combatEvents || []) {
        const age = game.time - e.time;
        const color = colors[e.state];
        if (!color || age < 0) continue;
        if (e.warning && age <= 1.25) {
          const p = project(e.warning.x, e.warning.y);
          const edge = project(e.warning.x + 68, e.warning.y);
          const size = Math.hypot(edge.x - p.x, edge.y - p.y);
          ctx.globalAlpha = age < 1 ? 0.4 + age * 0.5 : 1 - (age - 1) * 4;
          ctx.fillStyle = age < 1 ? '#c343ff33' : '#f7afffcc';
          ctx.strokeStyle = '#f897ff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, size, size * 0.76, 0, 0, 2 * Math.PI);
          ctx.fill();
          ctx.stroke();
        }
        if (e.beam && e.from && age < e.delay + 0.32) {
          const a = project(e.from.x, e.from.y, 14);
          const b = project(e.beam.x, e.beam.y, 14);
          const fired = age >= e.delay;
          ctx.globalAlpha = fired ? 1 - (age - e.delay) / 0.32 : 0.25 + age / e.delay * 0.45;
          stroke(a, b, '#ffc04860', fired ? 46 : 4);
          stroke(a, b, '#ffe694', fired ? 25 : 1);
          if (fired) stroke(a, b, '#fffef6', 12);
          continue;
        }
        // Brief impact flash for confirmed local hits, even when the native
        // effect is hidden by the models. No marker on a miss or a windup.
        if (e.phase === 'hit' && age < .29 && !e.fallback &&
            Number.isFinite(e.x + e.y) &&
            (resolve(game,e.source) === game.player || resolve(game,e.target) === game.player)) {
          const p = project(e.x,e.y,18);
          const t = age / .29;
          const tint = resolve(game,e.target) === game.player ? '#ff7355' : color;
          ctx.globalAlpha = (1-t) ** 1.4;
          for (let i=0; i<4; i++) {
            const a = .62 + i*Math.PI/2;
            const point = r => ({x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r});
            const start = point(3+19*t), end = point(17+14*t);
            stroke(start,end,tint,5-3*t);
            stroke(start,end,'#fff7df',2-t);
          }
        }
        if (!e.fallback || age > 0.46) continue;
        const hit = e.phase === 'hit';
        const center = hit ? e : e.from || e.source;
        if (!Number.isFinite(center?.x)) continue;
        const p = project(center.x, center.y, hit ? 15 : 2);
        const t = age / 0.46;
        ctx.globalAlpha = 1 - t * t;
        ctx.strokeStyle = color;
        ctx.lineWidth = 3 - t;
        if (!hit) {
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, 14 + t * 44, 9 + t * 28, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        for (let i = 0; i < 6; i++) {
          const angle = i * Math.PI / 3 + t;
          const point = r => ({ x: p.x + Math.cos(angle) * r, y: p.y + Math.sin(angle) * r * (hit ? 1 : 0.64) });
          const r = (hit ? 4 : 16) + t * 32;
          stroke(point(r), point(r + 10), i % 2 ? '#fff' : color, 2);
        }
      }
      ctx.globalAlpha = 1;
      for (const p of game.projectiles || []) {
        if (p.basic || p.missileEffect || !Number.isFinite(p.vx + p.vy)) continue;
        const a = project(p.x, p.y, 14);
        const b = project(p.x - p.vx * 0.055, p.y - p.vy * 0.055, 14);
        stroke(a, b, colors[p.effectState] || '#ffe89f', 7);
        stroke(a, b, '#fff', 2);
      }
    } catch (error) {
      if (!warned) console.warn('技能反馈绘制失败', error);
      warned = true;
    } finally {
      ctx.restore();
    }
  };
})();

;
"use strict";(()=>{var c={Ashe:["射手专注","万箭齐发","鹰击长空","魔法水晶箭"],Lux:["光之束缚","曲光屏障","透光奇点","终极闪光"],Ahri:["欺诈宝珠","妖异狐火","魅惑妖术","灵魄突袭"],Ezreal:["秘术射击","精华跃动","奥术跃迁","精准弹幕"],Garen:["致命打击","勇气","审判","德玛西亚正义"],Jinx:["枪炮交响曲","震荡电磁波","嚼火者手雷","超究极死神飞弹"],Yasuo:["斩钢闪","风之障壁","踏前斩","狂风绝息斩"],Sett:["屈人之威","蓄意轰拳","强手裂颅","叹为观止"],Darius:["大杀四方","致残打击","无情铁手","诺克萨斯断头台"],ElderDragon:["巨龙吐息","振翼龙威","远古俯冲","远古裁决"],Ryze:["超负荷","符文禁锢","法术涌动","曲境折跃"],DrMundo:["病毒屠刀","电击疗法","大力行医","极限剂量"],Malphite:["地震碎片","雷霆拍击","大地震颤","势不可挡"],RiftHerald:["先锋跃击","旋转重拳","虚空凝视","先锋冲锋"],BaronNashor:["腐蚀酸液","巨兽重击","虚空甲壳","深渊爆破"],MissFortune:["一箭双雕","大步流星","枪林弹雨","弹幕时间"],Tryndamere:["嗜血杀戮","蔑视","旋风斩","无尽怒火"],Jhin:["曼舞手雷","致命华彩","万众倾倒","完美谢幕"],Teemo:["致盲吹箭","小莫快跑","毒性射击","种蘑菇"],MasterYi:["阿尔法突袭","冥想","无极剑道","高原血统"],Chogath:["破裂","野性尖叫","恐惧之刺","盛宴"],Sylas:["锁链鞭击","弑君突刺","潜掠／强掳","其人之道"],Veigar:["黑暗祭祀","黑暗物质","扭曲空间","能量爆裂"],Jax:["跳斩","蓄力一击","反击风暴","宗师之威"],Kaisa:["艾卡西亚暴雨","虚空索敌","极限超载","猎手本能"],Mordekaiser:["破灭之锤","不坏之身","断魂一扼","轮回绝境"],LeeSin:["天音波／回音击","金钟罩／铁布衫","天雷破／摧筋断骨","猛龙摆尾"],Yone:["错玉切","凛神斩","破障之锋","封尘绝念斩"],Vayne:["闪避突袭","圣银弩箭","恶魔审判","终极时刻"],Tristana:["急速射击","火箭跳跃","爆炸火花","毁灭射击"],Galio:["战争罡风","杜朗护盾","正义冲拳","英雄登场"],Ekko:["时间卷曲器","时光交错","相位俯冲","时空断裂"],Riven:["折翼之舞","震魂怒吼","勇往直前","放逐之锋"],Irelia:["利刃冲击","距破之舞","比翼双刃","先锋之刃"],Akali:["我流奥义！寒影","我流奥义！霞阵","我流奥义！隼舞","我流秘奥义！表里杀缭乱"],Diana:["新月打击","苍白之瀑","月神冲刺","月之降临"],Zed:["影奥义！诸刃","影奥义！分身","影奥义！鬼斩","禁奥义！瞬狱影杀阵"],XinZhao:["三重爪击","风斩电刺","无畏冲锋","新月护卫"],JarvanIV:["巨龙撞击","黄金圣盾","德邦军旗","天崩地裂"],Aatrox:["暗裔利刃","恶火束链","暗影冲决","大灭"],MonkeyKing:["粉碎打击","真假猴王","腾云突击","大闹天宫"],Karthus:["荒芜","痛苦之墙","污染","安魂曲"],Alistar:["大地粉碎","野蛮冲撞","践踏","坚定意志"],TahmKench:["巨舌鞭笞","深渊潜航","厚实表皮","大快朵颐"],Fiora:["破空斩","劳伦特心眼刀","夺命连刺","无双挑战"],Singed:["剧毒踪迹","强力粘胶","过肩摔","疯狂药剂"],Renekton:["暴君狂击","冷酷捕猎","横冲直撞","终极统治"],Nasus:["汲魂痛击","枯萎","灵魂烈焰","死神降临"],Camille:["精准礼仪","战术横扫","钩索","海克斯最后通牒"],Yuumi:["摸鱼飞弹","悠米出动！","旺盛精力","魔典终章"],Mel:["耀光齐射","灵魂折镜","阳炎涡旋","鎏金蚀日"]};function E(){let n=document.querySelector("#lobby"),a=document.querySelector("#selectedArt"),l=document.querySelector(".summoner-loadout");if(!n||!a||!l)return;let d=matchMedia("(min-width:960px) and (min-height:650px)"),t=document.createElement("ul");t.className="ice-skills",t.setAttribute("aria-label","英雄技能"),l.append(t);let u="";function r(){if(!d.matches||n?.getAttribute("data-online-stage")!=="room")return;let e=a?.getAttribute("src")?.match(/[/]([A-Za-z0-9]+)-loading[.]jpg(?:[?]|$)/)?.[1]??"";if(u===e)return;u=e;let S=Object.hasOwn(c,e)?c[e]:void 0;t.replaceChildren(...(S??[]).map((h,g)=>{let o=document.createElement("li"),i=document.createElement("kbd");i.textContent="QWER".charAt(g);let s=document.createElement("img");s.src="assets/ui/"+e+"-"+g+".png",s.alt="";let b=document.createElement("span");return b.textContent=h,o.title=i.textContent+" · "+h,o.append(s,i,b),o}))}let m=new MutationObserver(r);m.observe(a,{attributeFilter:["src"]}),m.observe(n,{attributeFilter:["data-online-stage"]}),d.addEventListener("change",r),r()}document.readyState==="loading"?document.addEventListener("DOMContentLoaded",E,{once:!0}):E();})();
