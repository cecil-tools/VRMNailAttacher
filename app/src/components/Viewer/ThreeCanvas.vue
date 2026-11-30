<template>
  <div
    class="three-canvas-container"
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <!-- WebGL Canvas Host -->
    <div ref="canvasHost" class="canvas-host"></div>

    <!-- Drag & Drop Overlay -->
    <div v-if="isDragging" class="drag-overlay">
      <div class="drag-overlay__content">
        <p class="drag-overlay__text">{{ $t('viewport.dragDropOverlay') }}</p>
      </div>
    </div>

    <!-- Loading Indicator -->
    <div v-if="isLoading" class="loading-overlay">
      <div class="loading-card">
        <div class="loading-spinner"></div>
        <p class="loading-card__message">{{ loadingMessage || $t('viewport.loading') }}</p>
        <div class="loading-bar">
          <div class="loading-bar__fill" :style="{ width: loadingProgress + '%' }"></div>
        </div>
        <span class="loading-card__percent">{{ loadingProgress }}%</span>
      </div>
    </div>

    <!-- Viewport Top-Left: VRM 1.0 / 0.x Compatibility Badge & Stream Hand-Check Bar -->
    <div class="viewport-top-left">
      <div class="vrm-compat-badge" :title="$t('viewport.vrmCompatTitle')">
        <span class="vrm-compat-badge__dot" aria-hidden="true"></span>
        <span class="vrm-compat-badge__label">{{ $t('viewport.vrmCompatBadge') }}</span>
        <span
          v-if="currentVrmFormatLabel"
          class="vrm-compat-badge__active"
        >
          {{ currentVrmFormatLabel }}
        </span>
      </div>

      <div class="stream-hand-check" role="group" :aria-label="$t('viewport.streamCheckLabel')">
        <button
          type="button"
          class="stream-check-btn stream-check-btn--camera"
          :title="$t('viewport.titleHandCloseUp')"
          @click="focusCurrentHandCloseUp"
        >
          <span>{{ $t('viewport.handCloseUp') }}</span>
        </button>
        <div class="stream-check-divider"></div>
        <button
          type="button"
          class="stream-check-btn"
          :class="{ 'stream-check-btn--active': currentPose === 'streamMic' }"
          :title="$t('viewport.titlePoseMicHold')"
          @click="setPose('streamMic')"
        >
          <span>{{ $t('viewport.poseMicHold') }}</span>
        </button>
        <button
          type="button"
          class="stream-check-btn"
          :class="{ 'stream-check-btn--active': currentPose === 'streamPeace' }"
          :title="$t('viewport.titlePosePeace')"
          @click="setPose('streamPeace')"
        >
          <span>{{ $t('viewport.posePeace') }}</span>
        </button>
        <button
          type="button"
          class="stream-check-btn"
          :class="{ 'stream-check-btn--active': currentPose === 'streamController' }"
          :title="$t('viewport.titlePoseController')"
          @click="setPose('streamController')"
        >
          <span>{{ $t('viewport.poseController') }}</span>
        </button>
      </div>
    </div>

    <!-- Viewport Controls Overlay (Floating) -->
    <div class="viewport-toolbar">
      <!-- Target Focus Group -->
      <div class="toolbar-group">
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentFocus === 'hands' }"
          :title="$t('viewport.titleFocusHands')"
          @click="changeFocus('hands')"
        >
          <span>{{ $t('viewport.focusHands') }}</span>
        </button>
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentFocus === 'fingertip' }"
          :title="$t('viewport.titleFocusFingertip')"
          @click="changeFocus('fingertip')"
        >
          <span>{{ $t('viewport.focusFingertip') }}</span>
        </button>
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentFocus === 'leftHand' }"
          :title="$t('viewport.titleFocusLeftHand')"
          @click="changeFocus('leftHand')"
        >
          <span>{{ $t('viewport.focusLeftHand') }}</span>
        </button>
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentFocus === 'rightHand' }"
          :title="$t('viewport.titleFocusRightHand')"
          @click="changeFocus('rightHand')"
        >
          <span>{{ $t('viewport.focusRightHand') }}</span>
        </button>
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentFocus === 'upper' }"
          :title="$t('viewport.titleFocusUpper')"
          @click="changeFocus('upper')"
        >
          <span>{{ $t('viewport.focusUpper') }}</span>
        </button>
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentFocus === 'full' }"
          :title="$t('viewport.titleFocusFull')"
          @click="changeFocus('full')"
        >
          <span>{{ $t('viewport.focusFull') }}</span>
        </button>
      </div>

      <div class="toolbar-divider"></div>

      <!-- View Angle Group (Normal vs Top) -->
      <div class="toolbar-group">
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentAngle === 'normal' }"
          :title="$t('viewport.titleAngleNormal')"
          @click="changeAngle('normal')"
        >
          <span>{{ $t('viewport.angleNormal') }}</span>
        </button>
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentAngle === 'top' }"
          :title="$t('viewport.titleAngleTop')"
          @click="changeAngle('top')"
        >
          <span>{{ $t('viewport.angleTop') }}</span>
        </button>
      </div>

      <div class="toolbar-divider"></div>

      <div class="toolbar-group">
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentPose === 'tpose' }"
          :title="$t('viewport.titlePoseTPose')"
          @click="setPose('tpose')"
        >
          <span>{{ $t('viewport.poseTPose') }}</span>
        </button>
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': currentPose === 'nail' }"
          :title="$t('viewport.titlePoseOpenHand')"
          @click="setPose('nail')"
        >
          <span>{{ $t('viewport.poseOpenHand') }}</span>
        </button>
        <div class="pose-picker-anchor">
          <button
            class="toolbar-btn toolbar-btn--pose-menu"
            :class="{ 'toolbar-btn--active': isPhotoPoseActive }"
            :title="$t('viewport.titlePosePhoto')"
            @click="togglePoseMenu"
          >
            <span>{{ currentPoseButtonLabel }} ▾</span>
          </button>

          <!-- ポーズ選択パレット (ポップオーバー) -->
          <div v-if="isPoseMenuOpen" class="pose-popover-backdrop" @click="closePoseMenu"></div>
          <div v-if="isPoseMenuOpen" class="pose-popover" @click.stop>
            <div class="pose-popover__header">
              <div class="pose-popover__title">
                <span>{{ $t('poses.paletteTitle') }}</span>
              </div>
              <button type="button" class="pose-popover__close" @click="closePoseMenu">✕</button>
            </div>

            <!-- カテゴリ切り替えタブ -->
            <div class="pose-popover__tabs">
              <button
                v-for="cat in categories"
                :key="cat.id"
                type="button"
                class="pose-tab-btn"
                :class="{ 'pose-tab-btn--active': selectedCategory === cat.id }"
                @click="selectedCategory = cat.id"
              >
                {{ $t(cat.labelKey) }}
              </button>
            </div>

            <!-- ポーズ一覧グリッド -->
            <div class="pose-popover__grid">
              <button
                v-for="p in filteredPoseList"
                :key="p.id"
                type="button"
                class="pose-item-card"
                :class="{ 'pose-item-card--active': currentPose === p.id }"
                @click="selectPose(p.id)"
              >
                <span class="pose-item-card__name">{{ $t(p.labelKey) }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="toolbar-divider"></div>

      <div class="toolbar-group">
        <button
          class="toolbar-btn"
          :class="{ 'toolbar-btn--active': gridVisible }"
          :title="$t('viewport.titleGrid')"
          @click="toggleGrid"
        >
          <span>{{ $t('viewport.grid') }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Ref, Watch } from 'vue-property-decorator';
import * as THREE from 'three';
import { SceneManager, FocusTarget, ViewAngle, CameraPreset } from '@/modules/three/SceneManager';
import { VRMLoader } from '@/modules/vrm/VRMLoader';
import { VRM } from '@pixiv/three-vrm';
import { NailModelLoader, LoadedNailAsset } from '@/modules/nail/NailModelLoader';
import { NailAttacher } from '@/modules/nail/NailAttacher';
import {
  FingerId,
  ALL_FINGER_IDS,
  FINGER_DEFINITIONS,
  getOppositeFinger,
  NailTransform,
  CustomTextureItem,
  NailMaterialType,
  NailMToonParams
} from '@/modules/nail/types';
import { VRMExporter, VRMExportOptions } from '@/modules/vrm/VRMExporter';
import { VRMPoseManager, PoseType, POSE_LIST, PoseInfo, PoseCategory } from '@/modules/vrm/VRMPoseManager';

@Component
export default class ThreeCanvas extends Vue {
  @Ref('canvasHost') readonly canvasHost!: HTMLElement;

  private sceneManager: SceneManager | null = null;
  private vrmLoader: VRMLoader = new VRMLoader();
  private poseManager: VRMPoseManager = new VRMPoseManager();
  private nailModelLoader: NailModelLoader = new NailModelLoader();
  private nailAttacher: NailAttacher = new NailAttacher();
  private loadedNailAssets: Map<FingerId, LoadedNailAsset> | null = null;

  private isDragging = false;
  private currentFocus: FocusTarget = 'leftHand';
  private currentAngle: ViewAngle = 'top';
  private currentPose: PoseType = 'tpose';
  private gridVisible = true;
  private isPoseMenuOpen = false;
  private selectedCategory: PoseCategory = 'all';
  private poseList: PoseInfo[] = POSE_LIST;

  get isPhotoPoseActive(): boolean {
    return this.currentPose !== 'tpose' && this.currentPose !== 'nail';
  }

  get currentPoseButtonLabel(): string {
    const pose = this.poseList.find((p) => p.id === this.currentPose);
    if (pose && this.isPhotoPoseActive) {
      return `${this.$t(pose.labelKey)}`;
    }
    return `${this.$t('poses.title')}`;
  }

  get currentVrmFormatLabel(): string {
    const ver = this.$store.state.currentMeta?.vrmFormatVersion;
    if (ver === '1.0' || ver === '0.x') {
      return `VRM ${ver}`;
    }
    return '';
  }

  get categories(): Array<{ id: PoseCategory; labelKey: string }> {
    return [
      { id: 'all', labelKey: 'poses.catAll' },
      { id: 'stream', labelKey: 'poses.catStream' },
      { id: 'salon', labelKey: 'poses.catSalon' },
      { id: 'face', labelKey: 'poses.catFace' },
      { id: 'cute', labelKey: 'poses.catCute' },
      { id: 'basic', labelKey: 'poses.catBasic' },
    ];
  }

  get filteredPoseList(): PoseInfo[] {
    if (this.selectedCategory === 'all') {
      return this.poseList;
    }
    return this.poseList.filter((p) => p.category === this.selectedCategory);
  }

  public togglePoseMenu() {
    this.isPoseMenuOpen = !this.isPoseMenuOpen;
  }

  public closePoseMenu() {
    this.isPoseMenuOpen = false;
  }

  public selectPose(poseId: PoseType) {
    this.setPose(poseId);
    this.closePoseMenu();
  }

  get isLoading(): boolean {
    return this.$store.state.isLoading;
  }

  get loadingProgress(): number {
    return this.$store.state.loadingProgress;
  }

  get loadingMessage(): string {
    return this.$store.state.loadingMessage;
  }

  mounted() {
    this.initThree();
  }

  beforeDestroy() {
    this.cleanup();
  }

  private initThree() {
    if (!this.canvasHost) return;
    this.sceneManager = new SceneManager(this.canvasHost);

    // アニメーションループ内での VRM 更新コールバック
    this.sceneManager.onUpdate((delta) => {
      this.poseManager.update(delta);
      if (this.vrmLoader.currentVRM) {
        this.vrmLoader.currentVRM.update(delta);
      }
    });

    // 初期カメラを現在のフォーカス（左手）とアングル（真上）に設定
    this.sceneManager.currentFocus = this.currentFocus;
    this.sceneManager.currentAngle = this.currentAngle;
    this.sceneManager.updateCamera(this.currentFocus, this.currentAngle);
  }

  public async loadModelFromUrl(url: string, name: string): Promise<VRM | null> {
    if (!this.sceneManager) return null;

    try {
      this.$store.commit('setLoading', {
        isLoading: true,
        progress: 0,
        message: `${name} を読み込み中...`
      });

      // 既存のネイルとモデルをアンロード
      this.nailAttacher.detachAll();
      if (this.vrmLoader.currentVRM) {
        this.sceneManager.scene.remove(this.vrmLoader.currentVRM.scene);
        this.vrmLoader.unload();
      }

      const vrm = await this.vrmLoader.loadFromUrl(url, (progress) => {
        this.$store.commit('setLoading', {
          isLoading: true,
          progress,
          message: `${name} を読み込み中...`
        });
      });

      // 初期値は T-Pose を適用してシーンに追加
      this.currentPose = 'tpose';
      this.vrmLoader.applyTPose(vrm);
      this.sceneManager.scene.add(vrm.scene);
      this.sceneManager.setVRM(vrm);

      console.log('[DEBUG] VRM loaded:', name);
      console.log('[DEBUG] vrm.scene visible:', vrm.scene.visible, 'children:', vrm.scene.children.length);
      console.log('[DEBUG] camera pos:', this.sceneManager.camera.position.toArray());
      console.log('[DEBUG] controls target:', this.sceneManager.controls.target.toArray());

      // メタ情報をストアに登録
      const meta = this.vrmLoader.extractMeta(vrm);
      this.$store.commit('setModel', { name, meta });

      // ネイルが有効化されていた場合は新モデルへ再アタッチ
      if (this.$store.state.nail?.isAttached) {
        await this.attachNails();
      }

      // アバター読み込み後の初期カメラ位置を「左手, 真上, 指先にフォーカス」に設定
      const currentTarget = this.getCurrentTargetFingerId();
      const targetFinger: FingerId = currentTarget.startsWith('left') ? currentTarget : 'leftIndex';
      this.applyInitialCameraView(targetFinger);

      this.$emit('vrm-loaded', { vrm, meta });
      return vrm;
    } catch (err: any) {
      console.error('VRM load error:', err);
      alert('VRMモデルの読み込みに失敗しました: ' + (err.message || '不明なエラー'));
      return null;
    } finally {
      this.$store.commit('setLoading', { isLoading: false });
    }
  }

  public async loadModelFromFile(file: File): Promise<VRM | null> {
    if (!this.sceneManager) return null;

    try {
      this.$store.commit('setLoading', {
        isLoading: true,
        progress: 0,
        message: `${file.name} を読み込み中...`
      });

      this.nailAttacher.detachAll();
      if (this.vrmLoader.currentVRM) {
        this.sceneManager.scene.remove(this.vrmLoader.currentVRM.scene);
        this.vrmLoader.unload();
      }

      const vrm = await this.vrmLoader.loadFromFile(file, (progress) => {
        this.$store.commit('setLoading', {
          isLoading: true,
          progress,
          message: `${file.name} を読み込み中...`
        });
      });

      // 初期値は T-Pose を適用してシーンに追加
      this.currentPose = 'tpose';
      this.vrmLoader.applyTPose(vrm);
      this.sceneManager.scene.add(vrm.scene);
      this.sceneManager.setVRM(vrm);

      const meta = this.vrmLoader.extractMeta(vrm);
      this.$store.commit('setModel', { name: file.name, meta });

      if (this.$store.state.nail?.isAttached) {
        await this.attachNails();
      }

      // アバター読み込み後の初期カメラ位置を「左手, 真上, 指先にフォーカス」に設定
      const currentTarget = this.getCurrentTargetFingerId();
      const targetFinger: FingerId = currentTarget.startsWith('left') ? currentTarget : 'leftIndex';
      this.applyInitialCameraView(targetFinger);

      this.$emit('vrm-loaded', { vrm, meta });
      return vrm;
    } catch (err: any) {
      console.error('VRM file load error:', err);
      alert('VRMモデルの読み込みに失敗しました: ' + (err.message || '不明なエラー'));
      return null;
    } finally {
      this.$store.commit('setLoading', { isLoading: false });
    }
  }

  /**
   * ネイルチップ 3D モデルを読み込み、現在の VRM の指先へ自動装着
   */
  public async attachNails(): Promise<boolean> {
    const vrm = this.vrmLoader.currentVRM;
    if (!vrm) return false;

    try {
      this.$store.commit('nail/setLoading', true);

      // 初回のみモデルを全指一括読み込み
      if (!this.loadedNailAssets) {
        const initialTexId = this.$store.state.nail?.selectedTextureId || undefined;
        this.loadedNailAssets = await this.nailModelLoader.loadAllFingers(initialTexId);

        // モーフターゲット名の抽出
        let morphNames: string[] = [];
        for (const asset of this.loadedNailAssets.values()) {
          if (asset.morphTargetNames.length > 0) {
            morphNames = asset.morphTargetNames;
            break;
          }
        }
        this.$store.commit('nail/setAvailableMorphNames', morphNames);
      }

      // ボーンへアタッチ
      console.log('[DEBUG] attachNails calling attachAll...');
      const autoMeshFit = this.$store.state.nail?.autoMeshFit ?? true;
      this.nailAttacher.attachAll(
        vrm,
        this.loadedNailAssets,
        this.$store.state.nail.configs,
        this.nailModelLoader.getPreset(),
        autoMeshFit
      );
      console.log('[DEBUG] attachNails finished. isAttached:', this.nailAttacher.isAttached());

      // 各指のテクスチャを復元・適用
      await this.restoreFingerTextures();

      this.$store.commit('nail/setAttached', true);
      return true;
    } catch (err: any) {
      console.error('Failed to attach nails:', err);
      alert('ネイルの装着に失敗しました: ' + (err.message || '不明なエラー'));
      return false;
    } finally {
      this.$store.commit('nail/setLoading', false);
    }
  }

  /**
   * 自動フィット設定などの切り替え時に再アタッチを実行
   */
  public async reAttachNails(): Promise<void> {
    const vrm = this.vrmLoader.currentVRM;
    if (!vrm || !this.loadedNailAssets || !this.nailAttacher.isAttached()) return;

    const autoMeshFit = this.$store.state.nail?.autoMeshFit ?? true;
    this.nailAttacher.attachAll(
      vrm,
      this.loadedNailAssets,
      this.$store.state.nail.configs,
      this.nailModelLoader.getPreset(),
      autoMeshFit
    );
    await this.restoreFingerTextures();
  }

  @Watch('$store.state.nail.autoMeshFit')
  onAutoMeshFitChanged() {
    this.reAttachNails();
  }

  /**
   * テクスチャIDから THREE.Texture を解決（プリセットまたはカスタムテクスチャ）
   */
  public async resolveTexture(textureId: string): Promise<THREE.Texture | null> {
    const preset = this.nailModelLoader.getPreset();
    const presetTex = preset.textures.find((t) => t.id === textureId);
    if (presetTex) {
      return await this.nailModelLoader.loadPresetTexture(presetTex);
    }
    const customList: CustomTextureItem[] = this.$store.state.nail.customTextures || [];
    const customTex = customList.find((c) => c.id === textureId);
    if (customTex) {
      return await this.nailModelLoader.loadTextureFromDataUrl(customTex.dataUrl, customTex.id);
    }
    return null;
  }

  /**
   * 保存されているテクスチャ設定を 3D メッシュ（共有マテリアル）へ復元
   */
  public async restoreFingerTextures(): Promise<void> {
    if (!this.loadedNailAssets) return;
    const texId = this.$store.state.nail?.selectedTextureId || 'cheek';
    const texture = await this.resolveTexture(texId);
    if (texture) {
      this.nailModelLoader.applyLoadedTextureToAll(this.loadedNailAssets, texture);
    }
  }

  /**
   * テクスチャを切り替える（全ネイル共有マテリアルへ反映）
   */
  public async changeTexture(textureId: string): Promise<void> {
    if (!this.loadedNailAssets) return;
    const texture = await this.resolveTexture(textureId);
    if (!texture) {
      console.warn(`[ThreeCanvas] Texture not found for id: ${textureId}`);
      return;
    }

    this.nailModelLoader.applyLoadedTextureToAll(this.loadedNailAssets, texture);
    this.$store.commit('nail/setSelectedTextureId', textureId);
    this.$store.commit('nail/setAllFingerTextures', textureId);
  }

  /**
   * 全ネイルチップをデタッチ
   */
  public detachNails(): void {
    this.nailAttacher.detachAll();
    this.$store.commit('nail/setAttached', false);
  }

  /**
   * ネイルのマテリアル種別（mtoon / standard）を切り替え
   */
  public setNailMaterialType(type: NailMaterialType, params?: NailMToonParams): void {
    if (this.loadedNailAssets) {
      this.nailModelLoader.setMaterialType(this.loadedNailAssets, type, params);
    }
  }

  /**
   * 指定指のトランスフォーム変更を 3D メッシュへ反映
   */
  public updateNailTransform(payload: { fingerId: FingerId; key?: keyof NailTransform; value?: number }): void {
    const { fingerId } = payload;
    const configs = this.$store.state.nail.configs;
    const targetConfig = configs[fingerId];
    if (targetConfig) {
      this.nailAttacher.updateTransform(fingerId, targetConfig.transform);
    }

    // 左右対称同期
    if (this.$store.state.nail.symmetrySync) {
      const oppId = getOppositeFinger(fingerId);
      const oppConfig = configs[oppId];
      if (oppConfig) {
        this.nailAttacher.updateTransform(oppId, oppConfig.transform);
      }
    }
  }

  /**
   * 全指のトランスフォームを一括反映
   */
  public updateAllNailTransforms(): void {
    const configs = this.$store.state.nail.configs;
    for (const id of ALL_FINGER_IDS) {
      const cfg = configs[id];
      if (cfg) {
        this.nailAttacher.updateTransform(id, cfg.transform);
      }
    }
  }

  /**
   * Vuexに反映されたネイル設定（トランスフォーム、モーフ、テクスチャ、マテリアル）を
   * 3D空間上の全ネイルメッシュへ一括再同期
   */
  public async syncAllNailState(): Promise<void> {
    if (!this.loadedNailAssets || !this.nailAttacher.isAttached()) return;

    this.updateAllNailTransforms();

    const configs = this.$store.state.nail.configs;
    for (const id of ALL_FINGER_IDS) {
      const cfg = configs[id];
      if (cfg && cfg.morphs) {
        this.nailAttacher.updateMorphs(id, cfg.morphs);
      }
    }

    const matType = this.$store.state.nail.materialType;
    const mtoonParams = this.$store.state.nail.mtoonParams;
    this.setNailMaterialType(matType, mtoonParams);

    await this.restoreFingerTextures();
  }


  /**
   * 指定指のモーフウェイトを 3D メッシュへ反映
   */
  public updateNailMorph(payload: { fingerId: FingerId; name?: string; value?: number }): void {
    const { fingerId } = payload;
    const configs = this.$store.state.nail.configs;
    const targetConfig = configs[fingerId];
    if (targetConfig) {
      this.nailAttacher.updateMorphs(fingerId, targetConfig.morphs);
    }

    if (this.$store.state.nail.symmetrySync) {
      const oppId = getOppositeFinger(fingerId);
      const oppConfig = configs[oppId];
      if (oppConfig) {
        this.nailAttacher.updateMorphs(oppId, oppConfig.morphs);
      }
    }
  }

  /**
   * アバター読み込み後の初期カメラ位置（左手・真上・全指が収まるようフォーカス）を設定
   */
  public applyInitialCameraView(fingerId?: FingerId): void {
    if (!this.sceneManager) return;
    const targetFinger: FingerId = fingerId || 'leftIndex';
    this.$store.commit('nail/setSelectedFinger', targetFinger);
    this.currentFocus = 'leftHand';
    this.currentAngle = 'top';
    this.sceneManager.currentFocus = 'leftHand';
    this.sceneManager.currentAngle = 'top';

    if (this.vrmLoader.currentVRM?.scene) {
      this.vrmLoader.currentVRM.scene.updateMatrixWorld(true);
    }
    this.focusHand('left');
  }

  /**
   * 指定した手（左手または右手）の全指・手首が画面内に美しく収まるようカメラ位置・距離を自動調整
   */
  public focusHand(side: 'left' | 'right' = 'left'): void {
    if (!this.sceneManager) return;

    const vrm = this.vrmLoader.currentVRM;
    const isLeft = side === 'left';
    this.currentFocus = isLeft ? 'leftHand' : 'rightHand';
    this.sceneManager.currentFocus = this.currentFocus;

    const points: THREE.Vector3[] = [];

    // 1. 各指先の位置（ネイルアンカーまたはDistalボーン）
    const fingerIds: FingerId[] = isLeft
      ? ['leftThumb', 'leftIndex', 'leftMiddle', 'leftRing', 'leftLittle']
      : ['rightThumb', 'rightIndex', 'rightMiddle', 'rightRing', 'rightLittle'];

    for (const id of fingerIds) {
      const tipPos = this.getFingerTipPosition(id);
      if (tipPos) {
        points.push(tipPos);
      }
    }

    // 2. 手首（Handボーン）および各指の付け根（Proximalボーン）
    if (vrm) {
      const wristBoneName = isLeft ? 'leftHand' : 'rightHand';
      const wristNode =
        vrm.humanoid?.getNormalizedBoneNode(wristBoneName as any) ||
        vrm.humanoid?.getRawBoneNode(wristBoneName as any);
      if (wristNode) {
        wristNode.updateWorldMatrix(true, false);
        const p = new THREE.Vector3();
        wristNode.getWorldPosition(p);
        points.push(p);
      }

      const proximalBones = isLeft
        ? [
            'leftThumbMetacarpal',
            'leftThumbProximal',
            'leftIndexProximal',
            'leftMiddleProximal',
            'leftRingProximal',
            'leftLittleProximal'
          ]
        : [
            'rightThumbMetacarpal',
            'rightThumbProximal',
            'rightIndexProximal',
            'rightMiddleProximal',
            'rightRingProximal',
            'rightLittleProximal'
          ];

      for (const boneName of proximalBones) {
        const node =
          vrm.humanoid?.getNormalizedBoneNode(boneName as any) ||
          vrm.humanoid?.getRawBoneNode(boneName as any);
        if (node) {
          node.updateWorldMatrix(true, false);
          const p = new THREE.Vector3();
          node.getWorldPosition(p);
          points.push(p);
        }
      }
    }

    // 手のランドマーク座標から中心と大きさを算出
    let center = new THREE.Vector3();
    let distance = 0.42;

    if (points.length > 0) {
      const box = new THREE.Box3();
      for (const p of points) {
        box.expandByPoint(p);
      }
      box.getCenter(center);

      // バウンディングスフィアの半径から必要なカメラ距離を計算
      const sphere = new THREE.Sphere();
      box.getBoundingSphere(sphere);
      const radius = Math.max(sphere.radius, 0.09); // 最低9cm

      const camera = this.sceneManager.camera;
      const fovRad = (camera.fov * Math.PI) / 180;
      const aspect = camera.aspect || 1.0;
      const hFovRad = 2 * Math.atan(Math.tan(fovRad / 2) * aspect);

      const distV = radius / Math.sin(fovRad / 2);
      const distH = radius / Math.sin(hFovRad / 2);
      const reqDist = Math.max(distV, distH);

      // ツールバーや画面端の余白を考慮して 1.45 倍のマージンを確保（最低 0.40m）
      distance = Math.max(0.40, reqDist * 1.45);
    } else {
      // フォールバック: ボーン位置基準
      const handPos = this.sceneManager.getBoneWorldPosition(isLeft ? 'leftHand' : 'rightHand');
      center = new THREE.Vector3(
        handPos.x + (isLeft ? 0.08 : -0.08),
        handPos.y,
        handPos.z
      );
      distance = 0.42;
    }

    // カメラとOrbitControlsを更新
    this.sceneManager.controls.target.copy(center);
    const isTop = this.currentAngle === 'top';

    if (isTop) {
      // 真上（俯瞰）: +Y 方向から見下ろす（特異点回避のため微小な +0.001 Z）
      this.sceneManager.camera.position.set(
        center.x,
        center.y + distance,
        center.z + 0.001
      );
    } else {
      // 斜め正面
      this.sceneManager.camera.position.set(
        center.x,
        center.y + distance * 0.25,
        center.z + distance * 0.95
      );
    }

    this.sceneManager.controls.update();
  }

  public getCurrentFocus(): FocusTarget {
    return this.currentFocus;
  }

  /**
   * 現在選択中の指先または指定の指先へカメラをフォーカス
   */
  public focusFinger(fingerId?: FingerId): void {
    const targetFingerId: FingerId = fingerId || this.getCurrentTargetFingerId();
    this.currentFocus = 'fingertip';
    const worldPos = this.getFingerTipPosition(targetFingerId);
    if (worldPos && this.sceneManager) {
      this.sceneManager.focusOnPoint(worldPos, 0.24);
    }
  }

  private getCurrentTargetFingerId(): FingerId {
    const sel = this.$store.state.nail?.selectedFinger as string;
    if (sel && (sel.startsWith('left') || sel.startsWith('right'))) {
      return sel as FingerId;
    }
    return 'leftIndex';
  }

  public getFingerTipPosition(fingerId: FingerId): THREE.Vector3 | null {
    // 1. ネイルが装着されていればそのアンカー位置
    const attachedPos = this.nailAttacher.getFingerTipWorldPosition(fingerId);
    if (attachedPos) return attachedPos;

    // 2. ネイル未装着時はVRMのDistalボーン位置
    const vrm = this.vrmLoader.currentVRM;
    if (!vrm) return null;
    const def = FINGER_DEFINITIONS[fingerId];
    const boneNode = vrm.humanoid?.getNormalizedBoneNode(def.vrmBoneName as any)
      || vrm.humanoid?.getRawBoneNode(def.vrmBoneName as any);
    if (boneNode) {
      boneNode.updateWorldMatrix(true, false);
      const pos = new THREE.Vector3();
      boneNode.getWorldPosition(pos);
      return pos;
    }
    return null;
  }

  /**
   * 現在のポーズに合わせて配信確認用の手元アップカメラへフォーカス
   */
  public focusCurrentHandCloseUp(): void {
    const vrm = this.vrmLoader.currentVRM;
    if (!this.sceneManager || !vrm) return;

    const info = POSE_LIST.find((p) => p.id === this.currentPose);
    let targetHand: 'right' | 'left' | 'both' = 'both';
    if (info && (info.cameraFocus === 'right' || info.cameraFocus === 'left' || info.cameraFocus === 'both')) {
      targetHand = info.cameraFocus;
    } else if (this.currentFocus === 'leftHand') {
      targetHand = 'left';
    } else if (this.currentFocus === 'rightHand') {
      targetHand = 'right';
    }

    this.currentFocus = targetHand === 'left' ? 'leftHand' : targetHand === 'right' ? 'rightHand' : 'hands';
    this.sceneManager.currentFocus = this.currentFocus;
    this.sceneManager.focusOnHand(targetHand, vrm, true);
  }

  public async setPose(pose: PoseType) {
    this.currentPose = pose;
    const vrm = this.vrmLoader.currentVRM;
    if (!vrm) return;

    await this.poseManager.applyPose(vrm, pose);

    // ポーズ変更に合わせてカメラターゲットを新ボーン位置に追従
    this.$nextTick(() => {
      if (this.sceneManager) {
        const info = POSE_LIST.find((p) => p.id === pose);
        if (info) {
          this.sceneManager.focusOnHand(info.cameraFocus, vrm, Boolean(info.closeUp));
        } else if (this.currentFocus === 'fingertip') {
          this.focusFinger();
        } else if (this.currentFocus === 'leftHand') {
          this.focusHand('left');
        } else if (this.currentFocus === 'rightHand') {
          this.focusHand('right');
        } else {
          this.sceneManager.updateCamera();
        }
      }
    });
  }

  public togglePhotoPose() {
    this.togglePoseMenu();
  }

  public async capture(transparent = false): Promise<{ dataUrl: string; blob: Blob } | null> {
    if (!this.sceneManager) return null;
    return await this.sceneManager.captureScreenshot({ transparent });
  }

  public async triggerCapture() {
    const result = await this.capture(false);
    if (result) {
      this.$emit('capture', result);
    }
  }

  public changeFocus(focus: FocusTarget) {
    this.currentFocus = focus;
    if (focus === 'fingertip') {
      this.focusFinger();
    } else if (focus === 'leftHand') {
      this.focusHand('left');
    } else if (focus === 'rightHand') {
      this.focusHand('right');
    } else if (this.sceneManager) {
      this.sceneManager.updateCamera(focus, this.currentAngle);
    }
  }

  public changeAngle(angle: ViewAngle) {
    this.currentAngle = angle;
    if (this.currentFocus === 'fingertip') {
      this.focusFinger();
    } else if (this.currentFocus === 'leftHand') {
      this.focusHand('left');
    } else if (this.currentFocus === 'rightHand') {
      this.focusHand('right');
    } else if (this.sceneManager) {
      this.sceneManager.updateCamera(this.currentFocus, angle);
    }
  }

  public changeCamera(preset: CameraPreset) {
    if (preset === 'top') {
      this.changeAngle('top');
    } else {
      this.changeFocus(preset as FocusTarget);
    }
  }

  public toggleGrid() {
    if (this.sceneManager) {
      this.gridVisible = this.sceneManager.toggleGrid();
    }
  }

  // ドラッグ＆ドロップ処理
  private onDragOver() {
    this.isDragging = true;
  }

  private onDragLeave() {
    this.isDragging = false;
  }

  private onDrop(e: DragEvent) {
    this.isDragging = false;
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (file.name.toLowerCase().endsWith('.vrm')) {
      this.loadModelFromFile(file);
    } else {
      alert('VRM形式（.vrm）のファイルをドロップしてください。');
    }
  }

  public getCurrentVRM(): VRM | null {
    return this.vrmLoader.currentVRM;
  }

  public getAttachedNailCount(): number {
    return this.nailAttacher.getAllAttached().size;
  }

  /**
   * 現在のVRMアバターとネイルを統合したVRMファイルをエクスポート
   */
  public async exportVRM(options?: VRMExportOptions): Promise<Blob> {
    const vrm = this.vrmLoader.currentVRM;
    if (!vrm) {
      throw new Error('VRMモデルが読み込まれていません。');
    }

    const rawBuffer = this.vrmLoader.originalRawBuffer;
    if (!rawBuffer) {
      throw new Error('元モデルのバイナリバッファが見つかりません。');
    }

    // エクスポート計算時は一時的にTポーズにしてボーン基準の相対座標を正確に計算
    const previousPose = this.currentPose;
    if (previousPose !== 'tpose') {
      this.vrmLoader.applyTPose(vrm);
      vrm.scene.updateMatrixWorld(true);
    }

    try {
      const attachedNails = this.nailAttacher.getAllAttached();
      const meta = this.$store.state.currentMeta;
      const exportOptions: VRMExportOptions = {
        avatarTitle: options?.avatarTitle || meta?.title,
        avatarAuthors: options?.avatarAuthors || meta?.authors,
        avatarVersion: options?.avatarVersion || meta?.version,
        materialType: options?.materialType || this.$store.state.nail?.materialType || 'mtoon',
        mtoonParams: options?.mtoonParams,
      };

      const exportedBlob = await VRMExporter.exportVRM(
        rawBuffer,
        vrm,
        attachedNails,
        exportOptions
      );

      return exportedBlob;
    } finally {
      // ポーズを元に戻す
      if (previousPose !== 'tpose') {
        await this.poseManager.applyPose(vrm, previousPose);
        vrm.scene.updateMatrixWorld(true);
      }
    }
  }


  private cleanup() {
    this.nailAttacher.detachAll();
    if (this.vrmLoader.currentVRM && this.sceneManager) {
      this.sceneManager.scene.remove(this.vrmLoader.currentVRM.scene);
      this.vrmLoader.unload();
    }
    if (this.sceneManager) {
      this.sceneManager.dispose();
      this.sceneManager = null;
    }
  }
}
</script>

<style lang="scss" scoped>
.three-canvas-container {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
  background-color: #faf0f4;
}

.canvas-host {
  width: 100%;
  height: 100%;
}

/* Drag & Drop Overlay */
.drag-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(255, 117, 151, 0.15);
  border: 3px dashed $accent-pink;
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
  pointer-events: none;

  &__content {
    background: $bg-secondary;
    padding: $space-lg $space-xl;
    border-radius: $radius-lg;
    text-align: center;
    box-shadow: $shadow-lg;
    border: 1px solid $border-medium;
  }

  &__icon {
    font-size: 3rem;
    display: block;
    margin-bottom: $space-sm;
  }

  &__text {
    font-size: $font-size-base;
    font-weight: 600;
    color: $text-primary;
  }
}

