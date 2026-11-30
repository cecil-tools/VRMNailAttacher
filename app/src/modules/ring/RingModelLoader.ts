import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { RingAssetMeta } from './types';

export interface RingGeometryAnalysis {
  triangleCount: number;
  boundingSize: THREE.Vector3;
  holeAxisVector: THREE.Vector3;
  crestUpVector: THREE.Vector3;
  pivotOffset: THREE.Vector3;
  innerDiameter: number;
  baseQuaternion: THREE.Quaternion;
}

export interface LoadedRingAsset {
  meta: RingAssetMeta;
  baseScene: THREE.Group;
  analysis: RingGeometryAnalysis;
}

/**
 * 3x3 対称行列の最小固有値に対応する固有ベクトルをヤコビ法で求める
 * （リング点群の最小分散方向 = 真のリング穴法線ベクトル）
 */
function smallestEigenvector3x3(
  c00: number,
  c01: number,
  c02: number,
  c11: number,
  c12: number,
  c22: number
): THREE.Vector3 {
  const a = [
    [c00, c01, c02],
    [c01, c11, c12],
    [c02, c12, c22],
  ];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  for (let iter = 0; iter < 30; iter++) {
    // 非対角最大成分を選択
    let p = 0;
    let q = 1;
    let maxOff = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > maxOff) {
      p = 0;
      q = 2;
      maxOff = Math.abs(a[0][2]);
    }
    if (Math.abs(a[1][2]) > maxOff) {
      p = 1;
      q = 2;
      maxOff = Math.abs(a[1][2]);
    }
    if (maxOff < 1e-10) break;

    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0
      ? 1 / (tau + Math.sqrt(1 + tau * tau))
      : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    a[p][p] = app - t * apq;
    a[q][q] = aqq + t * apq;
    a[p][q] = 0;
    a[q][p] = 0;

    for (let r = 0; r < 3; r++) {
      if (r !== p && r !== q) {
        const arp = a[r][p];
        const arq = a[r][q];
        a[r][p] = c * arp - s * arq;
        a[p][r] = a[r][p];
        a[r][q] = s * arp + c * arq;
        a[q][r] = a[r][q];
      }
    }

    for (let r = 0; r < 3; r++) {
      const vrp = v[r][p];
      const vrq = v[r][q];
      v[r][p] = c * vrp - s * vrq;
      v[r][q] = s * vrp + c * vrq;
    }
  }

  let minIdx = 0;
  if (a[1][1] < a[minIdx][minIdx]) minIdx = 1;
  if (a[2][2] < a[minIdx][minIdx]) minIdx = 2;

  return new THREE.Vector3(v[0][minIdx], v[1][minIdx], v[2][minIdx]).normalize();
}

/**
 * Tripo 3D 生成 GLB（3D 空間で傾いて出力されるモデルを含む）および任意の指輪 GLB を読み込み、
 * 3D PCA により真の穴法線・空洞中心・内径・宝石/飾り方向を自動解析・正規化するローダー
 */
export class RingModelLoader {
  private loader: GLTFLoader;
  private cache: Map<string, LoadedRingAsset> = new Map();
  private objectUrls: Set<string> = new Set();

  constructor() {
    this.loader = new GLTFLoader();
  }

  public getCachedAsset(assetId: string): LoadedRingAsset | undefined {
    return this.cache.get(assetId);
  }

  /**
   * プリセット URL または登録済み ObjectURL から指輪 GLB を読み込みキャッシュする
   */
  public async loadAsset(meta: RingAssetMeta): Promise<LoadedRingAsset> {
    const cached = this.cache.get(meta.id);
    if (cached) {
      return cached;
    }

    const gltf = await new Promise<any>((resolve, reject) => {
      this.loader.load(
        meta.url,
        (loaded) => resolve(loaded),
        undefined,
        (error) => reject(error)
      );
    });

    const baseScene: THREE.Group = gltf.scene || new THREE.Group();
    baseScene.updateMatrixWorld(true);

    const analysis = RingModelLoader.analyzeRingGeometry(baseScene);
    const enrichedMeta: RingAssetMeta = {
      ...meta,
      triangleCount: analysis.triangleCount,
    };

    const asset: LoadedRingAsset = {
      meta: enrichedMeta,
      baseScene,
      analysis,
    };

    this.cache.set(meta.id, asset);
    return asset;
  }

