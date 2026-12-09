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

// ===== Управление =====
const keys =