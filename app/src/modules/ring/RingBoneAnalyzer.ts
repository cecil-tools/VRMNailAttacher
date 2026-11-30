import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { FingerId, FINGER_DEFINITIONS } from '../nail/types';
import {
  RingBoneSegment,
  RING_BONE_TARGETS,
  FALLBACK_FINGER_DIAMETER,
} from './types';

export interface RingFingerFitInfo {
  fingerId: FingerId;
  segment: RingBoneSegment;
  resolvedBoneName: string;
  boneNode: THREE.Object3D;
  worldPosition: THREE.Vector3;
  direction: THREE.Vector3;      // 指先方向 (+Z)
  upDirection: THREE.Vector3;    // 手の甲方向 (+Y)
  segmentLength: number;         // m
  fingerDiameter: number;        // m（指の断面径）
  suggestedForward: number;      // m（ボーン原点からの推奨位置）
  suggestedCenterSide: number;   // m
  suggestedCenterUp: number;     // m
}

/**
 * VRM 0.x / 1.0 の指ボーン（基節骨 / 中節骨）と SkinnedMesh 頂点群から、
 * 指輪の装着位置（指軸中心）と指の太さ（断面径）を推定する解析器
 */
export class RingBoneAnalyzer {
  public static analyzeFingerSegment(
    vrm: VRM,
    fingerId: FingerId,
    segment: RingBoneSegment
  ): RingFingerFitInfo | null {
    if (!vrm.humanoid) return null;

    const fingerDef = FINGER_DEFINITIONS[fingerId];
    const targetDef = RING_BONE_TARGETS[fingerId][segment];

    // 1. RawBoneNode を最優先で検索
    const candidates = [targetDef.primary, ...targetDef.fallbacks];
    let boneNode: THREE.Object3D | null = null;
    let resolvedBoneName = targetDef.primary;

    for (const name of candidates) {
      const raw = vrm.humanoid.getRawBoneNode(name as VRMHumanBoneName);
      if (raw) {
        boneNode = raw;
        resolvedBoneName = name;
        break;
      }
    }
    if (!boneNode) {
      for (const name of candidates) {
        const norm = vrm.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName);
        if (norm) {
          boneNode = norm;
          resolvedBoneName = name;
          break;
        }
      }
    }
    if (!boneNode) return null;

    vrm.scene.updateMatrixWorld(true);
    boneNode.updateWorldMatrix(true, false);

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    boneNode.getWorldPosition(worldPos);
    boneNode.getWorldQuaternion(worldQuat);

    // 2. 子ボーン位置から指の進行方向とボーン長を算出
    let segmentLength = segment === 'proximal' ? 0.028 : 0.020;
    const dir = new THREE.Vector3();

    let childNode: THREE.Object3D | null = null;
    if (targetDef.child) {
      childNode =
        vrm.humanoid.getRawBoneNode(targetDef.child as VRMHumanBoneName) ||
        vrm.humanoid.getNormalizedBoneNode(targetDef.child as VRMHumanBoneName);
    }

    if (childNode) {
      childNode.updateWorldMatrix(true, false);
      const childPos = new THREE.Vector3();
      childNode.getWorldPosition(childPos);
      dir.subVectors(childPos, worldPos);
      const dist = dir.length();
      if (dist > 0.003) {
        segmentLength = dist;
        dir.normalize();
      }
    }

    // 子ボーンから取得できなかった場合は親ボーン方向でフォールバック
    if (dir.lengthSq() < 0.01 && boneNode.parent) {
      boneNode.parent.updateWorldMatrix(true, false);
      const parentPos = new THREE.Vector3();
      boneNode.parent.getWorldPosition(parentPos);
      dir.subVectors(worldPos, parentPos);
      if (dir.length() > 0.002) {
        dir.normalize();
      }
    }

    if (dir.lengthSq() < 0.01) {
      dir.set(fingerDef.side === 'left' ? 1 : -1, 0, 0);
    }

    // 3. 手の甲方向（+Y）の算出（BoneDetector と整合する方式）
    const handDorsal = new THREE.Vector3(0, 1, 0);
    const handBoneName: VRMHumanBoneName = fingerDef.side === 'left' ? 'leftHand' : 'rightHand';
    const handNode = vrm.humanoid.getRawBoneNode(handBoneName);
    if (handNode) {
      handNode.updateWorldMatrix(true, false);
      const handQuat = new THREE.Quaternion();
      handNode.getWorldQuaternion(handQuat);
      handDorsal.applyQuaternion(handQuat).normalize();
    }

    let upDir: THREE.Vector3;
    if (fingerDef.type === 'thumb') {
      const geomThumbDorsal = fingerDef.side === 'left'
        ? new THREE.Vector3().crossVectors(dir, handDorsal).normalize()
        : new THREE.Vector3().crossVectors(handDorsal, dir).normalize();
      const boneLocalY = new THREE.Vector3(0, 1, 0).applyQuaternion(worldQuat).normalize();
      upDir = boneLocalY.dot(geomThumbDorsal) > 0.5 ? boneLocalY : geomThumbDorsal;
    } else {
      upDir = handDorsal.clone();
    }

