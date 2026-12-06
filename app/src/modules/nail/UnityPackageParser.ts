import {
  MDollnailShape,
  MDollnailMapKind,
  MDOLLNAIL_SHAPES,
  detectMDollnailShape,
  detectMDollnailMapKind
} from './mdollnailUvLayout';

/**
 * .unitypackage 内に格納されていた 1 件の画像テクスチャエントリ
 */
export interface UnityPackageTextureEntry {
  guid: string;
  /** Unity アセットパス（例: Assets/.../PK1_oval_maintex21.png） */
  assetPath: string;
  /** 親フォルダパス（関連マップのペアリングに使用） */
  folderPath: string;
  /** ファイル名（例: PK1_oval_maintex21.png） */
  fileName: string;
  /** 元テクスチャのバイトサイズ */
  sizeBytes: number;
  /** MIME タイプ (image/png, image/jpeg, image/webp) */
  mimeType: string;
  /** 推定された MDollnail 形状（推定不可なら null） */
  shape: MDollnailShape | null;
  /** 推定されたマップ種別 (maintex / normal / lamemask) */
  mapKind: MDollnailMapKind;
  /** 元画像バイナリ Blob（必要な画像のみ保持） */
  assetBlob: Blob;
  /** 一覧表示用の軽量サムネイル ObjectURL（preview.png 優先・なければ assetBlob） */
  thumbnailUrl: string;
  /** Unity 同梱の preview.png をサムネイルに使用しているか */
  hasEmbeddedPreview: boolean;
}

/**
 * .unitypackage 解析結果
 */
export interface ParsedUnityPackage {
  packageName: string;
  totalEntries: number;
  textures: UnityPackageTextureEntry[];
  /** パッケージ内で検出された形状一覧（表示順ソート済み） */
  detectedShapes: MDollnailShape[];
  /** 生成したすべての ObjectURL を解放する */
  dispose: () => void;
}

export interface CompanionMapCandidates {
  normals: UnityPackageTextureEntry[];
  lameMasks: UnityPackageTextureEntry[];
}

interface RawGuidRecord {
  pathname?: string;
  assetOffset?: number;
  assetSize?: number;
  previewOffset?: number;
  previewSize?: number;
}

const IMAGE_EXT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

const MAP_KIND_ORDER: Record<MDollnailMapKind, number> = {
  maintex: 0,
  normal: 1,
  lamemask: 2
};

/**
 * ブラウザ標準 API（DecompressionStream）＋軽量 Tar パーサーにより、
 * 外部ライブラリなしで .unitypackage（.tar.gz / .tar）から画像テクスチャ一覧を抽出する
 */
export class UnityPackageParser {
  /**
   * .unitypackage ファイルを解析して格納されたテクスチャ一覧を返す
   */
  public static async parse(file: File): Promise<ParsedUnityPackage> {
    const tarBuffer = await this.decompressIfGzip(file);
    const tarBytes = new Uint8Array(tarBuffer);

    const records = this.scanTarRecords(tarBytes);
    const createdUrls: string[] = [];
    const textures: UnityPackageTextureEntry[] = [];

    for (const [guid, rec] of records.entries()) {
      if (!rec.pathname || rec.assetOffset === undefined || rec.assetSize === undefined || rec.assetSize <= 0) {
        continue;
      }

      const normalizedPath = rec.pathname.replace(/\\/g, '/').trim();
      const mimeType = this.getImageMimeType(normalizedPath);
      if (!mimeType) {
        // .fbx / .psd / .mat / .prefab 等の非画像ファイルはメモリ保持せずスキップ
        continue;
      }

      const lastSlash = normalizedPath.lastIndexOf('/');
      const folderPath = lastSlash >= 0 ? normalizedPath.slice(0, lastSlash) : '';
      const fileName = lastSlash >= 0 ? normalizedPath.slice(lastSlash + 1) : normalizedPath;

      // 必要な画像バイトのみ個別コピーして切り出す（元の巨大な tarBytes を GC 解放可能にする）
      const assetSlice = tarBytes.slice(rec.assetOffset, rec.assetOffset + rec.assetSize);
      const assetBlob = new Blob([assetSlice], { type: mimeType });

      let thumbnailUrl: string;
      let hasEmbeddedPreview = false;
      if (rec.previewOffset !== undefined && rec.previewSize !== undefined && rec.previewSize > 0) {
        const previewSlice = tarBytes.slice(rec.previewOffset, rec.previewOffset + rec.previewSize);
        const previewBlob = new Blob([previewSlice], { type: 'image/png' });
        thumbnailUrl = URL.createObjectURL(previewBlob);
        hasEmbeddedPreview = true;
      } else {
        thumbnailUrl = URL.createObjectURL(assetBlob);
      }
      createdUrls.push(thumbnailUrl);

      const shape = detectMDollnailShape(normalizedPath);
      const mapKind = detectMDollnailMapKind(fileName);

      textures.push({
        guid,
        assetPath: normalizedPath,
        folderPath,
        fileName,
        sizeBytes: rec.assetSize,
        mimeType,
        shape,
        mapKind,
        assetBlob,
        thumbnailUrl,
        hasEmbeddedPreview
      });
    }

    // 形状 → マップ種別 → ファイル名（自然順）でソート
    textures.sort((a, b) => {
      const shapeOrderA = a.shape ? MDOLLNAIL_SHAPES.indexOf(a.shape) : 99;
      const shapeOrderB = b.shape ? MDOLLNAIL_SHAPES.indexOf(b.shape) : 99;
      if (shapeOrderA !== shapeOrderB) return shapeOrderA - shapeOrderB;

      const kindOrderA = MAP_KIND_ORDER[a.mapKind];
      const kindOrderB = MAP_KIND_ORDER[b.mapKind];
      if (kindOrderA !== kindOrderB) return kindOrderA - kindOrderB;

      return a.fileName.localeCompare(b.fileName, undefined, { numeric: true, sensitivity: 'base' });
    });

    const detectedShapes = MDOLLNAIL_SHAPES.filter((s) => textures.some((t) => t.shape === s));

    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      for (const url of createdUrls) {
        URL.revokeObjectURL(url);
      }
      createdUrls.length = 0;
    };

