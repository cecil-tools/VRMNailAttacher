import {
  MDollnailShape,
  MDollnailHandMode,
  MDOLLNAIL_SHAPE_LAYOUTS,
  RYUKI_FINGER_ORDER,
  RYUKI_UV_TARGETS,
  NormalizedRect
} from './mdollnailUvLayout';
import { FingerType } from './types';

export interface MDollnailConvertOptions {
  shape: MDollnailShape;
  handMode: MDollnailHandMode;
  swapHands?: boolean;
  /** 各爪アイランドの拡大率 (既定 1.0, 範囲 0.85 〜 1.25) */
  scale?: number;
  /** 縦方向オフセット比率 (既定 0.0, 負で先端側・正で根元側へ移動) */
  offsetY?: number;
  /** 出力テクスチャの解像度 (既定 1024) */
  outputSize?: number;
  /** ラメマスク適用時の輝き強度 (0.0 〜 1.0, 既定 0.4) */
  lameStrength?: number;
}

export interface MDollnailConvertedTextureSet {
  /** 左手（または左右共通）のベースカラー DataURL（Ryuki UV 形式） */
  leftDataUrl: string;
  /** 右手専用のベースカラー DataURL（asymmetric 時のみ設定） */
  rightDataUrl?: string;
  /** 左手（または左右共通）のノーマルマップ DataURL */
  leftNormalDataUrl?: string;
  /** 右手専用のノーマルマップ DataURL */
  rightNormalDataUrl?: string;
  /** 左手（または左右共通）の ORM (Roughness/Metalness) マップ DataURL */
  leftOrmDataUrl?: string;
  /** 右手専用の ORM マップ DataURL */
  rightOrmDataUrl?: string;
  /** UI 一覧用の軽量サムネイル DataURL */
  thumbnailDataUrl: string;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/**
 * File または DataURL から HTMLImageElement を非同期ロード
 */
export function loadImageElement(source: File | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    let objectUrl: string | null = null;
    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('画像の読み込みに失敗しました。対応形式（PNG / JPEG / WebP）か確認してください。'));
    };

    if (typeof source === 'string') {
      img.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    }
  });
}

/**
 * MDollnail 対応テクスチャ（maintex / normal / lamemask）を
 * VRMNailAttacher の Ryuki UV レイアウトへ変換するクライアントサイド変換エンジン
 */