/* Loading Overlay */
.loading-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(74, 56, 61, 0.35);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 60;
}

.loading-card {
  background: $bg-secondary;
  border: 1px solid $border-medium;
  border-radius: $radius-lg;
  padding: $space-xl;
  width: 320px;
  text-align: center;
  box-shadow: $shadow-lg;

  &__message {
    font-size: $font-size-sm;
    font-weight: 600;
    margin: $space-md 0 $space-sm;
    color: $text-primary;
  }

  &__percent {
    font-size: $font-size-xs;
    color: $accent-pink;
    font-weight: 700;
  }
}

.loading-spinner {
  width: 36px;
  height: 36px;
  border: 3px solid rgba(255, 117, 151, 0.2);
  border-top-color: $accent-pink;
  border-radius: 50%;
  margin: 0 auto;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.loading-bar {
  width: 100%;
  height: 6px;
  background: $bg-tertiary;
  border-radius: $radius-full;
  overflow: hidden;
  margin-bottom: $space-xs;

  &__fill {
    height: 100%;
    background: $accent-gradient;
    transition: width 0.2s ease;
  }
}

/* Viewport Top-Left: VRM Compatibility Badge & Stream Hand-Check Controls */
.viewport-top-left {
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  pointer-events: none;

  @media (max-width: $breakpoint-mobile) {
    top: 10px;
    left: 10px;
    gap: 6px;
    max-width: calc(100% - 148px);
  }
}

.vrm-compat-badge {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(185, 155, 248, 0.45);
  border-radius: $radius-full;
  padding: 5px 12px;
  font-size: 11px;
  font-weight: 700;
  color: $text-primary;
  box-shadow: 0 4px 12px rgba(185, 155, 248, 0.18);
  user-select: none;
  white-space: nowrap;

  @media (max-width: $breakpoint-mobile) {
    padding: 4px 9px;
    font-size: 10px;
    gap: 5px;
  }

  &__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: linear-gradient(135deg, #34d399 0%, #10b981 100%);
    box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.2);
    flex-shrink: 0;
  }

  &__label {
    letter-spacing: 0.01em;
  }

  &__active {
    padding: 1px 7px;
    border-radius: $radius-full;
    background: $accent-gradient;
    color: #ffffff;
    font-size: 10px;
    font-weight: 800;
    line-height: 1.4;
  }
}

