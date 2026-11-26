import * as THREE from 'three';
import { UI_FONT } from '../core/util';
import { CONTAINER } from '../world/layout';

/** 箱子或箱位的位姿：底面中心、朝向、高度、标签 */
export interface GuideSpot { x: number; y: number; z: number; yaw: number; h: number; label: string }

export interface GuideParams {
  time: number;
  carrying: boolean;
  /** 源箱（底面中心） */
  source: GuideSpot;
  /** 目标位（y 为当前顶面高度） */
  target: GuideSpot;
  spreader: { x: number; y: number; z: number; yaw: number };
  /** 吊具投影下方的最高顶面 */
  floorY: number;
  ok: boolean;
}

interface Marker { group: THREE.Group; arrow: THREE.Group; label: THREE.Sprite; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; text: string; color: string }

const glow = (color: number, opacity: number, additive = false): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

/** 目标标识：上下跳动的大箭头 + 光柱 + 文字标签 */
function makeMarker(color: number): Marker {
  const group = new THREE.Group();
  const arrow = new THREE.Group();
  const head = new THREE.Mesh(new THREE.ConeGeometry(1.0, 1.8, 16), glow(color, 0.95));
  head.rotation.x = Math.PI;
  head.position.y = 0.9;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.8, 12), glow(color, 0.95));
  shaft.position.y = 2.7;
  arrow.add(head, shaft);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 36, 24, 1, true), glow(color, 0.13, true));
  column.position.y = 18;
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 128;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  label.scale.set(8, 1.6, 1);
  label.position.y = 6.6;
  label.renderOrder = 12;
  group.add(arrow, column, label);
  return { group, arrow, label, ctx: canvas.getContext('2d')!, tex, text: '', color: `#${color.toString(16).padStart(6, '0')}` };
}

function drawLabel(m: Marker, text: string): void {
  if (text === m.text) return;
  m.text = text;
  const g = m.ctx;
  g.clearRect(0, 0, 640, 128);
  g.fillStyle = 'rgba(4,16,28,0.9)';
  g.beginPath();
  g.roundRect(4, 10, 632, 108, 18);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = m.color;
  g.stroke();
  g.font = `bold 50px ${UI_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  let size = 50;
  while (g.measureText(text).width > 600 && size > 24) g.font = `bold ${(size -= 2)}px ${UI_FONT}`;
  g.fillText(text, 320, 66);
  m.tex.needsUpdate = true;
}

/** 细长圆柱，用来画三维引导线 */
function rod(radius: number, mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 8).translate(0, 0.5, 0), mat);
}

const UP = new THREE.Vector3(0, 1, 0);

function placeRod(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  const d = b.clone().sub(a);
  const len = d.length();
  m.visible = len > 0.05;
  if (!m.visible) return;
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
  m.scale.set(1, len, 1);
}

/**
 * 吊机作业引导（图层 1，只给玩家看）：源箱黄色外壳和标识、目标位绿色虚影和标识，
 * 吊具到目标的引导线、吊具正下方的铅垂线和落点框（对准后变绿）。
 */
export class CraneGuide {
  private group = new THREE.Group();
  private src = makeMarker(0xffd400);
  private dst = makeMarker(0x22c55e);
  private shell = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glow(0xffd400, 0.3));
  private ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glow(0x22c55e, 0.3));
  private ghostEdges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0x4ade80 }));
  private lineMat = glow(0xffd400, 0.85);
  private line = rod(0.08, this.lineMat);
  private plumb = rod(0.05, glow(0xffffff, 0.7));
  private footMat = glow(0xffffff, 0.9);
  private foot = new THREE.Group();

  constructor(scene: THREE.Scene) {
    const hl = CONTAINER.L / 2, hw = CONTAINER.W / 2;
    for (const [x, z, sx, sz] of [[0, -hw, hl * 2, 0.16], [0, hw, hl * 2, 0.16], [-hl, 0, 0.16, hw * 2], [hl, 0, 0.16, hw * 2]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.08, sz), this.footMat);
      b.position.set(x, 0, z);
      this.foot.add(b);
    }
    this.group.add(this.src.group, this.dst.group, this.shell, this.ghost, this.ghostEdges, this.line, this.plumb, this.foot);
    this.group.traverse((o) => o.layers.set(1));
    this.group.visible = false;
    scene.add(this.group);
  }

  hide(): void {
    this.group.visible = false;
  }

  update(p: GuideParams): void {
    const t = p.time, pulse = 0.5 + 0.5 * Math.sin(t * 5);
    this.group.visible = true;
    const { source: s, target: d, spreader: sp } = p;
    // 源箱：外壳 + 标识（吊起后隐藏）
    this.src.group.visible = this.shell.visible = !p.carrying;
    if (!p.carrying) {
      this.src.group.position.set(s.x, s.y + s.h, s.z);
      this.shell.position.set(s.x, s.y + s.h / 2, s.z);
      this.shell.rotation.y = s.yaw;
      this.shell.scale.set(CONTAINER.L + 0.35, s.h + 0.35, CONTAINER.W + 0.35);
      (this.shell.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.25 * pulse;
      drawLabel(this.src, s.label);
    }
    // 目标位：虚影一直显示，吊起后加标识
    this.dst.group.visible = p.carrying;
    this.dst.group.position.set(d.x, d.y, d.z);
    drawLabel(this.dst, d.label);
    for (const g of [this.ghost, this.ghostEdges]) {
      g.position.set(d.x, d.y + d.h / 2, d.z);
      g.rotation.y = d.yaw;
      g.scale.set(CONTAINER.L, d.h, CONTAINER.W);
    }
    (this.ghost.material as THREE.MeshBasicMaterial).opacity = p.carrying ? 0.2 + 0.25 * pulse : 0.12;
    this.ghostEdges.visible = p.carrying;
    for (const m of [this.src, this.dst]) m.arrow.position.y = 0.6 + Math.sin(t * 3) * 0.5;
    // 引导线、铅垂线、落点框
    const bottom = new THREE.Vector3(sp.x, sp.y - (p.carrying ? d.h : 0), sp.z);
    const goal = p.carrying ? new THREE.Vector3(d.x, d.y, d.z) : new THREE.Vector3(s.x, s.y + s.h, s.z);
    placeRod(this.line, bottom, goal);
    this.lineMat.color.setHex(p.ok ? 0x22c55e : 0xffd400);
    placeRod(this.plumb, new THREE.Vector3(sp.x, p.floorY, sp.z), bottom);
    this.foot.position.set(sp.x, p.floorY + 0.06, sp.z);
    this.foot.rotation.y = sp.yaw;
    this.footMat.color.setHex(p.ok ? 0x22c55e : 0xffffff);
  }
}
