const canvas = document.getElementById("view");
const ctx = canvas.getContext("2d");
const statsEl = document.getElementById("stats");
const cam = { x: 0, y: 7.5, zoom: 28 };
let activeTool = "spawn_box";
let latestFrame = null;
let panning = false;
let panLast = { x: 0, y: 0 };
let rayOrigin = { x: 0, y: 18 };
let fpsCount = 0;
let fpsValue = 0;
let fpsLastAt = performance.now();

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);
resize();

function worldToScreen(wx, wy) {
  return [
    window.innerWidth * 0.5 + (wx - cam.x) * cam.zoom,
    window.innerHeight * 0.5 - (wy - cam.y) * cam.zoom,
  ];
}

function screenToWorld(sx, sy) {
  return {
    x: cam.x + (sx - window.innerWidth * 0.5) / cam.zoom,
    y: cam.y - (sy - window.innerHeight * 0.5) / cam.zoom,
  };
}

function hexRgb(color, alpha = 1) {
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

function postAction(payload) {
  return fetch("/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

document.querySelectorAll("[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTool = btn.dataset.tool;
    document.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("active", b === btn));
    if (activeTool !== "raycast") {
      postAction({ type: "raycast", active: false });
    }
  });
});

document.querySelectorAll("[data-grav]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-grav]").forEach((b) => b.classList.toggle("active", b === btn));
    postAction({ type: "gravity", y: Number(btn.dataset.grav) });
  });
});

document.getElementById("preset").addEventListener("change", (e) => {
  postAction({ type: "preset", name: e.target.value });
});
document.getElementById("pauseBtn").addEventListener("click", () => postAction({ type: "pause" }));
document.getElementById("stepBtn").addEventListener("click", () => postAction({ type: "step" }));
document.getElementById("resetBtn").addEventListener("click", () => postAction({ type: "reset" }));

document.querySelectorAll("[data-dbg]").forEach((cb) => {
  cb.addEventListener("change", () => {
    postAction({ type: "debug", key: cb.dataset.dbg, value: cb.checked });
  });
});

canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const w = screenToWorld(e.clientX, e.clientY);
  postAction({ type: "explode", x: w.x, y: w.y });
});

canvas.addEventListener("mousedown", (e) => {
  if (e.button === 1 || e.shiftKey) {
    panning = true;
    panLast = { x: e.clientX, y: e.clientY };
    return;
  }
  if (e.button !== 0) return;
  const w = screenToWorld(e.clientX, e.clientY);
  if (activeTool === "raycast") {
    rayOrigin = w;
    postAction({ type: "raycast", active: true, ox: rayOrigin.x, oy: rayOrigin.y, tx: w.x, ty: w.y - 12 });
  } else {
    postAction({ type: activeTool, x: w.x, y: w.y });
  }
});

window.addEventListener("mousemove", (e) => {
  if (panning) {
    cam.x -= (e.clientX - panLast.x) / cam.zoom;
    cam.y += (e.clientY - panLast.y) / cam.zoom;
    panLast = { x: e.clientX, y: e.clientY };
    return;
  }
  if (activeTool === "raycast") {
    const w = screenToWorld(e.clientX, e.clientY);
    postAction({ type: "raycast", active: true, ox: rayOrigin.x, oy: rayOrigin.y, tx: w.x, ty: w.y });
  }
});

window.addEventListener("mouseup", () => { panning = false; });

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const before = screenToWorld(e.clientX, e.clientY);
  const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
  cam.zoom = Math.max(8, Math.min(120, cam.zoom * factor));
  const after = screenToWorld(e.clientX, e.clientY);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
}, { passive: false });

function drawGrid() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const topLeft = screenToWorld(0, 0);
  const botRight = screenToWorld(w, h);
  const minX = Math.floor(topLeft.x);
  const maxX = Math.ceil(botRight.x);
  const minY = Math.floor(botRight.y);
  const maxY = Math.ceil(topLeft.y);

  ctx.lineWidth = 1;
  for (let x = minX; x <= maxX; x++) {
    const [sx] = worldToScreen(x, 0);
    ctx.strokeStyle = x === 0 ? "rgba(255,255,255,0.18)" : x % 5 === 0 ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.03)";
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }
  for (let y = minY; y <= maxY; y++) {
    const [, sy] = worldToScreen(0, y);
    ctx.strokeStyle = y === 0 ? "rgba(88,166,255,0.32)" : y % 5 === 0 ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.03)";
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }
}

