// ===== Инициализация Canvas =====
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// ===== Параметры трассы =====
const track = {
    straightLength: 300,
    radius: 150,
    width: 80,
};

function getTrackCenter() {
    return {
        cx: canvas.width / 2,
        cy: canvas.height / 2,
        L: track.straightLength,
        R: track.radius,
        w: track.width,
    };
}

function distanceToTrackCenter(x, y) {
    const { cx, cy, L, R } = getTrackCenter();
    const halfL = L / 2;

    if (x < cx - halfL) {
        const dx = x - (cx - halfL);
        const dy = y - cy;
        return Math.abs(Math.hypot(dx, dy) - R);
    } else if (x > cx + halfL) {
        const dx = x - (cx + halfL);
        const dy = y - cy;
        return Math.abs(Math.hypot(dx, dy) - R);
    } else {
        const dyTop = Math.abs(y - (cy - R));
        const dyBot = Math.abs(y - (cy + R));
        return Math.min(dyTop, dyBot);
    }
}

// ===== Автомобиль =====
const car = {
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    width: 30,
    height: 16,
    maxSpeed: 5,
    acceleration: 0.15,
    friction: 0.98,
    offRoadFriction: 0.90,
    turnRate: 0.1,
};

function resetCar() {
    const { cx, cy, R } = getTrackCenter();
    car.x = cx;
    car.y = cy - R;
    car.angle = 0;
    car.speed = 0;
}

// ===== Состояние игры =====
const gameState = {
    status: 'waiting',   // 'waiting' | 'running'
    startTime: 0,
    elapsed: 0,          // секунды
};

// ===== Кнопка Старт / Рестарт =====
const startBtn = document.getElementById('startBtn');
startBtn.addEventListener('click', () => {
    resetCar();
    gameState.status = 'running';
    gameState.startTime = performance.now();
    gameState.elapsed = 0;
    startBtn.textContent = 'РЕСТАРТ';
});

// ===== Управление =====
const keys = {};
window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
    }
});
window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
});

// ===== Физика =====
function update() {
    // Обновляем таймер
    if (gameState.status === 'running') {
        gameState.elapsed = (performance.now() - gameState.startTime) / 1000;
    }

    // Движение разрешено только после старта
    if (gameState.status !== 'running') {
        return;
    }

    let targetDirX = 0;
    let targetDirY = 0;

    if (keys['ArrowUp'] || keys['KeyW']) targetDirY = -1;
    if (keys['ArrowDown'] || keys['KeyS']) targetDirY = 1;
    if (keys['ArrowLeft'] || keys['KeyA']) targetDirX = -1;
    if (keys['ArrowRight'] || keys['KeyD']) targetDirX = 1;

    const magnitude = Math.hypot(targetDirX, targetDirY);

    if (magnitude > 0) {
        targetDirX /= magnitude;
        targetDirY /= magnitude;

        const targetAngle = Math.atan2(targetDirY, targetDirX);

        let angleDiff = targetAngle - car.angle;
        while (angleDiff > Math.PI) angleDiff -= 2 * Math.PI;
        while (angleDiff < -Math.PI) angleDiff += 2 * Math.PI;

        if (Math.abs(angleDiff) < car.turnRate) {
            car.angle = targetAngle;
        } else {
            car.angle += Math.sign(angleDiff) * car.turnRate;
        }

        car.speed += car.acceleration;
    }

    const onRoad = distanceToTrackCenter(car.x, car.y) <= track.width / 2;
    car.speed *= onRoad ? car.friction : car.offRoadFriction;

    if (car.speed > car.maxSpeed) car.speed = car.maxSpeed;
    if (car.speed < 0) car.speed = 0;

    car.x += Math.cos(car.angle) * car.speed;
    car.y += Math.sin(car.angle) * car.speed;
}

// ===== Отрисовка =====
function drawTrackPath(cx, cy, halfL, R) {
    ctx.beginPath();
    ctx.moveTo(cx - halfL, cy - R);
    ctx.lineTo(cx + halfL, cy - R);
    ctx.arc(cx + halfL, cy, R, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(cx - halfL, cy + R);
    ctx.arc(cx - halfL, cy, R, Math.PI / 2, -Math.PI / 2);
    ctx.closePath();
}

function drawTrack() {
    const { cx, cy, L, R, w } = getTrackCenter();
    const halfL = L / 2;

    ctx.fillStyle = '#2d5a2d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = w + 24;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();

    ctx.strokeStyle = '#ecf0f1';
    ctx.lineWidth = w + 12;
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();

    ctx.strokeStyle = '#34495e';
    ctx.lineWidth = w;
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([15, 15]);
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();
    ctx.setLineDash([]);

    drawStartLine(cx, cy - R, w);
}

function drawStartLine(x, y, w) {
    const size = 8;
    const cols = 2;
    const rows = Math.floor(w / size);
    for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
            ctx.fillStyle = (i + j) % 2 === 0 ? '#ffffff' : '#111111';
            ctx.fillRect(
                x - (cols * size) / 2 + i * size,
                y - w / 2 + j * size,
                size,
                size
            );
        }
    }
}

function drawCar() {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(-car.width / 2 + 3, -car.height / 2 + 3, car.width, car.height);

    ctx.fillStyle = '#e74c3c';
    ctx.fillRect(-car.width / 2, -car.height / 2, car.width, car.height);

    ctx.fillStyle = '#2c3e50';
    ctx.fillRect(-car.width / 6, -car.height / 2 + 2, car.width / 3, car.height - 4);

    ctx.fillStyle = '#f1c40f';
    ctx.fillRect(car.width / 2 - 3, -car.height / 2 + 2, 3, 3);
    ctx.fillRect(car.width / 2 - 3, car.height / 2 - 5, 3, 3);

    ctx.fillStyle = '#7d1010';
    ctx.fillRect(-car.width / 2, -car.height / 2 + 2, 2, 3);
    ctx.fillRect(-car.width / 2, car.height / 2 - 5, 2, 3);

    ctx.restore();
}

function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.floor((seconds * 100) % 100);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

function drawHUD() {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(10, 10, 280, 100);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(10, 10, 280, 100);

    ctx.fillStyle = '#fff';
    ctx.font = '16px monospace';

    // Таймер
    ctx.fillStyle = '#f1c40f';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(`Время: ${formatTime(gameState.elapsed)}`, 22, 38);

    ctx.fillStyle = '#fff';
    ctx.font = '16px monospace';
    const kmh = Math.abs(car.speed * 20).toFixed(0);
    ctx.fillText(`Скорость: ${kmh} км/ч`, 22, 62);
    ctx.fillText('WASD или ↑↓←→ направление', 22, 84);
    ctx.fillText('Статус: ' + (gameState.status === 'running' ? 'ГОНКА' : 'ОЖИДАНИЕ'), 22, 104);
}

// ===== Игровой цикл =====
function loop() {
    update();
    drawTrack();
    drawCar();
    drawHUD();
    requestAnimationFrame(loop);
}

resetCar();