.stream-hand-check {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(14px);
  border: 1px solid $border-medium;
  border-radius: 16px;
  padding: 5px 8px;
  box-shadow: 0 6px 18px rgba(230, 140, 165, 0.2);

  @media (max-width: $breakpoint-mobile) {
    padding: 4px 6px;
    gap: 3px;
    border-radius: 12px;
  }
}

.stream-check-divider {
  width: 1px;
  height: 14px;
  background-color: $border-subtle;
  margin: 0 2px;
  flex-shrink: 0;
}

.stream-check-btn {
  padding: 5px 10px;
  border-radius: $radius-full;
  font-size: 11px;
  font-weight: 700;
  color: $text-secondary;
  background: transparent;
  transition: all $transition-fast;
  white-space: nowrap;
  cursor: pointer;

  @media (max-width: $breakpoint-mobile) {
    padding: 4px 8px;
    font-size: 10px;
  }

  &:hover {
    color: $accent-pink;
    background: $bg-tertiary;
  }

  &--camera {
    color: $accent-pink;
    background: rgba(255, 117, 151, 0.12);

    &:hover {
      background: rgba(255, 117, 151, 0.22);
      color: $accent-pink;
    }
  }

  &--active {
    color: #ffffff;
    background: $accent-gradient;
    box-shadow: 0 2px 8px rgba(255, 117, 151, 0.35);

    &:hover {
      background: $accent-gradient-hover;
      color: #ffffff;
    }
  }
}