function drawCmd(cmd) {
  const tag = cmd[0];
  if (tag === "p" || tag === "sp") {
    const coords = cmd[1];
    const color = tag === "sp" ? cmd[3] : cmd[2];
    if (!coords || coords.length < 4) return;
    ctx.beginPath();
    const [sx0, sy0] = worldToScreen(coords[0], coords[1]);
    ctx.moveTo(sx0, sy0);
    for (let i = 2; i < coords.length; i += 2) {
      const [sx, sy] = worldToScreen(coords[i], coords[i + 1]);
      ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    if (tag === "sp") {
      ctx.fillStyle = hexRgb(color, 0.36);
      ctx.fill();
    }
    ctx.strokeStyle = hexRgb(color, 0.95);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (tag === "c" || tag === "sc") {
    const [, wx, wy, r] = cmd;
    const [sx, sy] = worldToScreen(wx, wy);
    const sr = Math.max(1, r * cam.zoom);
    const color = tag === "sc" ? cmd[6] : cmd[4];
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    if (tag === "sc") {
      ctx.fillStyle = hexRgb(color, 0.36);
      ctx.fill();
      const c = cmd[4];
      const s = cmd[5];
      const [rx, ry] = worldToScreen(wx + c * r, wy + s * r);
      ctx.moveTo(sx, sy);
      ctx.lineTo(rx, ry);
    }
    ctx.strokeStyle = hexRgb(color, 0.95);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (tag === "cap") {
    const [, x1, y1, x2, y2, r, color] = cmd;
    const [sx1, sy1] = worldToScreen(x1, y1);
    const [sx2, sy2] = worldToScreen(x2, y2);
    const angle = Math.atan2(sy2 - sy1, sx2 - sx1);
    const sr = Math.max(1, r * cam.zoom);
    ctx.beginPath();
    ctx.arc(sx1, sy1, sr, angle + Math.PI * 0.5, angle + Math.PI * 1.5);
    ctx.arc(sx2, sy2, sr, angle - Math.PI * 0.5, angle + Math.PI * 0.5);
    ctx.closePath();
    ctx.fillStyle = hexRgb(color, 0.36);
    ctx.fill();
    ctx.strokeStyle = hexRgb(color, 0.95);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (tag === "ln") {
    const [, x1, y1, x2, y2, color] = cmd;
    const [sx1, sy1] = worldToScreen(x1, y1);
    const [sx2, sy2] = worldToScreen(x2, y2);
    ctx.strokeStyle = hexRgb(color, 0.95);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx1, sy1);
    ctx.lineTo(sx2, sy2);
    ctx.stroke();
  } else if (tag === "tf") {
    const [, wx, wy, c, s] = cmd;
    const [sx, sy] = worldToScreen(wx, wy);
    const len = 0.45;
    const [xx, xy] = worldToScreen(wx + c * len, wy + s * len);
    const [yx, yy] = worldToScreen(wx - s * len, wy + c * len);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#f85149";
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(xx, xy); ctx.stroke();
    ctx.strokeStyle = "#3fb950";
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(yx, yy); ctx.stroke();
  } else if (tag === "pt") {
    const [, wx, wy, size, color] = cmd;
    const [sx, sy] = worldToScreen(wx, wy);
    ctx.fillStyle = hexRgb(color, 0.95);
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(2, Math.min(6, size * 0.5)), 0, Math.PI * 2);
    ctx.fill();
  } else if (tag === "str") {
    const [, wx, wy, text, color] = cmd;
    const [sx, sy] = worldToScreen(wx, wy);
    ctx.fillStyle = hexRgb(color, 0.95);
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillText(text, sx + 4, sy - 4);
  } else if (tag === "bb") {
    const [, x1, y1, x2, y2, color] = cmd;
    const [sx1, sy1] = worldToScreen(x1, y2);
    const [sx2, sy2] = worldToScreen(x2, y1);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = hexRgb(color, 0.7);
    ctx.lineWidth = 1;
    ctx.strokeRect(sx1, sy1, sx2 - sx1, sy2 - sy1);
    ctx.restore();
  }
}

function render() {
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  drawGrid();

  if (latestFrame) {
    for (const cmd of latestFrame.cmds) {
      drawCmd(cmd);
    }
    for (const sh of latestFrame.shocks) {
      const [sx, sy] = worldToScreen(sh.x, sh.y);
      const sr = sh.radius * (1 - sh.ttl * 0.65) * cam.zoom;
      ctx.strokeStyle = `rgba(255, 166, 87, ${sh.ttl * 0.85})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const sp of latestFrame.sparks) {
      const [sx, sy] = worldToScreen(sp.x, sp.y);
      ctx.fillStyle = `rgba(255, 210, 90, ${sp.ttl})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 3 + sp.ttl * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (latestFrame.ray) {
      const r = latestFrame.ray;
      const [sox, soy] = worldToScreen(r.ox, r.oy);
      const [stx, sty] = worldToScreen(r.tx, r.ty);
      ctx.strokeStyle = "rgba(121, 192, 255, 0.75)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sox, soy);
      ctx.lineTo(stx, sty);
      ctx.stroke();
      for (const h of r.hits) {
        const [hx, hy] = worldToScreen(h.x, h.y);
        const [nx, ny] = worldToScreen(h.x + h.nx * 0.8, h.y + h.ny * 0.8);
        ctx.fillStyle = "#ff7b72";
        ctx.beginPath();
        ctx.arc(hx, hy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#3fb950";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      }
    }
  }

  fpsCount++;
  const now = performance.now();
  if (now - fpsLastAt >= 500) {
    fpsValue = Math.round((fpsCount * 1000) / (now - fpsLastAt));
    fpsCount = 0;
    fpsLastAt = now;
  }

  requestAnimationFrame(render);
}
requestAnimationFrame(render);

const es = new EventSource("/events");
es.onmessage = (ev) => {
  latestFrame = JSON.parse(ev.data);
  const s = latestFrame.stats;
  document.getElementById("pauseBtn").textContent = s.paused ? "Resume" : "Pause";
  statsEl.innerHTML =
    `<b>Box2D v${s.version}</b> · preset=<b>${s.preset}</b> · g=${s.gravity}m/s²<br>` +
    `bodies=<b>${s.bodies}</b> (awake ${s.awake}) · step=<b>${s.stepMs}ms</b> · drawFFI=<b>${s.drawMs}ms</b> · cmds=<b>${s.cmdCount}</b> · ${fpsValue}fps`;
};
