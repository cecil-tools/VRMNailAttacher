import * as THREE from 'three';
import { VRM } from '@pixiv/three-vrm';
import { FingerId } from '../nail/types';
import { FingerRingConfig, RingBoneSegment, RingTransform } from './types';
import { RingModelLoader } from './RingModelLoader';
import { RingBoneAnalyzer, RingFingerFitInfo } from './RingBoneAnalyzer';

export interface AttachedRing {
  fingerId: FingerId;
  assetId: string;
  assetName: string;
  boneSegment: RingBoneSegment;
  resolvedBoneName: string;
  boneNode: THREE.Object3D;
  anchorNode: THREE.Group;
  offsetNode: THREE.Group;
  modelRoot: THREE.Group;
  baseFitScale: number;
  triangleCount: number;
  fitInfo: RingFingerFitInfo;
}

/**
 * VRM アバターの指ボーン（基節骨 / 中節骨）へ指輪 3D モデルを装着・追従・微調整するマネージャ
 */
export class RingAttacher {
  private attachedMap: Map<FingerId, AttachedRing> = new Map();

  /**
   * 指定した指へ指輪 GLB を自動フィッティングしてアタッチする
   */
  public attachRing(
    vrm: VRM,
    fingerId: FingerId,
    config: FingerRingConfig,
    loader: RingModelLoader,
    envMap: THREE.Texture | null = null
  ): AttachedRing | null {
    // 既存の装着があれば先に解除
    this.detachRing(fingerId);

    if (!config.enabled || !config.assetId) {
      return null;
    }

    const loadedAsset = loader.getCachedAsset(config.assetId);
    if (!loadedAsset) {
      console.warn(`[RingAttacher] Ring asset not loaded in cache: ${config.assetId}`);
      return null;
    }

    const fitInfo = RingBoneAnalyzer.analyzeFingerSegment(vrm, fingerId, config.boneSegment);
    if (!fitInfo) {
      console.warn(`[RingAttacher] Could not detect ring bone for ${fingerId} (${config.boneSegment})`);
      return null;
    }

    const modelRoot = loader.instantiateNormalizedClone(config.assetId, envMap);
    if (!modelRoot) return null;

    const { boneNode, worldPosition, direction, upDirection } = fitInfo;

    // 正規直交基底: +Z=指先方向, +Y=手の甲方向, +X=横幅方向
    const fwd = direction.clone().normalize();
    const up = upDirection.clone().sub(fwd.clone().multiplyScalar(upDirection.dot(fwd))).normalize();
    const sideVec = new THREE.Vector3().crossVectors(up, fwd).normalize();

    const targetBasis = new THREE.Matrix4().makeBasis(sideVec, up, fwd);
    const targetWorldQuat = new THREE.Quaternion().setFromRotationMatrix(targetBasis);

    // ワールド座標での装着基準点（指軸中心 × 基節骨の適切な前後位置）
    const targetWorldPos = worldPosition.clone()
      .addScaledVector(fwd, fitInfo.suggestedForward)
      .addScaledVector(sideVec, fitInfo.suggestedCenterSide)
      .addScaledVector(up, fitInfo.suggestedCenterUp);

    // ボーンローカル空間へ変換
    boneNode.updateWorldMatrix(true, false);
    const localAnchorPos = boneNode.worldToLocal(targetWorldPos.clone());
    const boneWorldQuat = new THREE.Quaternion();
    boneNode.getWorldQuaternion(boneWorldQuat);
    const localAnchorQuat = boneWorldQuat.clone().invert().multiply(targetWorldQuat);

    const anchorNode = new THREE.Group();
    anchorNode.name = `ring_anchor_${fingerId}`;
    anchorNode.position.copy(localAnchorPos);
    anchorNode.quaternion.copy(localAnchorQuat);

    const offsetNode = new THREE.Group();
    offsetNode.name = `ring_offset_${fingerId}`;

    // 指の断面径に対してわずかにフィットする内径倍率（1.02x）
    const baseFitScale = fitInfo.fingerDiameter * 1.02;
    modelRoot.scale.setScalar(baseFitScale);

    offsetNode.add(modelRoot);
    anchorNode.add(offsetNode);
    boneNode.add(anchorNode);

    const attached: AttachedRing = {
      fingerId,
      assetId: config.assetId,
      assetName: loadedAsset.meta.name,
      boneSegment: config.boneSegment,
      resolvedBoneName: fitInfo.resolvedBoneName,
      boneNode,
      anchorNode,
      offsetNode,
      modelRoot,
      baseFitScale,
      triangleCount: loadedAsset.analysis.triangleCount,
      fitInfo,
    };

    this.attachedMap.set(fingerId, attached);
    this.updateTransform(fingerId, config.transform);

    return attached;
  }

  /**
   * 装着済みリングの位置・回転・スケールをリアルタイム更新する
   */
  public updateTransform(fingerId: FingerId, transform: RingTransform): void {
    const attached = this.attachedMap.get(fingerId);
    if (!attached) return;

    const { offsetNode } = attached;

    offsetNode.position.set(
      transform.offsetSide * 0.001,
      transform.offsetHeight * 0.001,
      transform.offsetForward * 0.001
    );

    offsetNode.rotation.set(
      THREE.MathUtils.degToRad(transform.pitch),
      THREE.MathUtils.degToRad(transform.yaw),
      THREE.MathUtils.degToRad(transform.roll)
    );

    const sAll = Math.max(0.1, transform.scaleAll);
    const sRad = Math.max(0.2, transform.scaleRadius);
    const sWid = Math.max(0.2, transform.scaleWidth);
    offsetNode.scale.set(sAll * sRad, sAll * sRad, sAll * sWid);
  }

  /**
   * 指定指のリングを取り外し、クローンされたマテリアルを破棄する
   */
  public detachRing(fingerId: FingerId): void {
    const attached = this.attachedMap.get(fingerId);
    if (!attached) return;

    if (attached.anchorNode.parent) {
      attached.anchorNode.parent.remove(attached.anchorNode);
    }

    // クローンしたマテリアルのみ破棄（共有ジオメトリ・共有テクスチャはキャッシュ側で管理）
    attached.modelRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else if (mesh.material) {
          mesh.material.dispose();
        }
      }
    });

    this.attachedMap.delete(fingerId);
  }

  /**
   * すべての装着リングを取り外す
   */
  public detachAll(): void {
    const ids = Array.from(this.attachedMap.keys());
    for (const id of ids) {
      this.detachRing(id);
    }
  }

  public getAttached(fingerId: FingerId): AttachedRing | undefined {
    return this.attachedMap.get(fingerId);
  }

  public getAllAttached(): Map<FingerId, AttachedRing> {
    return this.attachedMap;
  }

  public getAttachedCount(): number {
    return this.attachedMap.size;
  }

  public getTotalAttachedTriangles(): number {
    let total = 0;
    for (const attached of this.attachedMap.values()) {
      total += attached.triangleCount;
    }
    return total;
  }

  /**
   * カメラフォーカス用に装着リングのワールド座標を取得する
   */
  public getRingWorldPosition(fingerId: FingerId): THREE.Vector3 | null {
    const attached = this.attachedMap.get(fingerId);
    if (!attached) return null;
    attached.offsetNode.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    attached.offsetNode.getWorldPosition(pos);
    return pos;
  }
}
