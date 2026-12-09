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
    straightLength: 300, // длина прямых участков
    radius: 150,         // радиус закруглений
    width: 80,           // ширина дороги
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

// Расстояние от точки (x, y) до центральной линии трассы.
// Если оно больше w/2 — машина съехала на обочину/траву.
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
        // На прямых участках — расстояние до верхней или нижней прямой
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
    maxReverse: -2,
    acceleration: 0.15,
    braking: 0.1,
    friction: 0.98,
    offRoadFriction: 0.90,
    turnRate: 0.05,
};

function resetCar() {
    const { cx, cy, R } = getTrackCenter();
    car.x = cx;
    car.y = cy - R; // старт на верхней прямой
    car.angle = 0;  // нос смотрит вправо
    car.speed = 0;
}

// ===== Управление =====
const keys = {};
window.addEventListener('keydown', (e) => {
    keys[e.key] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
    }
});
window.addEventListener('keyup', (e) => {
    keys[e.key] = false;
});

// ===== Физика =====
function update() {
    // Газ / тормоз
    if (keys['ArrowUp']) {
        car.speed += car.acceleration;
    }
    if (keys['ArrowDown']) {
        if (car.speed > 0) {
            car.speed -= car.braking; // торможение
        } else {
            car.speed -= car.acceleration * 0.6; // задний ход
        }
    }

    // Трение: на траве — сильнее
    const onRoad = distanceToTrackCenter(car.x, car.y) <= track.width / 2;
    car.speed *= onRoad ? car.friction : car.offRoadFriction;

    // Ограничение скорости
    if (car.speed > car.maxSpeed) car.speed = car.maxSpeed;
    if (car.speed < car.maxReverse) car.speed = car.maxReverse;

    // Поворот зависит от скорости (на месте не крутимся)
    const speedFactor = Math.min(1, Math.abs(car.speed) / 2);
    const direction = car.speed >= 0 ? 1 : -1;
    const turn = car.turnRate * speedFactor * direction;

    if (keys['ArrowLeft'])  car.angle -= turn;
    if (keys['ArrowRight']) car.angle += turn;

    // Перемещение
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

    // Трава
    ctx.fillStyle = '#2d5a2d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Красная обочина
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = w + 24;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();

    // Белая полоса
    ctx.strokeStyle = '#ecf0f1';
    ctx.lineWidth = w + 12;
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();

    // Асфальт
    ctx.strokeStyle = '#34495e';
    ctx.lineWidth = w;
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();

    // Пунктирная разметка по центру
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([15, 15]);
    drawTrackPath(cx, cy, halfL, R);
    ctx.stroke();
    ctx.setLineDash([]);

    // Стартовая линия (шашечки)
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

    // Тень
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(-car.width / 2 + 3, -car.height / 2 + 3, car.width, car.height);

    // Кузов
    ctx.fillStyle = '#e74c3c';
    ctx.fillRect(-car.width / 2, -car.height / 2, car.width, car.height);

    // Кабина
    ctx.fillStyle = '#2c3e50';
    ctx.fillRect(-car.width / 6, -car.height / 2 + 2, car.width / 3, car.height - 4);

    // Фары
    ctx.fillStyle = '#f1c40f';
    ctx.fillRect(car.width / 2 - 3, -car.height / 2 + 2, 3, 3);
    ctx.fillRect(car.width / 2 - 3, car.height / 2 - 5, 3, 3);

    // Задние огни
    ctx.fillStyle = '#7d1010';
    ctx.fillRect(-car.width / 2, -car.height / 2 + 2, 2, 3);
    ctx.fillRect(-car.width / 2, car.height / 2 - 5, 2, 3);

    ctx.restore();
}

function drawHUD() {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(10, 10, 240, 70);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(10, 10, 240, 70);

    ctx.fillStyle = '#fff';
    ctx.font = '16px monospace';
    const kmh = Math.abs(car.speed * 20).toFixed(0);
    ctx.fillText(`Скорость: ${kmh} км/ч`, 22, 34);
    ctx.fillText('↑ газ   ↓ тормоз', 22, 56);
    ctx.fillText('← → поворот', 22, 74);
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
loop();