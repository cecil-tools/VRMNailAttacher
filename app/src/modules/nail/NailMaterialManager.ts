import * as THREE from 'three';
import { MToonMaterial } from '@pixiv/three-vrm';
import { NailMaterialType, NailMToonParams, DEFAULT_MTOON_PARAMS } from './types';

export interface NailMaterialTextures {
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  ormMap?: THREE.Texture | null;
}

/**
 * ネイルチップのマテリアル（MToon セル調 / Standard 物理ベース調）の
 * 生成、テクスチャ反映、パラメータ管理を一元管理するマネージャークラス
 */
export class NailMaterialManager {
  /**
   * MToon マテリアルを生成
   */
  public static createMToonMaterial(
    textureOrSet?: THREE.Texture | NailMaterialTextures | null,
    params: NailMToonParams = {},
    materialName = 'M_Nail_MToon'
  ): MToonMaterial {
    const texSet = this.normalizeTextureSet(textureOrSet);
    const mergedParams: NailMToonParams = { ...DEFAULT_MTOON_PARAMS, ...params };
    const shadeFactor = mergedParams.shadeColorFactor || [0.85, 0.85, 0.85];
    const rimFactor = mergedParams.parametricRimColorFactor || [0.2, 0.2, 0.2];

    const mtoonOptions: Record<string, any> = {
      color: new THREE.Color(1, 1, 1),
      shadeColorFactor: new THREE.Color(shadeFactor[0], shadeFactor[1], shadeFactor[2]),
      shadingShiftFactor: mergedParams.shadingShiftFactor ?? 0.0,
      shadingToonyFactor: mergedParams.shadingToonyFactor ?? 0.9,
      giEqualizationFactor: mergedParams.giEqualizationFactor ?? 0.9,
      parametricRimColorFactor: new THREE.Color(rimFactor[0], rimFactor[1], rimFactor[2]),
      parametricRimFresnelPowerFactor: mergedParams.parametricRimFresnelPowerFactor ?? 5.0,
      parametricRimLiftFactor: mergedParams.parametricRimLiftFactor ?? 0.0,
      outlineWidthMode: mergedParams.outlineWidthMode || 'none',
    };
    if (texSet.map) {
      mtoonOptions.map = texSet.map;
      mtoonOptions.shadeMultiplyTexture = texSet.map;
    }
    if (texSet.normalMap) {
      mtoonOptions.normalMap = texSet.normalMap;
    }

    const mat = new MToonMaterial(mtoonOptions);

    mat.name = materialName;
    return mat;
  }

  /**
   * Standard (PBR) マテリアルを生成
   */
  public static createStandardMaterial(
    textureOrSet?: THREE.Texture | NailMaterialTextures | null,
    materialName = 'M_Nail_Standard'
  ): THREE.MeshStandardMaterial {
    const texSet = this.normalizeTextureSet(textureOrSet);
    const hasOrm = !!texSet.ormMap;

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texSet.map || null,
      normalMap: texSet.normalMap || null,
      roughnessMap: texSet.ormMap || null,
      metalnessMap: texSet.ormMap || null,
      metalness: hasOrm ? 1.0 : 0.0,
      roughness: hasOrm ? 1.0 : 0.2,
      name: materialName,
    });
    (mat as any).specularIntensity = 1.0;
    (mat as any).specularColor = new THREE.Color(0xffffff);
    return mat;
  }

  /**
   * 指定した種別のマテリアルを生成
   */
  public static createMaterial(
    type: NailMaterialType = 'mtoon',
    textureOrSet?: THREE.Texture | NailMaterialTextures | null,
    params?: NailMToonParams,
    materialName?: string
  ): THREE.Material {
    if (type === 'mtoon') {
      return this.createMToonMaterial(textureOrSet, params, materialName || 'M_Nail_MToon');
    }
    return this.createStandardMaterial(textureOrSet, materialName || 'M_Nail_Standard');
  }

  /**
   * 既存のマテリアルにベースカラー＋ノーマル／ORM テクスチャセットを一括反映
   */
  public static updateMaterialTextures(
    material: THREE.Material,
    textures: NailMaterialTextures
  ): void {
    const baseMap = textures.map ?? null;
    const normalMap = textures.normalMap ?? null;
    const ormMap = textures.ormMap ?? null;

    if (material instanceof MToonMaterial) {
      material.map = baseMap;
      material.shadeMultiplyTexture = baseMap;
      material.normalMap = normalMap;
      material.needsUpdate = true;
    } else if ('map' in material) {
      const std = material as THREE.MeshStandardMaterial;
      std.map = baseMap;
      std.normalMap = normalMap;
      std.roughnessMap = ormMap;
      std.metalnessMap = ormMap;
      std.roughness = ormMap ? 1.0 : 0.2;
      std.metalness = ormMap ? 1.0 : 0.0;
      std.needsUpdate = true;
    }
  }

  /**
   * 既存のマテリアルに新しい単一テクスチャを反映（後方互換）
   * （MToonMaterial の場合は受光用 map と影用 shadeMultiplyTexture の両方に同期反映）
   */
  public static updateMaterialTexture(material: THREE.Material, texture: THREE.Texture): void {
    this.updateMaterialTextures(material, { map: texture, normalMap: null, ormMap: null });
  }

  /**
   * メッシュのマテリアル種別（mtoon / standard）を切り替え
   * （現在設定されている map / normalMap / ormMap を引き継ぐ）
   */
  public static switchMeshMaterial(
    mesh: THREE.Mesh,
    targetType: NailMaterialType,
    params?: NailMToonParams
  ): void {
    const currentMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const texSet: NailMaterialTextures = {
      map: null,
      normalMap: null,
      ormMap: null
    };

    if (currentMat) {
      if ('map' in currentMat && (currentMat as any).map) {
        texSet.map = (currentMat as any).map as THREE.Texture;
      }
      if ('normalMap' in currentMat && (currentMat as any).normalMap) {
        texSet.normalMap = (currentMat as any).normalMap as THREE.Texture;
      }
      if ('roughnessMap' in currentMat && (currentMat as any).roughnessMap) {
        texSet.ormMap = (currentMat as any).roughnessMap as THREE.Texture;
      }
    }

    const newMat = this.createMaterial(targetType, texSet, params, currentMat?.name);
    mesh.material = newMat;
  }

  private static normalizeTextureSet(
    textureOrSet?: THREE.Texture | NailMaterialTextures | null
  ): NailMaterialTextures {
    if (!textureOrSet) return { map: null, normalMap: null, ormMap: null };
    if ((textureOrSet as THREE.Texture).isTexture) {
      return { map: textureOrSet as THREE.Texture, normalMap: null, ormMap: null };
    }
    return textureOrSet as NailMaterialTextures;
  }
}
