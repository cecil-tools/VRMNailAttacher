import { FingerId, FingerType } from '../nail/types';

export type RingBoneSegment = 'proximal' | 'intermediate';
export type RingHoleAxis = 'x' | 'y' | 'z';
export type RingAssetSource = 'preset' | 'upload';

export interface RingTransform {
  // 位置オフセット (mm 単位)
  offsetForward: number;  // 指先方向 (+) / 根元方向 (-)
  offsetSide: number;     // 左右 (外側 + / 内側 -)
  offsetHeight: number;   // 上下 (手の甲方向 + / 手のひら方向 -)

  // 回転オフセット (度数法 deg)
  pitch: number;          // X軸回転
  yaw: number;            // Y軸回転
  roll: number;           // Z軸回転（指軸まわりの回転）

  // スケール倍率 (1.0 = 自動フィット基準 100%)
  scaleAll: number;       // 全体スケール
  scaleRadius: number;    // リング内径・外径方向 (X/Y)
  scaleWidth: number;     // リング帯幅方向 (Z)
}

export interface RingAssetMeta {
  id: string;
  name: string;
  nameKey?: string;
  source: RingAssetSource;
  url: string;
  previewUrl?: string;
  triangleCount?: number;
  fileSizeBytes?: number;
}

export interface FingerRingConfig {
  enabled: boolean;
  assetId: string | null;
  boneSegment: RingBoneSegment;
  transform: RingTransform;
}

export interface RingBoneTargetDef {
  primary: string;
  child?: string;
  fallbacks: string[];
}

export const RING_BONE_TARGETS: Record<FingerId, Record<RingBoneSegment, RingBoneTargetDef>> = {
  leftThumb: {
    proximal: { primary: 'leftThumbProximal', child: 'leftThumbDistal', fallbacks: ['leftThumbMetacarpal'] },
    intermediate: { primary: 'leftThumbDistal', fallbacks: ['leftThumbProximal'] },
  },
  leftIndex: {
    proximal: { primary: 'leftIndexProximal', child: 'leftIndexIntermediate', fallbacks: ['leftIndexIntermediate'] },
    intermediate: { primary: 'leftIndexIntermediate', child: 'leftIndexDistal', fallbacks: ['leftIndexProximal'] },
  },
  leftMiddle: {
    proximal: { primary: 'leftMiddleProximal', child: 'leftMiddleIntermediate', fallbacks: ['leftMiddleIntermediate'] },
    intermediate: { primary: 'leftMiddleIntermediate', child: 'leftMiddleDistal', fallbacks: ['leftMiddleProximal'] },
  },
  leftRing: {
    proximal: { primary: 'leftRingProximal', child: 'leftRingIntermediate', fallbacks: ['leftRingIntermediate'] },
    intermediate: { primary: 'leftRingIntermediate', child: 'leftRingDistal', fallbacks: ['leftRingProximal'] },
  },
  leftLittle: {
    proximal: { primary: 'leftLittleProximal', child: 'leftLittleIntermediate', fallbacks: ['leftLittleIntermediate'] },
    intermediate: { primary: 'leftLittleIntermediate', child: 'leftLittleDistal', fallbacks: ['leftLittleProximal'] },
  },
  rightThumb: {
    proximal: { primary: 'rightThumbProximal', child: 'rightThumbDistal', fallbacks: ['rightThumbMetacarpal'] },
    intermediate: { primary: 'rightThumbDistal', fallbacks: ['rightThumbProximal'] },
  },
  rightIndex: {
    proximal: { primary: 'rightIndexProximal', child: 'rightIndexIntermediate', fallbacks: ['rightIndexIntermediate'] },
    intermediate: { primary: 'rightIndexIntermediate', child: 'rightIndexDistal', fallbacks: ['rightIndexProximal'] },
  },
  rightMiddle: {
    proximal: { primary: 'rightMiddleProximal', child: 'rightMiddleIntermediate', fallbacks: ['rightMiddleIntermediate'] },
    intermediate: { primary: 'rightMiddleIntermediate', child: 'rightMiddleDistal', fallbacks: ['rightMiddleProximal'] },
  },
  rightRing: {
    proximal: { primary: 'rightRingProximal', child: 'rightRingIntermediate', fallbacks: ['rightRingIntermediate'] },
    intermediate: { primary: 'rightRingIntermediate', child: 'rightRingDistal', fallbacks: ['rightRingProximal'] },
  },
  rightLittle: {
    proximal: { primary: 'rightLittleProximal', child: 'rightLittleIntermediate', fallbacks: ['rightLittleIntermediate'] },
    intermediate: { primary: 'rightLittleIntermediate', child: 'rightLittleDistal', fallbacks: ['rightLittleProximal'] },
  },
};

export const FALLBACK_FINGER_DIAMETER: Record<FingerType, number> = {
  thumb: 0.017,
  index: 0.0145,
  middle: 0.015,
  ring: 0.014,
  little: 0.012,
};

export function createPresetRings(): RingAssetMeta[] {
  const base = process.env.BASE_URL || '/';
  return [
    {
      id: 'simple_silver_ring',
      name: 'シンプルシルバーリング',
      nameKey: 'ringPanel.presets.simpleSilver',
      source: 'preset',
      url: `${base}models/ring/simple_silver_ring/model.glb`,
      previewUrl: `${base}models/ring/simple_silver_ring/preview.png`,
      triangleCount: 1536,
    },
  ];
}

export function createDefaultRingTransform(): RingTransform {
  return {
    offsetForward: 0,
    offsetSide: 0,
    offsetHeight: 0,
    pitch: 0,
    yaw: 0,
    roll: 0,
    scaleAll: 1.0,
    scaleRadius: 1.0,
    scaleWidth: 1.0,
  };
}

export function cloneRingTransform(t: RingTransform): RingTransform {
  return { ...t };
}

export function createDefaultFingerRingConfig(): FingerRingConfig {
  return {
    enabled: false,
    assetId: null,
    boneSegment: 'proximal',
    transform: createDefaultRingTransform(),
  };
}