/* Floating Viewport Toolbar */
.viewport-toolbar {
  position: absolute;
  bottom: $space-lg;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(14px);
  border: 1px solid $border-medium;
  border-radius: $radius-full;
  padding: 6px 14px;
  display: flex;
  align-items: center;
  gap: $space-sm;
  box-shadow: 0 6px 20px rgba(230, 140, 165, 0.22);
  z-index: 20;

  @media (max-width: $breakpoint-mobile) {
    bottom: $space-xs;
    max-width: calc(100% - 16px);
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    padding: 4px 8px;
    gap: 4px;
    border-radius: $radius-lg;
    scrollbar-width: none;
    &::-webkit-scrollbar {
      display: none;
    }
  }
}

.toolbar-group {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.toolbar-divider {
  width: 1px;
  height: 16px;
  background-color: $border-subtle;
  margin: 0 4px;
  flex-shrink: 0;
}

.toolbar-btn {
  padding: 6px 12px;
  border-radius: $radius-full;
  font-size: $font-size-xs;
  font-weight: 600;
  color: $text-secondary;
  background: transparent;
  transition: all $transition-fast;
  flex-shrink: 0;
  white-space: nowrap;

  @media (max-width: $breakpoint-mobile) {
    padding: 5px 9px;
    font-size: 11px;
  }

  &:hover {
    color: $accent-pink;
    background: $bg-tertiary;
  }

  &--active {
    color: #ffffff;
    background: $accent-gradient;
    box-shadow: 0 2px 8px rgba(255, 117, 151, 0.35);

    &:hover {
      background: $accent-gradient-hover;
      color: #ffffff;
    }
  }

  &--camera {
    background: rgba(255, 117, 151, 0.12);
    color: $accent-pink;
    font-weight: 700;

    &:hover {
      background: rgba(255, 117, 151, 0.22);
      color: $accent-pink;
      transform: translateY(-1px);
    }
  }
}

/* Pose Popover */
.pose-picker-anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.pose-popover-backdrop {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  z-index: 99;
}

.pose-popover {
  position: absolute;
  bottom: calc(100% + 14px);
  left: 50%;
  transform: translateX(-50%);
  width: 360px;
  max-width: 90vw;
  max-height: 440px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(16px);
  border: 1px solid rgba(246, 173, 198, 0.5);
  border-radius: 18px;
  padding: 14px;
  box-shadow: 0 12px 36px rgba(230, 140, 165, 0.28);
  display: flex;
  flex-direction: column;
  gap: 10px;
  z-index: 100;
  animation: popoverFadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1);

  @media (max-width: $breakpoint-mobile) {
    width: 310px;
    max-height: 380px;
    padding: 10px;
  }
}

