// A scalable, two-ink observatory print for the cover and the reading desk.
export function drawObservatory(canvas) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const small = canvas.dataset.art === 'strip';
  const w = 720;
  const h = (height * w) / width;
  ctx.scale(canvas.width / w, canvas.height / h);
  let seed = 317;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function line(points, color, weight = 1) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#102239');
  sky.addColorStop(0.49, '#2c4d69');
  sky.addColorStop(0.78, '#8299a2');
  sky.addColorStop(1, '#e3c7a4');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const x = small ? 530 : 473;
  const y = small ? h * 0.43 : h * 0.45;
  const radius = Math.min(105, h * 0.17);
  for (let i = 0; i < 160; i++) {
    const a = random() * w,
      b = random() * h * 0.78;
    const size = random() * 1.5 + 0.45;
    ctx.fillStyle = 'rgba(255,251,231,' + (0.22 + random() * 0.65) + ')';
    ctx.fillRect(a, b, size, size);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.38);
  for (const r of [1.28, 1.85, 2.6, 3.45]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * r * 1.42, radius * r, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(222,237,239,.28)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
  ctx.setLineDash([3, 7]);
  line(
    [
      [-620, 0],
      [610, 0],
    ],
    '#99b2c0',
    0.8,
  );
  line(
    [
      [0, -390],
      [0, 440],
    ],
    '#99b2c0',
    0.8,
  );
  ctx.restore();
  const sun = ctx.createLinearGradient(0, y - radius, 0, y + radius);
  sun.addColorStop(0, '#ff7556');
  sun.addColorStop(1, '#f5ac76');
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let j = 0; j < 85; j++) {
    const py = y + radius - (j * radius) / 32;
    line(
      [
        [x - radius, py],
        [x + radius, py],
      ],
      'rgba(120,49,36,.18)',
      0.8,
    );
  }
  ctx.restore();
  for (const [a, b, s] of [
    [0.22, 0.32, 7],
    [0.8, 0.16, 4],
    [0.92, 0.5, 7],
    [0.52, 0.16, 3],
    [0.365, 0.44, 4],
  ]) {
    line(
      [
        [a * w - s, b * h],
        [a * w + s, b * h],
      ],
      '#f1f2da',
      1.3,
    );
    line(
      [
        [a * w, b * h - s],
        [a * w, b * h + s],
      ],
      '#f1f2da',
      1.3,
    );
  }
  function ridge(base, amplitude, ink, phase) {
    let drift = 0;
    const points = [];
    for (let a = 0; a <= w + 2; a += 2) {
      drift = drift * 0.92 + (random() - 0.5) * 4;
      const detail =
        0.47 * Math.sin(a / 81 + phase) +
        0.19 * Math.cos(a / 34 + phase * 2) +
        0.085 * Math.sin(a / 16) +
        0.03 * Math.cos(a / 4);
      points.push([a, base + amplitude * detail + drift]);
    }
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...p);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = ink;
    ctx.fill();
    line(points, 'rgba(230,231,213,.25)', 1);
    for (let j = 1; j < points.length; j += 2) {
      const [a, b] = points[j];
      const d = random() * Math.min(h * 0.06, 32);
      line(
        [
          [a, b + 0.8],
          [a - d * 0.75, b + d],
        ],
        'rgba(237,231,204,.15)',
        0.85,
      );
    }
  }
  ridge(h * 0.66, h * 0.135, '#657f90', 2);
  ridge(h * 0.72, h * 0.115, '#355571', 6);
  ridge(h * 0.8, h * 0.09, '#203c55', 3.1);
  // The receiver and truss rotate as one around the concrete pedestal.
  ctx.save();
  ctx.translate(small ? 357 : 229, h * (width < 450 ? 0.695 : 0.75));
  const scale = Math.min(h / 620, 1.24);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#102439';
  ctx.beginPath();
  ctx.moveTo(-13, -6);
  ctx.lineTo(13, -6);
  ctx.lineTo(34, 105);
  ctx.lineTo(-31, 105);
  ctx.fill();
  ctx.rotate(0.45);
  ctx.fillStyle = '#102439';
  ctx.beginPath();
  ctx.moveTo(-112, -94);
  ctx.quadraticCurveTo(0, 88, 112, -94);
  ctx.closePath();
  ctx.fill();
  for (let a = -104; a <= 104; a += 13) {
    line(
      [
        [a, -94],
        [a * 0.5, -27],
        [0, -5],
      ],
      '#567086',
      1,
    );
  }
  line(
    [
      [-112, -94],
      [112, -94],
    ],
    '#dbe1d4',
    2.3,
  );
  for (const a of [-95, 0, 95])
    line(
      [
        [a, -95],
        [0, -164],
      ],
      '#dbe1d4',
      1.7,
    );
  line(
    [
      [0, -167],
      [0, -157],
    ],
    '#ff8e65',
    7,
  );
  ctx.restore();
  ridge(h * 0.9, h * 0.08, '#122a40', 2.5);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (random() - 0.5) * 23;
    for (let k = 0; k < 3; k++) pixels.data[i + k] += grain;
  }
  ctx.putImageData(pixels, 0, 0);
}
