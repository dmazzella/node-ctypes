// All pixels are shaded on the CPU. Colors in the shader are packed as 0xRRGGBB.
const clamp = (x) => Math.min(1, Math.max(0, x));
const fract = (x) => x - Math.floor(x);
const rgb = (r, g, b) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);

function mix(a, b, t) {
  const u = 1 - t;
  return rgb((a >> 16) * u + (b >> 16) * t, ((a >> 8) & 255) * u + ((b >> 8) & 255) * t, (a & 255) * u + (b & 255) * t);
}

const horizon = 0xe773a2;
const sunX = -0.43,
  sunY = 0.105,
  sunZ = -Math.sqrt(1 - sunX ** 2 - sunY ** 2);

function sky(x, y, z) {
  const angle = Math.atan2(x, -z);
  const ridge = 0.028 + 0.026 * Math.sin(13 * angle) + 0.014 * Math.cos(37 * angle) + 0.009 * Math.sin(73 * angle);
  if (y < ridge) return mix(0x38305f, 0x89618a, clamp(y * 10));

  const sun = x * sunX + y * sunY + z * sunZ;
  let color = mix(0x101039, horizon, Math.exp(-6.8 * y));
  if (sun > 0.9) color = mix(color, 0xff956b, 0.52 * ((sun - 0.9) / 0.1) ** 3);
  if (sun > 0.993 && (y > sunY || fract(y * 54) > clamp((sunY - y) * 5))) {
    color = mix(0xff436f, 0xffe98a, clamp((y - sunY + 0.11) / 0.22));
  }
  return color;
}

function environment(ox, oy, oz, dx, dy, dz) {
  if (dy >= 0) return sky(dx, dy, dz);
  const t = -oy / dy;
  const x = ox + t * dx,
    z = oz + t * dz;
  const fx = fract(x),
    fz = fract(z);
  const edge = Math.min(fx, 1 - fx, fz, 1 - fz);
  const checker = (Math.floor(x) ^ Math.floor(z)) & 1;
  // Fade subpixel tiles towards their mean at the horizon, including in the reflection.
  const detail = clamp((28 - t) / 17);
  const line = edge / (0.014 + Math.min(t, 20) * 0.0022);
  const grid = detail / (1 + line * line);
  const neon = mix(0x28daec, 0xf55ab7, 0.5 + 0.5 * Math.sin(x * 0.44 + z * 0.23));
  let color = mix(mix(0x22234a, checker ? 0x303765 : 0x10102c, detail), neon, grid);
  color = mix(color, 0x101028, 0.82 * Math.exp(-1.6 * ((x - 0.22) ** 2 + (z - 0.25) ** 2)));
  return mix(0x60416b, color, Math.exp(-0.034 * t));
}

export function createScene(width) {
  const height = (width * 9) / 16;
  const pixels = Buffer.alloc(width * height * 4, 255);
  const lens = new Float32Array(width * height * 3);
  const scale = (2 * Math.tan(Math.PI / 8)) / height;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5 - width / 2) * scale,
        v = (height / 2 - y - 0.5) * scale;
      const length = Math.hypot(u, v, 1);
      lens[i++] = u / length;
      lens[i++] = v / length;
      lens[i++] = 1 / length;
    }
  }

  const position = { x: 0, y: 0, z: 0 },
    direction = { ...position },
    center = { ...position };
  const ray = { position, direction };
  function render(intersect, seconds) {
    const sin = Math.sin(seconds * 0.32),
      cos = Math.cos(seconds * 0.32);
    position.x = 4.1 * sin;
    position.y = 1.65 + 0.16 * Math.sin(seconds * 0.59);
    position.z = 4.1 * cos;
    center.y = 1.05 + 0.1 * (1 + Math.sin(seconds * 1.3));
    const pitch = Math.atan2(0.94 - position.y, 4.1),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    let hits = 0;
    for (let i = 0, p = 0; i < lens.length; p += 4) {
      const u = lens[i++],
        v = lens[i++],
        w = lens[i++];
      const forward = cp * w - sp * v;
      const dx = (direction.x = cos * u - sin * forward);
      const dy = (direction.y = cp * v + sp * w);
      const dz = (direction.z = -sin * u - cos * forward);
      const collision = intersect(ray, center, 1);
      let color;
      if (collision.hit) {
        hits++;
        const { point, normal, distance } = collision;
        const dot = dx * normal.x + dy * normal.y + dz * normal.z;
        const rx = dx - 2 * dot * normal.x,
          ry = dy - 2 * dot * normal.y,
          rz = dz - 2 * dot * normal.z;
        const reflection = environment(point.x, point.y, point.z, rx, ry, rz);
        const rim = clamp(1 + dot) ** 3;
        color = mix(reflection, 0xc3eeff, 0.07 + 0.7 * rim);
        const softbox = clamp(1 - Math.abs(0.82 * rx + 0.57 * ry - 0.13) / 0.12) * clamp((ry - 0.12) * 2.8) * clamp((rz + 0.3) * 2);
        color = mix(color, 0xc3fbff, 0.82 * softbox);
        color = mix(color, 0xffedc4, clamp(rx * sunX + ry * sunY + rz * sunZ) ** 96);
        color = mix(color, horizon, 0.008 * distance);
      } else {
        color = environment(position.x, position.y, position.z, dx, dy, dz);
      }
      pixels[p] = color >> 16;
      pixels[p + 1] = color >> 8;
      pixels[p + 2] = color;
    }
    return hits;
  }
  return { width, height, pixels, render };
}
