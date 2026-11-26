import * as THREE from 'three';

export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 帧率无关的指数平滑系数 */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** 角度归一化到 [-π, π) */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/** 两个朝向按 180° 取模后的差（集装箱前后对称） */
export function yawDiffMod180(a: number, b: number): number {
  const d = Math.abs(wrapAngle(a - b));
  return Math.min(d, Math.PI - d);
}

export const fwdX = (yaw: number): number => Math.cos(yaw);
export const fwdZ = (yaw: number): number => -Math.sin(yaw);
export const rightX = (yaw: number): number => Math.sin(yaw);
export const rightZ = (yaw: number): number => Math.cos(yaw);

/** 由局部 (前, 右) 偏移得到世界 XZ */
export function offsetXZ(x: number, z: number, yaw: number, fwd: number, right: number): [number, number] {
  return [x + fwd * fwdX(yaw) + right * rightX(yaw), z + fwd * fwdZ(yaw) + right * rightZ(yaw)];
}

/** 车道/局部坐标转世界：u 沿 yaw 方向，v 向右 */
export function laneToWorld(origin: [number, number], yaw: number, u: number, v: number): [number, number] {
  return offsetXZ(origin[0], origin[1], yaw, u, v);
}

/** 世界坐标转车道局部 [u, v] */
export function worldToLane(origin: [number, number], yaw: number, x: number, z: number): [number, number] {
  const dx = x - origin[0], dz = z - origin[1];
  return [dx * fwdX(yaw) + dz * fwdZ(yaw), dx * rightX(yaw) + dz * rightZ(yaw)];
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();

/** 共享的纯色标准材质 */
export function mat(color: number | string, opts: { rough?: number; metal?: number; emissive?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.rough ?? 0.8}|${opts.metal ?? 0}|${opts.emissive ?? 0}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.8,
      metalness: opts.metal ?? 0,
      emissive: opts.emissive ?? 0,
    });
    matCache.set(key, m);
  }
  return m;
}

/** 以底面中心为原点的盒子 */
export function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  const m = new THREE.Mesh(g, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** 绕 Z 轴横放的圆柱（车轮等），轴线沿局部 Z */
export function wheel(radius: number, width: number, material: THREE.Material): THREE.Mesh {
  const g = new THREE.CylinderGeometry(radius, radius, width, 18);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  return m;
}

export const UI_FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

/** 生成文字贴图 */
export function textTexture(
  text: string, w: number, h: number,
  opts: { bg?: string; color?: string; font?: string; size?: number } = {},
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  if (opts.bg) {
    g.fillStyle = opts.bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = opts.color ?? '#fff';
  let size = opts.size ?? Math.floor(h * 0.6);
  g.font = `bold ${size}px ${opts.font ?? UI_FONT}`;
  // 文字过宽时缩小字号，避免被画布裁掉
  while (size > 8 && g.measureText(text).width > w * 0.92) {
    size -= 2;
    g.font = `bold ${size}px ${opts.font ?? UI_FONT}`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