  /**
   * ローカルファイル (.glb / .gltf) を読み込み、アセットとして登録する
   */
  public async loadFromFile(file: File): Promise<LoadedRingAsset> {
    const objectUrl = URL.createObjectURL(file);
    this.objectUrls.add(objectUrl);

    const id = `upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const cleanName = file.name.replace(/\.(glb|gltf)$/i, '');

    const meta: RingAssetMeta = {
      id,
      name: cleanName || file.name,
      source: 'upload',
      url: objectUrl,
      fileSizeBytes: file.size,
    };

    try {
      return await this.loadAsset(meta);
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      this.objectUrls.delete(objectUrl);
      throw err;
    }
  }

  /**
   * キャッシュ済みアセットから、
   * 「指穴中心=(0,0,0)」「指穴軸=+Z」「宝石/飾り側=+Y」「内径=1.0m」に正規化された
   * 新規インスタンス（クローン）を生成する
   */
  public instantiateNormalizedClone(
    assetId: string,
    envMap: THREE.Texture | null = null
  ): THREE.Group | null {
    const asset = this.cache.get(assetId);
    if (!asset) return null;

    const clonedScene = asset.baseScene.clone(true);

    // 各メッシュのマテリアルを独立クローンし、ジュエリースタジオ環境マップを適用（テクスチャは共有）
    clonedScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const cloneMaterial = (mat: THREE.Material): THREE.Material => {
          const cloned = mat.clone();
          if (envMap && (cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const stdMat = cloned as THREE.MeshStandardMaterial;
            stdMat.envMap = envMap;
            stdMat.envMapIntensity = 1.65;
            stdMat.needsUpdate = true;
          }
          return cloned;
        };

        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(cloneMaterial);
        } else if (mesh.material) {
          mesh.material = cloneMaterial(mesh.material);
        }
      }
    });

    const { pivotOffset, innerDiameter, baseQuaternion } = asset.analysis;
    const normScale = innerDiameter > 1e-5 ? 1.0 / innerDiameter : 1.0;

    // 階層: normalizedRoot -> orientGroup (穴軸→+Z, 飾り→+Y, 内径1.0正規化) -> clonedScene (-pivotOffset)
    const normalizedRoot = new THREE.Group();
    normalizedRoot.name = `ring_normalized_${assetId}`;

    const orientGroup = new THREE.Group();
    orientGroup.name = 'ring_orient';
    orientGroup.quaternion.copy(baseQuaternion);
    orientGroup.scale.setScalar(normScale);

    clonedScene.position.set(-pivotOffset.x, -pivotOffset.y, -pivotOffset.z);

    orientGroup.add(clonedScene);
    normalizedRoot.add(orientGroup);

    return normalizedRoot;
  }

  /**
   * 読み込んだ GLB の頂点群から 3D PCA で真のリング穴法線・空洞中心・内径・飾り上方向を自動解析する
   */
  public static analyzeRingGeometry(scene: THREE.Object3D): RingGeometryAnalysis {
    scene.updateMatrixWorld(true);

    const points: Array<[number, number, number]> = [];
    let triangleCount = 0;
    const box = new THREE.Box3();
    const v = new THREE.Vector3();

    scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const geom = mesh.geometry;
      if (!geom) return;

      const posAttr = geom.attributes.position as THREE.BufferAttribute | undefined;
      if (!posAttr) return;

      if (geom.index) {
        triangleCount += Math.floor(geom.index.count / 3);
      } else {
        triangleCount += Math.floor(posAttr.count / 3);
      }

      const step = Math.max(1, Math.floor(posAttr.count / 4000));
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        box.expandByPoint(v);
        if (i % step === 0) {
          points.push([v.x, v.y, v.z]);
        }
      }
    });

    if (box.isEmpty() || points.length < 16) {
      return {
        triangleCount,
        boundingSize: new THREE.Vector3(1, 1, 1),
        holeAxisVector: new THREE.Vector3(0, 0, 1),
        crestUpVector: new THREE.Vector3(0, 1, 0),
        pivotOffset: new THREE.Vector3(0, 0, 0),
        innerDiameter: 0.5,
        baseQuaternion: new THREE.Quaternion(),
      };
    }

    const size = new THREE.Vector3();
    const boxCenter = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(boxCenter);
    const maxDim = Math.max(size.x, size.y, size.z, 1e-5);

    // 1. 重心と 3x3 共分散行列から最小分散固有ベクトル（真のリング穴法線 n）を算出
    let mx = 0;
    let my = 0;
    let mz = 0;
    for (let i = 0; i < points.length; i++) {
      mx += points[i][0];
      my += points[i][1];
      mz += points[i][2];
    }
    const invN = 1 / points.length;
    mx *= invN;
    my *= invN;
    mz *= invN;

    let c00 = 0;
    let c01 = 0;
    let c02 = 0;
    let c11 = 0;
    let c12 = 0;
    let c22 = 0;
    for (let i = 0; i < points.length; i++) {
      const dx = points[i][0] - mx;
      const dy = points[i][1] - my;
      const dz = points[i][2] - mz;
      c00 += dx * dx;
      c01 += dx * dy;
      c02 += dx * dz;
      c11 += dy * dy;
      c12 += dy * dz;
      c22 += dz * dz;
    }

    const holeNormal = smallestEigenvector3x3(c00, c01, c02, c11, c12, c22);
    // 向きの一貫性のため、法線成分の符号を安定化（+Z または +X 寄りへ）
    if (holeNormal.z < -0.1 || (Math.abs(holeNormal.z) <= 0.1 && holeNormal.x < 0)) {
      holeNormal.negate();
    }

    // 2. 穴法線 n に直交するリング平面基底 (uAxis, vAxis) へ全頂点を投影
    const refVec = Math.abs(holeNormal.y) < 0.9
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(1, 0, 0);
    const uAxis = new THREE.Vector3().crossVectors(refVec, holeNormal).normalize();
    const vAxis = new THREE.Vector3().crossVectors(holeNormal, uAxis).normalize();

    const projected: Array<{ u: number; v: number; w: number }> = [];
    let uMin = Infinity;
    let uMax = -Infinity;
    let vMin = Infinity;
    let vMax = -Infinity;
    let wMean = 0;

    for (let i = 0; i < points.length; i++) {
      const [px, py, pz] = points[i];
      const pu = px * uAxis.x + py * uAxis.y + pz * uAxis.z;
      const pv = px * vAxis.x + py * vAxis.y + pz * vAxis.z;
      const pw = px * holeNormal.x + py * holeNormal.y + pz * holeNormal.z;
      projected.push({ u: pu, v: pv, w: pw });
      if (pu < uMin) uMin = pu;
      if (pu > uMax) uMax = pu;
      if (pv < vMin) vMin = pv;
      if (pv > vMax) vMax = pv;
      wMean += pw;
    }
    wMean *= invN;

    // 3. リング平面内で 8 方向すべてを頂点に囲まれた「最大内接空洞円（指穴）」を探索
    const bandHalfThickness = maxDim * 0.28;
    const bandSlice = projected.filter((p) => Math.abs(p.w - wMean) <= bandHalfThickness);
    const slicePts = bandSlice.length >= 24 ? bandSlice : projected;

    let bestRadius = 0;
    let bestU = (uMin + uMax) * 0.5;
    let bestV = (vMin + vMax) * 0.5;
    const gridSteps = 21;

    for (let iu = 0; iu < gridSteps; iu++) {
      const uc = uMin + (uMax - uMin) * (0.15 + (0.7 * iu) / (gridSteps - 1));
      for (let iv = 0; iv < gridSteps; iv++) {
        const vc = vMin + (vMax - vMin) * (0.15 + (0.7 * iv) / (gridSteps - 1));

        let minDistSq = Infinity;
        let octantMask = 0;

        for (let k = 0; k < slicePts.length; k++) {
          const du = slicePts[k].u - uc;
          const dv = slicePts[k].v - vc;
          const dSq = du * du + dv * dv;
          if (dSq < minDistSq) minDistSq = dSq;

          const ang = Math.atan2(dv, du);
          const oct = Math.floor(((ang + Math.PI) / (Math.PI * 0.25))) & 7;
          octantMask |= 1 << oct;
        }

        // 8 オクタントすべてにリングのバンド頂点が存在する空洞中心のみ採用
        if (octantMask === 0xff) {
          const r = Math.sqrt(minDistSq);
          if (r > bestRadius) {
            bestRadius = r;
            bestU = uc;
            bestV = vc;
          }
        }
      }
    }

    // 3D 空間上の真の指穴中心座標
    const pivotOffset = new THREE.Vector3()
      .addScaledVector(uAxis, bestU)
      .addScaledVector(vAxis, bestV)
      .addScaledVector(holeNormal, wMean);

    const innerDiameter = bestRadius > maxDim * 0.06
      ? THREE.MathUtils.clamp(bestRadius * 2.0, maxDim * 0.18, maxDim * 0.85)
      : maxDim * 0.48;

    // 4. 空洞中心からリング平面内で最も遠い方向（＝宝石・飾り頂点側）を +Y（背側）として算出
    let farDu = 0;
    let farDv = 1;
    let maxDistSq = -1;
    for (let i = 0; i < projected.length; i++) {
      const du = projected[i].u - bestU;
      const dv = projected[i].v - bestV;
      const dSq = du * du + dv * dv;
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        farDu = du;
        farDv = dv;
      }
    }

    const crestUp = new THREE.Vector3()
      .addScaledVector(uAxis, farDu)
      .addScaledVector(vAxis, farDv);
    if (crestUp.lengthSq() < 1e-6) {
      crestUp.copy(vAxis);
    } else {
      crestUp.normalize();
    }

    // 5. (ringSide, crestUp, holeNormal) -> 正規座標 (+X, +Y, +Z) へ変換する回転クォータニオンを構築
    // 列ベクトルが [ringSide, crestUp, holeNormal] の直交行列 R の転置 R^T が、
    // モデル座標の ringSide->+X, crestUp->+Y, holeNormal->+Z への回転となる
    const ringSide = new THREE.Vector3().crossVectors(crestUp, holeNormal).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(ringSide, crestUp, holeNormal).transpose();
    const baseQuaternion = new THREE.Quaternion().setFromRotationMatrix(rotMat);

    return {
      triangleCount,
      boundingSize: size,
      holeAxisVector: holeNormal,
      crestUpVector: crestUp,
      pivotOffset,
      innerDiameter,
      baseQuaternion,
    };
  }

  /**
   * 破棄処理（キャッシュ済みモデルのジオメトリ・マテリアル・ObjectURL を解放）
   */
  public dispose(): void {
    for (const asset of this.cache.values()) {
      asset.baseScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const disposeMat = (m: THREE.Material) => {
            const std = m as any;
            if (std.map) std.map.dispose();
            if (std.metalnessMap) std.metalnessMap.dispose();
            if (std.roughnessMap) std.roughnessMap.dispose();
            if (std.normalMap) std.normalMap.dispose();
            if (std.emissiveMap) std.emissiveMap.dispose();
            m.dispose();
          };
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach(disposeMat);
          } else if (mesh.material) {
            disposeMat(mesh.material);
          }
        }
      });
    }
    this.cache.clear();

    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls.clear();
  }
}