export class MDollnailTextureConverter {
  /**
   * 画像ソースから Ryuki UV 互換テクスチャセットを生成
   */
  public static convert(
    mainTexImg: HTMLImageElement,
    options: MDollnailConvertOptions,
    normalImg?: HTMLImageElement | null,
    lameMaskImg?: HTMLImageElement | null
  ): MDollnailConvertedTextureSet {
    const outputSize = options.outputSize ?? 1024;
    const scale = options.scale ?? 1.0;
    const offsetY = options.offsetY ?? 0.0;
    const swapHands = options.swapHands ?? false;
    const lameStrength = options.lameStrength ?? 0.4;

    const layout = MDOLLNAIL_SHAPE_LAYOUTS[options.shape];
    const primaryRow = swapHands ? layout.bottomRow : layout.topRow;
    const secondaryRow = swapHands ? layout.topRow : layout.bottomRow;

    const bgColor = this.detectBackgroundColor(mainTexImg);

    // 1. ベースカラー変換
    let leftCanvas: HTMLCanvasElement;
    let rightCanvas: HTMLCanvasElement | null = null;

    if (options.handMode === 'asymmetric') {
      leftCanvas = this.renderColorSheet(mainTexImg, primaryRow, bgColor, outputSize, scale, offsetY);
      rightCanvas = this.renderColorSheet(mainTexImg, secondaryRow, bgColor, outputSize, scale, offsetY);
    } else if (options.handMode === 'rightOnly') {
      leftCanvas = this.renderColorSheet(mainTexImg, secondaryRow, bgColor, outputSize, scale, offsetY);
    } else {
      leftCanvas = this.renderColorSheet(mainTexImg, primaryRow, bgColor, outputSize, scale, offsetY);
    }

    // 2. ラメマスク変換（任意）
    let leftOrmDataUrl: string | undefined;
    let rightOrmDataUrl: string | undefined;
    if (lameMaskImg) {
      if (options.handMode === 'asymmetric') {
        const leftLameMask = this.renderLameMaskSheet(lameMaskImg, primaryRow, outputSize, scale, offsetY);
        const rightLameMask = this.renderLameMaskSheet(lameMaskImg, secondaryRow, outputSize, scale, offsetY);
        if (lameStrength > 0) {
          this.applySubtleLameSparkle(leftCanvas, leftLameMask, lameStrength);
          if (rightCanvas) {
            this.applySubtleLameSparkle(rightCanvas, rightLameMask, lameStrength);
          }
        }
        leftOrmDataUrl = this.buildOrmFromLameMask(leftLameMask, lameStrength).toDataURL('image/png');
        rightOrmDataUrl = this.buildOrmFromLameMask(rightLameMask, lameStrength).toDataURL('image/png');
      } else {
        const row = options.handMode === 'rightOnly' ? secondaryRow : primaryRow;
        const lameMask = this.renderLameMaskSheet(lameMaskImg, row, outputSize, scale, offsetY);
        if (lameStrength > 0) {
          this.applySubtleLameSparkle(leftCanvas, lameMask, lameStrength);
        }
        leftOrmDataUrl = this.buildOrmFromLameMask(lameMask, lameStrength).toDataURL('image/png');
      }
    }

    // 3. ノーマルマップ変換（任意）
    let leftNormalDataUrl: string | undefined;
    let rightNormalDataUrl: string | undefined;
    if (normalImg) {
      const normalSize = Math.min(outputSize, 1024);
      if (options.handMode === 'asymmetric') {
        leftNormalDataUrl = this.renderNormalSheet(normalImg, primaryRow, normalSize, scale, offsetY).toDataURL('image/png');
        rightNormalDataUrl = this.renderNormalSheet(normalImg, secondaryRow, normalSize, scale, offsetY).toDataURL('image/png');
      } else {
        const row = options.handMode === 'rightOnly' ? secondaryRow : primaryRow;
        leftNormalDataUrl = this.renderNormalSheet(normalImg, row, normalSize, scale, offsetY).toDataURL('image/png');
      }
    }

    // 4. サムネイル生成（一覧表示用に 256x256 へ軽量化）
    const thumbnailDataUrl = this.createThumbnail(leftCanvas, rightCanvas);

    return {
      leftDataUrl: leftCanvas.toDataURL('image/png'),
      rightDataUrl: rightCanvas ? rightCanvas.toDataURL('image/png') : undefined,
      leftNormalDataUrl,
      rightNormalDataUrl,
      leftOrmDataUrl,
      rightOrmDataUrl,
      thumbnailDataUrl
    };
  }

  /**
   * ソース画像右上の空き領域から背景色をサンプリング
   */
  private static detectBackgroundColor(img: HTMLImageElement): RgbColor & { isTransparent: boolean } {
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 4;
    sampleCanvas.height = 4;
    const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { r: 0, g: 0, b: 0, isTransparent: false };

    // 右上隅付近（左上は MD nail ロゴがあるため避ける）
    const sx = Math.max(0, img.naturalWidth - 16);
    ctx.drawImage(img, sx, 4, 4, 4, 0, 0, 4, 4);
    const data = ctx.getImageData(0, 0, 4, 4).data;
    if (data[3] < 20) {
      return { r: 0, g: 0, b: 0, isTransparent: true };
    }
    return { r: data[0], g: data[1], b: data[2], isTransparent: false };
  }

  /**
   * 片手分（5 本の指）をベースカラー Ryuki UV シートとして描画
   */
  private static renderColorSheet(
    srcImg: HTMLImageElement,
    rowRects: Record<FingerType, NormalizedRect>,
    bgColor: RgbColor & { isTransparent: boolean },
    outputSize: number,
    scale: number,
    offsetY: number
  ): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = outputSize;
    canvas.height = outputSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return canvas;

    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(0, 0, outputSize, outputSize);

