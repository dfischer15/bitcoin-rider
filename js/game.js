// Bitcoin Rider — game engine: chart terrain, Matter.js bike, tricks, rendering
(function () {
  const { Engine, Bodies, Body, Composite, Constraint, Events } = Matter;

  function normAngleDelta(d) {
    return ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  }

  class Game {
    // opts: { canvas, minimap, hud:{pts,air,timer}, series, periodKey, smooth, input, onEnd }
    constructor(opts) {
      this.opts = opts;
      this.input = opts.input;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.ctx = opts.canvas.getContext('2d');
      this.running = false;
      this.buildTerrain();
      this.buildPhysics();
      this.buildBike();
      this.initState();
      this.buildMinimap();
      this.resize();
      this.onResize = () => this.resize();
      window.addEventListener('resize', this.onResize);
    }

    // ---- terrain ---------------------------------------------------------
    buildTerrain() {
      const { series, periodKey, smooth } = this.opts;
      const cfg = BR.PERIODS[periodKey];
      const pts = smooth ? BR.data.movingAverage(series, 3) : series;
      const prices = pts.map(p => p[1]);
      const min = Math.min(...prices), max = Math.max(...prices);
      this.useLog = max / min > 3;
      const f = this.useLog ? Math.log : (v) => v;
      const fmin = f(min), fmax = f(max);
      const norm = prices.map(p => (f(p) - fmin) / (fmax - fmin || 1));

      let maxD = 0;
      for (let i = 1; i < norm.length; i++) maxD = Math.max(maxD, Math.abs(norm[i] - norm[i - 1]));
      const slopeCap = cfg.pxPerPoint * Math.tan(BR.PHYSICS.maxSlopeDeg * Math.PI / 180);
      this.amplitude = Math.min(BR.PHYSICS.ampTarget, slopeCap / (maxD || 0.001));
      this.pxPerPoint = cfg.pxPerPoint;
      this.baseY = this.amplitude + 600;

      this.points = norm.map((v, i) => ({
        x: i * this.pxPerPoint,
        y: this.baseY - v * this.amplitude,
        price: pts[i][1],
        ts: pts[i][0],
      }));
      this.endX = this.points[this.points.length - 1].x;
      this.labelStride = Math.max(1, Math.floor(this.points.length / 14));
      this.buildCoins();
      this.buildLandmarks();
      this.maxSlopeDeg = Math.round(Math.atan(
        Math.max(...this.points.slice(1).map((p, i) => Math.abs(p.y - this.points[i].y))) / this.pxPerPoint
      ) * 180 / Math.PI);
    }

    // sat coins: above every local peak, plus fillers so no long dry stretches
    buildCoins() {
      this.coins = [];
      const pts = this.points;
      let lastCoinI = 0;
      for (let i = 2; i < pts.length - 2; i++) {
        const isPeak = pts[i].y < pts[i - 1].y && pts[i].y < pts[i + 1].y &&
                       pts[i].y < pts[i - 2].y && pts[i].y < pts[i + 2].y;
        if (isPeak && i - lastCoinI >= 3) {
          this.coins.push({ x: pts[i].x, y: pts[i].y - 130 - (i * 7919 % 90), taken: false });
          lastCoinI = i;
        } else if (i - lastCoinI >= 10) {
          this.coins.push({ x: pts[i].x, y: pts[i].y - 52, taken: false });
          lastCoinI = i;
        }
      }
    }

    // signposts at BTC story beats: halvings (when in range), the ATH, the bottom
    buildLandmarks() {
      const pts = this.points;
      this.landmarks = [];
      let athI = 0, bottomI = 0;
      for (let i = 1; i < pts.length - 1; i++) {
        if (pts[i].price > pts[athI].price) athI = i;
        if (pts[i].price < pts[bottomI].price) bottomI = i;
      }
      if (athI > 0) this.landmarks.push({ i: athI, label: 'ATH' });
      if (bottomI > 0 && Math.abs(bottomI - athI) > 4) this.landmarks.push({ i: bottomI, label: 'THE BOTTOM' });
      const halvings = [
        Date.UTC(2012, 10, 28), Date.UTC(2016, 6, 9),
        Date.UTC(2020, 4, 11), Date.UTC(2024, 3, 19),
      ];
      for (const ts of halvings) {
        if (ts < pts[0].ts || ts > pts[pts.length - 1].ts) continue;
        let best = 0;
        for (let i = 0; i < pts.length; i++) {
          if (Math.abs(pts[i].ts - ts) < Math.abs(pts[best].ts - ts)) best = i;
        }
        if (best > 0) this.landmarks.push({ i: best, label: 'HALVING' });
      }
      for (const lm of this.landmarks) {
        lm.x = pts[lm.i].x;
        lm.y = pts[lm.i].y;
      }
    }

    buildPhysics() {
      this.engine = Engine.create();
      this.engine.gravity.y = BR.PHYSICS.gravity;
      const world = this.engine.world;
      const segs = [];
      for (let i = 0; i < this.points.length - 1; i++) {
        const a = this.points[i], b = this.points[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y) + 8;
        const seg = Bodies.rectangle((a.x + b.x) / 2, (a.y + b.y) / 2 + 6, len, 14, {
          isStatic: true,
          angle: Math.atan2(b.y - a.y, b.x - a.x),
          friction: 1.0,
          label: 'terrain',
        });
        segs.push(seg);
      }
      // wall behind the start so you can't ride off the back of the chart
      segs.push(Bodies.rectangle(this.points[0].x - 50, this.points[0].y - 200, 30, 600,
        { isStatic: true, label: 'terrain' }));
      Composite.add(world, segs);
    }

    // ---- bike + rider ----------------------------------------------------
    buildBike() {
      const group = Body.nextGroup(true);
      const sx = this.points[0].x + 160;
      const sy = this.terrainYAt(sx) - 90;
      const common = { collisionFilter: { group }, friction: 0.9 };

      this.rearWheel = Bodies.circle(sx - 36, sy + 16, 20, { ...common, friction: 1.2, restitution: 0.05, density: 0.0012, label: 'wheel' });
      this.frontWheel = Bodies.circle(sx + 36, sy + 16, 20, { ...common, friction: 1.1, restitution: 0.05, density: 0.001, label: 'wheel' });
      this.chassis = Bodies.rectangle(sx, sy, 80, 18, { ...common, density: 0.002, chamfer: { radius: 6 }, frictionAir: 0.015, label: 'chassis' });
      this.torso = Bodies.rectangle(sx - 2, sy - 30, 10, 32, { ...common, density: 0.0006, label: 'torso' });
      this.head = Bodies.circle(sx + 2, sy - 52, 11, { ...common, density: 0.0005, restitution: 0.3, label: 'head' });

      // rest length = distance between anchors at spawn (bodies are unrotated
      // here), so the springs hold the bike's shape instead of collapsing it
      const C = (bodyA, pa, bodyB, pb, stiffness, damping) => {
        pb = pb || { x: 0, y: 0 };
        const len = Math.hypot(
          (bodyB.position.x + pb.x) - (bodyA.position.x + pa.x),
          (bodyB.position.y + pb.y) - (bodyA.position.y + pa.y));
        return Constraint.create({
          bodyA, pointA: pa, bodyB, pointB: pb,
          stiffness, damping: damping || 0.12, length: len,
        });
      };
      this.suspension = [
        C(this.chassis, { x: -32, y: 8 }, this.rearWheel, null, 0.5),
        C(this.chassis, { x: -2, y: -2 }, this.rearWheel, null, 0.45),
        C(this.chassis, { x: 32, y: 8 }, this.frontWheel, null, 0.5),
        C(this.chassis, { x: 2, y: -2 }, this.frontWheel, null, 0.45),
      ];
      this.riderJoints = [
        C(this.chassis, { x: -6, y: -8 }, this.torso, { x: 0, y: 14 }, 0.9),    // hips on seat
        C(this.chassis, { x: 28, y: -8 }, this.torso, { x: 3, y: -12 }, 0.3),   // arms to bars
        C(this.torso, { x: 0, y: -16 }, this.head, null, 0.85),                 // neck
      ];
      this.bikeBodies = [this.rearWheel, this.frontWheel, this.chassis, this.torso, this.head];
      Composite.add(this.engine.world, [...this.bikeBodies, ...this.suspension, ...this.riderJoints]);

      this.wheelContacts = new Set();
      Events.on(this.engine, 'collisionStart', (ev) => {
        for (const pair of ev.pairs) {
          const labels = [pair.bodyA.label, pair.bodyB.label];
          if (labels.includes('terrain') && labels.includes('head') && !this.over) this.crash();
          if (labels.includes('terrain') && labels.includes('wheel')) {
            this.wheelContacts.add(pair.id);
            this.onWheelTouch();
          }
        }
      });
      Events.on(this.engine, 'collisionEnd', (ev) => {
        for (const pair of ev.pairs) this.wheelContacts.delete(pair.id);
      });
    }

    initState() {
      this.cam = { x: 0, y: this.points[0].y - 400 };
      this.score = 0;
      this.bonus = 0;
      this.maxX = this.rearWheel.position.x;
      this.startX = this.rearWheel.position.x;
      this.flipCount = 0;
      this.maxAirSec = 0;
      this.popups = [];
      this.particles = [];
      this.nitro = 0;
      this.boosting = false;
      this.combo = 0;
      this.comboExpire = 0;
      this.sats = 0;
      this.shake = 0;
      this.over = false;
      this.startedAt = null;   // timer starts on first input
      this.endedAt = null;
      this.lastGrounded = performance.now();
      this.lastJump = 0;
      this.jumpAskedAt = 0;
      this.airborne = false;
      this.airStart = 0;
      this.rotAccum = 0;
      this.prevAngle = this.chassis.angle;
    }

    terrainYAt(x) {
      const i = Math.max(0, Math.min(this.points.length - 2, Math.floor(x / this.pxPerPoint)));
      const a = this.points[i], b = this.points[i + 1];
      const t = (x - a.x) / (b.x - a.x || 1);
      return a.y + (b.y - a.y) * t;
    }

    // ---- air & tricks ----------------------------------------------------
    onWheelTouch() {
      const now = performance.now();
      if (this.airborne) {
        this.airborne = false;
        const airSec = (now - this.airStart) / 1000;
        this.maxAirSec = Math.max(this.maxAirSec, airSec);
        if (airSec > 0.3 && !this.over) this.awardLanding(airSec);
        const impact = Math.abs(this.chassis.velocity.y);
        if (impact > 6) {
          this.shake = Math.min(12, impact * 0.9);
          this.burst(this.rearWheel.position.x, this.rearWheel.position.y + 12,
            10, BR.BRAND.orange, 5);
        }
        BR.audio.sfx.land(impact);
      }
      this.lastGrounded = now;
    }

    // chain tricks landed within the combo window for a score multiplier
    comboMult() {
      const now = performance.now();
      this.combo = now < this.comboExpire ? this.combo + 1 : 1;
      this.comboExpire = now + BR.COMBO.windowMs;
      return Math.min(this.combo, BR.COMBO.maxMult);
    }

    awardLanding(airSec) {
      // credit a flip at ~278° — by then the rotation was clearly committed
      const flips = Math.floor((Math.abs(this.rotAccum) + Math.PI * 0.45) / (Math.PI * 2));
      const px = this.chassis.position.x, py = this.chassis.position.y - 90;
      if (flips > 0) {
        const back = this.rotAccum < 0;
        const mult = this.comboMult();
        const pts = flips * (back ? BR.SCORING.backflip : BR.SCORING.frontflip) * mult;
        this.bonus += pts;
        this.flipCount += flips;
        this.nitro = Math.min(BR.NITRO.max, this.nitro + BR.NITRO.earnFlip * flips);
        const name = (flips > 1 ? flips + 'x ' : '') + (back ? 'Backflip' : 'Frontflip');
        this.popup(`${name}! +${pts}` + (mult > 1 ? ` ×${mult}` : ''), px, py);
        BR.audio.sfx.trick();
      }
      if (airSec >= BR.SCORING.supermanAirSec) {
        const mult = this.comboMult();
        const pts = BR.SCORING.superman * mult;
        this.bonus += pts;
        this.nitro = Math.min(BR.NITRO.max, this.nitro + BR.NITRO.earnSuperman);
        this.popup(`Superman! +${pts}` + (mult > 1 ? ` ×${mult}` : ''), px, py - 34);
        BR.audio.sfx.superman();
      } else if (airSec > 0.9) {
        const pts = Math.floor(airSec * BR.SCORING.airPtsPerSec);
        this.bonus += pts;
        this.popup(`Big air +${pts}`, px, py);
      }
    }

    // ---- particles ---------------------------------------------------------
    burst(x, y, n, color, speed) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        this.spawnParticle({
          x, y,
          vx: Math.cos(a) * speed * (0.4 + (i * 31 % 10) / 12),
          vy: Math.sin(a) * speed * (0.4 + (i * 17 % 10) / 12) - 2,
          life: 26, size: 3 + (i % 3), color,
        });
      }
    }

    spawnParticle(p) {
      if (this.particles.length < 350) this.particles.push({ ...p, age: 0 });
    }

    updateParticles() {
      for (const p of this.particles) {
        p.age++;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.12;
        p.vx *= 0.96;
      }
      this.particles = this.particles.filter(p => p.age < p.life);
    }

    popup(text, x, y) {
      this.popups.push({ text, x, y, age: 0 });
    }

    // ---- controls --------------------------------------------------------
    applyControls() {
      if (this.over) return;
      const input = this.input;
      const now = performance.now();
      const grounded = now - this.lastGrounded < 90;

      if (!this.airborne && !grounded && this.wheelContacts.size === 0) {
        this.airborne = true;
        this.airStart = now;
        this.rotAccum = 0;
        this.prevAngle = this.chassis.angle;
      }
      if (this.airborne) {
        this.rotAccum += normAngleDelta(this.chassis.angle - this.prevAngle);
        this.prevAngle = this.chassis.angle;
      }

      if (input.up || input.down || input.space) this.startTimer();

      // nitro: burn the bar for a push along the chassis heading
      this.boosting = input.shift && this.nitro > 0;
      if (this.boosting) {
        this.startTimer();
        this.nitro = Math.max(0, this.nitro - BR.NITRO.drainPerSec / 60);
        const a = this.chassis.angle;
        Body.setVelocity(this.chassis, {
          x: this.chassis.velocity.x + Math.cos(a) * BR.NITRO.boostPush,
          y: this.chassis.velocity.y + Math.sin(a) * BR.NITRO.boostPush,
        });
        const tail = this.chassisPt(-46, 0);
        for (let i = 0; i < 3; i++) {
          this.spawnParticle({
            x: tail.x, y: tail.y + (i - 1) * 4,
            vx: -Math.cos(a) * 7 - this.chassis.velocity.x * 0.1,
            vy: -Math.sin(a) * 7 + (i - 1) * 0.8,
            life: 16, size: 4 + i, color: i === 1 ? '#FFFFFF' : BR.BRAND.blue,
          });
        }
      }

      const spinCap = BR.PHYSICS.maxWheelSpin * (this.boosting ? BR.NITRO.boostSpinMult : 1);
      if (input.up) {
        Body.setAngularVelocity(this.rearWheel,
          Math.min(this.rearWheel.angularVelocity + BR.PHYSICS.gasSpinDelta * 1.4, spinCap));
        // direct drive along the slope — wheel friction alone stalls at ~5 px/step
        if (grounded) {
          const i = Math.max(0, Math.min(this.points.length - 2,
            Math.floor(this.chassis.position.x / this.pxPerPoint)));
          const a = this.points[i], b = this.points[i + 1];
          const slope = Math.atan2(b.y - a.y, b.x - a.x);
          const along = this.chassis.velocity.x * Math.cos(slope) + this.chassis.velocity.y * Math.sin(slope);
          const cap = BR.PHYSICS.maxSpeed * (this.boosting ? 1.35 : 1);
          if (along < cap) {
            const push = BR.PHYSICS.drivePush;
            for (const part of [this.chassis, this.rearWheel, this.frontWheel]) {
              Body.setVelocity(part, {
                x: part.velocity.x + Math.cos(slope) * push,
                y: part.velocity.y + Math.sin(slope) * push,
              });
            }
          }
        }
        if (grounded && Math.abs(this.chassis.velocity.x) > 7 && Math.random() < 0.5) {
          this.spawnParticle({
            x: this.rearWheel.position.x - 14, y: this.rearWheel.position.y + 14,
            vx: -this.chassis.velocity.x * 0.25, vy: -1 - Math.random() * 1.5,
            life: 24, size: 3 + Math.random() * 3, color: 'rgba(150,130,105,0.55)',
          });
        }
      }
      if (input.down) {
        Body.setAngularVelocity(this.rearWheel, this.rearWheel.angularVelocity * BR.PHYSICS.brakeFactor);
        Body.setAngularVelocity(this.frontWheel, this.frontWheel.angularVelocity * BR.PHYSICS.brakeFactor);
      }
      // auto-level toward the terrain slope while grounded and not leaning —
      // without this, chart bumps faceplant the rider within seconds
      if (grounded && !input.left && !input.right && !this.over) {
        const i = Math.max(0, Math.min(this.points.length - 2,
          Math.floor(this.chassis.position.x / this.pxPerPoint)));
        const a = this.points[i], b = this.points[i + 1];
        const slope = Math.atan2(b.y - a.y, b.x - a.x);
        const diff = normAngleDelta(slope - this.chassis.angle);
        Body.setAngularVelocity(this.chassis,
          this.chassis.angularVelocity + Math.max(-0.012, Math.min(0.012, diff * 0.02)));
      }

      const torque = this.airborne ? BR.PHYSICS.airTorque : BR.PHYSICS.groundLean;
      if (input.left) {
        Body.setAngularVelocity(this.chassis, Math.max(this.chassis.angularVelocity - torque, -0.4));
        this.startTimer();
      }
      if (input.right) {
        Body.setAngularVelocity(this.chassis, Math.min(this.chassis.angularVelocity + torque, 0.4));
        this.startTimer();
      }
      // buffered jump + coyote time: a press counts for 250ms, and "grounded"
      // tolerates 160ms of micro-bounce off segment joints
      if (input.space) this.jumpAskedAt = now;
      const canJump = now - this.lastGrounded < 160;
      if (this.jumpAskedAt && now - this.jumpAskedAt < 250 && canJump && now - this.lastJump > 450) {
        this.lastJump = now;
        this.jumpAskedAt = 0;
        for (const b of this.bikeBodies) {
          Body.setVelocity(b, { x: b.velocity.x, y: b.velocity.y - BR.PHYSICS.jumpVelocity });
        }
        BR.audio.sfx.jump();
      }
      BR.audio.engine(input.up ? 1 : 0, Math.abs(this.chassis.velocity.x));
    }

    startTimer() {
      if (!this.startedAt) this.startedAt = performance.now();
    }

    // ---- end states ------------------------------------------------------
    crash() {
      if (this.over) return;
      this.over = true;
      this.endedAt = performance.now();
      this.combo = 0;
      this.shake = 16;
      this.burst(this.head.position.x, this.head.position.y, 22, BR.BRAND.red, 7);
      // release the rider — ragdoll
      for (const j of this.riderJoints) Composite.remove(this.engine.world, j);
      BR.audio.sfx.crash();
      BR.audio.engineOff();
      setTimeout(() => this.opts.onEnd(this.result('rekt')), 1100);
    }

    finish() {
      if (this.over) return;
      this.over = true;
      this.endedAt = performance.now();
      BR.audio.sfx.finish();
      BR.audio.engineOff();
      setTimeout(() => this.opts.onEnd(this.result('finish')), 700);
    }

    result(type) {
      return {
        type,
        score: this.score,
        timeMs: this.startedAt ? Math.round((this.endedAt || performance.now()) - this.startedAt) : 0,
        flips: this.flipCount,
        sats: this.sats,
        maxAirSec: this.maxAirSec,
        progressPct: Math.min(100, Math.round((this.maxX - this.startX) / (this.endX - this.startX) * 100)),
        periodKey: this.opts.periodKey,
      };
    }

    // ---- loop ------------------------------------------------------------
    start() {
      this.running = true;
      let last = performance.now(), acc = 0;
      const step = (now) => {
        if (!this.running) return;
        acc = Math.min(acc + (now - last), 66);
        last = now;
        while (acc >= 16.666) {
          this.applyControls();
          Engine.update(this.engine, 16.666);
          acc -= 16.666;
        }
        this.update();
        this.render();
        this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }

    update() {
      this.maxX = Math.max(this.maxX, this.rearWheel.position.x);
      this.score = Math.floor((this.maxX - this.startX) * BR.SCORING.ptsPerPx) + this.bonus;
      if (!this.over && this.rearWheel.position.x >= this.endX) this.finish();
      if (!this.over && this.chassis.position.y > this.baseY + 2000) this.crash();

      // sat pickups
      if (!this.over) {
        const cx = this.chassis.position.x, cy = this.chassis.position.y;
        for (const coin of this.coins) {
          if (coin.taken || Math.abs(coin.x - cx) > 44) continue;
          if (Math.hypot(coin.x - cx, coin.y - cy) < 44) {
            coin.taken = true;
            this.sats++;
            this.bonus += BR.SCORING.coin;
            this.popup(`+${BR.SCORING.coin}`, coin.x, coin.y - 16);
            this.burst(coin.x, coin.y, 7, BR.BRAND.orange, 3.5);
            BR.audio.sfx.coin();
          }
        }
      }

      this.updateParticles();
      this.shake *= 0.88;

      // camera
      const vw = this.viewW, vh = this.viewH;
      this.cam.x = this.chassis.position.x - vw * 0.35;
      const targetY = this.chassis.position.y - vh * 0.48;
      this.cam.y += (targetY - this.cam.y) * 0.08;

      // HUD
      const hud = this.opts.hud;
      hud.pts.textContent = this.score;
      if (this.airborne && !this.over) {
        hud.air.textContent = 'Air: ' + ((performance.now() - this.airStart) / 1000).toFixed(1) + 's';
        hud.air.className = 'hud-air airborne';
      } else {
        hud.air.textContent = 'Air: grounded';
        hud.air.className = 'hud-air grounded';
      }
      const t = this.startedAt ? ((this.endedAt || performance.now()) - this.startedAt) / 1000 : 0;
      const m = Math.floor(t / 60), s = (t % 60).toFixed(1).padStart(4, '0');
      hud.timer.textContent = `${m}:${s}`;

      hud.nitroFill.style.width = this.nitro + '%';
      hud.nitroFill.classList.toggle('burning', this.boosting);
      const comboLive = this.combo > 1 && performance.now() < this.comboExpire;
      hud.combo.hidden = !comboLive;
      if (comboLive) hud.combo.textContent = 'COMBO ×' + Math.min(this.combo, BR.COMBO.maxMult);
    }

    resize() {
      const c = this.opts.canvas;
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;
      c.width = this.viewW * this.dpr;
      c.height = this.viewH * this.dpr;
      c.style.width = this.viewW + 'px';
      c.style.height = this.viewH + 'px';
    }

    // ---- rendering -------------------------------------------------------
    render() {
      const ctx = this.ctx, vw = this.viewW, vh = this.viewH;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.fillStyle = BR.BRAND.bg;
      ctx.fillRect(0, 0, vw, vh);
      this.drawGrid(ctx, vw, vh);

      ctx.save();
      // zoom out slightly with speed so fast riding feels fast
      const speed = Math.abs(this.chassis.velocity.x);
      const zoom = Math.max(0.85, 1 - speed * 0.005);
      ctx.translate(vw / 2, vh / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-vw / 2, -vh / 2);
      const sx = this.shake > 0.4 ? (Math.random() - 0.5) * this.shake : 0;
      const sy = this.shake > 0.4 ? (Math.random() - 0.5) * this.shake : 0;
      ctx.translate(-this.cam.x + sx, -this.cam.y + sy);
      this.drawTerrain(ctx);
      this.drawLandmarks(ctx);
      this.drawFlags(ctx);
      this.drawCoins(ctx);
      this.drawBike(ctx);
      this.drawParticles(ctx);
      this.drawPopups(ctx);
      this.drawRotationCounter(ctx);
      ctx.restore();

      this.drawSpeedStreaks(ctx, vw, vh, speed);
      this.drawMinimap();
    }

    drawCoins(ctx) {
      const pad = this.viewW * 0.12 + 40;
      const x0 = this.cam.x - pad, x1 = this.cam.x + this.viewW + pad;
      const wobble = performance.now() / 220;
      for (const c of this.coins) {
        if (c.taken || c.x < x0 || c.x > x1) continue;
        const squish = Math.abs(Math.sin(wobble + c.x * 0.01));
        ctx.save();
        ctx.translate(c.x, c.y + Math.sin(wobble * 0.7 + c.x) * 3);
        ctx.scale(Math.max(0.15, squish), 1);
        ctx.fillStyle = BR.BRAND.orange;
        ctx.shadowColor = BR.BRAND.orange;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#111316';
        ctx.font = 'bold 15px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('₿', 0, 1);
        ctx.restore();
      }
      ctx.textBaseline = 'alphabetic';
    }

    drawLandmarks(ctx) {
      const pad = this.viewW * 0.12 + 200;
      const x0 = this.cam.x - pad, x1 = this.cam.x + this.viewW + pad;
      ctx.textAlign = 'center';
      for (const lm of this.landmarks) {
        if (lm.x < x0 || lm.x > x1) continue;
        ctx.strokeStyle = '#5A6470';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(lm.x, lm.y);
        ctx.lineTo(lm.x, lm.y - 78);
        ctx.stroke();
        ctx.font = 'bold 12px "Rigid Square", "Chakra Petch", sans-serif';
        const w = ctx.measureText(lm.label).width + 18;
        ctx.fillStyle = BR.BRAND.card;
        ctx.strokeStyle = BR.BRAND.blue;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(lm.x - w / 2, lm.y - 102, w, 24, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#EAEFF2';
        ctx.fillText(lm.label, lm.x, lm.y - 85);
      }
    }

    drawParticles(ctx) {
      for (const p of this.particles) {
        ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawRotationCounter(ctx) {
      if (!this.airborne || this.over) return;
      const deg = Math.floor(Math.abs(this.rotAccum) * 180 / Math.PI);
      if (deg < 120) return;
      ctx.textAlign = 'center';
      ctx.font = 'bold 18px "Rigid Square", "Chakra Petch", sans-serif';
      ctx.fillStyle = deg >= 306 ? BR.BRAND.blue : '#7E8893';
      ctx.fillText(deg + '°', this.chassis.position.x, this.chassis.position.y - 70);
    }

    drawSpeedStreaks(ctx, vw, vh, speed) {
      if (speed < 16) return;
      const alpha = Math.min(0.18, (speed - 16) * 0.012);
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const y = ((i * 1237 + performance.now() * (0.4 + i * 0.07)) % vh);
        const len = 70 + i * 22;
        const x = vw - ((performance.now() * (speed * 0.04 + i)) % (vw + len));
        ctx.moveTo(x, y);
        ctx.lineTo(x + len, y);
      }
      ctx.stroke();
    }

    drawGrid(ctx, vw, vh) {
      const sp = 260;
      ctx.strokeStyle = '#1A1E24';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -(this.cam.x % sp); x < vw; x += sp) { ctx.moveTo(x, 0); ctx.lineTo(x, vh); }
      for (let y = -(this.cam.y % sp); y < vh; y += sp) { ctx.moveTo(0, y); ctx.lineTo(vw, y); }
      ctx.stroke();
    }

    visibleRange() {
      // pad for the speed zoom-out, which shows ~12% extra world per side
      const pad = Math.ceil(this.viewW * 0.12 / this.pxPerPoint) + 2;
      const i0 = Math.max(0, Math.floor(this.cam.x / this.pxPerPoint) - pad);
      const i1 = Math.min(this.points.length - 1, Math.ceil((this.cam.x + this.viewW) / this.pxPerPoint) + pad);
      return [i0, i1];
    }

    drawTerrain(ctx) {
      const [i0, i1] = this.visibleRange();
      if (i1 - i0 < 1) return;
      const bottom = this.cam.y + this.viewH + 50;

      ctx.beginPath();
      ctx.moveTo(this.points[i0].x, this.points[i0].y);
      for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(this.points[i].x, this.points[i].y);
      // soft fill under the line
      ctx.save();
      ctx.lineTo(this.points[i1].x, bottom);
      ctx.lineTo(this.points[i0].x, bottom);
      ctx.closePath();
      ctx.fillStyle = 'rgba(247,147,26,0.07)';
      ctx.fill();
      ctx.restore();
      // glowing line
      ctx.beginPath();
      ctx.moveTo(this.points[i0].x, this.points[i0].y);
      for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(this.points[i].x, this.points[i].y);
      ctx.strokeStyle = BR.BRAND.orange;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.shadowColor = BR.BRAND.orange;
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // price + date labels
      ctx.textAlign = 'center';
      for (let i = i0; i <= i1; i++) {
        if (i % this.labelStride !== 0 || i === 0) continue;
        const p = this.points[i];
        ctx.fillStyle = '#7E8893';
        ctx.font = '12px Inter, sans-serif';
        ctx.fillText(BR.data.fmtUSD(p.price), p.x, p.y - 46);
        ctx.fillStyle = '#4A535D';
        ctx.font = '10px Inter, sans-serif';
        ctx.fillText(BR.data.fmtMonth(p.ts), p.x, p.y - 32);
        ctx.strokeStyle = 'rgba(126,136,147,0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 26);
        ctx.lineTo(p.x, p.y - 8);
        ctx.stroke();
      }
    }

    drawFlags(ctx) {
      const drawFlag = (p, text) => {
        ctx.strokeStyle = '#7E8893';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x, p.y - 120);
        ctx.stroke();
        ctx.fillStyle = BR.BRAND.blue;
        ctx.fillRect(p.x, p.y - 120, 74, 26);
        ctx.fillStyle = '#04181F';
        ctx.font = 'bold 13px "Rigid Square", "Chakra Petch", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(text, p.x + 8, p.y - 102);
      };
      drawFlag(this.points[0], 'START');
      drawFlag(this.points[this.points.length - 1], 'FINISH');
    }

    drawWheel(ctx, body, r) {
      const { x, y } = body.position;
      ctx.strokeStyle = '#B5BDC2';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#6B7682';
      for (let i = 0; i < 6; i++) {
        const a = body.angle + (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * (r - 3), y + Math.sin(a) * (r - 3));
        ctx.stroke();
      }
      ctx.fillStyle = BR.BRAND.blue;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // local chassis offset → world point
    chassisPt(dx, dy) {
      const c = this.chassis;
      const cos = Math.cos(c.angle), sin = Math.sin(c.angle);
      return { x: c.position.x + dx * cos - dy * sin, y: c.position.y + dx * sin + dy * cos };
    }

    drawBike(ctx) {
      this.drawWheel(ctx, this.rearWheel, 20);
      this.drawWheel(ctx, this.frontWheel, 20);

      // frame — Blockstream blue
      const seat = this.chassisPt(-14, -10);
      const pedals = this.chassisPt(0, 10);
      const barsBase = this.chassisPt(24, -8);
      const bars = this.chassisPt(30, -22);
      ctx.strokeStyle = BR.BRAND.blue;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(0,195,255,0.5)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(this.rearWheel.position.x, this.rearWheel.position.y);
      ctx.lineTo(seat.x, seat.y);
      ctx.lineTo(pedals.x, pedals.y);
      ctx.lineTo(this.rearWheel.position.x, this.rearWheel.position.y);
      ctx.moveTo(pedals.x, pedals.y);
      ctx.lineTo(barsBase.x, barsBase.y);
      ctx.lineTo(this.frontWheel.position.x, this.frontWheel.position.y);
      ctx.moveTo(barsBase.x, barsBase.y);
      ctx.lineTo(bars.x, bars.y);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // rider — white stick figure, blue helmet
      const hip = { x: this.torso.position.x, y: this.torso.position.y + 12 };
      const shoulder = { x: this.torso.position.x + 2, y: this.torso.position.y - 12 };
      ctx.strokeStyle = '#EAEFF2';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(hip.x, hip.y);
      ctx.lineTo(shoulder.x, shoulder.y);       // torso
      ctx.moveTo(shoulder.x, shoulder.y);
      ctx.lineTo(bars.x, bars.y);               // arms to bars
      ctx.moveTo(hip.x, hip.y);
      ctx.lineTo(pedals.x, pedals.y);           // legs to pedals
      ctx.stroke();
      // helmet
      ctx.fillStyle = BR.BRAND.blue;
      ctx.beginPath();
      ctx.arc(this.head.position.x, this.head.position.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#EAEFF2';
      const visorA = this.torso.angle;
      ctx.beginPath();
      ctx.arc(this.head.position.x + Math.cos(visorA) * 5, this.head.position.y + Math.sin(visorA) * 5 - 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    drawPopups(ctx) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 22px "Rigid Square", "Chakra Petch", sans-serif';
      for (const p of this.popups) {
        p.age += 1;
        p.y -= 0.9;
        ctx.globalAlpha = Math.max(0, 1 - p.age / 110);
        ctx.fillStyle = BR.BRAND.blue;
        ctx.fillText(p.text, p.x, p.y);
      }
      ctx.globalAlpha = 1;
      this.popups = this.popups.filter(p => p.age < 110);
    }

    buildMinimap() {
      const mc = this.opts.minimap;
      const w = mc.width = 160 * this.dpr, h = mc.height = 48 * this.dpr;
      mc.style.width = '160px';
      mc.style.height = '48px';
      this.miniBg = document.createElement('canvas');
      this.miniBg.width = w;
      this.miniBg.height = h;
      const b = this.miniBg.getContext('2d');
      const ys = this.points.map(p => p.y);
      const ymin = Math.min(...ys), ymax = Math.max(...ys);
      b.strokeStyle = BR.BRAND.orange;
      b.lineWidth = 1.6 * this.dpr;
      b.beginPath();
      this.points.forEach((p, i) => {
        const x = (p.x / this.endX) * (w - 8) + 4;
        const y = ((p.y - ymin) / (ymax - ymin || 1)) * (h - 10) + 5;
        i ? b.lineTo(x, y) : b.moveTo(x, y);
      });
      b.stroke();
    }

    drawMinimap() {
      const mc = this.opts.minimap, m = mc.getContext('2d');
      m.clearRect(0, 0, mc.width, mc.height);
      m.drawImage(this.miniBg, 0, 0);
      const frac = Math.max(0, Math.min(1, this.chassis.position.x / this.endX));
      const ys = this.points.map(p => p.y);
      const ymin = Math.min(...ys), ymax = Math.max(...ys);
      const py = ((this.terrainYAt(this.chassis.position.x) - ymin) / (ymax - ymin || 1)) * (mc.height - 10) + 5;
      m.fillStyle = BR.BRAND.blue;
      m.beginPath();
      m.arc(frac * (mc.width - 8) + 4, py, 3 * this.dpr, 0, Math.PI * 2);
      m.fill();
    }

    destroy() {
      this.running = false;
      cancelAnimationFrame(this.raf);
      window.removeEventListener('resize', this.onResize);
      Events.off(this.engine);
      Composite.clear(this.engine.world, false);
      Engine.clear(this.engine);
      BR.audio.engineOff();
    }
  }

  BR.Game = Game;
})();