    return {
      packageName: file.name,
      totalEntries: records.size,
      textures,
      detectedShapes,
      dispose
    };
  }

  /**
   * 選択されたメインテクスチャに対応する同フォルダ／同形状の normal・lamemask 候補を検索
   */
  public static findCompanionMaps(
    entries: UnityPackageTextureEntry[],
    mainEntry: UnityPackageTextureEntry
  ): CompanionMapCandidates {
    const pickByKind = (kind: 'normal' | 'lamemask'): UnityPackageTextureEntry[] => {
      // 1. 完全同一フォルダ内の候補を最優先
      const sameFolder = entries.filter(
        (e) => e.mapKind === kind && e.folderPath === mainEntry.folderPath
      );
      if (sameFolder.length > 0) return sameFolder;

      // 2. 同一形状（フォルダ分割されているパッケージ向け）
      if (mainEntry.shape) {
        const sameShape = entries.filter(
          (e) => e.mapKind === kind && e.shape === mainEntry.shape
        );
        if (sameShape.length > 0) return sameShape;
      }

      return [];
    };

    return {
      normals: pickByKind('normal'),
      lameMasks: pickByKind('lamemask')
    };
  }

  /**
   * 抽出したエントリを既存の変換・読み込みパイプライン用 File オブジェクトへ変換
   */
  public static entryToFile(entry: UnityPackageTextureEntry): File {
    return new File([entry.assetBlob], entry.fileName, { type: entry.mimeType });
  }

  /**
   * マジックバイトを確認し、gzip 圧縮されていれば DecompressionStream('gzip') で展開
   */
  private static async decompressIfGzip(file: File): Promise<ArrayBuffer> {
    const headerBuf = await file.slice(0, 2).arrayBuffer();
    const header = new Uint8Array(headerBuf);
    const isGzip = header.length >= 2 && header[0] === 0x1f && header[1] === 0x8b;

    if (!isGzip) {
      return await file.arrayBuffer();
    }

    const DecompressionStreamCtor = (globalThis as any).DecompressionStream;
    if (!DecompressionStreamCtor) {
      throw new Error(
        'お使いのブラウザは .unitypackage の gzip 展開（DecompressionStream）に対応していません。最新の Chrome / Edge / Safari / Firefox をご利用ください。'
      );
    }

    const ds = new DecompressionStreamCtor('gzip');
    const decompressedStream = (file.stream() as any).pipeThrough(ds);
    return await new Response(decompressedStream).arrayBuffer();
  }

  /**
   * Tar バッファを 1 パスで走査し、各 GUID ごとの pathname とバイトオフセットを収集
   * （POSIX ustar prefix・GNU LongName 'L'・PAX 'x' に対応）
   */
  private static scanTarRecords(bytes: Uint8Array): Map<string, RawGuidRecord> {
    const records = new Map<string, RawGuidRecord>();
    const decoder = new TextDecoder('utf-8');
    const totalLen = bytes.length;

    let offset = 0;
    let pendingLongName: string | null = null;
    let pendingPaxPath: string | null = null;

    while (offset + 512 <= totalLen) {
      // 全ゼロの終端ブロック判定
      if (this.isZeroBlock(bytes, offset)) {
        break;
      }

      const rawName = this.readNullTerminatedString(bytes, offset, 100, decoder);
      const size = this.readTarSize(bytes, offset + 124, 12);
      const typeFlag = bytes[offset + 156];
      const prefix = this.readNullTerminatedString(bytes, offset + 345, 155, decoder);

      let entryName = prefix ? `${prefix}/${rawName}` : rawName;
      if (pendingPaxPath) {
        entryName = pendingPaxPath;
        pendingPaxPath = null;
      } else if (pendingLongName) {
        entryName = pendingLongName;
        pendingLongName = null;
      }

      const dataStart = offset + 512;
      const dataEnd = dataStart + size;
      if (dataEnd > totalLen) {
        break;
      }

      // GNU LongName ('L' = 0x4c)
      if (typeFlag === 0x4c) {
        pendingLongName = this.readNullTerminatedString(bytes, dataStart, size, decoder);
      } else if (typeFlag === 0x78) {
        // PAX extended header ('x' = 0x78)
        const paxText = decoder.decode(bytes.subarray(dataStart, dataEnd));
        const paxPath = this.extractPaxPath(paxText);
        if (paxPath) pendingPaxPath = paxPath;
      } else if (typeFlag === 0x30 || typeFlag === 0x00) {
        // 通常ファイル ('0' or '\0')
        const cleaned = entryName.replace(/^\.?\//, '');
        const parts = cleaned.split('/');
        if (parts.length >= 2) {
          const guid = parts[0];
          const subName = parts[1];
          if (guid && subName) {
            let rec = records.get(guid);
            if (!rec) {
              rec = {};
              records.set(guid, rec);
            }
            if (subName === 'pathname') {
              const rawPath = decoder.decode(bytes.subarray(dataStart, dataEnd));
              rec.pathname = rawPath.split(/\r?\n/)[0].trim();
            } else if (subName === 'asset') {
              rec.assetOffset = dataStart;
              rec.assetSize = size;
            } else if (subName === 'preview.png') {
              rec.previewOffset = dataStart;
              rec.previewSize = size;
            }
          }
        }
      }

      // 次の 512 バイト境界へ進める
      const paddedSize = Math.ceil(size / 512) * 512;
      offset = dataStart + paddedSize;
    }

    return records;
  }

  private static isZeroBlock(bytes: Uint8Array, offset: number): boolean {
    for (let i = 0; i < 512; i++) {
      if (bytes[offset + i] !== 0) return false;
    }
    return true;
  }

  private static readNullTerminatedString(
    bytes: Uint8Array,
    offset: number,
    maxLen: number,
    decoder: TextDecoder
  ): string {
    let end = offset;
    const limit = Math.min(bytes.length, offset + maxLen);
    while (end < limit && bytes[end] !== 0) {
      end++;
    }
    return decoder.decode(bytes.subarray(offset, end));
  }

  private static readTarSize(bytes: Uint8Array, offset: number, length: number): number {
    // GNU base-256 バイナリエンコード対応
    if ((bytes[offset] & 0x80) !== 0) {
      let value = 0;
      for (let i = 1; i < length; i++) {
        value = value * 256 + bytes[offset + i];
      }
      return value;
    }

    let octalStr = '';
    for (let i = 0; i < length; i++) {
      const ch = bytes[offset + i];
      if (ch === 0) break;
      octalStr += String.fromCharCode(ch);
    }
    const trimmed = octalStr.trim();
    if (!trimmed) return 0;
    const parsed = parseInt(trimmed, 8);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  private static extractPaxPath(paxText: string): string | null {
    const lines = paxText.split('\n');
    for (const line of lines) {
      const idx = line.indexOf(' path=');
      if (idx >= 0) {
        return line.slice(idx + 6).trim();
      }
    }
    return null;
  }

  private static getImageMimeType(assetPath: string): string | null {
    const lower = assetPath.toLowerCase();
    const dotIdx = lower.lastIndexOf('.');
    if (dotIdx < 0) return null;
    const ext = lower.slice(dotIdx);
    return IMAGE_EXT_MIME[ext] || null;
  }
}
