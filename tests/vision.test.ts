import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { voteContainerNo, mergeDamages, fuseGate } from '../src/vision/fusion';
import { stripColumns } from '../src/vision/PanoramaStitcher';
import { confuse, observe } from '../src/vision/Recognizer';
import { RecognitionTarget, rectCorners } from '../src/vision/targets';
import { VisionCamera } from '../src/vision/VisionCamera';

/** 在原点处、法线朝 +Z 的 1.3×0.5 标记 */
function target(owner: THREE.Object3D, charHeight = 0.17): RecognitionTarget {
  return {
    id: 't', kind: 'container', text: 'CSQU3054383', owner, ownerId: 'CSQU3054383',
    corners: rectCorners(new THREE.Vector3(), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), 0.65, 0.25),
    normal: new THREE.Vector3(0, 0, 1), charHeight,
  };
}

function camAt(z: number, lookZ = 0): VisionCamera {
  return new VisionCamera('测试', 45, ['container']).mount(new THREE.Vector3(0, 0, z), new THREE.Vector3(0, 0, lookZ));
}

describe('可见性判定', () => {
  const owner = new THREE.Object3D();

  it('正对且距离合适时有成像质量', () => {
    const o = observe(camAt(4), target(owner), null);
    expect(o).not.toBeNull();
    expect(o!.q).toBeGreaterThan(0.5);
    const [x0, y0, x1, y1] = o!.bbox;
    expect(x0).toBeLessThan(0.5);
    expect(x1).toBeGreaterThan(0.5);
    expect(y0).toBeLessThan(0.5);
    expect(y1).toBeGreaterThan(0.5);
  });

  it('背面、相机背对、超出视锥时不可见', () => {
    expect(observe(camAt(-4), target(owner), null)).toBeNull();
    expect(observe(camAt(4, 8), target(owner), null)).toBeNull();
    const cam = new VisionCamera('测试', 45, ['container']).mount(new THREE.Vector3(3, 0, 4), new THREE.Vector3(3, 0, 0));
    expect(observe(cam, target(owner), null)).toBeNull();
  });

  it('太远时字符像素不足，q 为 0', () => {
    const o = observe(camAt(40), target(owner), null);
    expect(o).not.toBeNull();
    expect(o!.q).toBe(0);
  });

  it('中间有遮挡物时不可见', () => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 0, 2);
    wall.updateMatrixWorld();
    expect(observe(camAt(4), target(owner), [wall])).toBeNull();
  });
});

describe('识别融合', () => {
  it('一路误读时投票结果仍正确并通过校验', () => {
    const r = voteContainerNo([
      { cam: '箱首', text: 'CSQU3054383', conf: 0.95 },
      { cam: '箱顶', text: 'CSQU3O54383', conf: 0.82 },
      { cam: '箱尾', text: 'CSQU3054383', conf: 0.93 },
    ])!;
    expect(r.text).toBe('CSQU3054383');
    expect(r.checkOk).toBe(true);
  });

  it('投票失败时回退到校验通过的单路结果', () => {
    const r = voteContainerNo([
      { cam: 'a', text: 'CSQU3054388', conf: 0.9 },
      { cam: 'b', text: 'CSQU3054383', conf: 0.85 },
    ])!;
    expect(r.text).toBe('CSQU3054383');
    expect(r.checkOk).toBe(true);
  });

  it('全部校验失败时标记人工复核', () => {
    const f = fuseGate({
      plates: [{ cam: '箱首', text: '鲁B·12345', conf: 0.9 }],
      containerNos: [{ cam: 'a', text: 'CSQU3054388', conf: 0.9 }],
      damages: [], coveredFaces: new Set(['right', 'roof']), hasContainer: true,
    });
    expect(f.container!.checkOk).toBe(false);
    expect(f.manualReview).toBe(true);
    expect(f.uncoveredFaces).toEqual(['front', 'rear', 'left']);
  });

  it('箱损按 id 去重并合并相机', () => {
    const d = mergeDamages([
      { id: 'd1', text: '右侧 凹陷', conf: 0.9, cam: '箱侧', face: 'right' },
      { id: 'd1', text: '右侧 凹陷', conf: 0.95, cam: '箱首', face: 'right' },
      { id: 'd2', text: '箱顶 锈蚀', conf: 0.8, cam: '箱顶', face: 'roof' },
    ]);
    expect(d.length).toBe(2);
    expect(d[0].cams).toEqual(['箱侧', '箱首']);
    expect(d[0].conf).toBe(0.95);
  });

  it('字符混淆只改一个字符', () => {
    const out = confuse('CSQU3054383', () => 0.5);
    expect(out).not.toBe('CSQU3054383');
    expect([...out].filter((c, i) => c !== 'CSQU3054383'[i]).length).toBe(1);
  });
});

describe('线扫列数换算', () => {
  it('累积小数余量，倒车不产生列', () => {
    let acc = 0, total = 0;
    for (let i = 0; i < 100; i++) {
      const r = stripColumns(acc, 0.05, 0.0185);
      acc = r.acc;
      total += r.n;
    }
    expect(total).toBe(Math.floor(5 / 0.0185));
    expect(stripColumns(0.3, -0.5, 0.0185)).toEqual({ n: 0, acc: 0.3 });
  });

  it('单帧超过窄条宽度时截断', () => {
    expect(stripColumns(0, 2, 0.0185).n).toBe(32);
  });
});