@keyframes popoverFadeIn {
  from {
    opacity: 0;
    transform: translate(-50%, 8px) scale(0.97);
  }
  to {
    opacity: 1;
    transform: translate(-50%, 0) scale(1);
  }
}

.pose-popover__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid $border-subtle;
}

.pose-popover__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: $font-size-sm;
  font-weight: 700;
  color: $text-primary;
}

.pose-popover__close {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 13px;
  color: $text-secondary;
  background: rgba(0, 0, 0, 0.04);
  transition: all $transition-fast;

  &:hover {
    background: rgba(244, 114, 182, 0.15);
    color: $accent-pink;
  }
}

.pose-popover__tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(253, 242, 244, 0.7);
  padding: 3px;
  border-radius: 10px;
  overflow-x: auto;
  scrollbar-width: none;
  &::-webkit-scrollbar {
    display: none;
  }
}

.pose-tab-btn {
  flex: 1;
  padding: 5px 8px;
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
  border-radius: 8px;
  background: transparent;
  white-space: nowrap;
  transition: all $transition-fast;
  text-align: center;

  &:hover {
    color: $accent-pink;
  }

  &--active {
    background: #ffffff;
    color: $accent-pink;
    box-shadow: 0 2px 6px rgba(230, 140, 165, 0.18);
  }
}

.pose-popover__grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  overflow-y: auto;
  max-height: 280px;
  padding-right: 2px;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(246, 173, 198, 0.4);
    border-radius: 4px;
  }
}

.pose-item-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.8);
  border: 1px solid rgba(246, 173, 198, 0.25);
  border-radius: 12px;
  transition: all $transition-fast;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: #fff5f7;
    border-color: rgba(244, 114, 182, 0.6);
    transform: translateY(-1px);
    box-shadow: 0 4px 10px rgba(244, 114, 182, 0.12);
  }

  &--active {
    background: linear-gradient(135deg, rgba(244, 114, 182, 0.15) 0%, rgba(236, 72, 153, 0.25) 100%);
    border-color: #ec4899;
    font-weight: 700;
    color: #be185d;
    box-shadow: 0 3px 8px rgba(236, 72, 153, 0.2);
  }

  &__icon {
    font-size: 16px;
    flex-shrink: 0;
  }

  &__name {
    font-size: 12px;
    font-weight: 600;
    color: $text-primary;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
