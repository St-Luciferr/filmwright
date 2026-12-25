/* Puppet: how a drawn character moves. It has no art of its own: you draw the parts.
   Everything is worked out from the time alone, so any frame can be drawn in any order. */
(function (root) {
  "use strict";
  var RAD = Math.PI / 180;
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function smooth(k) { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }
  var EASE = {
    linear: function (k) { return k; },
    in: function (k) { return k * k * k; },
    out: function (k) { return 1 - Math.pow(1 - k, 3); },
    inout: smooth,
    back: function (k) { var c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); },
    hold: function (k) { return k < 1 ? 0 : 1; },
  };

  /* Blend two numbers, lists or poses. What only one side has is taken from it, faded in from zero. */
  function mix(a, b, k) {
    if (a === undefined) a = zero(b);
    if (b === undefined) b = zero(a);
    if (typeof a === "number" && typeof b === "number") return lerp(a, b, k);
    if (Array.isArray(a) && Array.isArray(b)) return a.map(function (v, i) { return mix(v, b[i], k); });
    if (a && b && typeof a === "object" && typeof b === "object") {
      var o = {};
      Object.keys(Object.assign({}, a, b)).forEach(function (n) {
        // A hand's target is a place, not an amount: never slide it in from 0,0.
        o[n] = n === "to" && !(a.to && b.to) ? a.to || b.to : mix(a[n], b[n], k);
      });
      return o;
    }
    return k < 0.5 ? a : b;
  }
  function zero(v) {
    if (typeof v === "number") return 0;
    if (Array.isArray(v)) return v.map(zero);
    if (v && typeof v === "object") { var o = {}; Object.keys(v).forEach(function (n) { if (n !== "to") o[n] = zero(v[n]); }); return o; }
    return v;
  }
  /* Add poses together: a walk plus a wave plus a breath. */
  function add() {
    return Array.prototype.reduce.call(arguments, function sum(a, b) {
      if (a === undefined) return b;
      if (b === undefined) return a;
      if (typeof a === "number" && typeof b === "number") return a + b;
      if (Array.isArray(a) && Array.isArray(b)) return a.map(function (v, i) { return sum(v, b[i]); });
      if (a && b && typeof a === "object" && typeof b === "object") {
        var o = Object.assign({}, a);
        Object.keys(b).forEach(function (n) { o[n] = n === "to" ? b.to : sum(a[n], b[n]); });
        return o;
      }
      return b;
    });
  }

  /* [[time, value, ease into it], ...] for numbers, lists or poses. Holds outside the range. */
  function key(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (var i = 1; i < keys.length; i++) {
      if (t < keys[i][0]) {
        var a = keys[i - 1], b = keys[i];
        return mix(a[1], b[1], (EASE[b[2]] || EASE.inout)((t - a[0]) / (b[0] - a[0])));
      }
    }
    return keys[keys.length - 1][1];
  }

  /* The same list, followed by a weight on a spring: it overshoots and settles.
     bounce 0 = none, 0.5 = lively, 0.8 = jelly. speed = swings a second. */
  function spring(t, keys, o) {
    o = o || {};
    var z = clamp(1 - (o.bounce === undefined ? 0.45 : o.bounce), 0.08, 0.999);
    var w = 2 * Math.PI * (o.speed || 2.2), wd = w * Math.sqrt(1 - z * z);
    return keys.slice(1).reduce(function (v, k, i) {
      var s = t - k[0];
      if (s <= 0) return v;
      var step = 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + (z * w / wd) * Math.sin(wd * s));
      return add(v, scaled(add(k[1], scaled(keys[i][1], -1)), step));
    }, keys[0][1]);
  }
  function scaled(v, k) {
    if (typeof v === "number") return v * k;
    if (Array.isArray(v)) return v.map(function (x) { return scaled(x, k); });
    var o = {}; Object.keys(v).forEach(function (n) { o[n] = scaled(v[n], k); }); return o;
  }

  function rand(seed) { var s = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  /* Held drawings: 12 a second looks hand-made. */
  function twos(t, fps) { fps = fps || 12; return Math.floor(t * fps + 1e-4) / fps; }

  /* 0 open, 1 shut. Uneven gaps, now and then a double. */
  function blink(t, seed) {
    seed = seed || 1;
    for (var i = Math.max(0, Math.floor(t / 3) - 1); i <= Math.floor(t / 3); i++) {
      var at = i * 3 + 0.6 + rand(seed + i) * 2;
      var two = rand(seed + i + 50) > 0.75 ? [at, at + 0.24] : [at];
      for (var j = 0; j < two.length; j++) {
        var s = t - two[j];
        if (s >= 0 && s < 0.17) return s < 0.06 ? s / 0.06 : s < 0.09 ? 1 : 1 - (s - 0.09) / 0.08;
      }
    }
    return 0;
  }
  /* The mouth while speaking. words: [{ text, start, end }, ...] in this frame's seconds, from the
     voice's word times. Returns { open 0..1, wide -1 round .. 1 stretched, teeth 0..1 }.
     m, b and p shut the lips; f and v bite; o and u purse; a drops the jaw. */
  var SOUNDS = [
    [/^(oo|ou|ow|ew|w|u|q)/, [0.32, -1, 0], 1.6], [/^(ee|ea|ie|y)/, [0.34, 0.9, 0], 1.8], [/^(sh|ch|j)/, [0.2, -0.6, 0.6], 1.1],
    [/^th/, [0.24, 0.1, 0.7], 1], [/^[mbp]+/, [0, 0, 0], 1.2], [/^[fv]+/, [0.1, 0.2, 1], 1.1], [/^(ai|ay|a)/, [0.95, 0.2, 0], 2], [/^o/, [0.68, -0.75, 0], 2],
    [/^e/, [0.55, 0.5, 0], 1.7], [/^i/, [0.42, 0.7, 0], 1.7], [/^[sz]+/, [0.12, 0.6, 0.8], 1], [/^h/, null, 0], [/^[a-z]/, [0.26, 0.15, 0.2], 0.9],
  ];
  function shapes(text) {
    var out = [], left = text.toLowerCase().replace(/[^\p{L}]/gu, "").replace(/([^aeiou]e?[^aeiou])e$/, "$1");
    // Other alphabets: open and close once a syllable or so.
    if (!/^[a-z]+$/.test(left)) { for (var i = 0; i < Math.max(1, Math.round(left.length / 2)); i++) out.push([[0.12, 0, 0], 0.8], [[0.5 + 0.4 * rand(left.length + i), rand(i + 3) - 0.5, 0], 1.6]); return out; }
    while (left) {
      for (var j = 0; j < SOUNDS.length; j++) {
        var m = SOUNDS[j][0].exec(left);
        if (m) { if (SOUNDS[j][1]) out.push([SOUNDS[j][1], SOUNDS[j][2]]); left = left.slice(m[0].length); break; }
      }
    }
    return out;
  }
  function speak(t, words) {
    var pts = [], rest = [0, 0, 0];
    for (var i = 0; i < words.length; i++) {
      var w = words[i], before = words[i - 1];
      if (w.end < t - 0.6 || w.start > t + 0.6) continue;
      if (!before || w.start - before.end > 0.14) pts.push([w.start - 0.07, rest]);
      var list = shapes(w.text), sum = list.reduce(function (a, x) { return a + x[1]; }, 0) || 1, at = w.start;
      list.forEach(function (x) { var d = (x[1] / sum) * (w.end - w.start); pts.push([at + d / 2, x[0]]); at += d; });
      var after = words[i + 1];
      if (!after || after.start - w.end > 0.14) pts.push([w.end + 0.08, rest]);
    }
    var v = pts.length && t > pts[0][0] && t < pts[pts.length - 1][0] ? key(t, pts) : rest;
    return { open: v[0], wide: v[1], teeth: v[2] };
  }
  /* A small nod or lift of the head on each stressed word, so speech is not only a mouth. */
  function stress(t, words) {
    return words.reduce(function (v, w, i) {
      var s = t - w.start, big = w.text.length > 4 || /[!?.]$/.test(w.text);
      return big && s > 0 && s < 0.6 ? v + Math.sin((Math.PI * s) / 0.6) * (rand(i + 5) > 0.35 ? 1 : -0.7) : v;
    }, 0);
  }

  /* ---- movements: each returns a pose, to use alone or with add() ---- */

  /* Breathing and a slow shift of weight, for a character who is standing. */
  function idle(t, seed) {
    var p = (seed || 0) * 1.7;
    return {
      hip: [Math.sin(t * 0.9 + p) * 0.006, Math.sin(t * 2.1 + p) * 0.004 + 0.004],
      lean: Math.sin(t * 0.9 + p + 0.6) * 0.8,
      head: Math.sin(t * 0.9 + p + 1.3) * 1.4,
      armL: { swing: Math.sin(t * 2.1 + p + 0.5) * 1.6 }, armR: { swing: Math.sin(t * 2.1 + p + 0.9) * 1.6 },
    };
  }

  /* Walk from one stage x to another with each foot planted until it lifts.
     Returns { x, pose, facing, done, end }. Draw the character at x. */
  function walk(t, o) {
    var h = o.height, D = Math.abs(o.to - o.from), dir = o.to < o.from ? -1 : 1;
    var N = Math.max(1, Math.round(D / ((o.stride || 0.3) * h))), s = D / N;
    var pace = o.pace || 1.9, end = (o.start || 0) + (N + 1) / pace;
    var u = clamp((t - (o.start || 0)) * pace, 0, N + 1), k = Math.floor(u), f = u - k;
    var body = u < 1 ? (u * u) / 2 : u > N ? N - Math.pow(N + 1 - u, 2) / 2 : u - 0.5;
    // Where a foot stands once `n` steps have been taken: they take turns.
    var stands = function (foot, n) { var last = n - 1; if (last % 2 !== foot) last--; return last < 0 ? 0 : Math.min(last + 1, N); };
    var sw = k % 2, feet = [0, 1].map(function (foot) {
      var at = stands(foot, k), up = 0, pitch = 0;
      if (foot === sw && k <= N) {
        at = lerp(at, stands(foot, k + 1), smooth(f));
        up = Math.sin(Math.PI * Math.pow(f, 0.8)) * (o.lift || 0.055);
        pitch = f < 0.45 ? 38 * Math.sin((Math.PI * f) / 0.45) : -20 * Math.sin((Math.PI * (f - 0.45)) / 0.55);
      }
      return { foot: [((at - body) * s) / h, -up], pitch: pitch };
    });
    var on = smooth(Math.min(u, N + 1 - u, 1)), beat = Math.cos(Math.PI * u) * on, energy = o.energy || 1;
    return {
      x: o.from + dir * body * s, facing: dir, done: t >= end, end: end,
      pose: {
        turn: on, lean: 4 * on * energy, head: -2 * on + Math.sin(2 * Math.PI * u + 0.9) * 1.8 * on,
        hip: [0, on * (0.022 * Math.pow(Math.cos(Math.PI * u), 2) + 0.004) * energy],
        legL: feet[0], legR: feet[1],
        armL: { swing: 27 * beat * energy, elbow: 16 * on + 7 * beat }, armR: { swing: -27 * beat * energy, elbow: 16 * on - 7 * beat },
      },
    };
  }

  /* Crouch, leap, land, settle. y in the pose lifts the whole body. */
  function jump(t, o) {
    var s = t - o.at, up = o.air || 0.5, c = 0.22, land = c + up;
    if (s < 0 || s > land + 0.7) return {};
    var air = s > c && s < land ? (s - c) / up : 0;
    var hip = key(s, [[0, 0], [c * 0.75, 0.1, "out"], [c, -0.01, "in"], [land, 0.0], [land + 0.08, 0.11, "out"], [land + 0.4, 0, "back"]]);
    var st = key(s, [[0, 0], [c * 0.75, -0.08, "out"], [c, 0.1, "in"], [land, 0.05], [land + 0.08, -0.1, "out"], [land + 0.35, 0, "back"]]);
    var arms = key(s, [[0, 0], [c * 0.75, -14, "out"], [c + up * 0.35, 135, "out"], [land, 70], [land + 0.35, 0, "out"]]);
    var tuck = 4 * air * (1 - air);
    return {
      y: -4 * air * (1 - air) * (o.height || 0.2), hip: [0, hip], stretch: st, head: st * -60,
      armL: { swing: -arms, elbow: tuck * 25 }, armR: { swing: arms, elbow: tuck * 25 },
      legL: { foot: [-0.02 * tuck, -0.07 * tuck], pitch: 30 * tuck }, legR: { foot: [0.03 * tuck, -0.04 * tuck], pitch: 18 * tuck },
    };
  }

  /* A surprise: shrink from it, spring up tall, settle. Change the face at `at + 0.12`. */
  function take(t, o) {
    var s = t - o.at, z = o.size || 1;
    if (s < 0 || s > 1.4) return {};
    var st = key(s, [[0, 0], [0.12, -0.1, "out"], [0.26, 0.13, "out"], [0.9, 0]]) + (s > 0.26 ? Math.sin((s - 0.26) * 22) * 0.03 * Math.exp(-(s - 0.26) * 5) : 0);
    var fly = key(s, [[0, 0], [0.16, -12, "out"], [0.34, 58, "out"], [0.75, 42], [1.4, 0]]);
    return {
      stretch: st * z, hip: [0, key(s, [[0, 0], [0.12, 0.06, "out"], [0.26, -0.01, "out"], [1, 0]]) * z],
      lean: key(s, [[0, 0], [0.12, 6, "out"], [0.3, -9, "out"], [1.4, 0]]) * z, head: key(s, [[0, 0], [0.14, 8, "out"], [0.36, -8, "out"], [1.4, 0]]) * z,
      armL: { swing: -fly * z, elbow: 24 * smooth(s / 0.3) * (1 - smooth((s - 0.8) / 0.6)) }, armR: { swing: fly * z, elbow: 24 * smooth(s / 0.36) * (1 - smooth((s - 0.8) / 0.6)) },
    };
  }

  /* ---- the body ---- */

  // Shares of the character's height, feet to top of the head.
  var BUILD = { leg: 0.36, torso: 0.26, neck: 0.03, head: 0.35, arm: 0.34, shoulders: 0.2, hips: 0.11, ankle: 0.035 };

  function joint(ax, ay, bx, by, l1, l2, side) {
    var dx = bx - ax, dy = by - ay, full = l1 + l2, d = Math.hypot(dx, dy) || 1e-6;
    var r = clamp(d, Math.abs(l1 - l2) + 1e-3, full * 0.999), ux = dx / d, uy = dy / d;
    var a = (l1 * l1 - l2 * l2 + r * r) / (2 * r), hgt = Math.sqrt(Math.max(0, l1 * l1 - a * a)) * side;
    return { mid: { x: ax + ux * a - uy * hgt, y: ay + uy * a + ux * hgt }, end: { x: ax + ux * r, y: ay + uy * r }, short: Math.max(0, d - full) };
  }

  /* Puppet.make({ height, build, art }) → { solve(state), draw(ctx, state) } */
  function make(c) {
    var H = c.height, B = Object.assign({}, BUILD, c.build || {}), art = c.art || {};

    /* state: { x, y, facing, pose }. x,y = the ground between the feet, in stage pixels.
       Returns every joint in stage pixels. */
    function solve(state) {
      var p = state.pose || {}, F = state.facing || 1, turn = clamp(p.turn || 0, 0, 1), st = 1 + (p.stretch || 0);
      var X = state.x, Y = state.y + (p.y || 0) * H;
      var at = function (x, y) { return { x: X + x * F, y: Y + y }; }, own = function (q) { return [(q.x - X) * F, q.y - Y]; };
      var half = B.arm * H * 0.5, leg = (B.leg - B.ankle) * H;
      var hx = ((p.hip || [0, 0])[0]) * H, hy = -B.leg * H * Math.min(1, 0.985 + (p.stretch || 0) * 0.15) + (p.hip || [0, 0])[1] * H;
      var sh = B.shoulders * H * 0.5 * (1 - 0.72 * turn), hp = B.hips * H * 0.5 * (1 - 0.6 * turn);

      function upper(lean) {
        var a = lean * RAD, up = B.torso * H * st, nx = hx + Math.sin(a) * up, ny = hy - Math.cos(a) * up;
        var ca = Math.cos(a), sa = Math.sin(a), dn = 0.035 * H;
        return { neck: [nx, ny], L: [nx - ca * sh - sa * dn, ny - sa * sh + ca * dn], R: [nx + ca * sh - sa * dn, ny + sa * sh + ca * dn] };
      }
      function wants(arm, from, side) {
        // 0 hangs down, + swings the way the character faces; the elbow only bends forward.
        // From the front, arms hang a little away from the body.
        var a = arm || {}, s1 = ((a.swing || 0) + side * 9 * (1 - turn)) * RAD, s2 = s1 + (a.elbow || 0) * RAD;
        var free = [from[0] + (Math.sin(s1) + Math.sin(s2)) * half, from[1] + (Math.cos(s1) + Math.cos(s2)) * half];
        if (!a.to || !a.reach) return { hand: free, fk: [from[0] + Math.sin(s1) * half, from[1] + Math.cos(s1) * half] };
        var q = own(a.to), r = clamp(a.reach, 0, 1.2);
        return { hand: [lerp(free[0], q[0], r), lerp(free[1], q[1], r)] };
      }
      // A hand that cannot get there makes the body lean, up to 26 degrees, as a person would.
      var lean = p.lean || 0, need = function (l) {
        var u = upper(l), m = 0;
        [["L", p.armL], ["R", p.armR]].forEach(function (e) {
          if (!e[1] || !e[1].to || !e[1].reach) return;
          var w = wants(e[1], u[e[0]], e[0] === "L" ? -1 : 1).hand; m = Math.max(m, Math.hypot(w[0] - u[e[0]][0], w[1] - u[e[0]][1]) - half * 2.002);
        });
        return m;
      };
      if (need(lean) > 0) {
        var way = need(lean + 26) < need(lean - 26) ? 1 : -1, lo = 0, hi = 26;
        for (var i = 0; i < 14; i++) { var md = (lo + hi) / 2; if (need(lean + way * md) > 0) lo = md; else hi = md; }
        lean += way * hi;
      }
      var U = upper(lean), J = { height: H, facing: F, turn: turn, stretch: st, lean: lean, missed: 0, torso: B.torso * H * st, head: B.head * H };
      J.hip = at(hx, hy); J.neck = at(U.neck[0], U.neck[1]);
      var ha = (lean * 0.5 + (p.head || 0)) * RAD, nk = B.neck * H;
      J.headBase = at(U.neck[0] + Math.sin(ha) * nk, U.neck[1] - Math.cos(ha) * nk);
      J.headAngle = ha * F; J.bodyAngle = lean * RAD * F;
      [["L", p.armL, -1], ["R", p.armR, 1]].forEach(function (e) {
        var from = U[e[0]], w = wants(e[1], from, e[2]), g;
        if (w.fk) g = { mid: { x: w.fk[0], y: w.fk[1] }, end: { x: w.hand[0], y: w.hand[1] }, short: 0 };
        else g = joint(from[0], from[1], w.hand[0], w.hand[1], half, half, (e[1] && e[1].flip ? -1 : 1));
        J["shoulder" + e[0]] = at(from[0], from[1]); J["elbow" + e[0]] = at(g.mid.x, g.mid.y); J["hand" + e[0]] = at(g.end.x, g.end.y);
        J.missed = Math.max(J.missed, g.short);
        J["hand" + e[0]].angle = Math.atan2((g.end.x - g.mid.x) * F, g.end.y - g.mid.y) * -1;
      });
      [["L", p.legL, -1], ["R", p.legR, 1]].forEach(function (e) {
        var l = e[1] || {}, o = l.foot || [0, 0], ix = hx + e[2] * hp, fx = e[2] * hp * 1.15 + o[0] * H, fy = o[1] * H - B.ankle * H;
        // Knees bend the way the character faces; from the front, outwards.
        var g = joint(ix, hy, fx, fy, leg * 0.5, leg * 0.5, turn > 0.35 ? -1 : -e[2]);
        J["hip" + e[0]] = at(ix, hy); J["knee" + e[0]] = at(g.mid.x, g.mid.y); J["foot" + e[0]] = at(g.end.x, g.end.y);
        J["foot" + e[0]].angle = (l.pitch || 0) * RAD * F;
        // Seen from the front, the toes point out to both sides.
        J["foot" + e[0]].toe = (turn > 0.35 ? 1 : e[2]) * F;
      });
      return J;
    }

    /* Draws the parts back to front and returns the joints, to attach props to. */
    function draw(ctx, state) {
      // Facing left is the same drawing mirrored, so L is always the far side.
      var J = solve(state), far = "L", near = "R";
      var call = function (n) { if (art[n]) { ctx.save(); art[n].apply(null, [ctx, J].concat([].slice.call(arguments, 1), [state])); ctx.restore(); } };
      var inside = function (n, p, angle) {
        if (!art[n]) return;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle); ctx.scale(J.facing, 1); art[n](ctx, J, state); ctx.restore();
      };
      var foot = function (s) {
        if (!art.foot) return;
        var f = J["foot" + s]; ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.angle); ctx.scale(f.toe, 1); art.foot(ctx, J, s, state); ctx.restore();
      };
      var hand = function (s) {
        if (!art.hand) return;
        var h = J["hand" + s]; ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(h.angle); ctx.scale(J.facing, 1); art.hand(ctx, J, s, state); ctx.restore();
      };
      inside("back", J.neck, J.bodyAngle);
      var front = J.turn < 0.35;
      call("arm", far); hand(far);
      call("leg", far); foot(far); call("leg", near); foot(near);
      inside("body", J.hip, J.bodyAngle);
      if (front && state.farArmInFront) { call("arm", far); hand(far); }
      var arm = function () { call("arm", near); hand(near); };
      if (!state.armOverHead) arm();
      inside("head", J.headBase, J.headAngle);
      if (state.armOverHead) arm();
      return J;
    }
    return { solve: solve, draw: draw, height: H, build: B };
  }

  /* ---- drawing help ---- */

  /* A bent, tapered limb with an even outline and no seam at the joint.
     o: { w: [start, middle, end] widths, fill, ink, line, soft: 0 bony .. 1 noodle } */
  function limb(ctx, a, b, c, o) {
    var pts = [], n = 26, s = o.soft === undefined ? 0.35 : o.soft, W = o.w;
    for (var i = 0; i <= n; i++) {
      var k = i / n, hard = k < 0.5 ? [lerp(a.x, b.x, k * 2), lerp(a.y, b.y, k * 2)] : [lerp(b.x, c.x, k * 2 - 1), lerp(b.y, c.y, k * 2 - 1)];
      // A curve that passes through the joint.
      var mx = 2 * b.x - (a.x + c.x) / 2, my = 2 * b.y - (a.y + c.y) / 2, q = 1 - k;
      var cur = [q * q * a.x + 2 * q * k * mx + k * k * c.x, q * q * a.y + 2 * q * k * my + k * k * c.y];
      pts.push([lerp(hard[0], cur[0], s), lerp(hard[1], cur[1], s), k < 0.5 ? lerp(W[0], W[1], k * 2) : lerp(W[1], W[2], k * 2 - 1)]);
    }
    var pass = function (grow, color) {
      ctx.strokeStyle = color; ctx.lineCap = "round";
      for (var j = 1; j < pts.length; j++) { ctx.lineWidth = (pts[j - 1][2] + pts[j][2]) / 2 + grow; ctx.beginPath(); ctx.moveTo(pts[j - 1][0], pts[j - 1][1]); ctx.lineTo(pts[j][0], pts[j][1]); ctx.stroke(); }
    };
    if (o.ink) pass((o.line || 6) * 2, o.ink);
    pass(0, o.fill);
  }
  /* A smooth closed shape through points; leaves the path for you to fill and stroke. */
  function blob(ctx, pts) {
    var n = pts.length; ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var p = pts[(i + n - 1) % n], q = pts[i], r = pts[(i + 1) % n], s = pts[(i + 2) % n];
      if (!i) ctx.moveTo(q[0], q[1]);
      ctx.bezierCurveTo(q[0] + (r[0] - p[0]) / 6, q[1] + (r[1] - p[1]) / 6, r[0] - (s[0] - q[0]) / 6, r[1] - (s[1] - q[1]) / 6, r[0], r[1]);
    }
    ctx.closePath();
  }
  /* Which way eyes at `from` should look to see `at`: [x, y], each -1..1, already mirrored. */
  function look(from, at, facing) {
    var dx = at.x - from.x, dy = at.y - from.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 160);
    return [(dx / d) * k * (facing || 1), (dy / d) * k];
  }
  /* Draw on a canvas from a paused GSAP timeline, for every seek. */
  function mount(o) {
    var ctx = o.canvas.getContext("2d"), p = { t: 0 };
    var paint = function () {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, o.canvas.width, o.canvas.height);
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.save(); o.draw(ctx, p.t); ctx.restore();
    };
    o.tl.fromTo(p, { t: 0 }, { t: o.duration, duration: o.duration, ease: "none", onUpdate: paint, immediateRender: false }, 0);
    paint();
  }

  root.Puppet = {
    make: make, key: key, spring: spring, mix: mix, add: add, walk: walk, jump: jump, take: take, idle: idle,
    blink: blink, speak: speak, stress: stress, look: look, limb: limb, blob: blob, twos: twos, rand: rand, clamp: clamp, lerp: lerp, mount: mount,
  };
})(typeof window === "undefined" ? globalThis : window);
