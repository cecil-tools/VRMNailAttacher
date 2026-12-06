import * as THREE from 'three';
import { VRM } from '@pixiv/three-vrm';
import {
  FingerId,
  FINGER_DEFINITIONS,
  ALL_FINGER_IDS,
  NailMaterialType,
  NailMToonParams,
  DEFAULT_MTOON_PARAMS
} from '../nail/types';
import { AttachedFingerNail } from '../nail/NailAttacher';
import { AttachedRing } from '../ring/RingAttacher';

export interface VRMExportOptions {
  fileName?: string;
  avatarTitle?: string;
  avatarVersion?: string;
  avatarAuthors?: string;
  materialType?: NailMaterialType;
  mtoonParams?: NailMToonParams;
}

interface ImageExportCache {
  bufferViewIndex: number;
  imageIndex: number;
  textureIndex: number;
}

/**
 * VRM のオリジナルバイナリ（GLB）を保持したまま、
 * ネイルチップのジオメトリ・テクスチャ情報を末節骨（Distal Phalanges）の子ノードとして追記パッキングするエクスポータ
 */
export class VRMExporter {
  /**
   * 現在の VRM と装着中のネイル情報を統合し、新しい VRM ファイル（Blob）を生成
   */
  public static async exportVRM(
    originalBuffer: ArrayBuffer,
    vrm: VRM,
    attachedNails: Map<FingerId, AttachedFingerNail>,
    options: VRMExportOptions = {},
    attachedRings?: Map<FingerId, AttachedRing>
  ): Promise<Blob> {
    if (!originalBuffer || originalBuffer.byteLength < 12) {
      throw new Error('元 VRM ファイルのバイナリデータが存在しません。');
    }

    // 1. GLB ヘッダー & チャンクのアンパック
    const dataView = new DataView(originalBuffer);
    const magic = dataView.getUint32(0, true);
    if (magic !== 0x46546c67) {
      throw new Error('指定されたバッファは有効な GLB/VRM 形式ではありません。');
    }

    const jsonChunkLength = dataView.getUint32(12, true);
    const jsonChunkType = dataView.getUint32(16, true);
    if (jsonChunkType !== 0x4e4f534a) {
      throw new Error('GLB Chunk 0 が JSON ではありません。');
    }

    const jsonBytes = new Uint8Array(originalBuffer, 20, jsonChunkLength);
    const gltf = JSON.parse(new TextDecoder().decode(jsonBytes));

    const binChunkHeaderOffset = 20 + jsonChunkLength;
    let originalBinBytes = new Uint8Array(0);
    let originalBinLength = 0;

    if (binChunkHeaderOffset < originalBuffer.byteLength) {
      originalBinLength = dataView.getUint32(binChunkHeaderOffset, true);
      originalBinBytes = new Uint8Array(
        originalBuffer,
        binChunkHeaderOffset + 8,
        originalBinLength
      );
    }

    // 2. メタデータの更新（指定があれば）
    if (options.avatarTitle) {
      if (gltf.extensions?.VRMC_vrm?.meta) {
        gltf.extensions.VRMC_vrm.meta.name = options.avatarTitle;
        if (options.avatarAuthors) gltf.extensions.VRMC_vrm.meta.authors = [options.avatarAuthors];
      } else if (gltf.extensions?.VRM?.meta) {
        gltf.extensions.VRM.meta.title = options.avatarTitle;
        if (options.avatarAuthors) gltf.extensions.VRM.meta.author = options.avatarAuthors;
        if (options.avatarVersion) gltf.extensions.VRM.meta.version = options.avatarVersion;
      }
    }

    // 3. バイナリ追加用バッファビルダーの準備
    const appendedBinChunks: Uint8Array[] = [];
    let currentBinOffset = originalBinLength;

    function appendBin(data: Uint8Array, alignment = 4): { offset: number; length: number } {
      const pad = (alignment - (currentBinOffset % alignment)) % alignment;
      if (pad > 0) {
        appendedBinChunks.push(new Uint8Array(pad));
        currentBinOffset += pad;
      }
      const offset = currentBinOffset;
      appendedBinChunks.push(data);
      currentBinOffset += data.byteLength;
      return { offset, length: data.byteLength };
    }

    // glTF 構造の初期化
    if (!gltf.buffers) gltf.buffers = [];
    if (gltf.buffers.length === 0) gltf.buffers.push({ byteLength: 0 });
    if (!gltf.bufferViews) gltf.bufferViews = [];
    if (!gltf.accessors) gltf.accessors = [];
    if (!gltf.images) gltf.images = [];
    if (!gltf.textures) gltf.textures = [];
    if (!gltf.materials) gltf.materials = [];
    if (!gltf.meshes) gltf.meshes = [];
    if (!gltf.nodes) gltf.nodes = [];

    // MToon 拡張の対応判定
    const isVRM1 = !!gltf.extensions?.VRMC_vrm;
    const isVRM0 = !!gltf.extensions?.VRM;
    const useMToon = (options.materialType ?? 'mtoon') === 'mtoon';

    if (useMToon && isVRM1) {
      if (!gltf.extensionsUsed) gltf.extensionsUsed = [];
      if (!gltf.extensionsUsed.includes('VRMC_materials_mtoon')) {
        gltf.extensionsUsed.push('VRMC_materials_mtoon');
      }
    }
    if (isVRM0) {
      if (!gltf.extensions.VRM) gltf.extensions.VRM = {};
      if (!gltf.extensions.VRM.materialProperties) {
        gltf.extensions.VRM.materialProperties = [];
      }
    }

    // 4. テクスチャ画像の抽出・キャッシュ
    const textureCache = new Map<string, ImageExportCache>();

    async function getOrCreateTexture(
      texture: THREE.Texture,
      namePrefix = 'NailTexture',
      maxDimension?: number
    ): Promise<number> {
      const img = texture.image as any;
      const sourceUuid = (texture as any).source?.uuid;
      const baseKey =
        (img && (img.src || img.currentSrc)) ||
        sourceUuid ||
        texture.uuid;
      const cacheKey = `${baseKey}:${maxDimension || 'orig'}`;
      const cached = textureCache.get(cacheKey);
      if (cached) {
        return cached.textureIndex;
      }

      const pngBytes = await VRMExporter.textureToPngBytes(texture, maxDimension);
      const { offset, length } = appendBin(pngBytes, 4);

      const bufferViewIndex = gltf.bufferViews.length;
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: offset,
        byteLength: length
      });