    // 正規直交基底
    const fwd = dir.clone().normalize();
    const up = upDir.clone().sub(fwd.clone().multiplyScalar(upDir.dot(fwd))).normalize();
    if (up.lengthSq() < 0.01) {
      up.set(0, 1, 0);
    }
    const sideVec = new THREE.Vector3().crossVectors(up, fwd).normalize();

    // 4. SkinnedMesh 頂点から指断面中心と直径を推定
    const skinnedMeshes: THREE.SkinnedMesh[] = [];
    vrm.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedMeshes.push(obj as THREE.SkinnedMesh);
      }
    });

    const coords: Array<{ fwd: number; up: number; side: number }> = [];
    const tempVec = new THREE.Vector3();
    const boneLocalVec = new THREE.Vector3();
    const worldVec = new THREE.Vector3();
    const relVec = new THREE.Vector3();

    for (const mesh of skinnedMeshes) {
      if (!mesh.skeleton || !mesh.geometry) continue;
      const boneIndex = mesh.skeleton.bones.indexOf(boneNode as THREE.Bone);
      if (boneIndex === -1) continue;

      const posAttr = mesh.geometry.attributes.position;
      const skinIndexAttr = mesh.geometry.attributes.skinIndex;
      const skinWeightAttr = mesh.geometry.attributes.skinWeight;
      if (!posAttr || !skinIndexAttr || !skinWeightAttr) continue;

      const boneInverse = mesh.skeleton.boneInverses[boneIndex];
      const meshToBoneLocal = new THREE.Matrix4().multiplyMatrices(boneInverse, mesh.bindMatrix);

      for (let i = 0; i < posAttr.count; i++) {
        const i0 = skinIndexAttr.getX(i);
        const i1 = skinIndexAttr.getY(i);
        const i2 = skinIndexAttr.getZ(i);
        const i3 = skinIndexAttr.getW(i);
        const w0 = skinWeightAttr.getX(i);
        const w1 = skinWeightAttr.getY(i);
        const w2 = skinWeightAttr.getZ(i);
        const w3 = skinWeightAttr.getW(i);

        if (
          (i0 === boneIndex && w0 > 0.25) ||
          (i1 === boneIndex && w1 > 0.25) ||
          (i2 === boneIndex && w2 > 0.25) ||
          (i3 === boneIndex && w3 > 0.25)
        ) {
          tempVec.fromBufferAttribute(posAttr, i);
          boneLocalVec.copy(tempVec).applyMatrix4(meshToBoneLocal);
          worldVec.copy(boneLocalVec).applyMatrix4(boneNode.matrixWorld);

          relVec.subVectors(worldVec, worldPos);
          coords.push({
            fwd: relVec.dot(fwd),
            up: relVec.dot(up),
            side: relVec.dot(sideVec),
          });
        }
      }
    }

    let fingerDiameter = FALLBACK_FINGER_DIAMETER[fingerDef.type];
    const suggestedForward = segmentLength * 0.42;
    let suggestedCenterSide = 0;
    let suggestedCenterUp = 0;

    if (coords.length >= 8) {
      // リング装着ゾーン（ボーン原点から 22%〜65%）に絞って断面を計測
      const zoneMin = segmentLength * 0.22;
      const zoneMax = segmentLength * 0.65;
      let zoneCoords = coords.filter((c) => c.fwd >= zoneMin && c.fwd <= zoneMax);
      if (zoneCoords.length < 6) {
        zoneCoords = coords;
      }

      let sideMin = Infinity;
      let sideMax = -Infinity;
      let upMin = Infinity;
      let upMax = -Infinity;

      for (const c of zoneCoords) {
        if (c.side < sideMin) sideMin = c.side;
        if (c.side > sideMax) sideMax = c.side;
        if (c.up < upMin) upMin = c.up;
        if (c.up > upMax) upMax = c.up;
      }

      const width = sideMax - sideMin;
      const thickness = upMax - upMin;
      const measuredDiameter = Math.max(width, thickness);
      if (measuredDiameter > 0.005 && measuredDiameter < 0.04) {
        fingerDiameter = THREE.MathUtils.clamp(measuredDiameter, 0.0085, 0.026);
      }

      suggestedCenterSide = (sideMin + sideMax) / 2;
      suggestedCenterUp = (upMin + upMax) / 2;
    }

    return {
      fingerId,
      segment,
      resolvedBoneName,
      boneNode,
      worldPosition: worldPos,
      direction: fwd,
      upDirection: up,
      segmentLength,
      fingerDiameter,
      suggestedForward,
      suggestedCenterSide,
      suggestedCenterUp,
    };
  }
}
