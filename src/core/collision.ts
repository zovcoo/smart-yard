/** XZ 平面有向包围盒。hx 沿局部 X（朝向方向）的半长，hz 沿局部 Z 的半宽。 */
export interface OBB2 { cx: number; cz: number; hx: number; hz: number; yaw: number }

function axes(o: OBB2): [number, number, number, number] {
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
  // 局部 X 轴 = (cos, -sin)，局部 Z 轴 = (sin, cos)
  return [c, -s, s, c];
}

function projectRadius(o: OBB2, ax: number, az: number): number {
  const [xx, xz, zx, zz] = axes(o);
  return o.hx * Math.abs(xx * ax + xz * az) + o.hz * Math.abs(zx * ax + zz * az);
}

/** 分离轴测试 */
export function obbOverlap(a: OBB2, b: OBB2): boolean {
  const dx = b.cx - a.cx, dz = b.cz - a.cz;
  const [a1x, a1z, a2x, a2z] = axes(a);
  const [b1x, b1z, b2x, b2z] = axes(b);
  const tests: [number, number][] = [[a1x, a1z], [a2x, a2z], [b1x, b1z], [b2x, b2z]];
  for (const [ax, az] of tests) {
    const dist = Math.abs(dx * ax + dz * az);
    if (dist > projectRadius(a, ax, az) + projectRadius(b, ax, az)) return false;
  }
  return true;
}

/** 点到 OBB 局部坐标 */
export function toLocal(o: OBB2, x: number, z: number): [number, number] {
  const [xx, xz, zx, zz] = axes(o);
  const dx = x - o.cx, dz = z - o.cz;
  return [dx * xx + dz * xz, dx * zx + dz * zz];
}

export function pointInObb(o: OBB2, x: number, z: number): boolean {
  const [lx, lz] = toLocal(o, x, z);
  return Math.abs(lx) <= o.hx && Math.abs(lz) <= o.hz;
}

export function rectObb(x0: number, z0: number, x1: number, z1: number): OBB2 {
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: Math.abs(x1 - x0) / 2, hz: Math.abs(z1 - z0) / 2, yaw: 0 };
}

/** OBB 四个角点，按 XZ 平面逆时针排列 */
export function obbCorners(o: OBB2): [number, number][] {
  const [xx, xz, zx, zz] = axes(o);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) =>
    [o.cx + xx * o.hx * i + zx * o.hz * j, o.cz + xz * o.hx * i + zz * o.hz * j] as [number, number]);
}

function polyArea(p: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, z0] = p[i], [x1, z1] = p[(i + 1) % p.length];
    s += x0 * z1 - x1 * z0;
  }
  return Math.abs(s) / 2;
}

/** 两个 OBB 投影的重叠面积（Sutherland–Hodgman 凸多边形裁剪） */
export function obbIntersectArea(a: OBB2, b: OBB2): number {
  let poly = obbCorners(a);
  const clip = obbCorners(b);
  for (let i = 0; i < clip.length && poly.length; i++) {
    const [ax, az] = clip[i], [bx, bz] = clip[(i + 1) % clip.length];
    const inside = ([x, z]: [number, number]): boolean => (bx - ax) * (z - az) - (bz - az) * (x - ax) >= 0;
    const cross = (p: [number, number], q: [number, number]): [number, number] => {
      const dx = q[0] - p[0], dz = q[1] - p[1];
      const t = ((ax - p[0]) * (bz - az) - (az - p[1]) * (bx - ax)) / (dx * (bz - az) - dz * (bx - ax));
      return [p[0] + dx * t, p[1] + dz * t];
    };
    const out: [number, number][] = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length];
      if (inside(q)) {
        if (!inside(p)) out.push(cross(p, q));
        out.push(q);
      } else if (inside(p)) out.push(cross(p, q));
    }
    poly = out;
  }
  return poly.length >= 3 ? polyArea(poly) : 0;
}

interface Entry { obb: OBB2; enabled: boolean }

/** 静态/半静态碰撞体注册表 */
export class ColliderWorld {
  private entries = new Map<string, Entry>();

  set(id: string, obb: OBB2, enabled = true): void {
    this.entries.set(id, { obb, enabled });
  }

  remove(id: string): void {
    this.entries.delete(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    const e = this.entries.get(id);
    if (e) e.enabled = enabled;
  }

  /** 返回第一个与 obb 相交的碰撞体 id；ignore 中的前缀会被跳过 */
  hit(obb: OBB2, ignore: string[] = []): string | null {
    const r = Math.hypot(obb.hx, obb.hz);
    for (const [id, e] of this.entries) {
      if (!e.enabled) continue;
      if (ignore.some((p) => id.startsWith(p))) continue;
      const o = e.obb;
      if (Math.abs(o.cx - obb.cx) > r + o.hx + o.hz) continue;
      if (Math.abs(o.cz - obb.cz) > r + o.hx + o.hz) continue;
      if (obbOverlap(obb, o)) return id;
    }
    return null;
  }

  get(id: string): OBB2 | undefined {
    return this.entries.get(id)?.obb;
  }

  /**
   * 从 prev 移动到 next 是否被挡住。若 prev 已经和某个碰撞体重叠（例如被吊机对正或传送推进去），
   * 允许远离该碰撞体的移动，避免卡死。
   */
  blocked(prev: OBB2, next: OBB2, ignore: string[] = []): boolean {
    const id = this.hit(next, ignore);
    if (!id) return false;
    if (this.hit(prev, ignore) !== id) return true;
    const o = this.entries.get(id)!.obb;
    return Math.hypot(next.cx - o.cx, next.cz - o.cz) <= Math.hypot(prev.cx - o.cx, prev.cz - o.cz);
  }

  all(): IterableIterator<[string, Entry]> {
    return this.entries.entries();
  }
}