      const imageIndex = gltf.images.length;
      gltf.images.push({
        bufferView: bufferViewIndex,
        mimeType: 'image/png',
        name: `${namePrefix}_${imageIndex}`
      });

      const textureIndex = gltf.textures.length;
      gltf.textures.push({
        source: imageIndex
      });

      textureCache.set(cacheKey, { bufferViewIndex, imageIndex, textureIndex });
      return textureIndex;
    }

    // 5. ネイルマテリアル & テクスチャの解決（通常は 1 マテリアル、左右別テクスチャ時は左右 2 マテリアルを生成）
    const nailMaterialIndexMap = new Map<THREE.Material, number>();
    let defaultNailMaterialIndex = 0;
    const hasAttachedNails = Array.from(attachedNails.values()).some((a) => !!a.nailAsset.mesh);

    if (hasAttachedNails) {
      const distinctMaterials: Array<{ mat: THREE.Material; suffix: string }> = [];
      for (const fingerId of ALL_FINGER_IDS) {
        const attached = attachedNails.get(fingerId);
        if (!attached || !attached.nailAsset.mesh) continue;
        const m = attached.nailAsset.mesh;
        const meshMat = Array.isArray(m.material) ? m.material[0] : m.material;
        if (meshMat && !distinctMaterials.some((entry) => entry.mat === meshMat)) {
          const handSuffix = FINGER_DEFINITIONS[fingerId].side === 'right' ? 'Right' : 'Left';
          distinctMaterials.push({ mat: meshMat, suffix: handSuffix });
        }
      }

      const isMultiNailMat = distinctMaterials.length > 1;
      for (const { mat: meshMat, suffix } of distinctMaterials) {
        const baseMap = ('map' in meshMat ? (meshMat as any).map : null) as THREE.Texture | null;
        const normalMap = ('normalMap' in meshMat ? (meshMat as any).normalMap : null) as THREE.Texture | null;
        const ormMap = (
          ('roughnessMap' in meshMat ? (meshMat as any).roughnessMap : null) ||
          ('metalnessMap' in meshMat ? (meshMat as any).metalnessMap : null)
        ) as THREE.Texture | null;

        const baseTextureIndex = baseMap
          ? await getOrCreateTexture(baseMap, isMultiNailMat ? `NailTexture_${suffix}` : 'NailTexture')
          : undefined;
        const normalTextureIndex = normalMap
          ? await getOrCreateTexture(normalMap, isMultiNailMat ? `NailNormal_${suffix}` : 'NailNormal', 1024)
          : undefined;
        const ormTextureIndex = !useMToon && ormMap
          ? await getOrCreateTexture(ormMap, isMultiNailMat ? `NailORM_${suffix}` : 'NailORM', 1024)
          : undefined;

        const matName = isMultiNailMat ? `NailMaterial_${suffix}` : 'NailMaterial';
        const pbr: any = baseTextureIndex !== undefined
          ? {
              baseColorTexture: { index: baseTextureIndex },
              metallicFactor: ormTextureIndex !== undefined ? 1.0 : 0.0,
              roughnessFactor: ormTextureIndex !== undefined ? 1.0 : 0.2
            }
          : {
              baseColorFactor: [1.0, 1.0, 1.0, 1.0],
              metallicFactor: ormTextureIndex !== undefined ? 1.0 : 0.0,
              roughnessFactor: ormTextureIndex !== undefined ? 1.0 : 0.2
            };
        if (ormTextureIndex !== undefined) {
          pbr.metallicRoughnessTexture = { index: ormTextureIndex };
        }

        const matEntry: any = {
          name: matName,
          pbrMetallicRoughness: pbr,
          doubleSided: true
        };

        if (normalTextureIndex !== undefined) {
          matEntry.normalTexture = { index: normalTextureIndex, scale: 1.0 };
        }

        if (useMToon && isVRM1) {
          const mtoonParams = options.mtoonParams || DEFAULT_MTOON_PARAMS;
          const shadeFactor = mtoonParams.shadeColorFactor || [0.85, 0.85, 0.85];
          const rimFactor = mtoonParams.parametricRimColorFactor || [0.2, 0.2, 0.2];

          const mtoonExt: any = {
            specVersion: '1.0',
            shadeColorFactor: shadeFactor,
            shadingShiftFactor: mtoonParams.shadingShiftFactor ?? 0.0,
            shadingToonyFactor: mtoonParams.shadingToonyFactor ?? 0.9,
            giEqualizationFactor: mtoonParams.giEqualizationFactor ?? 0.9,
            parametricRimColorFactor: rimFactor,
            parametricRimFresnelPowerFactor: mtoonParams.parametricRimFresnelPowerFactor ?? 5.0,
            parametricRimLiftFactor: mtoonParams.parametricRimLiftFactor ?? 0.0,
            outlineWidthMode: mtoonParams.outlineWidthMode || 'none'
          };
          if (baseTextureIndex !== undefined) {
            mtoonExt.shadeMultiplyTexture = { index: baseTextureIndex };
          }
          matEntry.extensions = {
            VRMC_materials_mtoon: mtoonExt
          };
        }

        const matIdx = gltf.materials.length;
        gltf.materials.push(matEntry);
        nailMaterialIndexMap.set(meshMat, matIdx);
        if (nailMaterialIndexMap.size === 1) {
          defaultNailMaterialIndex = matIdx;
        }

        // VRM 0.x の materialProperties 配列を gltf.materials と 1-to-1 で整合させる
        if (isVRM0 && gltf.extensions?.VRM?.materialProperties) {
          if (useMToon) {
            const mtoonParams = options.mtoonParams || DEFAULT_MTOON_PARAMS;
            const shadeFactor = mtoonParams.shadeColorFactor || [0.85, 0.85, 0.85];
            const rimFactor = mtoonParams.parametricRimColorFactor || [0.2, 0.2, 0.2];

            const textureProperties: Record<string, number> = {};
            if (baseTextureIndex !== undefined) {
              textureProperties._MainTex = baseTextureIndex;
              textureProperties._ShadeTexture = baseTextureIndex;
            }
            if (normalTextureIndex !== undefined) {
              textureProperties._BumpMap = normalTextureIndex;
            }
            const keywordMap: Record<string, boolean> = {
              _MTOON_OUTLINE_NONE: true
            };
            if (normalTextureIndex !== undefined) {
              keywordMap._NORMALMAP = true;
            }

            const mtoonProp: any = {
              name: matName,
              shader: 'VRM/MToon',
              renderQueue: 2000,
              floatProperties: {
                _BlendMode: 0,
                _SrcBlend: 1,
                _DstBlend: 0,
                _ZWrite: 1,
                _Cutoff: 0.5,
                _BumpScale: 1.0,
                _ShadeShift: mtoonParams.shadingShiftFactor ?? 0.0,
                _ShadeToony: mtoonParams.shadingToonyFactor ?? 0.9,
                _ReceiveShadowRate: 1.0,
                _ShadingGradeRate: 1.0,
                _LightColorAttenuation: 0.0,
                _IndirectLightIntensity: 0.1,
                _RimLightingMix: 1.0,
                _RimFresnelPower: mtoonParams.parametricRimFresnelPowerFactor ?? 5.0,
                _RimLift: mtoonParams.parametricRimLiftFactor ?? 0.0,
                _OutlineWidthMode: 0,
                _OutlineWidth: 0.0
              },
              vectorProperties: {
                _Color: [1.0, 1.0, 1.0, 1.0],
                _ShadeColor: [shadeFactor[0], shadeFactor[1], shadeFactor[2], 1.0],
                _RimColor: [rimFactor[0], rimFactor[1], rimFactor[2], 1.0],
                _OutlineColor: [0.0, 0.0, 0.0, 1.0]
              },
              textureProperties,
              keywordMap,
              tagMap: {
                RenderType: 'Opaque'
              }
            };
            gltf.extensions.VRM.materialProperties.push(mtoonProp);
          } else {
            gltf.extensions.VRM.materialProperties.push({
              name: matName,
              shader: 'VRM_USE_GLTFSHADER',
              renderQueue: 2000,
              floatProperties: {},
              vectorProperties: {},
              textureProperties: {},
              keywordMap: {},
              tagMap: {}
            });
          }
        }
      }
    }

    // 5.1 各指のネイルをシリアライズしてボーンの子ノードに登録
    for (const fingerId of ALL_FINGER_IDS) {
      const attached = attachedNails.get(fingerId);
      if (!attached) continue;

      const fingerDef = FINGER_DEFINITIONS[fingerId];
      const boneNodeIndex = VRMExporter.findBoneNodeIndex(gltf, fingerDef.vrmBoneName, attached.boneNode);
      if (boneNodeIndex === -1) {
        console.warn(`[VRMExporter] Bone node not found in glTF for: ${fingerDef.vrmBoneName}`);
        continue;
      }

      const mesh = attached.nailAsset.mesh;
      if (!mesh || !mesh.geometry) continue;

      // 5.1 相対ローカル Transform の算出（M_rel = M_bone^(-1) * M_mesh）
      mesh.updateWorldMatrix(true, false);
      attached.boneNode.updateWorldMatrix(true, false);

      const invBoneMatrix = new THREE.Matrix4().copy(attached.boneNode.matrixWorld).invert();
      const relMatrix = new THREE.Matrix4().multiplyMatrices(invBoneMatrix, mesh.matrixWorld);

      const localPos = new THREE.Vector3();
      const localQuat = new THREE.Quaternion();
      const localScale = new THREE.Vector3();
      relMatrix.decompose(localPos, localQuat, localScale);

      // 5.2 ジオメトリのバイナリ化
      const geom = mesh.geometry;
      const posAttr = geom.attributes.position as THREE.BufferAttribute;
      const normAttr = geom.attributes.normal as THREE.BufferAttribute;
      const uvAttr = geom.attributes.uv as THREE.BufferAttribute;
      const indexAttr = geom.index;

      if (!posAttr || !indexAttr) continue;

      // POSITION (VEC3, FLOAT 5126)
      const posBytes = new Uint8Array(posAttr.array.buffer, posAttr.array.byteOffset, posAttr.array.byteLength);
      const posBin = appendBin(posBytes, 4);
      const posBvIndex = gltf.bufferViews.length;
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: posBin.offset,
        byteLength: posBin.length,
        target: 34962
      });

      const posMin = [Infinity, Infinity, Infinity];
      const posMax = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        if (x < posMin[0]) posMin[0] = x;
        if (y < posMin[1]) posMin[1] = y;
        if (z < posMin[2]) posMin[2] = z;
        if (x > posMax[0]) posMax[0] = x;
        if (y > posMax[1]) posMax[1] = y;
        if (z > posMax[2]) posMax[2] = z;
      }

      const posAccIndex = gltf.accessors.length;
      gltf.accessors.push({
        bufferView: posBvIndex,
        byteOffset: 0,
        componentType: 5126,
        count: posAttr.count,
        type: 'VEC3',
        min: posMin,
        max: posMax
      });

      // NORMAL (VEC3, FLOAT 5126)
      let normAccIndex: number | undefined;
      if (normAttr) {
        const normBytes = new Uint8Array(normAttr.array.buffer, normAttr.array.byteOffset, normAttr.array.byteLength);
        const normBin = appendBin(normBytes, 4);
        const normBvIndex = gltf.bufferViews.length;
        gltf.bufferViews.push({
          buffer: 0,
          byteOffset: normBin.offset,
          byteLength: normBin.length,
          target: 34962
        });
        normAccIndex = gltf.accessors.length;
        gltf.accessors.push({
          bufferView: normBvIndex,
          byteOffset: 0,
          componentType: 5126,
          count: normAttr.count,
          type: 'VEC3'
        });
      }

      // TEXCOORD_0 (VEC2, FLOAT 5126)
      let uvAccIndex: number | undefined;
      if (uvAttr) {
        const uvBytes = new Uint8Array(uvAttr.array.buffer, uvAttr.array.byteOffset, uvAttr.array.byteLength);
        const uvBin = appendBin(uvBytes, 4);
        const uvBvIndex = gltf.bufferViews.length;
        gltf.bufferViews.push({
          buffer: 0,
          byteOffset: uvBin.offset,
          byteLength: uvBin.length,
          target: 34962
        });
        uvAccIndex = gltf.accessors.length;
        gltf.accessors.push({
          bufferView: uvBvIndex,
          byteOffset: 0,
          componentType: 5126,
          count: uvAttr.count,
          type: 'VEC2'
        });
      }

      // INDICES (SCALAR, UNSIGNED_SHORT 5123 or UNSIGNED_INT 5125)
      const is32Bit = indexAttr.array instanceof Uint32Array;
      const indexBytes = new Uint8Array(indexAttr.array.buffer, indexAttr.array.byteOffset, indexAttr.array.byteLength);
      const indexBin = appendBin(indexBytes, is32Bit ? 4 : 2);
      const indexBvIndex = gltf.bufferViews.length;
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: indexBin.offset,
        byteLength: indexBin.length,
        target: 34963
      });
      const indexAccIndex = gltf.accessors.length;
      gltf.accessors.push({
        bufferView: indexBvIndex,
        byteOffset: 0,
        componentType: is32Bit ? 5125 : 5123,
        count: indexAttr.count,
        type: 'SCALAR'
      });

      // 6.3 メッシュの追加（該当指のマテリアルインデックスを参照）
      const meshMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const fingerMatIndex = (meshMat && nailMaterialIndexMap.get(meshMat)) ?? defaultNailMaterialIndex;
      const meshIndex = gltf.meshes.length;
      const attributes: Record<string, number> = {
        POSITION: posAccIndex
      };
      if (normAccIndex !== undefined) attributes.NORMAL = normAccIndex;
      if (uvAccIndex !== undefined) attributes.TEXCOORD_0 = uvAccIndex;

      gltf.meshes.push({
        name: `NailMesh_${fingerId}`,
        primitives: [
          {
            attributes,
            indices: indexAccIndex,
            material: fingerMatIndex
          }
        ]
      });

      // 5.5 ノードの作成とボーンの子ノードへの登録
      const nailNodeIndex = gltf.nodes.length;
      gltf.nodes.push({
        name: `Nail_${fingerId}`,
        mesh: meshIndex,
        translation: [localPos.x, localPos.y, localPos.z],
        rotation: [localQuat.x, localQuat.y, localQuat.z, localQuat.w],
        scale: [localScale.x, localScale.y, localScale.z]
      });

      if (!gltf.nodes[boneNodeIndex].children) {
        gltf.nodes[boneNodeIndex].children = [];
      }
      gltf.nodes[boneNodeIndex].children.push(nailNodeIndex);
    }

    // 5.6 装着中リング（GLB）の PBR マテリアル保持・複数メッシュ対応シリアライズ
    if (attachedRings && attachedRings.size > 0) {
      const ringMaterialCache = new Map<string, number>();

      const getOrCreateRingMaterial = async (
        mat: THREE.Material,
        assetId: string,
        matSlotIdx: number
      ): Promise<number> => {
        const std = mat as THREE.MeshStandardMaterial;
        const baseMap = (std as any).map as THREE.Texture | null | undefined;
        const ormMap = ((std as any).roughnessMap || (std as any).metalnessMap) as THREE.Texture | null | undefined;
        const normalMap = (std as any).normalMap as THREE.Texture | null | undefined;
        const emissiveMap = (std as any).emissiveMap as THREE.Texture | null | undefined;

        const baseColor = std.color ? [std.color.r, std.color.g, std.color.b] : [1, 1, 1];
        const opacity = typeof std.opacity === 'number' ? std.opacity : 1.0;
        const metalness = typeof std.metalness === 'number' ? std.metalness : 0.0;
        const roughness = typeof std.roughness === 'number' ? std.roughness : 0.5;
        const emissive = std.emissive ? [std.emissive.r, std.emissive.g, std.emissive.b] : [0, 0, 0];

        const dedupKey = JSON.stringify({
          assetId,
          matSlotIdx,
          name: mat.name || '',
          baseColor,
          opacity,
          metalness,
          roughness,
          emissive,
          doubleSided: mat.side === THREE.DoubleSide,
          transparent: mat.transparent,
          alphaTest: mat.alphaTest,
          baseTex: baseMap ? ((baseMap as any).source?.uuid || baseMap.uuid) : null,
          ormTex: ormMap ? ((ormMap as any).source?.uuid || ormMap.uuid) : null,
          normTex: normalMap ? ((normalMap as any).source?.uuid || normalMap.uuid) : null,
          emisTex: emissiveMap ? ((emissiveMap as any).source?.uuid || emissiveMap.uuid) : null,
        });

        const cachedIdx = ringMaterialCache.get(dedupKey);
        if (cachedIdx !== undefined) {
          return cachedIdx;
        }

        const pbr: any = {
          baseColorFactor: [baseColor[0], baseColor[1], baseColor[2], opacity],
          metallicFactor: metalness,
          roughnessFactor: roughness,
        };

        if (baseMap) {
          const texIdx = await getOrCreateTexture(baseMap, 'RingBase', 1024);
          pbr.baseColorTexture = { index: texIdx };
        }
        if (ormMap) {
          const texIdx = await getOrCreateTexture(ormMap, 'RingORM', 1024);
          pbr.metallicRoughnessTexture = { index: texIdx };
        }

        const matName = mat.name ? `RingMat_${mat.name}` : `RingMaterial_${gltf.materials.length}`;
        const matEntry: any = {
          name: matName,
          pbrMetallicRoughness: pbr,
          doubleSided: mat.side === THREE.DoubleSide,
        };

        if (normalMap) {
          const texIdx = await getOrCreateTexture(normalMap, 'RingNormal', 1024);
          matEntry.normalTexture = {
            index: texIdx,
            scale: std.normalScale ? std.normalScale.x : 1.0,
          };
        }

        if (emissiveMap || emissive[0] > 0 || emissive[1] > 0 || emissive[2] > 0) {
          matEntry.emissiveFactor = emissive;
          if (emissiveMap) {
            const texIdx = await getOrCreateTexture(emissiveMap, 'RingEmissive', 1024);
            matEntry.emissiveTexture = { index: texIdx };
          }
        }

        if (mat.transparent) {
          matEntry.alphaMode = 'BLEND';
        } else if (mat.alphaTest > 0) {
          matEntry.alphaMode = 'MASK';
          matEntry.alphaCutoff = mat.alphaTest;
        }

        const matIndex = gltf.materials.length;
        gltf.materials.push(matEntry);

        // VRM 0.x では gltf.materials と 1-to-1 で materialProperties を同期し、標準 PBR シェーダーを指定
        if (isVRM0 && gltf.extensions?.VRM?.materialProperties) {
          gltf.extensions.VRM.materialProperties.push({
            name: matName,
            shader: 'VRM_USE_GLTFSHADER',
            renderQueue: mat.transparent ? 3000 : 2000,
            floatProperties: {},
            vectorProperties: {},
            textureProperties: {},
            keywordMap: {},
            tagMap: {
              RenderType: mat.transparent ? 'Transparent' : 'Opaque',
            },
          });
        }

        ringMaterialCache.set(dedupKey, matIndex);
        return matIndex;
      };

      const appendFloatAttribute = (
        attr: THREE.BufferAttribute,
        itemSize: 2 | 3,
        includeMinMax = false
      ): number => {
        const floatArray = new Float32Array(attr.count * itemSize);
        const minVals = includeMinMax ? new Array(itemSize).fill(Infinity) : [];
        const maxVals = includeMinMax ? new Array(itemSize).fill(-Infinity) : [];

        for (let i = 0; i < attr.count; i++) {
          const x = attr.getX(i);
          const y = attr.getY(i);
          floatArray[i * itemSize] = x;
          floatArray[i * itemSize + 1] = y;
          if (includeMinMax) {
            if (x < minVals[0]) minVals[0] = x;
            if (x > maxVals[0]) maxVals[0] = x;
            if (y < minVals[1]) minVals[1] = y;
            if (y > maxVals[1]) maxVals[1] = y;
          }
          if (itemSize === 3) {
            const z = attr.getZ(i);
            floatArray[i * itemSize + 2] = z;
            if (includeMinMax) {
              if (z < minVals[2]) minVals[2] = z;
              if (z > maxVals[2]) maxVals[2] = z;
            }
          }
        }

        const bytes = new Uint8Array(floatArray.buffer);
        const bin = appendBin(bytes, 4);
        const bvIndex = gltf.bufferViews.length;
        gltf.bufferViews.push({
          buffer: 0,
          byteOffset: bin.offset,
          byteLength: bin.length,
          target: 34962,
        });

        const acc: any = {
          bufferView: bvIndex,
          byteOffset: 0,
          componentType: 5126,
          count: attr.count,
          type: itemSize === 3 ? 'VEC3' : 'VEC2',
        };
        if (includeMinMax) {
          acc.min = minVals;
          acc.max = maxVals;
        }
        const accIndex = gltf.accessors.length;
        gltf.accessors.push(acc);
        return accIndex;
      };

      for (const fingerId of ALL_FINGER_IDS) {
        const attachedRing = attachedRings.get(fingerId);
        if (!attachedRing) continue;

        const boneNodeIndex = VRMExporter.findBoneNodeIndex(
          gltf,
          attachedRing.resolvedBoneName,
          attachedRing.boneNode
        );
        if (boneNodeIndex === -1) {
          console.warn(
            `[VRMExporter] Ring bone node not found in glTF for: ${attachedRing.resolvedBoneName}`
          );
          continue;
        }

        attachedRing.boneNode.updateWorldMatrix(true, false);
        attachedRing.modelRoot.updateWorldMatrix(true, true);
        const invBoneMatrix = new THREE.Matrix4().copy(attachedRing.boneNode.matrixWorld).invert();

        const ringMeshes: THREE.Mesh[] = [];
        attachedRing.modelRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh && (obj as THREE.Mesh).geometry) {
            ringMeshes.push(obj as THREE.Mesh);
          }
        });

        for (let meshIdx = 0; meshIdx < ringMeshes.length; meshIdx++) {
          const mesh = ringMeshes[meshIdx];
          const geom = mesh.geometry;
          const posAttr = geom.attributes.position as THREE.BufferAttribute | undefined;
          if (!posAttr || posAttr.count === 0) continue;

          const normAttr = geom.attributes.normal as THREE.BufferAttribute | undefined;
          const uvAttr = geom.attributes.uv as THREE.BufferAttribute | undefined;
          const indexAttr = geom.index;

          mesh.updateWorldMatrix(true, false);
          const relMatrix = new THREE.Matrix4().multiplyMatrices(invBoneMatrix, mesh.matrixWorld);
          const localPos = new THREE.Vector3();
          const localQuat = new THREE.Quaternion();
          const localScale = new THREE.Vector3();
          relMatrix.decompose(localPos, localQuat, localScale);

          const posAccIndex = appendFloatAttribute(posAttr, 3, true);
          const normAccIndex = normAttr ? appendFloatAttribute(normAttr, 3, false) : undefined;
          const uvAccIndex = uvAttr ? appendFloatAttribute(uvAttr, 2, false) : undefined;

          const baseAttributes: Record<string, number> = { POSITION: posAccIndex };
          if (normAccIndex !== undefined) baseAttributes.NORMAL = normAccIndex;
          if (uvAccIndex !== undefined) baseAttributes.TEXCOORD_0 = uvAccIndex;

          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const primitives: any[] = [];

          if (indexAttr && geom.groups && geom.groups.length > 0 && materials.length > 1) {
            for (let gIdx = 0; gIdx < geom.groups.length; gIdx++) {
              const grp = geom.groups[gIdx];
              const grpMat = materials[grp.materialIndex ?? 0] || materials[0];
              if (!grpMat) continue;

              const subIndices = new Uint32Array(grp.count);
              for (let k = 0; k < grp.count; k++) {
                subIndices[k] = indexAttr.getX(grp.start + k);
              }
              const idxBin = appendBin(new Uint8Array(subIndices.buffer), 4);
              const idxBv = gltf.bufferViews.length;
              gltf.bufferViews.push({
                buffer: 0,
                byteOffset: idxBin.offset,
                byteLength: idxBin.length,
                target: 34963,
              });
              const idxAcc = gltf.accessors.length;
              gltf.accessors.push({
                bufferView: idxBv,
                byteOffset: 0,
                componentType: 5125,
                count: grp.count,
                type: 'SCALAR',
              });

              const matIndex = await getOrCreateRingMaterial(
                grpMat,
                attachedRing.assetId,
                grp.materialIndex ?? 0
              );
              primitives.push({
                attributes: baseAttributes,
                indices: idxAcc,
                material: matIndex,
              });
            }
          } else {
            const primaryMat = materials[0] || new THREE.MeshStandardMaterial();
            const matIndex = await getOrCreateRingMaterial(primaryMat, attachedRing.assetId, 0);

            const prim: any = {
              attributes: baseAttributes,
              material: matIndex,
            };

            if (indexAttr) {
              const is32Bit = indexAttr.array instanceof Uint32Array;
              const indexBytes = new Uint8Array(
                indexAttr.array.buffer,
                indexAttr.array.byteOffset,
                indexAttr.array.byteLength
              );
              const indexBin = appendBin(indexBytes, is32Bit ? 4 : 2);
              const indexBvIndex = gltf.bufferViews.length;
              gltf.bufferViews.push({
                buffer: 0,
                byteOffset: indexBin.offset,
                byteLength: indexBin.length,
                target: 34963,
              });
              const indexAccIndex = gltf.accessors.length;
              gltf.accessors.push({
                bufferView: indexBvIndex,
                byteOffset: 0,
                componentType: is32Bit ? 5125 : 5123,
                count: indexAttr.count,
                type: 'SCALAR',
              });
              prim.indices = indexAccIndex;
            }

            primitives.push(prim);
          }

          if (primitives.length === 0) continue;

          const gltfMeshIndex = gltf.meshes.length;
          gltf.meshes.push({
            name: `RingMesh_${fingerId}_${meshIdx}`,
            primitives,
          });

          const ringNodeIndex = gltf.nodes.length;
          gltf.nodes.push({
            name: `Ring_${fingerId}_${meshIdx}`,
            mesh: gltfMeshIndex,
            translation: [localPos.x, localPos.y, localPos.z],
            rotation: [localQuat.x, localQuat.y, localQuat.z, localQuat.w],
            scale: [localScale.x, localScale.y, localScale.z],
          });

          if (!gltf.nodes[boneNodeIndex].children) {
            gltf.nodes[boneNodeIndex].children = [];
          }
          gltf.nodes[boneNodeIndex].children.push(ringNodeIndex);
        }
      }
    }

    // 6. バッファサイズの確定
    gltf.buffers[0].byteLength = currentBinOffset;

    // 7. GLB の再アセンブル
    const newJsonText = JSON.stringify(gltf);
    const newJsonBytes = new TextEncoder().encode(newJsonText);
    const jsonPad = (4 - (newJsonBytes.length % 4)) % 4;
    const finalJsonLength = newJsonBytes.length + jsonPad;

    const binPad = (4 - (currentBinOffset % 4)) % 4;
    const finalBinLength = currentBinOffset + binPad;

    const totalGlbLength = 12 + 8 + finalJsonLength + 8 + finalBinLength;
    const outputBuffer = new ArrayBuffer(totalGlbLength);
    const outView = new DataView(outputBuffer);
    const outBytes = new Uint8Array(outputBuffer);

    // GLB Header
    outView.setUint32(0, 0x46546c67, true);
    outView.setUint32(4, 2, true);
    outView.setUint32(8, totalGlbLength, true);

    // Chunk 0 (JSON)
    outView.setUint32(12, finalJsonLength, true);
    outView.setUint32(16, 0x4e4f534a, true);
    outBytes.set(newJsonBytes, 20);
    // JSON パディングはスペース 0x20
    for (let i = 0; i < jsonPad; i++) {
      outBytes[20 + newJsonBytes.length + i] = 0x20;
    }

    // Chunk 1 (BIN)
    const outBinHeaderOffset = 20 + finalJsonLength;
    outView.setUint32(outBinHeaderOffset, finalBinLength, true);
    outView.setUint32(outBinHeaderOffset + 4, 0x004e4942, true);

    let writePtr = outBinHeaderOffset + 8;
    outBytes.set(originalBinBytes, writePtr);
    writePtr += originalBinBytes.byteLength;

    for (const chunk of appendedBinChunks) {
      outBytes.set(chunk, writePtr);
      writePtr += chunk.byteLength;
    }
    // BIN パディングはゼロ 0x00
    for (let i = 0; i < binPad; i++) {
      outBytes[writePtr + i] = 0x00;
    }

    return new Blob([outputBuffer], { type: 'model/gltf-binary' });
  }

  /**
   * ボーン名またはノード名から glTF 上のノードインデックスを検索
   */
  private static findBoneNodeIndex(gltf: any, vrmBoneName: string, boneNode: THREE.Object3D): number {
    // 1. VRM 1.0 (VRMC_vrm)
    const vrm1Bones = gltf.extensions?.VRMC_vrm?.humanoid?.humanBones;
    if (vrm1Bones && vrm1Bones[vrmBoneName] && typeof vrm1Bones[vrmBoneName].node === 'number') {
      return vrm1Bones[vrmBoneName].node;
    }

    // 2. VRM 0.x (VRM)
    const vrm0Bones = gltf.extensions?.VRM?.humanoid?.humanBones;
    if (Array.isArray(vrm0Bones)) {
      const found = vrm0Bones.find((b: any) => b.bone === vrmBoneName);
      if (found && typeof found.node === 'number') {
        return found.node;
      }
    }

    // 3. ノード名一致検索
    if (boneNode.name && Array.isArray(gltf.nodes)) {
      const idx = gltf.nodes.findIndex((n: any) => n.name === boneNode.name);
      if (idx !== -1) return idx;
    }

    return -1;
  }

  /**
   * Three.js Texture を PNG バイナリ（Uint8Array）に変換（maxDimension 指定時は縦横比維持でリサイズ）
   */
  private static async textureToPngBytes(
    texture: THREE.Texture,
    maxDimension?: number
  ): Promise<Uint8Array> {
    const image = texture.image as any;
    if (!image) {
      // 1x1 白ピクセルフォールバック
      return new Uint8Array([
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1,
        0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84,
        120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
      ]);
    }

    // すでに dataUrl でリサイズ不要な場合
    if (!maxDimension && typeof image.src === 'string' && image.src.startsWith('data:image/')) {
      const base64 = image.src.split(',')[1];
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }

    // HTMLCanvasElement / HTMLImageElement / ImageBitmap を Canvas 経由で PNG 化
    let targetW = image.width || image.naturalWidth || 512;
    let targetH = image.height || image.naturalHeight || 512;

    if (maxDimension && Math.max(targetW, targetH) > maxDimension) {
      const ratio = maxDimension / Math.max(targetW, targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context を取得できませんでした。');
    }

    ctx.drawImage(image, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png');
    });

    if (!blob) {
      throw new Error('テクスチャ画像の PNG 変換に失敗しました。');
    }

    const arrayBuffer = await blob.arrayBuffer();
    return new Uint8Array(arrayBuffer);
  }
}
