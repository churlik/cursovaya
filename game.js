/* ============================================================
   APEX — гоночная аркада с видом сверху
   Финиш заезда: сначала все 3 контрольные точки по порядку,
   затем пересечение чёрно-белой финишной линии в пределах
   дорожного покрытия. Таймер и движение не останавливаются
   после третьей точки. Призрак пишет полный круг до линии.
   ============================================================ */
(() => {
    'use strict';

    const TAU = Math.PI * 2;

    // ---------- DOM ----------
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const el = {
        time: document.getElementById('timeValue'),
        best: document.getElementById('bestValue'),
        start: document.getElementById('startBtn'),
        cp: document.getElementById('cpValue'),
        pips: Array.from(document.querySelectorAll('#pips .pip')),
        cpHint: document.getElementById('cpHint'),
        sound: document.getElementById('soundBtn'),
        speed: document.getElementById('speedValue'),
        status: document.getElementById('statusValue'),
        overlay: document.getElementById('finishOverlay'),
        finishTime: document.getElementById('finishTime'),
        finishBest: document.getElementById('finishBest'),
        again: document.getElementById('againBtn')
    };

    // ---------- Палитра сцены ----------
    const C = {
        grassBase: '#2f6b34',
        asphaltBase: '#39414b',
        curbRed: '#d92b2b',
        curbWhite: '#f2efe6',
        line: '#f4efe6',
        amber: '#ffc233',
        green: '#3ddc84',
        gray: '#5a6673',
        blue: '#37b6ff',
        red: '#ff4d3d'
    };

    // ---------- Геометрия трассы (форма сохранена) ----------
    const BASE = { L: 300, R: 150, w: 80, curb: 12 };
    const track = { L: 300, R: 150, w: 80, curb: 12, s: 1 };
    let viewW = 0, viewH = 0, dpr = 1;

    function getTrackCenter() {
        return { cx: viewW / 2, cy: viewH / 2, L: track.L, R: track.R, w: track.w };
    }

    function distanceToTrackCenter(x, y) {
        const { cx, cy, L, R } = getTrackCenter();
        const halfL = L / 2;
        if (x < cx - halfL) {
            return Math.abs(Math.hypot(x - (cx - halfL), y - cy) - R);
        }
        if (x > cx + halfL) {
            return Math.abs(Math.hypot(x - (cx + halfL), y - cy) - R);
        }
        return Math.min(Math.abs(y - (cy - R)), Math.abs(y - (cy + R)));
    }

    // Финишная линия: вертикаль x = cx на верхней прямой
    function finishLineGeom() {
        const { cx, cy, R, w } = getTrackCenter();
        const cell = Math.max(5, 8 * track.s);
        return {
            x: cx,
            y: cy - R,
            halfRoad: w / 2,
            bandW: cell * 3,
            bandH: w - 6 * track.s
        };
    }

    // ---------- Автомобиль ----------
    const car = {
        x: 0, y: 0, angle: 0, speed: 0, steer: 0,
        maxSpeed: 5, acceleration: 0.15,
        friction: 0.98, offRoadFriction: 0.90, turnRate: 0.1
    };

    function carSize() {
        return { L: 36 * track.s, W: 19 * track.s };
    }

    function resetCar() {
        const { cx, cy, R } = getTrackCenter();
        car.x = cx;
        car.y = cy - R;
        car.angle = 0;
        car.speed = 0;
        car.steer = 0;
    }

    // ---------- Контрольные точки (расположение сохранено) ----------
    const checkpoints = [
        { x: 0, y: 0, id: 1, rot: 0 },
        { x: 0, y: 0, id: 2, rot: Math.PI / 2 },
        { x: 0, y: 0, id: 3, rot: 0 }
    ];
    let nextCheckpointIndex = 0;
    let checkpointsPassed = 0;
    let cpTrigger = 26;

    function initCheckpoints() {
        const { cx, cy, L, R } = getTrackCenter();
        checkpoints[0].x = cx + L / 2 + R; checkpoints[0].y = cy;
        checkpoints[1].x = cx;             checkpoints[1].y = cy + R;
        checkpoints[2].x = cx - L / 2 - R; checkpoints[2].y = cy;
        cpTrigger = Math.max(18, 26 * track.s);
    }

    function finishArmed() {
        return checkpointsPassed >= checkpoints.length;
    }

    // ---------- Состояние игры и хранилище ----------
    const gameState = { status: 'waiting', startTime: 0, elapsed: 0, finalTime: 0 };

    const RULE_VERSION = 'finish-line-v2';
    const STORE = { best: 'apex.best', ghost: 'apex.ghost', rule: 'apex.rule' };
    let best = null;

    // Результаты старого правила (финиш по третьей точке) сбрасываются
    function migrateStorage() {
        try {
            if (localStorage.getItem(STORE.rule) !== RULE_VERSION) {
                localStorage.removeItem(STORE.best);
                localStorage.removeItem(STORE.ghost);
                localStorage.setItem(STORE.rule, RULE_VERSION);
            }
        } catch (e) { /* хранилище недоступно — играем без постоянных рекордов */ }
    }

    function loadBest() {
        best = null;
        try {
            const v = localStorage.getItem(STORE.best);
            if (v !== null && isFinite(parseFloat(v))) best = parseFloat(v);
        } catch (e) { best = null; }
    }

    // ---------- Призрак лучшего круга ----------
    const RECORD_INTERVAL = 1 / 30;
    const RECORD_MAX = 6000;
    let ghost = null;                 // { time, rule, samples:[{t,nx,ny,a}] }
    let recording = [];
    let recordAccum = 0;
    let ghostIdx = 0;

    // ---------- Обратная связь на преждевременное пересечение ----------
    let finishDeny = 0;
    let finishDenyAt = -99;

    // ---------- Ввод ----------
    const keys = Object.create(null);
    const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

    window.addEventListener('keydown', (e) => {
        if (ARROWS.includes(e.code) || e.code === 'Space') e.preventDefault();
        keys[e.code] = true;
        if (e.code === 'Space' && gameState.status !== 'running') startRace();
        if (e.code === 'KeyR') startRace();
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });
    window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

    // ---------- Утилиты ----------
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

    function mulberry32(a) {
        return function () {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    function rr(g, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
    }

    function formatTime(seconds) {
        const s = Math.max(0, seconds);
        const mins = Math.floor(s / 60);
        const secs = Math.floor(s % 60);
        const cs = Math.floor((s * 100) % 100);
        return String(mins).padStart(2, '0') + ':' +
               String(secs).padStart(2, '0') + '.' +
               String(cs).padStart(2, '0');
    }

    // ---------- Текстуры (создаются один раз) ----------
    let asphaltTile = null, grassTile = null;

    function makeTile(size, base, specks, count, blades, seed) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d');
        const rnd = mulberry32(seed);
        g.fillStyle = base;
        g.fillRect(0, 0, size, size);
        for (let i = 0; i < count; i++) {
            g.globalAlpha = 0.2 + rnd() * 0.5;
            g.fillStyle = specks[(rnd() * specks.length) | 0];
            g.beginPath();
            g.arc(rnd() * size, rnd() * size, 0.3 + rnd() * 1.5, 0, TAU);
            g.fill();
        }
        g.globalAlpha = 1;
        if (blades) {
            g.strokeStyle = 'rgba(255,255,255,0.06)';
            g.lineWidth = 1;
            for (let i = 0; i < 46; i++) {
                const x = rnd() * size, y = rnd() * size;
                g.beginPath();
                g.moveTo(x, y);
                g.lineTo(x + (rnd() - 0.5) * 3, y - 2 - rnd() * 3);
                g.stroke();
            }
        } else {
            g.strokeStyle = 'rgba(0,0,0,0.16)';
            g.lineWidth = 1;
            for (let i = 0; i < 5; i++) {
                const x = rnd() * size, y = rnd() * size;
                g.beginPath();
                g.moveTo(x, y);
                g.lineTo(x + (rnd() - 0.5) * 26, y + (rnd() - 0.5) * 26);
                g.stroke();
            }
        }
        return c;
    }

    function buildTextures() {
        asphaltTile = makeTile(96, C.asphaltBase,
            ['#4a545f', '#2c333b', '#5a646f', '#232a31'], 900, false, 7919);
        grassTile = makeTile(128, C.grassBase,
            ['#3a7d3f', '#25562a', '#47904a', '#1e4a23'], 1100, true, 104729);
    }

    // ---------- Растительность (не перекрывает дорогу) ----------
    let vegetation = [];

    function layoutVegetation() {
        vegetation = [];
        const rnd = mulberry32(1337);
        const half = (track.w + 2 * track.curb) / 2;
        const area = viewW * viewH;
        const trees = clamp(Math.round(8 + area / 150000), 6, 15);
        const bushes = clamp(Math.round(10 + area / 110000), 8, 20);

        function place(type, r) {
            for (let attempt = 0; attempt < 220; attempt++) {
                const x = 24 + rnd() * (viewW - 48);
                const y = 24 + rnd() * (viewH - 48);
                if (distanceToTrackCenter(x, y) < half + r + 14) continue;
                let ok = true;
                for (const v of vegetation) {
                    if (Math.hypot(v.x - x, v.y - y) < v.r + r + 8) { ok = false; break; }
                }
                if (!ok) continue;
                vegetation.push({ x, y, r, type, phase: rnd() * TAU, tint: rnd() });
                return;
            }
        }
        for (let i = 0; i < trees; i++) place('tree', 16 + rnd() * 12);
        for (let i = 0; i < bushes; i++) place('bush', 8 + rnd() * 6);
    }

    function drawTree(g, t) {
        g.fillStyle = 'rgba(0,0,0,0.26)';
        g.beginPath();
        g.ellipse(t.x + t.r * 0.32, t.y + t.r * 0.38, t.r * 1.05, t.r * 0.8, 0, 0, TAU);
        g.fill();
        g.fillStyle = '#5b3a21';
        g.beginPath();
        g.arc(t.x, t.y + t.r * 0.28, t.r * 0.22, 0, TAU);
        g.fill();
        const lobes = [
            [-0.36, -0.10, 0.74, '#1f5a2a'],
            [0.32, -0.20, 0.70, '#2c7434'],
            [0.00, 0.26, 0.80, '#39913f']
        ];
        for (const [ox, oy, or, col] of lobes) {
            g.fillStyle = col;
            g.beginPath();
            g.arc(t.x + ox * t.r, t.y + oy * t.r, or * t.r, 0, TAU);
            g.fill();
        }
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.beginPath();
        g.arc(t.x - t.r * 0.3, t.y - t.r * 0.34, t.r * 0.34, 0, TAU);
        g.fill();
    }

    function drawBush(g, b) {
        g.fillStyle = 'rgba(0,0,0,0.22)';
        g.beginPath();
        g.ellipse(b.x + b.r * 0.25, b.y + b.r * 0.3, b.r * 1.1, b.r * 0.75, 0, 0, TAU);
        g.fill();
        const lobes = [[-0.4, 0.1, 0.7, '#3f9a46'], [0.4, 0.05, 0.65, '#54b356'], [0, -0.3, 0.75, '#4aa94f']];
        for (const [ox, oy, or, col] of lobes) {
            g.fillStyle = col;
            g.beginPath();
            g.arc(b.x + ox * b.r, b.y + oy * b.r, or * b.r, 0, TAU);
            g.fill();
        }
        g.fillStyle = C.amber;
        for (let i = 0; i < 3; i++) {
            const a = b.phase + i * 2.1;
            g.beginPath();
            g.arc(b.x + Math.cos(a) * b.r * 0.5, b.y + Math.sin(a) * b.r * 0.4, 1.6, 0, TAU);
            g.fill();
        }
    }

    // ---------- Облачные тени ----------
    let clouds = [];
    function initClouds() {
        const rnd = mulberry32(4242);
        clouds = [];
        for (let i = 0; i < 3; i++) {
            clouds.push({
                x: rnd() * viewW, y: rnd() * viewH,
                r: 120 + rnd() * 130,
                vx: 5 + rnd() * 9, vy: (rnd() - 0.5) * 3
            });
        }
    }

    // ---------- Статичный мир ----------
    const world = document.createElement('canvas');
    const skid = document.createElement('canvas');
    const skidCtx = skid.getContext('2d');

    function trackPath(g, cx, cy, halfL, R) {
        g.beginPath();
        g.moveTo(cx - halfL, cy - R);
        g.lineTo(cx + halfL, cy - R);
        g.arc(cx + halfL, cy, R, -Math.PI / 2, Math.PI / 2);
        g.lineTo(cx - halfL, cy + R);
        g.arc(cx - halfL, cy, R, Math.PI / 2, -Math.PI / 2);
        g.closePath();
    }

    function bakeWorld() {
        world.width = Math.max(1, Math.round(viewW * dpr));
        world.height = Math.max(1, Math.round(viewH * dpr));
        const g = world.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);

        const grassPat = g.createPattern(grassTile, 'repeat');
        const asphaltPat = g.createPattern(asphaltTile, 'repeat');
        const { cx, cy, L, R, w } = getTrackCenter();
        const halfL = L / 2;
        const curb = track.curb;
        const s = track.s;

        g.fillStyle = grassPat;
        g.fillRect(0, 0, viewW, viewH);
        const rnd = mulberry32(99);
        for (let i = 0; i < 4; i++) {
            const px = rnd() * viewW, py = rnd() * viewH, pr = 140 + rnd() * 200;
            const sun = g.createRadialGradient(px, py, 0, px, py, pr);
            sun.addColorStop(0, 'rgba(120,190,90,0.14)');
            sun.addColorStop(1, 'rgba(120,190,90,0)');
            g.fillStyle = sun;
            g.fillRect(px - pr, py - pr, pr * 2, pr * 2);
        }

        // Красно-белые бордюры
        g.lineCap = 'butt';
        g.lineJoin = 'round';
        g.strokeStyle = C.curbWhite;
        g.lineWidth = w + curb * 2;
        trackPath(g, cx, cy, halfL, R);
        g.stroke();

        g.strokeStyle = C.curbRed;
        g.setLineDash([20 * s, 20 * s]);
        trackPath(g, cx, cy, halfL, R);
        g.stroke();
        g.setLineDash([]);

        // Белые кромки дороги
        g.strokeStyle = C.line;
        g.lineWidth = w;
        trackPath(g, cx, cy, halfL, R);
        g.stroke();

        // Асфальт с текстурой
        g.strokeStyle = asphaltPat;
        g.lineWidth = w - 6 * s;
        trackPath(g, cx, cy, halfL, R);
        g.stroke();

        // Осевая разметка
        g.strokeStyle = 'rgba(244,239,230,0.85)';
        g.lineWidth = Math.max(2, 3 * s);
        g.setLineDash([16 * s, 12 * s]);
        trackPath(g, cx, cy, halfL, R);
        g.stroke();
        g.setLineDash([]);

        // Чёрно-белая стартово-финишная линия
        const fl = finishLineGeom();
        const cell = Math.max(5, 8 * s);
        const cols = 3;
        const rows = Math.floor(fl.bandH / cell);
        for (let i = 0; i < cols; i++) {
            for (let j = 0; j < rows; j++) {
                g.fillStyle = (i + j) % 2 === 0 ? C.curbWhite : '#14181d';
                g.fillRect(fl.x - (cols * cell) / 2 + i * cell, fl.y - fl.bandH / 2 + j * cell, cell, cell);
            }
        }

        // Виньетка
        const vig = g.createRadialGradient(cx, cy, Math.min(viewW, viewH) * 0.35, cx, cy, Math.max(viewW, viewH) * 0.75);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(0,0,0,0.34)');
        g.fillStyle = vig;
        g.fillRect(0, 0, viewW, viewH);

        for (const v of vegetation) {
            if (v.type === 'tree') drawTree(g, v); else drawBush(g, v);
        }
    }

    // ---------- Следы шин ----------
    function fadeSkid(f) {
        skidCtx.save();
        skidCtx.setTransform(1, 0, 0, 1, 0, 0);
        skidCtx.globalCompositeOperation = 'destination-out';
        skidCtx.fillStyle = 'rgba(0,0,0,' + (0.010 * f).toFixed(4) + ')';
        skidCtx.fillRect(0, 0, skid.width, skid.height);
        skidCtx.restore();
        skidCtx.globalCompositeOperation = 'source-over';
    }

    function clearSkid() {
        skidCtx.save();
        skidCtx.setTransform(1, 0, 0, 1, 0, 0);
        skidCtx.clearRect(0, 0, skid.width, skid.height);
        skidCtx.restore();
    }

    function stampSkid(offRoad) {
        const { L, W } = carSize();
        const cosA = Math.cos(car.angle), sinA = Math.sin(car.angle);
        skidCtx.fillStyle = offRoad ? 'rgba(74,58,38,0.12)' : 'rgba(20,24,29,0.12)';
        for (const side of [-1, 1]) {
            const lx = -L * 0.30, ly = side * (W * 0.5 + 1.5 * track.s);
            const wx = car.x + lx * cosA - ly * sinA;
            const wy = car.y + lx * sinA + ly * cosA;
            skidCtx.save();
            skidCtx.translate(wx, wy);
            skidCtx.rotate(car.angle);
            skidCtx.fillRect(-2.4 * track.s, -1.1 * track.s, 4.8 * track.s, 2.2 * track.s);
            skidCtx.restore();
        }
    }

    // ---------- Частицы и эффекты ----------
    const particles = [];
    const rings = [];
    let shake = 0;
    let dustClock = 0;

    function spawnSparks(x, y, color, n) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * TAU, sp = 1 + Math.random() * 3.4;
            particles.push({
                x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                life: 1, decay: 0.02 + Math.random() * 0.02,
                size: 1.5 + Math.random() * 2.5, color, kind: 'spark'
            });
        }
    }

    function spawnDust(x, y) {
        particles.push({
            x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8,
            vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8 - 0.3,
            life: 1, decay: 0.03, size: 3 + Math.random() * 4,
            color: '#8a7a5a', kind: 'dust'
        });
    }

    function spawnConfetti(x, y) {
        const cols = [C.amber, C.green, C.blue, C.red, C.curbWhite];
        for (let i = 0; i < 70; i++) {
            const a = Math.random() * TAU, sp = 1.5 + Math.random() * 4;
            particles.push({
                x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2,
                life: 1, decay: 0.008 + Math.random() * 0.008,
                size: 2.5 + Math.random() * 3.5,
                color: cols[(Math.random() * cols.length) | 0], kind: 'confetti',
                rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 0.3
            });
        }
    }

    function updateParticles(f) {
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx * f; p.y += p.vy * f;
            if (p.kind === 'confetti') { p.vy += 0.08 * f; p.rot += p.vr * f; }
            if (p.kind === 'dust') { p.size += 0.12 * f; }
            p.life -= p.decay * f;
            if (p.life <= 0) particles.splice(i, 1);
        }
        if (particles.length > 280) particles.splice(0, particles.length - 280);
        for (let i = rings.length - 1; i >= 0; i--) {
            const r = rings[i];
            r.r += 2.4 * f; r.life -= 0.035 * f;
            if (r.life <= 0) rings.splice(i, 1);
        }
        shake = Math.max(0, shake - 0.55 * f);
        finishDeny = Math.max(0, finishDeny - 0.010 * f);
    }

    function drawParticles(g) {
        for (const p of particles) {
            g.globalAlpha = clamp(p.life, 0, 1) * (p.kind === 'dust' ? 0.5 : 1);
            g.fillStyle = p.color;
            if (p.kind === 'confetti') {
                g.save();
                g.translate(p.x, p.y);
                g.rotate(p.rot);
                g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
                g.restore();
            } else {
                g.beginPath();
                g.arc(p.x, p.y, p.size, 0, TAU);
                g.fill();
            }
        }
        g.globalAlpha = 1;
        for (const r of rings) {
            g.globalAlpha = clamp(r.life, 0, 1) * 0.8;
            g.strokeStyle = r.color;
            g.lineWidth = 3;
            g.beginPath();
            g.arc(r.x, r.y, r.r, 0, TAU);
            g.stroke();
        }
        g.globalAlpha = 1;
    }

    // ---------- Звук ----------
    let audio = null;
    let muted = false;

    function ensureAudio() {
        if (audio) return;
        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) throw new Error('no audio');
            const ac = new AC();
            const master = ac.createGain();
            master.gain.value = muted ? 0 : 0.9;
            master.connect(ac.destination);
            const osc = ac.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.value = 55;
            const filter = ac.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 420;
            const gain = ac.createGain();
            gain.gain.value = 0;
            osc.connect(filter); filter.connect(gain); gain.connect(master);
            osc.start();
            audio = { ac, master, osc, filter, gain };
        } catch (e) {
            audio = null;
            el.sound.disabled = true;
            el.sound.setAttribute('aria-pressed', 'false');
            el.sound.textContent = '🔇';
            el.sound.title = 'Звук недоступен';
        }
    }

    function blip(freq, dur, when, vol) {
        if (!audio || muted) return;
        const t = audio.ac.currentTime + (when || 0);
        const o = audio.ac.createOscillator();
        const g = audio.ac.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol || 0.22, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(audio.master);
        o.start(t); o.stop(t + dur + 0.05);
    }

    function checkpointSound() { blip(880, 0.14, 0); blip(1320, 0.18, 0.09); }
    function armSound() { blip(740, 0.12, 0, 0.2); blip(988, 0.12, 0.1, 0.2); blip(1245, 0.22, 0.2, 0.22); }
    function denySound() { blip(233, 0.16, 0, 0.18); blip(175, 0.22, 0.09, 0.16); }
    function finishSound() { [523, 659, 784, 1046].forEach((f, i) => blip(f, 0.26, i * 0.12, 0.25)); }
    function clickSound() { blip(660, 0.08, 0, 0.12); }

    function updateEngine() {
        if (!audio) return;
        const running = gameState.status === 'running';
        const target = running ? 0.045 + car.speed * 0.012 : 0;
        const t = audio.ac.currentTime;
        audio.gain.gain.setTargetAtTime(target, t, 0.08);
        audio.osc.frequency.setTargetAtTime(55 + car.speed * 26, t, 0.06);
        audio.filter.frequency.setTargetAtTime(400 + car.speed * 130, t, 0.08);
    }

    el.sound.addEventListener('click', () => {
        ensureAudio();
        muted = !muted;
        if (audio) {
            audio.master.gain.value = muted ? 0 : 0.9;
            if (!muted && audio.ac.state === 'suspended') audio.ac.resume();
        }
        el.sound.setAttribute('aria-pressed', String(!muted));
        el.sound.textContent = muted ? '🔇' : '🔊';
        el.sound.title = muted ? 'Звук выключен' : 'Звук включён';
        el.sound.blur();
    });

    // ---------- HUD ----------
    const hudCache = { time: '', best: '', cp: '', hint: '', status: '', speed: '', label: '' };

    function setText(node, key, value) {
        if (hudCache[key] !== value) { hudCache[key] = value; node.textContent = value; }
    }

    function syncHUD() {
        const shown = gameState.status === 'finished' ? gameState.finalTime : gameState.elapsed;
        setText(el.time, 'time', formatTime(shown));
        const bestText = ghost ? 'Призрак: ' + formatTime(ghost.time)
            : (best !== null ? 'Рекорд: ' + formatTime(best) : 'Рекорд: —');
        setText(el.best, 'best', bestText);
        setText(el.cp, 'cp', checkpointsPassed + '/3');

        let hint;
        if (gameState.status === 'finished') hint = 'Круг завершён';
        else if (finishArmed()) hint = 'Пересеки финишную линию';
        else if (finishDeny > 0.05) hint = 'Сначала пройди все 3 точки';
        else hint = 'Следующая: ' + (checkpointsPassed + 1);
        setText(el.cpHint, 'hint', hint);

        const statusText = gameState.status === 'running'
            ? (finishArmed() ? 'Финишная прямая' : 'Собери точки, затем финиш')
            : gameState.status === 'finished' ? 'Финиш' : 'Ожидание старта';
        setText(el.status, 'status', statusText);
        setText(el.speed, 'speed', String(Math.round(Math.abs(car.speed) * 20)));
        const label = gameState.status === 'running' ? 'Рестарт'
            : gameState.status === 'finished' ? 'Ещё раз' : 'Старт';
        setText(el.start, 'label', label);

        el.pips.forEach((pip, i) => {
            pip.classList.toggle('is-done', i < nextCheckpointIndex);
            pip.classList.toggle('is-next', i === nextCheckpointIndex && gameState.status !== 'finished');
        });
    }

    // ---------- Призрак: запись, хранение, воспроизведение ----------
    function loadGhost() {
        ghost = null;
        try {
            const raw = localStorage.getItem(STORE.ghost);
            if (!raw) return;
            const data = JSON.parse(raw);
            if (data && data.rule === RULE_VERSION && Array.isArray(data.samples)
                && data.samples.length >= 2 && isFinite(data.time)) {
                const ok = data.samples.every(s =>
                    isFinite(s.t) && isFinite(s.nx) && isFinite(s.ny) && isFinite(s.a));
                if (ok) ghost = data;
            }
        } catch (e) { ghost = null; }
    }

    function saveGhost() {
        try {
            localStorage.setItem(STORE.ghost, JSON.stringify(ghost));
        } catch (e) { /* хранилище недоступно — призрак живёт в памяти сессии */ }
    }

    function captureSample(t) {
        const { cx, cy } = getTrackCenter();
        const s = track.s;
        return {
            t: Math.round(t * 1000) / 1000,
            nx: Math.round(((car.x - cx) / s) * 100) / 100,
            ny: Math.round(((car.y - cy) / s) * 100) / 100,
            a: Math.round(car.angle * 1000) / 1000
        };
    }

    function ghostStateAt(t) {
        if (!ghost || !Array.isArray(ghost.samples) || ghost.samples.length < 2) return null;
        const samples = ghost.samples;
        const n = samples.length;
        ghostIdx = clamp(ghostIdx, 0, n - 2);
        if (t <= samples[0].t) ghostIdx = 0;
        while (ghostIdx < n - 2 && samples[ghostIdx + 1].t <= t) ghostIdx++;
        const last = samples[n - 1];
        if (t >= last.t) return { nx: last.nx, ny: last.ny, a: last.a };
        const s0 = samples[ghostIdx], s1 = samples[ghostIdx + 1];
        const span = s1.t - s0.t;
        const u = span > 0 ? clamp((t - s0.t) / span, 0, 1) : 0;
        let da = s1.a - s0.a;
        while (da > Math.PI) da -= TAU;
        while (da < -Math.PI) da += TAU;
        return {
            nx: s0.nx + (s1.nx - s0.nx) * u,
            ny: s0.ny + (s1.ny - s0.ny) * u,
            a: s0.a + da * u
        };
    }

    // ---------- Старт / финиш ----------
    function startRace() {
        ensureAudio();
        if (audio && audio.ac.state === 'suspended') audio.ac.resume();
        clickSound();
        resetCar();
        nextCheckpointIndex = 0;
        checkpointsPassed = 0;
        particles.length = 0;
        rings.length = 0;
        shake = 0;
        finishDeny = 0;
        finishDenyAt = -99;
        clearSkid();
        recording = [captureSample(0)];
        recordAccum = 0;
        ghostIdx = 0;
        gameState.status = 'running';
        gameState.startTime = performance.now();
        gameState.elapsed = 0;
        gameState.finalTime = 0;
        el.overlay.hidden = true;
        el.start.blur();
        el.again.blur();
        syncHUD();
    }

    function finishRace() {
        gameState.status = 'finished';
        gameState.finalTime = gameState.elapsed;
        recording.push(captureSample(gameState.finalTime));
        let record = false;
        if (best === null || gameState.finalTime < best) {
            best = gameState.finalTime;
            record = true;
            ghost = { time: gameState.finalTime, rule: RULE_VERSION, samples: recording.slice() };
            saveGhost();
            try { localStorage.setItem(STORE.best, String(best)); } catch (e) { /* ignore */ }
        }
        el.finishTime.textContent = formatTime(gameState.finalTime);
        el.finishBest.textContent = record ? 'Новый рекорд!' : (best !== null ? 'Рекорд: ' + formatTime(best) : 'Рекорд: —');
        el.overlay.hidden = false;
        spawnConfetti(car.x, car.y);
        rings.push({ x: car.x, y: car.y, r: 10, life: 1, color: C.amber });
        shake = 7;
        finishSound();
        syncHUD();
    }

    el.start.addEventListener('click', startRace);
    el.again.addEventListener('click', startRace);

    // ---------- Контрольные точки: только по порядку, без финиша ----------
    function updateCheckpoints() {
        if (nextCheckpointIndex >= checkpoints.length) return;
        const cp = checkpoints[nextCheckpointIndex];
        if (Math.hypot(car.x - cp.x, car.y - cp.y) < cpTrigger) {
            checkpointsPassed++;
            nextCheckpointIndex++;
            rings.push({ x: cp.x, y: cp.y, r: 12, life: 1, color: C.green });
            spawnSparks(cp.x, cp.y, C.amber, 14);
            spawnSparks(cp.x, cp.y, C.green, 12);
            shake = Math.max(shake, 4);
            checkpointSound();
            if (finishArmed()) armFinish();
        }
    }

    // Третья точка пройдена: заезд продолжается, цель — финишная линия
    function armFinish() {
        rings.push({ x: car.x, y: car.y, r: 14, life: 1, color: C.amber });
        spawnSparks(car.x, car.y, C.amber, 20);
        shake = Math.max(shake, 5);
        armSound();
    }

    // ---------- Пересечение финишной линии ----------
    function updateFinishLine(px, py) {
        if (gameState.status !== 'running') return;
        const fl = finishLineGeom();
        const dx = car.x - px;
        if (dx === 0) return;
        const crossed = (px < fl.x && car.x >= fl.x) || (px > fl.x && car.x <= fl.x);
        if (!crossed) return;
        // точка пересечения отрезка движения с вертикалью линии
        const k = (fl.x - px) / dx;
        const crossY = py + (car.y - py) * k;
        // зачёт только в пределах дорожного покрытия верхней прямой
        if (Math.abs(crossY - fl.y) > fl.halfRoad) return;

        if (finishArmed()) {
            finishRace();
            return;
        }
        // линию пересекли раньше времени — заезд продолжается
        if (gameState.elapsed - finishDenyAt > 1.5) {
            finishDenyAt = gameState.elapsed;
            finishDeny = 1;
            rings.push({ x: fl.x, y: crossY, r: 10, life: 1, color: C.red });
            denySound();
        }
    }

    // ---------- Физика ----------
    function update(f, now) {
        if (gameState.status === 'running') {
            gameState.elapsed = (now - gameState.startTime) / 1000;
        }

        const dtSec = f * 16.6667 / 1000;
        for (const c of clouds) {
            c.x += c.vx * dtSec; c.y += c.vy * dtSec;
            if (c.x - c.r > viewW) c.x = -c.r;
            if (c.y - c.r > viewH) c.y = -c.r;
            if (c.y + c.r < 0) c.y = viewH + c.r;
        }

        updateParticles(f);
        fadeSkid(f);

        let targetDirX = 0, targetDirY = 0;
        if (gameState.status === 'running') {
            if (keys['ArrowUp'] || keys['KeyW']) targetDirY = -1;
            if (keys['ArrowDown'] || keys['KeyS']) targetDirY = 1;
            if (keys['ArrowLeft'] || keys['KeyA']) targetDirX = -1;
            if (keys['ArrowRight'] || keys['KeyD']) targetDirX = 1;
        }

        const magnitude = Math.hypot(targetDirX, targetDirY);
        let angleDiff = 0;

        if (magnitude > 0) {
            targetDirX /= magnitude;
            targetDirY /= magnitude;
            const targetAngle = Math.atan2(targetDirY, targetDirX);
            angleDiff = targetAngle - car.angle;
            while (angleDiff > Math.PI) angleDiff -= TAU;
            while (angleDiff < -Math.PI) angleDiff += TAU;

            const turn = car.turnRate * f;
            if (Math.abs(angleDiff) < turn) car.angle = targetAngle;
            else car.angle += Math.sign(angleDiff) * turn;

            car.speed += car.acceleration * f;
        }

        const steerTarget = magnitude > 0 ? clamp(angleDiff * 0.8, -0.6, 0.6) : 0;
        car.steer += (steerTarget - car.steer) * clamp(0.2 * f, 0, 1);

        const onRoad = distanceToTrackCenter(car.x, car.y) <= track.w / 2;
        const fr = onRoad ? car.friction : car.offRoadFriction;
        car.speed *= Math.pow(fr, f);
        car.speed = clamp(car.speed, 0, car.maxSpeed);

        const px = car.x, py = car.y;
        car.x += Math.cos(car.angle) * car.speed * f;
        car.y += Math.sin(car.angle) * car.speed * f;

        if (gameState.status === 'running') {
            // запись полного круга: до пересечения финишной линии
            recordAccum += dtSec;
            if (recordAccum >= RECORD_INTERVAL && recording.length < RECORD_MAX) {
                recordAccum = 0;
                recording.push(captureSample(gameState.elapsed));
            }
            if (!onRoad && car.speed > 1.2) {
                dustClock += f;
                if (dustClock > 3) { dustClock = 0; spawnDust(car.x, car.y); }
            }
            if (car.speed > 2.6 && (Math.abs(angleDiff) > 0.3 || !onRoad)) stampSkid(!onRoad);
            updateCheckpoints();
            updateFinishLine(px, py);
        }

        updateEngine();
        syncHUD();
    }

    // ---------- Отрисовка контрольных точек ----------
    function drawCheckpoints(g, now) {
        const s = track.s;
        const { w } = getTrackCenter();
        const pulse = Math.sin(now * 0.006) * 2 * s;

        checkpoints.forEach((cp, i) => {
            const done = i < nextCheckpointIndex;
            const next = i === nextCheckpointIndex && gameState.status !== 'finished';
            const color = done ? C.green : next ? C.amber : C.gray;

            g.save();
            g.translate(cp.x, cp.y);
            g.rotate(cp.rot);
            g.globalAlpha = done ? 0.30 : next ? 0.45 : 0.22;
            g.fillStyle = color;
            rr(g, -(w - 6 * s) / 2, -3.5 * s, w - 6 * s, 7 * s, 3.5 * s);
            g.fill();
            g.restore();
            g.globalAlpha = 1;

            const r = Math.max(11, (done ? 13 : next ? 17 : 14) * s + (next ? pulse : 0));

            if (next) {
                const glow = g.createRadialGradient(cp.x, cp.y, r * 0.4, cp.x, cp.y, r * 2.3);
                glow.addColorStop(0, 'rgba(255,194,51,0.35)');
                glow.addColorStop(1, 'rgba(255,194,51,0)');
                g.fillStyle = glow;
                g.beginPath();
                g.arc(cp.x, cp.y, r * 2.3, 0, TAU);
                g.fill();
            }

            g.fillStyle = color;
            g.beginPath();
            g.arc(cp.x, cp.y, r, 0, TAU);
            g.fill();
            g.lineWidth = 2;
            g.strokeStyle = done ? 'rgba(61,220,132,0.6)' : C.curbWhite;
            g.stroke();

            g.fillStyle = done ? '#10240f' : next ? '#1a1206' : '#e9eef4';
            g.font = '700 ' + Math.max(12, Math.round(15 * s)) + 'px ui-monospace, Consolas, monospace';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(String(cp.id), cp.x, cp.y + 0.5);

            if (next) {
                const bounce = Math.sin(now * 0.006) * 4;
                const ay = cp.y - r - 16 - bounce;
                g.fillStyle = C.amber;
                g.strokeStyle = C.curbWhite;
                g.lineWidth = 1.5;
                g.beginPath();
                g.moveTo(cp.x - 7, ay - 8);
                g.lineTo(cp.x + 7, ay - 8);
                g.lineTo(cp.x, ay);
                g.closePath();
                g.fill();
                g.stroke();
            }
        });
        g.textAlign = 'start';
        g.textBaseline = 'alphabetic';
    }

    // ---------- Подсветка финишной линии ----------
    function drawFinishLine(g, now) {
        const running = gameState.status === 'running';
        const armed = running && finishArmed();
        if (!armed && finishDeny <= 0.01) return;

        const fl = finishLineGeom();
        const s = track.s;
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);

        // Преждевременное пересечение: короткий красный сигнал
        if (!armed && finishDeny > 0.01) {
            g.save();
            g.globalAlpha = clamp(finishDeny, 0, 1);
            const rg = g.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.bandH * 1.1);
            rg.addColorStop(0, 'rgba(255,77,61,0.45)');
            rg.addColorStop(1, 'rgba(255,77,61,0)');
            g.fillStyle = rg;
            g.beginPath();
            g.arc(fl.x, fl.y, fl.bandH * 1.1, 0, TAU);
            g.fill();
            g.strokeStyle = C.red;
            g.lineWidth = 3;
            rr(g, fl.x - fl.bandW / 2 - 3, fl.y - fl.bandH / 2 - 3, fl.bandW + 6, fl.bandH + 6, 4);
            g.stroke();
            g.restore();
            return;
        }

        g.save();

        // Ореол вокруг линии
        const glowR = fl.bandH * 1.3;
        const gg = g.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, glowR);
        gg.addColorStop(0, 'rgba(255,194,51,' + (0.30 + pulse * 0.22).toFixed(3) + ')');
        gg.addColorStop(1, 'rgba(255,194,51,0)');
        g.fillStyle = gg;
        g.beginPath();
        g.arc(fl.x, fl.y, glowR, 0, TAU);
        g.fill();

        // Пульсирующая рамка линии
        g.strokeStyle = C.amber;
        g.lineWidth = 2.5 + pulse * 1.6;
        rr(g, fl.x - fl.bandW / 2 - 3, fl.y - fl.bandH / 2 - 3, fl.bandW + 6, fl.bandH + 6, 4);
        g.stroke();

        // Столбы финишного створа у кромок дороги
        for (const side of [-1, 1]) {
            const py = fl.y + side * (fl.bandH / 2 + 6 * s);
            const pg = g.createRadialGradient(fl.x, py, 0, fl.x, py, 13 * s);
            pg.addColorStop(0, 'rgba(255,194,51,' + (0.55 + pulse * 0.35).toFixed(3) + ')');
            pg.addColorStop(1, 'rgba(255,194,51,0)');
            g.fillStyle = pg;
            g.beginPath();
            g.arc(fl.x, py, 13 * s, 0, TAU);
            g.fill();
            g.fillStyle = C.curbWhite;
            g.beginPath();
            g.arc(fl.x, py, 3.2 * s, 0, TAU);
            g.fill();
        }

        // Шевроны подхода по дорожному покрытию
        for (let i = 0; i < 3; i++) {
            const ax = fl.x - (34 + i * 26) * s;
            const wave = 0.5 + 0.5 * Math.sin(now * 0.008 - i * 0.7);
            g.globalAlpha = 0.22 + wave * 0.6;
            g.fillStyle = C.amber;
            g.beginPath();
            g.moveTo(ax - 6 * s, fl.y - 9 * s);
            g.lineTo(ax + 6 * s, fl.y);
            g.lineTo(ax - 6 * s, fl.y + 9 * s);
            g.lineTo(ax - 2 * s, fl.y);
            g.closePath();
            g.fill();
        }
        g.globalAlpha = 1;

        // Ярлык ФИНИШ со стороны внутреннего поля (не перекрывает HUD)
        const label = 'ФИНИШ';
        const fs = Math.max(12, Math.round(15 * s));
        g.font = '900 ' + fs + 'px system-ui, "Segoe UI", Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const tw = g.measureText(label).width;
        const padX = 10 * s + 2;
        const boxH = fs + 12 * s;
        const bounce = Math.sin(now * 0.006) * 3;
        const by = fl.y + fl.bandH / 2 + 24 * s + bounce;
        g.fillStyle = C.amber;
        rr(g, fl.x - tw / 2 - padX, by - boxH / 2, tw + padX * 2, boxH, 6 * s);
        g.fill();
        g.strokeStyle = C.curbWhite;
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = '#1a1206';
        g.fillText(label, fl.x, by + 0.5);

        // Стрелка вверх, к линии
        g.fillStyle = C.amber;
        g.strokeStyle = C.curbWhite;
        g.lineWidth = 1.5;
        const ay = by - boxH / 2 - 4;
        g.beginPath();
        g.moveTo(fl.x - 7, ay);
        g.lineTo(fl.x + 7, ay);
        g.lineTo(fl.x, ay - 10);
        g.closePath();
        g.fill();
        g.stroke();

        g.restore();
        g.textAlign = 'start';
        g.textBaseline = 'alphabetic';
    }

    // ---------- Подсказка после третьей точки ----------
    function drawFinishHint(g, now) {
        if (gameState.status !== 'running' || !finishArmed()) return;
        const { cx, cy, L, R } = getTrackCenter();
        const s = track.s;
        const halfL = L / 2;
        const text = 'Пересеки финишную линию';
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.005);

        let fs = Math.max(11, 16 * s);
        g.font = '800 ' + fs + 'px system-ui, "Segoe UI", Arial, sans-serif';
        let tw = g.measureText(text).width;
        const padX = 14 * s + 6;
        const maxW = Math.max(150, (halfL + R - 52 * s) * 2 * 0.9);
        if (tw + padX * 2 > maxW) {
            fs = Math.max(9, fs * (maxW - padX * 2) / tw);
            g.font = '800 ' + fs + 'px system-ui, "Segoe UI", Arial, sans-serif';
            tw = g.measureText(text).width;
        }
        const boxW = tw + padX * 2;
        const boxH = fs + 18 * s + 6;
        const bx = cx - boxW / 2, by = cy - boxH / 2;

        g.save();
        g.fillStyle = 'rgba(0,0,0,0.35)';
        rr(g, bx + 3, by + 4, boxW, boxH, 10 * s + 3);
        g.fill();

        const bg = g.createLinearGradient(bx, by, bx, by + boxH);
        bg.addColorStop(0, 'rgba(23,28,36,0.96)');
        bg.addColorStop(1, 'rgba(11,14,19,0.96)');
        g.fillStyle = bg;
        rr(g, bx, by, boxW, boxH, 10 * s + 3);
        g.fill();
        g.strokeStyle = 'rgba(255,194,51,' + (0.55 + pulse * 0.4).toFixed(3) + ')';
        g.lineWidth = 2;
        g.stroke();

        g.fillStyle = C.amber;
        rr(g, bx, by, 4, boxH, 2);
        g.fill();

        g.fillStyle = C.amber;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, cx + 2, cy + 0.5);

        // Стрелка вверх, к финишной линии
        const bounce = Math.sin(now * 0.006) * 3;
        const ay = by - 8 * s - 4 - bounce;
        g.fillStyle = C.amber;
        g.strokeStyle = C.curbWhite;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(cx - 8, ay + 9);
        g.lineTo(cx + 8, ay + 9);
        g.lineTo(cx, ay);
        g.closePath();
        g.fill();
        g.stroke();

        g.restore();
        g.textAlign = 'start';
        g.textBaseline = 'alphabetic';
    }

    // ---------- Отрисовка автомобиля ----------
    function drawCar(g, now) {
        const { L, W } = carSize();
        const s = track.s;
        g.save();
        g.translate(car.x, car.y);
        g.rotate(car.angle);

        const sh = g.createRadialGradient(3 * s, 4 * s, 0, 3 * s, 4 * s, L * 0.7);
        sh.addColorStop(0, 'rgba(0,0,0,0.40)');
        sh.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = sh;
        g.beginPath();
        g.ellipse(3 * s, 4 * s, L * 0.7, W * 0.95, 0, 0, TAU);
        g.fill();

        const wheelL = 9 * s, wheelW = 5 * s;
        const wy = W * 0.5 + 1.5 * s;
        for (const side of [-1, 1]) {
            g.fillStyle = '#14181d';
            rr(g, -L * 0.30 - wheelL / 2, side * wy - wheelW / 2, wheelL, wheelW, 2 * s);
            g.fill();
            g.save();
            g.translate(L * 0.30, side * wy);
            g.rotate(car.steer * 0.6);
            g.fillStyle = '#14181d';
            rr(g, -wheelL / 2, -wheelW / 2, wheelL, wheelW, 2 * s);
            g.fill();
            g.fillStyle = 'rgba(255,255,255,0.14)';
            g.fillRect(-wheelL / 2 + 1.5 * s, -wheelW / 2 + 1 * s, wheelL - 3 * s, 1 * s);
            g.restore();
        }

        const body = g.createLinearGradient(0, -W / 2, 0, W / 2);
        body.addColorStop(0, '#ff6a52');
        body.addColorStop(0.5, '#e03a26');
        body.addColorStop(1, '#a8210f');
        g.fillStyle = body;
        rr(g, -L / 2, -W / 2, L, W, 5 * s);
        g.fill();
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(0,0,0,0.45)';
        g.stroke();

        g.fillStyle = 'rgba(244,239,230,0.9)';
        rr(g, -L / 2 + 3 * s, -1.6 * s, L - 6 * s, 3.2 * s, 1.5 * s);
        g.fill();

        g.fillStyle = '#7e1a10';
        rr(g, -L * 0.18, -W * 0.36, L * 0.34, W * 0.72, 3 * s);
        g.fill();

        const glass = g.createLinearGradient(L * 0.16, 0, L * 0.30, 0);
        glass.addColorStop(0, '#9fd8ff');
        glass.addColorStop(1, '#2b6f9e');
        g.fillStyle = glass;
        g.beginPath();
        g.moveTo(L * 0.16, -W * 0.34);
        g.lineTo(L * 0.30, -W * 0.26);
        g.lineTo(L * 0.30, W * 0.26);
        g.lineTo(L * 0.16, W * 0.34);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.5)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(L * 0.19, -W * 0.28);
        g.lineTo(L * 0.27, -W * 0.22);
        g.stroke();

        g.fillStyle = '#2b6f9e';
        g.beginPath();
        g.moveTo(-L * 0.18, -W * 0.32);
        g.lineTo(-L * 0.30, -W * 0.24);
        g.lineTo(-L * 0.30, W * 0.24);
        g.lineTo(-L * 0.18, W * 0.32);
        g.closePath();
        g.fill();

        g.fillStyle = 'rgba(159,216,255,0.7)';
        g.fillRect(-L * 0.12, -W * 0.42, L * 0.2, 2 * s);
        g.fillRect(-L * 0.12, W * 0.42 - 2 * s, L * 0.2, 2 * s);

        g.fillStyle = '#a8210f';
        rr(g, L * 0.10, -W / 2 - 2.5 * s, 3.5 * s, 2.5 * s, 1 * s); g.fill();
        rr(g, L * 0.10, W / 2, 3.5 * s, 2.5 * s, 1 * s); g.fill();

        const lit = car.speed > 0.2;
        for (const side of [-1, 1]) {
            const hy = side * (W / 2 - 4.5 * s);
            if (lit) {
                const glow = g.createRadialGradient(L / 2 + 2 * s, hy, 0, L / 2 + 2 * s, hy, 11 * s);
                glow.addColorStop(0, 'rgba(255,240,180,0.35)');
                glow.addColorStop(1, 'rgba(255,240,180,0)');
                g.fillStyle = glow;
                g.beginPath();
                g.arc(L / 2 + 2 * s, hy, 11 * s, 0, TAU);
                g.fill();
            }
            g.fillStyle = '#fff3c4';
            rr(g, L / 2 - 4 * s, hy - 1.5 * s, 3.5 * s, 3 * s, 1 * s);
            g.fill();
            g.fillStyle = lit ? '#ff3b30' : '#7d1010';
            rr(g, -L / 2 + 1 * s, hy - 1.5 * s, 2.5 * s, 3 * s, 1 * s);
            g.fill();
        }

        g.restore();
    }

    // ---------- Отрисовка призрака ----------
    function drawGhostCar(g, x, y, angle, alpha) {
        const { L, W } = carSize();
        const s = track.s;
        g.save();
        g.translate(x, y);
        g.rotate(angle);
        g.globalAlpha = alpha;

        const glow = g.createRadialGradient(0, 0, 0, 0, 0, L * 0.85);
        glow.addColorStop(0, 'rgba(55,182,255,0.30)');
        glow.addColorStop(1, 'rgba(55,182,255,0)');
        g.fillStyle = glow;
        g.beginPath();
        g.arc(0, 0, L * 0.85, 0, TAU);
        g.fill();

        const wheelL = 9 * s, wheelW = 5 * s, wy = W * 0.5 + 1.5 * s;
        g.fillStyle = 'rgba(20,40,60,0.9)';
        for (const side of [-1, 1]) {
            rr(g, -L * 0.30 - wheelL / 2, side * wy - wheelW / 2, wheelL, wheelW, 2 * s); g.fill();
            rr(g, L * 0.30 - wheelL / 2, side * wy - wheelW / 2, wheelL, wheelW, 2 * s); g.fill();
        }

        const body = g.createLinearGradient(0, -W / 2, 0, W / 2);
        body.addColorStop(0, '#7fd4ff');
        body.addColorStop(0.5, '#37b6ff');
        body.addColorStop(1, '#1f7fd6');
        g.fillStyle = body;
        rr(g, -L / 2, -W / 2, L, W, 5 * s);
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = 'rgba(200,240,255,0.9)';
        g.stroke();

        g.fillStyle = 'rgba(244,239,230,0.7)';
        rr(g, -L / 2 + 3 * s, -1.6 * s, L - 6 * s, 3.2 * s, 1.5 * s);
        g.fill();

        g.fillStyle = 'rgba(20,90,140,0.9)';
        rr(g, -L * 0.18, -W * 0.36, L * 0.34, W * 0.72, 3 * s);
        g.fill();

        g.fillStyle = 'rgba(200,240,255,0.85)';
        g.beginPath();
        g.moveTo(L * 0.16, -W * 0.34);
        g.lineTo(L * 0.30, -W * 0.26);
        g.lineTo(L * 0.30, W * 0.26);
        g.lineTo(L * 0.16, W * 0.34);
        g.closePath();
        g.fill();

        g.beginPath();
        g.moveTo(-L * 0.18, -W * 0.32);
        g.lineTo(-L * 0.30, -W * 0.24);
        g.lineTo(-L * 0.30, W * 0.24);
        g.lineTo(-L * 0.18, W * 0.32);
        g.closePath();
        g.fill();

        g.fillStyle = 'rgba(220,245,255,0.95)';
        for (const side of [-1, 1]) {
            const hy = side * (W / 2 - 4.5 * s);
            rr(g, L / 2 - 4 * s, hy - 1.5 * s, 3.5 * s, 3 * s, 1 * s);
            g.fill();
        }

        g.restore();
    }

    // ---------- Кадр ----------
    function render(now) {
        ctx.fillStyle = C.grassBase;
        ctx.fillRect(0, 0, viewW, viewH);

        const sx = (Math.random() - 0.5) * shake;
        const sy = (Math.random() - 0.5) * shake;
        ctx.save();
        ctx.translate(sx, sy);

        ctx.drawImage(world, 0, 0, viewW, viewH);

        for (const c of clouds) {
            const cg = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
            cg.addColorStop(0, 'rgba(10,20,12,0.10)');
            cg.addColorStop(1, 'rgba(10,20,12,0)');
            ctx.fillStyle = cg;
            ctx.beginPath();
            ctx.ellipse(c.x, c.y, c.r, c.r * 0.62, 0, 0, TAU);
            ctx.fill();
        }

        ctx.drawImage(skid, 0, 0, viewW, viewH);
        drawFinishLine(ctx, now);
        drawCheckpoints(ctx, now);

        if (gameState.status === 'running' && ghost) {
            const gs = ghostStateAt(gameState.elapsed);
            if (gs) {
                const { cx, cy } = getTrackCenter();
                const gx = cx + gs.nx * track.s;
                const gy = cy + gs.ny * track.s;
                const alpha = 0.45 + Math.sin(now * 0.004) * 0.06;
                drawGhostCar(ctx, gx, gy, gs.a, alpha);
            }
        }

        drawCar(ctx, now);
        drawParticles(ctx);
        drawFinishHint(ctx, now);

        ctx.restore();
    }

    // ---------- Resize ----------
    function resize() {
        viewW = window.innerWidth;
        viewH = window.innerHeight;
        dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.round(viewW * dpr));
        canvas.height = Math.max(1, Math.round(viewH * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const s = clamp(Math.min((viewW - 40) / 704, (viewH - 230) / 404), 0.4, 1);
        track.s = s;
        track.L = BASE.L * s;
        track.R = BASE.R * s;
        track.w = BASE.w * s;
        track.curb = BASE.curb * s;

        initCheckpoints();
        layoutVegetation();
        initClouds();

        skid.width = canvas.width;
        skid.height = canvas.height;
        skidCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        bakeWorld();
        if (gameState.status !== 'running') resetCar();
        syncHUD();
    }
    window.addEventListener('resize', resize);

    // ---------- Игровой цикл (запускается ровно один раз) ----------
    let last = performance.now();
    let loopStarted = false;

    function loop(now) {
        const dt = Math.min(50, now - last);
        last = now;
        const f = dt / 16.6667;
        update(f, now);
        render(now);
        requestAnimationFrame(loop);
    }

    function startLoop() {
        if (loopStarted) return;
        loopStarted = true;
        requestAnimationFrame(loop);
    }

    // ---------- Инициализация ----------
    buildTextures();
    migrateStorage();
    loadBest();
    loadGhost();
    resize();
    resetCar();
    syncHUD();
    startLoop();
})();