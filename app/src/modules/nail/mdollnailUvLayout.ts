import { FingerType } from './types';

/**
 * MDollnail 対応テクスチャの 4 形状バリエーション
 */
export type MDollnailShape = 'natural' | 'oval' | 'point' | 'square';

/**
 * MDollnail テクスチャパックに含まれるマップ種別
 */
export type MDollnailMapKind = 'maintex' | 'normal' | 'lamemask';

/**
 * 左右の手への割り当てモード
 * - asymmetric: 上段(左手5本)・中段(右手5本)を別マテリアルとして 10 本すべて再現
 * - leftOnly: 上段 5 本のみを左右共通（1 マテリアル）で適用
 * - rightOnly: 中段 5 本のみを左右共通（1 マテリアル）で適用
 */
export type MDollnailHandMode = 'asymmetric' | 'leftOnly' | 'rightOnly';

/**
 * 正規化矩形 (0.0 〜 1.0, 左上原点)
 */
export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MDollnailShapeLayout {
  shape: MDollnailShape;
  /** 上段（左手: 小指→薬指→中指→人差し指→親指）の各指アイランド領域 */
  topRow: Record<FingerType, NormalizedRect>;
  /** 中段（右手: 親指→人差し指→中指→薬指→小指）の各指アイランド領域 */
  bottomRow: Record<FingerType, NormalizedRect>;
}

/**
 * Ryuki ネイルモデルの GLB 実測 UV 範囲（左上原点、flipY=false 準拠）
 * 列順: Thumb(0), Index(1), Middle(2), Ring(3), Little(4)
 */
export interface RyukiFingerUvTarget {
  finger: FingerType;
  /** 表面 (上段) UV 矩形 */
  front: NormalizedRect;
  /** 裏面 (下段) UV 矩形 */
  back: NormalizedRect;
  /** 列全体の領域（背景色塗りつぶし用） */
  column: NormalizedRect;
}

export const RYUKI_FINGER_ORDER: FingerType[] = ['thumb', 'index', 'middle', 'ring', 'little'];

export const RYUKI_UV_TARGETS: Record<FingerType, RyukiFingerUvTarget> = {
  thumb: {
    finger: 'thumb',
    front: { x: 0.0062, y: 0.0204, w: 0.1824, h: 0.4791 },
    back: { x: 0.0224, y: 0.5238, w: 0.1500, h: 0.4688 },
    column: { x: 0.0, y: 0.0, w: 0.2, h: 1.0 }
  },
  index: {
    finger: 'index',
    front: { x: 0.2081, y: 0.0224, w: 0.1817, h: 0.4773 },
    back: { x: 0.2241, y: 0.5250, w: 0.1497, h: 0.4682 },
    column: { x: 0.2, y: 0.0, w: 0.2, h: 1.0 }
  },
  middle: {
    finger: 'middle',
    front: { x: 0.4106, y: 0.0222, w: 0.1818, h: 0.4777 },
    back: { x: 0.4266, y: 0.5251, w: 0.1497, h: 0.4680 },
    column: { x: 0.4, y: 0.0, w: 0.2, h: 1.0 }
  },
  ring: {
    finger: 'ring',
    front: { x: 0.6093, y: 0.0217, w: 0.1823, h: 0.4788 },
    back: { x: 0.6256, y: 0.5249, w: 0.1498, h: 0.4684 },
    column: { x: 0.6, y: 0.0, w: 0.2, h: 1.0 }
  },
  little: {
    finger: 'little',
    front: { x: 0.8092, y: 0.0218, w: 0.1822, h: 0.4786 },
    back: { x: 0.8253, y: 0.5243, w: 0.1501, h: 0.4692 },
    column: { x: 0.8, y: 0.0, w: 0.2, h: 1.0 }
  }
};

/**
 * MDollnail 4 形状（natural / oval / point / square）の正規化 UV アイランド定義
 * 各形状とも横方向座標・根元ラインは共通で、先端方向（y 最小値）が形状に応じて変化する
 */