    for (const finger of RYUKI_FINGER_ORDER) {
      const srcRect = rowRects[finger];
      const dst = RYUKI_UV_TARGETS[finger];

      const tileW = Math.max(16, Math.round(dst.column.w * outputSize));
      const tileH = Math.max(16, Math.round(outputSize * 0.52));

      // ソース領域から微調整（scale / offsetY）を加味してクロップ抽出
      const { tileCanvas, avgColor } = this.extractAndBleedColorTile(
        srcImg,
        srcRect,
        bgColor,
        tileW,
        tileH,
        scale,
        offsetY
      );

      // 列全体を爪の平均ベース色で塗りつぶす（裏面 UV・余白の黒縁防止）
      const colX = Math.floor(dst.column.x * outputSize);
      const colW = Math.ceil(dst.column.w * outputSize);
      ctx.fillStyle = `rgb(${avgColor.r}, ${avgColor.g}, ${avgColor.b})`;
      ctx.fillRect(colX, 0, colW, outputSize);

      // 裏面領域にわずかな暗めグラデーションを付けて自然な厚みを演出
      const backGrad = ctx.createLinearGradient(0, outputSize * 0.5, 0, outputSize);
      const darkR = Math.max(0, Math.round(avgColor.r * 0.85));
      const darkG = Math.max(0, Math.round(avgColor.g * 0.85));
      const darkB = Math.max(0, Math.round(avgColor.b * 0.85));
      backGrad.addColorStop(0, `rgb(${avgColor.r}, ${avgColor.g}, ${avgColor.b})`);
      backGrad.addColorStop(1, `rgb(${darkR}, ${darkG}, ${darkB})`);
      ctx.fillStyle = backGrad;
      ctx.fillRect(colX, Math.floor(outputSize * 0.5), colW, Math.ceil(outputSize * 0.5));

      // 表面 UV 範囲へ少しゆとり（各辺 +1.2% のブリード）を持たせて配置
      const padX = dst.front.w * 0.04;
      const padY = dst.front.h * 0.025;
      const dx = (dst.front.x - padX) * outputSize;
      const dy = (dst.front.y - padY) * outputSize;
      const dw = (dst.front.w + padX * 2) * outputSize;
      const dh = (dst.front.h + padY * 2) * outputSize;

      ctx.save();
      ctx.beginPath();
      ctx.rect(colX, 0, colW, Math.floor(outputSize * 0.51));
      ctx.clip();
      ctx.drawImage(tileCanvas, dx, dy, dw, dh);
      ctx.restore();
    }

