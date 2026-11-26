import * as THREE from 'three';
import { formatContainerNo } from '../data/iso6346';
import { box, mat, UI_FONT } from '../core/util';
import { GateRecord, fmtTime } from '../task/TaskLog';

const W = 1024, H = 576;

/** 通道旁的 LED 显示屏（场景内 CanvasTexture） */
export class GateDisplay {
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;

  constructor(anchor: THREE.Object3D, private laneName: string) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    anchor.add(box(2.6, 1.55, 0.12, mat(0x22272d, { metal: 0.5 }), 0, -0.775, -0.07));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.35), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }));
    anchor.add(screen);
    this.idle();
  }

  private header(status: string, color: string): void {
    const g = this.g;
    g.fillStyle = '#04101d';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#0d3b66';
    g.fillRect(0, 0, W, 78);
    g.font = `bold 40px ${UI_FONT}`;
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.fillText(this.laneName, 24, 40);
    g.fillStyle = color;
    g.textAlign = 'right';
    g.fillText(status, W - 24, 40);
    g.textAlign = 'left';
  }

  private line(y: number, k: string, v: string, color = '#ffffff'): void {
    const g = this.g;
    g.font = `34px ${UI_FONT}`;
    g.fillStyle = '#8fb3d1';
    g.fillText(k, 28, y);
    g.font = `bold 38px Menlo, ${UI_FONT}`;
    g.fillStyle = color;
    g.fillText(v, 190, y);
  }

  idle(): void {
    this.header('待机', '#9fb3c8');
    this.g.font = `bold 64px ${UI_FONT}`;
    this.g.fillStyle = '#6fcf97';
    this.g.textAlign = 'center';
    this.g.fillText('智能闸口 · 自动识别', W / 2, 260);
    this.g.font = `36px ${UI_FONT}`;
    this.g.fillStyle = '#9fb3c8';
    this.g.fillText('请按导向驶入通道，停车线前停车', W / 2, 350);
    this.g.textAlign = 'left';
    this.tex.needsUpdate = true;
  }

  scanning(plate: string, no: string): void {
    this.header('识别中…', '#ffd166');
    this.line(140, '车牌', plate || '—');
    this.line(200, '箱号', no || '—');
    this.g.font = `32px ${UI_FONT}`;
    this.g.fillStyle = '#9fb3c8';
    this.g.fillText('箱首 / 箱顶 / 箱侧 / 箱尾 摄像头工作中，请减速慢行', 28, 300);
    this.tex.needsUpdate = true;
  }

  result(rec: GateRecord, pano: HTMLCanvasElement): void {
    const f = rec.fusion;
    this.header(f.manualReview ? '人工复核 · 放行' : '识别完成 · 放行', f.manualReview ? '#ffb36b' : '#6fcf97');
    this.line(128, '时间', fmtTime(rec.time));
    this.line(180, '车牌', f.plate ? f.plate.text : '未识别', f.plate ? '#ffd166' : '#ff8c69');
    if (f.container) {
      this.line(232, '箱号', `${formatContainerNo(f.container.text)}  ${rec.sizeType ?? ''}`, f.container.checkOk ? '#ffffff' : '#ff8c69');
    } else {
      this.line(232, '箱号', rec.hasContainer ? '未识别' : '空车', rec.hasContainer ? '#ff8c69' : '#9fb3c8');
    }
    const dmg = f.damages.length ? f.damages.map((d) => d.text).join('；') : '无';
    this.g.font = `30px ${UI_FONT}`;
    this.g.fillStyle = '#8fb3d1';
    this.g.fillText('箱损', 28, 286);
    this.g.fillStyle = f.damages.length ? '#ff8c69' : '#6fcf97';
    this.g.fillText(dmg.length > 34 ? `${dmg.slice(0, 34)}…` : dmg, 190, 286);
    // 侧面全景
    const ph = 200, pw = Math.min(W - 56, (pano.width / pano.height) * ph);
    this.g.strokeStyle = '#2a4258';
    this.g.strokeRect(27, 335, W - 54, ph + 2);
    this.g.drawImage(pano, 28 + (W - 56 - pw) / 2, 336, pw, ph);
    this.tex.needsUpdate = true;
  }
}