export const MDOLLNAIL_SHAPE_LAYOUTS: Record<MDollnailShape, MDollnailShapeLayout> = {
  natural: {
    shape: 'natural',
    topRow: {
      little: { x: 0.0215, y: 0.2212, w: 0.1479, h: 0.1914 },
      ring: { x: 0.1895, y: 0.1816, w: 0.1699, h: 0.2319 },
      middle: { x: 0.3809, y: 0.1577, w: 0.1792, h: 0.2563 },
      index: { x: 0.5776, y: 0.1787, w: 0.1743, h: 0.2358 },
      thumb: { x: 0.7754, y: 0.1934, w: 0.2051, h: 0.2168 }
    },
    bottomRow: {
      thumb: { x: 0.0215, y: 0.5737, w: 0.2051, h: 0.2163 },
      index: { x: 0.2500, y: 0.5586, w: 0.1733, h: 0.2358 },
      middle: { x: 0.4409, y: 0.5376, w: 0.1802, h: 0.2563 },
      ring: { x: 0.6411, y: 0.5620, w: 0.1733, h: 0.2319 },
      little: { x: 0.8296, y: 0.6016, w: 0.1489, h: 0.1704 }
    }
  },
  oval: {
    shape: 'oval',
    topRow: {
      little: { x: 0.0215, y: 0.1758, w: 0.1479, h: 0.2368 },
      ring: { x: 0.1895, y: 0.1309, w: 0.1699, h: 0.2827 },
      middle: { x: 0.3809, y: 0.0991, w: 0.1792, h: 0.3149 },
      index: { x: 0.5776, y: 0.1230, w: 0.1743, h: 0.2915 },
      thumb: { x: 0.7754, y: 0.1489, w: 0.2051, h: 0.2612 }
    },
    bottomRow: {
      thumb: { x: 0.0215, y: 0.5288, w: 0.2051, h: 0.2612 },
      index: { x: 0.2500, y: 0.5054, w: 0.1733, h: 0.2891 },
      middle: { x: 0.4409, y: 0.4673, w: 0.1802, h: 0.3267 },
      ring: { x: 0.6411, y: 0.5107, w: 0.1733, h: 0.2832 },
      little: { x: 0.8296, y: 0.5591, w: 0.1489, h: 0.2129 }
    }
  },
  point: {
    shape: 'point',
    topRow: {
      little: { x: 0.0215, y: 0.0889, w: 0.1479, h: 0.3237 },
      ring: { x: 0.1895, y: 0.0186, w: 0.1699, h: 0.3950 },
      middle: { x: 0.3809, y: 0.0000, w: 0.1792, h: 0.4141 },
      index: { x: 0.5776, y: 0.0137, w: 0.1743, h: 0.4009 },
      thumb: { x: 0.7754, y: 0.0078, w: 0.2051, h: 0.4023 }
    },
    bottomRow: {
      thumb: { x: 0.0215, y: 0.3877, w: 0.2051, h: 0.4023 },
      index: { x: 0.2500, y: 0.3931, w: 0.1733, h: 0.4013 },
      middle: { x: 0.4409, y: 0.3798, w: 0.1802, h: 0.4141 },
      ring: { x: 0.6411, y: 0.3979, w: 0.1733, h: 0.3960 },
      little: { x: 0.8296, y: 0.4697, w: 0.1489, h: 0.3023 }
    }
  },
  square: {
    shape: 'square',
    topRow: {
      little: { x: 0.0215, y: 0.1421, w: 0.1479, h: 0.2705 },
      ring: { x: 0.1895, y: 0.0791, w: 0.1699, h: 0.3345 },
      middle: { x: 0.3809, y: 0.0459, w: 0.1792, h: 0.3682 },
      index: { x: 0.5776, y: 0.0742, w: 0.1743, h: 0.3403 },
      thumb: { x: 0.7754, y: 0.0703, w: 0.2051, h: 0.3398 }
    },
    bottomRow: {
      thumb: { x: 0.0215, y: 0.4365, w: 0.2051, h: 0.3535 },
      index: { x: 0.2500, y: 0.4541, w: 0.1733, h: 0.3403 },
      middle: { x: 0.4409, y: 0.4263, w: 0.1802, h: 0.3677 },
      ring: { x: 0.6411, y: 0.4590, w: 0.1733, h: 0.3349 },
      little: { x: 0.8296, y: 0.5122, w: 0.1489, h: 0.2598 }
    }
  }
};

export const MDOLLNAIL_SHAPES: MDollnailShape[] = ['oval', 'natural', 'square', 'point'];

/**
 * 単一セグメント（ファイル名またはフォルダ名）から MDollnail の形状を推定
 */
function matchShapeToken(text: string): MDollnailShape | null {
  const lower = text.toLowerCase();
  if (/(^|[_\-\s/\\])natural([_\-\s./\\]|$)/.test(lower) || lower.includes('natural')) {
    return 'natural';
  }
  if (/(^|[_\-\s/\\])oval([_\-\s./\\]|$)/.test(lower) || lower.includes('oval')) {
    return 'oval';
  }
  if (/(^|[_\-\s/\\])point([_\-\s./\\]|$)/.test(lower) || lower.includes('point')) {
    return 'point';
  }
  if (/(^|[_\-\s/\\])square([_\-\s./\\]|$)/.test(lower) || lower.includes('square')) {
    return 'square';
  }
  return null;
}

/**
 * ファイル名またはアセットパスから MDollnail の形状を推定
 * （ファイル名を優先し、見つからない場合は親フォルダパスから推定）
 */
export function detectMDollnailShape(pathOrFileName: string): MDollnailShape | null {
  const normalized = pathOrFileName.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  if (lastSlash >= 0) {
    const fileOnly = normalized.slice(lastSlash + 1);
    const fromFile = matchShapeToken(fileOnly);
    if (fromFile) return fromFile;
    const dirPart = normalized.slice(0, lastSlash);
    // 深い階層のフォルダ名から優先して探索
    const segments = dirPart.split('/').reverse();
    for (const seg of segments) {
      const fromSeg = matchShapeToken(seg);
      if (fromSeg) return fromSeg;
    }
    return null;
  }
  return matchShapeToken(normalized);
}

/**
 * ファイル名から MDollnail のマップ種別（maintex / normal / lamemask）を推定
 */
export function detectMDollnailMapKind(fileName: string): MDollnailMapKind {
  const lower = fileName.toLowerCase();
  if (lower.includes('normal') || lower.includes('_nrm') || lower.includes('bump')) {
    return 'normal';
  }
  if (lower.includes('lame') || lower.includes('glitter') || lower.includes('mask') || lower.includes('metallic')) {
    return 'lamemask';
  }
  return 'maintex';
}

/**
 * ファイル名が .unitypackage かどうかを判定
 */
export function isUnityPackageFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith('.unitypackage');
}

/**
 * ファイル名から MDollnail 形式らしいファイルかどうかを判定
 */
export function isLikelyMDollnailFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    isUnityPackageFile(lower) ||
    lower.includes('mdoll') ||
    lower.includes('md_nail') ||
    lower.includes('maintex') ||
    lower.includes('lamemask') ||
    detectMDollnailShape(fileName) !== null
  );
}