    return canvas;
  }

  /**
   * 1 本分の爪画像を抽出し、外周背景を境界フラッドフィルで検出してエッジブリード（色拡張）を実施
   * 内部の黒デザインを壊さず、外周の黒フチ・隣接爪の角混入を除去する
   */
  private static extractAndBleedColorTile(
    srcImg: HTMLImageElement,
    srcRect: NormalizedRect,
    bgColor: RgbColor & { isTransparent: boolean },
    tileW: number,
    tileH: number,
    scale: number,
    offsetY: number
  ): { tileCanvas: HTMLCanvasElement; avgColor: RgbColor } {
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = tileW;
    tileCanvas.height = tileH;
    const ctx = tileCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { tileCanvas, avgColor: { r: 220, g: 220, b: 220 } };
    }

    const imgW = srcImg.naturalWidth;
    const imgH = srcImg.naturalHeight;

    // scale > 1.0 で拡大（ソース枠を狭める）、offsetY で上下シフト
    const effW = srcRect.w / scale;
    const effH = srcRect.h / scale;
    const cx = srcRect.x + srcRect.w * 0.5;
    const cy = srcRect.y + srcRect.h * 0.5 + offsetY * srcRect.h;

    const sx = Math.max(0, (cx - effW * 0.5) * imgW);
    const sy = Math.max(0, (cy - effH * 0.5) * imgH);
    const sw = Math.min(imgW - sx, effW * imgW);
    const sh = Math.min(imgH - sy, effH * imgH);

    ctx.clearRect(0, 0, tileW, tileH);
    ctx.drawImage(srcImg, sx, sy, sw, sh, 0, 0, tileW, tileH);

    const imgData = ctx.getImageData(0, 0, tileW, tileH);
    const data = imgData.data;
    const total = tileW * tileH;

    // 1. 外周（4辺）に接する背景ピクセルを BFS でマーキング
    const isBg = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const matchesBackground = (idx: number): boolean => {
      const p = idx * 4;
      const a = data[p + 3];
      if (a < 24) return true;
      if (bgColor.isTransparent) return false;
      const dr = Math.abs(data[p] - bgColor.r);
      const dg = Math.abs(data[p + 1] - bgColor.g);
      const db = Math.abs(data[p + 2] - bgColor.b);
      return dr <= 18 && dg <= 18 && db <= 18;
    };

    const enqueueIfBg = (x: number, y: number) => {
      const idx = y * tileW + x;
      if (isBg[idx] === 0 && matchesBackground(idx)) {
        isBg[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < tileW; x++) {
      enqueueIfBg(x, 0);
      enqueueIfBg(x, tileH - 1);
    }
    for (let y = 0; y < tileH; y++) {
      enqueueIfBg(0, y);
      enqueueIfBg(tileW - 1, y);
    }

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % tileW;
      const y = (idx - x) / tileW;
      if (x > 0) enqueueIfBg(x - 1, y);
      if (x + 1 < tileW) enqueueIfBg(x + 1, y);
      if (y > 0) enqueueIfBg(x, y - 1);
      if (y + 1 < tileH) enqueueIfBg(x, y + 1);
    }

    // 2. 中心部から連結した爪本体（最大前景コンポーネント）のみを前景として残し、
    //    point 形状などで隅に入り込んだ隣接爪の欠片や浮遊ドットを除去
    const isNailBody = new Uint8Array(total);
    const seedX = Math.floor(tileW * 0.5);
    const seedY = Math.floor(tileH * 0.58);
    let seedIdx = seedY * tileW + seedX;
    if (isBg[seedIdx] === 1) {
      // 中心がたまたま背景だった場合は周辺から最初の前景を探す
      outer: for (let r = 1; r < Math.min(tileW, tileH) * 0.35; r += 2) {
        for (let dy = -r; dy <= r; dy += r) {
          for (let dx = -r; dx <= r; dx += r) {
            const nx = Math.min(tileW - 1, Math.max(0, seedX + dx));
            const ny = Math.min(tileH - 1, Math.max(0, seedY + dy));
            const cand = ny * tileW + nx;
            if (isBg[cand] === 0) {
              seedIdx = cand;
              break outer;
            }
          }
        }
      }
    }

    if (isBg[seedIdx] === 0) {
      let bHead = 0;
      let bTail = 0;
      isNailBody[seedIdx] = 1;
      queue[bTail++] = seedIdx;
      while (bHead < bTail) {
        const idx = queue[bHead++];
        const x = idx % tileW;
        const y = (idx - x) / tileW;
        const neighbors = [
          x > 0 ? idx - 1 : -1,
          x + 1 < tileW ? idx + 1 : -1,
          y > 0 ? idx - tileW : -1,
          y + 1 < tileH ? idx + tileW : -1
        ];
        for (let n = 0; n < 4; n++) {
          const nIdx = neighbors[n];
          if (nIdx >= 0 && isBg[nIdx] === 0 && isNailBody[nIdx] === 0) {
            isNailBody[nIdx] = 1;
            queue[bTail++] = nIdx;
          }
        }
      }
    } else {
      // フォールバック: 前景判定に失敗したら全面を爪本体とみなす
      isNailBody.fill(1);
    }

    // 3. 輪郭のアンチエイリアス黒フチ（2px）を内側へ軽く削ってから外周へ色拡張（エッジブリード）
    const solid = new Uint8Array(isNailBody);
    for (let pass = 0; pass < 2; pass++) {
      const next = new Uint8Array(solid);
      for (let y = 1; y < tileH - 1; y++) {
        for (let x = 1; x < tileW - 1; x++) {
          const idx = y * tileW + x;
          if (
            solid[idx] === 1 &&
            (solid[idx - 1] === 0 ||
              solid[idx + 1] === 0 ||
              solid[idx - tileW] === 0 ||
              solid[idx + tileW] === 0)
          ) {
            next[idx] = 0;
          }
        }
      }
      solid.set(next);
    }

    // 爪本体の平均ベース色を算出（裏面塗りつぶし用）
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    for (let i = 0; i < total; i++) {
      if (solid[i] === 1) {
        const p = i * 4;
        sumR += data[p];
        sumG += data[p + 1];
        sumB += data[p + 2];
        count++;
      }
    }
    const avgColor: RgbColor = count > 0
      ? {
          r: Math.round(sumR / count),
          g: Math.round(sumG / count),
          b: Math.round(sumB / count)
        }
      : { r: 220, g: 220, b: 220 };

    // 4. 多段 BFS ダイレーションで外周ピクセルへ最も近い爪本体の色を拡張（黒縁完全除去）
    const filled = new Uint8Array(solid);
    let dHead = 0;
    let dTail = 0;
    for (let i = 0; i < total; i++) {
      if (filled[i] === 1) {
        data[i * 4 + 3] = 255;
        queue[dTail++] = i;
      }
    }

    while (dHead < dTail) {
      const idx = queue[dHead++];
      const x = idx % tileW;
      const y = (idx - x) / tileW;
      const srcP = idx * 4;
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x + 1 < tileW ? idx + 1 : -1,
        y > 0 ? idx - tileW : -1,
        y + 1 < tileH ? idx + tileW : -1
      ];
      for (let n = 0; n < 4; n++) {
        const nIdx = neighbors[n];
        if (nIdx >= 0 && filled[nIdx] === 0) {
          filled[nIdx] = 1;
          const dstP = nIdx * 4;
          data[dstP] = data[srcP];
          data[dstP + 1] = data[srcP + 1];
          data[dstP + 2] = data[srcP + 2];
          data[dstP + 3] = 255;
          queue[dTail++] = nIdx;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return { tileCanvas, avgColor };
  }

  /**
   * ノーマルマップを Ryuki UV レイアウトへ変換（背景・裏面はフラット法線 #8080ff）
   */
  private static renderNormalSheet(
    normalImg: HTMLImageElement,
    rowRects: Record<FingerType, NormalizedRect>,
    outputSize: number,
    scale: number,
    offsetY: number
  ): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = outputSize;
    canvas.height = outputSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return canvas;

    // フラットなタンジェント空間法線 (0.5, 0.5, 1.0)
    ctx.fillStyle = 'rgb(128, 128, 255)';
    ctx.fillRect(0, 0, outputSize, outputSize);

    const imgW = normalImg.naturalWidth;
    const imgH = normalImg.naturalHeight;

    for (const finger of RYUKI_FINGER_ORDER) {
      const srcRect = rowRects[finger];
      const dst = RYUKI_UV_TARGETS[finger];

      const effW = srcRect.w / scale;
      const effH = srcRect.h / scale;
      const cx = srcRect.x + srcRect.w * 0.5;
      const cy = srcRect.y + srcRect.h * 0.5 + offsetY * srcRect.h;

      const sx = Math.max(0, (cx - effW * 0.5) * imgW);
      const sy = Math.max(0, (cy - effH * 0.5) * imgH);
      const sw = Math.min(imgW - sx, effW * imgW);
      const sh = Math.min(imgH - sy, effH * imgH);

      const dx = dst.front.x * outputSize;
      const dy = dst.front.y * outputSize;
      const dw = dst.front.w * outputSize;
      const dh = dst.front.h * outputSize;

      // 爪輪郭に沿った角丸楕円クリップで周囲の余計なノーマル混入を防止
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(dx + dw * 0.5, dy + dh * 0.5, dw * 0.49, dh * 0.49, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(normalImg, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.restore();
    }

    return canvas;
  }

  /**
   * ラメマスクを Ryuki UV レイアウトへ変換（白=ラメ領域、黒=通常領域）
   */
  private static renderLameMaskSheet(
    lameImg: HTMLImageElement,
    rowRects: Record<FingerType, NormalizedRect>,
    outputSize: number,
    scale: number,
    offsetY: number
  ): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = outputSize;
    canvas.height = outputSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return canvas;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, outputSize, outputSize);

    const imgW = lameImg.naturalWidth;
    const imgH = lameImg.naturalHeight;

    for (const finger of RYUKI_FINGER_ORDER) {
      const srcRect = rowRects[finger];
      const dst = RYUKI_UV_TARGETS[finger];

      const effW = srcRect.w / scale;
      const effH = srcRect.h / scale;
      const cx = srcRect.x + srcRect.w * 0.5;
      const cy = srcRect.y + srcRect.h * 0.5 + offsetY * srcRect.h;

      const sx = Math.max(0, (cx - effW * 0.5) * imgW);
      const sy = Math.max(0, (cy - effH * 0.5) * imgH);
      const sw = Math.min(imgW - sx, effW * imgW);
      const sh = Math.min(imgH - sy, effH * imgH);

      const dx = dst.front.x * outputSize;
      const dy = dst.front.y * outputSize;
      const dw = dst.front.w * outputSize;
      const dh = dst.front.h * outputSize;

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(dx + dw * 0.5, dy + dh * 0.5, dw * 0.49, dh * 0.49, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(lameImg, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.restore();
    }

    return canvas;
  }

  /**
   * ラメマスク領域へ繊細な微細グリッター光彩を合成（MToon でもラメ感が視認できるように）
   */
  private static applySubtleLameSparkle(
    colorCanvas: HTMLCanvasElement,
    lameMaskCanvas: HTMLCanvasElement,
    strength: number
  ): void {
    const w = colorCanvas.width;
    const h = colorCanvas.height;
    const cCtx = colorCanvas.getContext('2d', { willReadFrequently: true });
    const mCtx = lameMaskCanvas.getContext('2d', { willReadFrequently: true });
    if (!cCtx || !mCtx) return;

    const cData = cCtx.getImageData(0, 0, w, h);
    const mData = mCtx.getImageData(0, 0, w, h).data;
    const pixels = cData.data;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const maskVal = mData[idx] / 255;
        if (maskVal < 0.25) continue;

        // 再現可能な決定的ハッシュによる微細グリッター粒生成
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const rnd = hash - Math.floor(hash);
        if (rnd > 0.945) {
          const boost = ((rnd - 0.945) / 0.055) * maskVal * strength * 125;
          pixels[idx] = Math.min(255, Math.round(pixels[idx] + boost));
          pixels[idx + 1] = Math.min(255, Math.round(pixels[idx + 1] + boost));
          pixels[idx + 2] = Math.min(255, Math.round(pixels[idx + 2] + boost * 1.05));
        }
      }
    }

    cCtx.putImageData(cData, 0, 0);
  }

  /**
   * ラメマスクから glTF 準拠の ORM テクスチャ（G=Roughness, B=Metalness）を生成
   */
  private static buildOrmFromLameMask(
    lameMaskCanvas: HTMLCanvasElement,
    strength: number
  ): HTMLCanvasElement {
    const w = lameMaskCanvas.width;
    const h = lameMaskCanvas.height;
    const ormCanvas = document.createElement('canvas');
    ormCanvas.width = w;
    ormCanvas.height = h;
    const oCtx = ormCanvas.getContext('2d', { willReadFrequently: true });
    const mCtx = lameMaskCanvas.getContext('2d', { willReadFrequently: true });
    if (!oCtx || !mCtx) return ormCanvas;

    const mData = mCtx.getImageData(0, 0, w, h).data;
    const oImg = oCtx.createImageData(w, h);
    const out = oImg.data;

    const baseRoughness = 0.22;
    const lameRoughness = Math.max(0.06, 0.22 - 0.14 * strength);
    const lameMetalness = Math.min(0.85, 0.65 * strength);

    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const mask = mData[p] / 255;
      const rough = baseRoughness + (lameRoughness - baseRoughness) * mask;
      const metal = lameMetalness * mask;

      out[p] = 255; // R: AO = 1.0
      out[p + 1] = Math.round(rough * 255); // G: Roughness
      out[p + 2] = Math.round(metal * 255); // B: Metalness
      out[p + 3] = 255;
    }

    oCtx.putImageData(oImg, 0, 0);
    return ormCanvas;
  }

  /**
   * カスタムテクスチャ一覧向けのサムネイルを生成
   */
  private static createThumbnail(
    leftCanvas: HTMLCanvasElement,
    rightCanvas: HTMLCanvasElement | null
  ): string {
    const thumb = document.createElement('canvas');
    thumb.width = 256;
    thumb.height = 256;
    const ctx = thumb.getContext('2d', { willReadFrequently: true });
    if (!ctx) return leftCanvas.toDataURL('image/png');

    ctx.fillStyle = '#1f2330';
    ctx.fillRect(0, 0, 256, 256);

    if (rightCanvas) {
      // 上半分に左手5本、下半分に右手5本の表面を並べて左右非対称であることが一目でわかるようにする
      ctx.drawImage(leftCanvas, 0, 0, leftCanvas.width, leftCanvas.height * 0.51, 0, 0, 256, 128);
      ctx.drawImage(rightCanvas, 0, 0, rightCanvas.width, rightCanvas.height * 0.51, 0, 128, 256, 128);
    } else {
      ctx.drawImage(leftCanvas, 0, 0, leftCanvas.width, leftCanvas.height * 0.51, 0, 48, 256, 160);
    }

    return thumb.toDataURL('image/jpeg', 0.85);
  }
}
