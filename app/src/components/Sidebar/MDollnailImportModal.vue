<template>
  <div v-if="visible" class="mdoll-modal-overlay" @click.self="closeModal">
    <div
      class="mdoll-modal"
      :class="{ 'mdoll-modal--package': !!parsedPackage }"
      role="dialog"
      aria-modal="true"
    >
      <!-- ヘッダー -->
      <div class="mdoll-modal__header">
        <div class="mdoll-modal__title-wrap">
          <span class="mdoll-modal__badge">BOOTH / MDollnail</span>
          <h3 class="mdoll-modal__title">{{ $t('texture.mdollModalTitle') }}</h3>
        </div>
        <button type="button" class="mdoll-modal__close" @click="closeModal">✕</button>
      </div>

      <!-- 本体 -->
      <div class="mdoll-modal__body">
        <p class="mdoll-modal__desc">{{ $t('texture.mdollModalDesc') }}</p>

        <!-- マルチファイル / .unitypackage ドロップゾーン -->
        <div
          class="mdoll-dropzone"
          :class="{ 'mdoll-dropzone--dragover': isDragOver }"
          @dragover.prevent="isDragOver = true"
          @dragleave.prevent="isDragOver = false"
          @drop.prevent="onDropFiles"
          @click="triggerMultiFileInput"
        >
          <input
            ref="multiFileInput"
            type="file"
            class="file-input-hidden"
            accept="image/png,image/jpeg,image/webp,.unitypackage"
            multiple
            @change="onMultiFileSelected"
          />
          <span class="mdoll-dropzone__icon">💅</span>
          <div class="mdoll-dropzone__text">
            <span class="mdoll-dropzone__main">{{ $t('texture.mdollDropTitle') }}</span>
            <span class="mdoll-dropzone__sub">{{ $t('texture.mdollDropSub') }}</span>
          </div>
        </div>

        <!-- .unitypackage 解析中ローディング -->
        <div v-if="isParsingPackage" class="mdoll-loading">
          <span class="mdoll-loading__spinner">⏳</span>
          <span>{{ $t('texture.unityPkgParsing') }}</span>
        </div>

        <!-- .unitypackage 内テクスチャ一覧ブラウザ -->
        <div v-if="parsedPackage" class="upkg-browser">
          <div class="upkg-browser__header">
            <div class="upkg-browser__title-row">
              <span class="upkg-browser__pkg-badge">📦 .unitypackage</span>
              <span class="upkg-browser__pkg-name" :title="parsedPackage.packageName">
                {{ parsedPackage.packageName }}
              </span>
              <span class="upkg-browser__count">
                {{ $t('texture.unityPkgFoundCount', { count: parsedPackage.textures.length }) }}
              </span>
            </div>
            <button
              type="button"
              class="mdoll-mini-btn mdoll-mini-btn--clear"
              :title="$t('texture.unityPkgClear')"
              @click="clearPackage"
            >
              ✕
            </button>
          </div>

          <p class="upkg-browser__hint">{{ $t('texture.unityPkgSelectHint') }}</p>

          <!-- フィルタバー（形状タブ + マップ種別切替） -->
          <div class="upkg-filters">
            <div v-if="parsedPackage.detectedShapes.length > 0" class="upkg-shape-tabs">
              <button
                type="button"
                class="upkg-chip"
                :class="{ 'upkg-chip--active': pkgShapeFilter === 'all' }"
                @click="pkgShapeFilter = 'all'"
              >
                {{ $t('texture.unityPkgFilterAll') }} ({{ countForShape('all') }})
              </button>
              <button
                v-for="s in parsedPackage.detectedShapes"
                :key="s"
                type="button"
                class="upkg-chip"
                :class="{ 'upkg-chip--active': pkgShapeFilter === s }"
                @click="pkgShapeFilter = s"
              >
                {{ s }} ({{ countForShape(s) }})
              </button>
            </div>

            <div class="upkg-kind-toggle">
              <button
                type="button"
                class="upkg-kind-btn"
                :class="{ 'upkg-kind-btn--active': pkgKindFilter === 'maintex' }"
                @click="pkgKindFilter = 'maintex'"
              >
                {{ $t('texture.unityPkgFilterMainOnly') }}
              </button>
              <button
                type="button"
                class="upkg-kind-btn"
                :class="{ 'upkg-kind-btn--active': pkgKindFilter === 'all' }"
                @click="pkgKindFilter = 'all'"
              >
                {{ $t('texture.unityPkgFilterAllMaps') }}
              </button>
            </div>
          </div>

          <!-- テクスチャサムネイル一覧グリッド -->
          <div v-if="filteredPackageTextures.length > 0" class="upkg-grid">
            <button
              v-for="entry in filteredPackageTextures"
              :key="entry.guid"
              type="button"
              class="upkg-card"
              :class="{ 'upkg-card--selected': isPackageEntrySelected(entry) }"
              :title="entry.assetPath"
              @click="selectPackageEntry(entry)"
            >
              <div class="upkg-card__thumb">
                <img :src="entry.thumbnailUrl" :alt="entry.fileName" loading="lazy" />
                <span v-if="entry.shape" class="upkg-card__shape-tag">{{ entry.shape }}</span>
                <span
                  v-if="entry.mapKind !== 'maintex'"
                  class="upkg-card__kind-tag"
                  :class="`upkg-card__kind-tag--${entry.mapKind}`"
                >
                  {{ entry.mapKind === 'normal' ? 'NRM' : 'LAME' }}
                </span>
              </div>
              <div class="upkg-card__info">
                <span class="upkg-card__name">{{ entry.fileName }}</span>
                <span class="upkg-card__size">{{ formatFileSize(entry.sizeBytes) }}</span>
              </div>
            </button>
          </div>
          <p v-else class="upkg-empty">{{ $t('texture.unityPkgNoMatch') }}</p>

          <!-- 関連ラメマスク候補のワンクリック切替（複数候補がある場合） -->
          <div v-if="companionLameMasks.length > 0 && selectedMainGuid" class="upkg-companions">
            <span class="upkg-companions__label">{{ $t('texture.unityPkgCompanionLame') }}</span>
            <div class="upkg-companions__chips">
              <button
                v-for="lame in companionLameMasks"
                :key="lame.guid"
                type="button"
                class="upkg-chip upkg-chip--sm"
                :class="{ 'upkg-chip--active': selectedLameGuid === lame.guid }"
                @click="selectCompanionLame(lame)"
              >
                {{ lame.fileName }}
              </button>
              <button
                type="button"
                class="upkg-chip upkg-chip--sm"
                :class="{ 'upkg-chip--active': !selectedLameGuid }"
                @click="clearSlot('lamemask')"
              >
                {{ $t('texture.unityPkgNone') }}
              </button>
            </div>
          </div>
        </div>

        <!-- 読み込んだファイルスロット（maintex / normal / lamemask） -->
        <div class="mdoll-slots">
          <div class="mdoll-slot" :class="{ 'mdoll-slot--filled': !!mainTexFile }">
            <div class="mdoll-slot__meta">
              <span class="mdoll-slot__tag mdoll-slot__tag--req">{{ $t('texture.mdollSlotMain') }}</span>
              <span class="mdoll-slot__filename">{{ mainTexFile ? mainTexFile.name : $t('texture.mdollNotSelected') }}</span>
            </div>
            <div class="mdoll-slot__actions">
              <button type="button" class="mdoll-mini-btn" @click="triggerSingleSlot('maintex')">
                {{ $t('texture.mdollSelectBtn') }}
              </button>
            </div>
          </div>

          <div class="mdoll-slot" :class="{ 'mdoll-slot--filled': !!normalFile }">
            <div class="mdoll-slot__meta">
              <span class="mdoll-slot__tag">{{ $t('texture.mdollSlotNormal') }}</span>
              <span class="mdoll-slot__filename">{{ normalFile ? normalFile.name : $t('texture.mdollOptional') }}</span>
            </div>
            <div class="mdoll-slot__actions">
              <button type="button" class="mdoll-mini-btn" @click="triggerSingleSlot('normal')">
                {{ $t('texture.mdollSelectBtn') }}
              </button>
              <button v-if="normalFile" type="button" class="mdoll-mini-btn mdoll-mini-btn--clear" @click="clearSlot('normal')">
                ✕
              </button>
            </div>
          </div>

          <div class="mdoll-slot" :class="{ 'mdoll-slot--filled': !!lameMaskFile }">
            <div class="mdoll-slot__meta">
              <span class="mdoll-slot__tag">{{ $t('texture.mdollSlotLame') }}</span>
              <span class="mdoll-slot__filename">{{ lameMaskFile ? lameMaskFile.name : $t('texture.mdollOptional') }}</span>
            </div>
            <div class="mdoll-slot__actions">
              <button type="button" class="mdoll-mini-btn" @click="triggerSingleSlot('lamemask')">
                {{ $t('texture.mdollSelectBtn') }}
              </button>
              <button v-if="lameMaskFile" type="button" class="mdoll-mini-btn mdoll-mini-btn--clear" @click="clearSlot('lamemask')">
                ✕
              </button>
            </div>
          </div>

          <input
            ref="slotFileInput"
            type="file"
            class="file-input-hidden"
            accept="image/png,image/jpeg,image/webp"
            @change="onSingleSlotSelected"
          />
        </div>

        <!-- 設定エリア（maintex ロード後に表示） -->
        <div v-if="mainTexImg" class="mdoll-config">
          <!-- 表示名 -->
          <div class="mdoll-field">
            <label class="mdoll-field__label">{{ $t('texture.mdollNameLabel') }}</label>
            <input
              v-model="textureName"
              type="text"
              class="mdoll-input"
              maxlength="60"
            />
          </div>

          <!-- 形状選択 -->
          <div class="mdoll-field">
            <label class="mdoll-field__label">{{ $t('texture.mdollShapeLabel') }}</label>
            <div class="mdoll-pill-group">
              <button
                v-for="s in shapeOptions"
                :key="s"
                type="button"
                class="mdoll-pill"
                :class="{ 'mdoll-pill--active': shape === s }"
                @click="setShape(s)"
              >
                {{ s }}
              </button>
            </div>
          </div>

          <!-- 左右モード選択 -->
          <div class="mdoll-field">
            <label class="mdoll-field__label">{{ $t('texture.mdollHandModeLabel') }}</label>
            <div class="mdoll-pill-group mdoll-pill-group--3">
              <button
                type="button"
                class="mdoll-pill"
                :class="{ 'mdoll-pill--active': handMode === 'asymmetric' }"
                @click="setHandMode('asymmetric')"
              >
                {{ $t('texture.mdollHandAsymmetric') }}
              </button>
              <button
                type="button"
                class="mdoll-pill"
                :class="{ 'mdoll-pill--active': handMode === 'leftOnly' }"
                @click="setHandMode('leftOnly')"
              >
                {{ $t('texture.mdollHandTopOnly') }}
              </button>
              <button
                type="button"
                class="mdoll-pill"
                :class="{ 'mdoll-pill--active': handMode === 'rightOnly' }"
                @click="setHandMode('rightOnly')"
              >
                {{ $t('texture.mdollHandBottomOnly') }}
              </button>
            </div>
            <label v-if="handMode === 'asymmetric'" class="mdoll-checkbox">
              <input v-model="swapHands" type="checkbox" @change="schedulePreview" />
              <span>{{ $t('texture.mdollSwapHands') }}</span>
            </label>
          </div>

          <!-- 微調整スライダー -->
          <div class="mdoll-sliders">
            <div class="mdoll-slider-row">
              <span class="mdoll-slider-row__label">{{ $t('texture.mdollScaleLabel') }}</span>
              <input
                v-model.number="scale"
                type="range"
                min="0.85"
                max="1.25"
                step="0.01"
                @input="schedulePreview"
              />
              <span class="mdoll-slider-row__val">{{ Math.round(scale * 100) }}%</span>
            </div>
            <div class="mdoll-slider-row">
              <span class="mdoll-slider-row__label">{{ $t('texture.mdollOffsetYLabel') }}</span>
              <input
                v-model.number="offsetY"
                type="range"
                min="-0.15"
                max="0.15"
                step="0.005"
                @input="schedulePreview"
              />
              <span class="mdoll-slider-row__val">{{ offsetY >= 0 ? '+' : '' }}{{ Math.round(offsetY * 100) }}%</span>
            </div>
            <div v-if="lameMaskImg" class="mdoll-slider-row">
              <span class="mdoll-slider-row__label">{{ $t('texture.mdollLameStrengthLabel') }}</span>
              <input
                v-model.number="lameStrength"
                type="range"
                min="0"
                max="1"
                step="0.05"
                @input="schedulePreview"
              />
              <span class="mdoll-slider-row__val">{{ Math.round(lameStrength * 100) }}%</span>
            </div>
          </div>

          <!-- 変換結果プレビュー -->
          <div class="mdoll-preview">
            <div class="mdoll-preview__header">
              <span class="mdoll-field__label">{{ $t('texture.mdollPreviewLabel') }}</span>
              <button type="button" class="mdoll-mini-btn" @click="resetAdjustments">
                {{ $t('texture.mdollResetBtn') }}
              </button>
            </div>
            <div class="mdoll-preview__grid" :class="{ 'mdoll-preview__grid--single': !previewRightUrl }">
              <div class="mdoll-preview__box">
                <span class="mdoll-preview__caption">
                  {{ previewRightUrl ? $t('texture.mdollPreviewLeft') : $t('texture.mdollPreviewShared') }}
                </span>
                <div class="mdoll-preview__img-wrap">
                  <img v-if="previewLeftUrl" :src="previewLeftUrl" alt="Left hand converted preview" />
                </div>
              </div>
              <div v-if="previewRightUrl" class="mdoll-preview__box">
                <span class="mdoll-preview__caption">{{ $t('texture.mdollPreviewRight') }}</span>
                <div class="mdoll-preview__img-wrap">
                  <img :src="previewRightUrl" alt="Right hand converted preview" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <p v-if="errorMessage" class="mdoll-error">{{ errorMessage }}</p>
      </div>

      <!-- フッター -->
      <div class="mdoll-modal__footer">
        <button
          v-if="canUseAsRawRyuki"
          type="button"
          class="mdoll-btn mdoll-btn--ghost"
          @click="emitRawFallback"
        >
          {{ $t('texture.mdollUseRawBtn') }}
        </button>
        <div class="mdoll-modal__footer-right">
          <button type="button" class="mdoll-btn mdoll-btn--cancel" @click="closeModal">
            {{ $t('texture.mdollCancelBtn') }}
          </button>
          <button
            type="button"
            class="mdoll-btn mdoll-btn--primary"
            :disabled="!mainTexImg || isConverting || isParsingPackage"
            @click="applyConversion"
          >
            {{ isConverting ? $t('texture.mdollConverting') : $t('texture.mdollApplyBtn') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Prop, Watch, Ref } from 'vue-property-decorator';
import { CustomTextureItem } from '@/modules/nail/types';
import {
  MDollnailShape,
  MDollnailHandMode,
  MDollnailMapKind,
  MDOLLNAIL_SHAPES,
  detectMDollnailShape,
  detectMDollnailMapKind,
  isUnityPackageFile
} from '@/modules/nail/mdollnailUvLayout';
import {
  MDollnailTextureConverter,
  loadImageElement
} from '@/modules/nail/MDollnailTextureConverter';
import {
  UnityPackageParser,
  ParsedUnityPackage,
  UnityPackageTextureEntry
} from '@/modules/nail/UnityPackageParser';

@Component
export default class MDollnailImportModal extends Vue {
  @Prop({ type: Boolean, default: false }) readonly visible!: boolean;
  @Prop({ type: Array, default: () => [] }) readonly initialFiles!: File[];

  @Ref('multiFileInput') readonly multiFileInput!: HTMLInputElement;
  @Ref('slotFileInput') readonly slotFileInput!: HTMLInputElement;

  private isDragOver = false;
  private isConverting = false;
  private isParsingPackage = false;
  private errorMessage = '';
  private activeSlotTarget: MDollnailMapKind = 'maintex';

  // .unitypackage 展開状態
  private parsedPackage: ParsedUnityPackage | null = null;
  private pkgShapeFilter: MDollnailShape | 'all' = 'all';
  private pkgKindFilter: 'maintex' | 'all' = 'maintex';
  private selectedMainGuid: string | null = null;
  private selectedNormalGuid: string | null = null;
  private selectedLameGuid: string | null = null;
  private companionLameMasks: UnityPackageTextureEntry[] = [];

  private mainTexFile: File | null = null;
  private normalFile: File | null = null;
  private lameMaskFile: File | null = null;

  private mainTexImg: HTMLImageElement | null = null;
  private normalImg: HTMLImageElement | null = null;
  private lameMaskImg: HTMLImageElement | null = null;

  private textureName = '';
  private shape: MDollnailShape = 'oval';
  private handMode: MDollnailHandMode = 'asymmetric';
  private swapHands = false;
  private scale = 1.0;
  private offsetY = 0.0;
  private lameStrength = 0.4;

  private previewLeftUrl = '';
  private previewRightUrl = '';
  private previewTimer: number | null = null;

  get shapeOptions(): MDollnailShape[] {
    return MDOLLNAIL_SHAPES;
  }

  get canUseAsRawRyuki(): boolean {
    return !!this.mainTexFile && !this.normalFile && !this.lameMaskFile;
  }

  get filteredPackageTextures(): UnityPackageTextureEntry[] {
    if (!this.parsedPackage) return [];
    return this.parsedPackage.textures.filter((entry) => {
      if (this.pkgShapeFilter !== 'all' && entry.shape !== this.pkgShapeFilter) {
        return false;
      }
      if (this.pkgKindFilter === 'maintex' && entry.mapKind !== 'maintex') {
        return false;
      }
      return true;
    });
  }

  public beforeDestroy(): void {
    this.disposeParsedPackage();
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
  }

  @Watch('visible')
  private async onVisibleChange(val: boolean): Promise<void> {
    if (val) {
      this.resetState();
      if (this.initialFiles && this.initialFiles.length > 0) {
        await this.ingestFiles(this.initialFiles);
      }
    } else {
      this.disposeParsedPackage();
      if (this.previewTimer !== null) {
        window.clearTimeout(this.previewTimer);
        this.previewTimer = null;
      }
    }
  }

  private disposeParsedPackage(): void {
    if (this.parsedPackage) {
      this.parsedPackage.dispose();
      this.parsedPackage = null;
    }
    this.selectedMainGuid = null;
    this.selectedNormalGuid = null;
    this.selectedLameGuid = null;
    this.companionLameMasks = [];
  }

  private resetState(): void {
    this.disposeParsedPackage();
    this.isDragOver = false;
    this.isConverting = false;
    this.isParsingPackage = false;
    this.errorMessage = '';
    this.pkgShapeFilter = 'all';
    this.pkgKindFilter = 'maintex';
    this.mainTexFile = null;
    this.normalFile = null;
    this.lameMaskFile = null;
    this.mainTexImg = null;
    this.normalImg = null;
    this.lameMaskImg = null;
    this.textureName = '';
    this.shape = 'oval';
    this.handMode = 'asymmetric';
    this.swapHands = false;
    this.scale = 1.0;
    this.offsetY = 0.0;
    this.lameStrength = 0.4;
    this.previewLeftUrl = '';
    this.previewRightUrl = '';
  }

  public closeModal(): void {
    this.$emit('close');
  }

  public clearPackage(): void {
    this.disposeParsedPackage();
  }

  public countForShape(shape: MDollnailShape | 'all'): number {
    if (!this.parsedPackage) return 0;
    return this.parsedPackage.textures.filter((entry) => {
      if (shape !== 'all' && entry.shape !== shape) return false;
      if (this.pkgKindFilter === 'maintex' && entry.mapKind !== 'maintex') return false;
      return true;
    }).length;
  }

  public isPackageEntrySelected(entry: UnityPackageTextureEntry): boolean {
    return (
      entry.guid === this.selectedMainGuid ||
      entry.guid === this.selectedNormalGuid ||
      entry.guid === this.selectedLameGuid
    );
  }

  public formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  public triggerMultiFileInput(): void {
    if (this.multiFileInput) {
      this.multiFileInput.click();
    }
  }

  public triggerSingleSlot(kind: MDollnailMapKind): void {
    this.activeSlotTarget = kind;
    if (this.slotFileInput) {
      this.slotFileInput.click();
    }
  }

  public clearSlot(kind: MDollnailMapKind): void {
    if (kind === 'normal') {
      this.normalFile = null;
      this.normalImg = null;
      this.selectedNormalGuid = null;
    } else if (kind === 'lamemask') {
      this.lameMaskFile = null;
      this.lameMaskImg = null;
      this.selectedLameGuid = null;
    }
    this.schedulePreview();
  }

  public async onDropFiles(e: DragEvent): Promise<void> {
    this.isDragOver = false;
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      await this.ingestFiles(Array.from(files));
    }
  }

  public async onMultiFileSelected(e: Event): Promise<void> {
    const target = e.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      await this.ingestFiles(Array.from(target.files));
      target.value = '';
    }
  }

  public async onSingleSlotSelected(e: Event): Promise<void> {
    const target = e.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      if (this.activeSlotTarget === 'maintex') this.selectedMainGuid = null;
      if (this.activeSlotTarget === 'normal') this.selectedNormalGuid = null;
      if (this.activeSlotTarget === 'lamemask') this.selectedLameGuid = null;
      await this.assignFileToSlot(target.files[0], this.activeSlotTarget);
      target.value = '';
    }
  }

  private async ingestFiles(files: File[]): Promise<void> {
    this.errorMessage = '';

    // .unitypackage が含まれていれば展開してテクスチャ一覧を表示
    const pkgFile = files.find((f) => isUnityPackageFile(f.name));
    if (pkgFile) {
      await this.loadUnityPackageFile(pkgFile);
      return;
    }

    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    const maxSize = 25 * 1024 * 1024;

    let detectedShape: MDollnailShape | null = null;
    for (const file of files) {
      if (!validTypes.includes(file.type.toLowerCase())) {
        this.errorMessage = String(this.$t('texture.mdollErrorFormat'));
        continue;
      }
      if (file.size > maxSize) {
        this.errorMessage = String(this.$t('texture.mdollErrorSize'));
        continue;
      }

      const kind = detectMDollnailMapKind(file.name);
      const shapeGuess = detectMDollnailShape(file.name);
      if (shapeGuess && !detectedShape) {
        detectedShape = shapeGuess;
      }
      await this.assignFileToSlot(file, kind, false);
    }

    if (detectedShape) {
      this.shape = detectedShape;
    }
    this.renderPreview();
  }

  private async loadUnityPackageFile(file: File): Promise<void> {
    const maxPkgSize = 200 * 1024 * 1024;
    if (file.size > maxPkgSize) {
      this.errorMessage = String(this.$t('texture.unityPkgErrorSize'));
      return;
    }

    this.disposeParsedPackage();
    this.isParsingPackage = true;
    this.errorMessage = '';

    try {
      const parsed = await UnityPackageParser.parse(file);
      if (parsed.textures.length === 0) {
        parsed.dispose();
        this.errorMessage = String(this.$t('texture.unityPkgErrorEmpty'));
        return;
      }

      this.parsedPackage = parsed;
      // 検出された形状があれば最初の形状（例: oval）を初期選択し、一覧を見やすくする
      this.pkgShapeFilter = parsed.detectedShapes.length > 0 ? parsed.detectedShapes[0] : 'all';
      const hasMainTex = parsed.textures.some((t) => t.mapKind === 'maintex');
      this.pkgKindFilter = hasMainTex ? 'maintex' : 'all';
    } catch (err: any) {
      console.error('[MDollnailImportModal] unitypackage parse error:', err);
      this.errorMessage = err?.message || String(this.$t('texture.unityPkgErrorParse'));
    } finally {
      this.isParsingPackage = false;
    }
  }

  /**
   * パッケージ一覧からテクスチャを選択した際の処理
   * - maintex の場合：メインへセット＋形状自動設定＋同フォルダ／同形状の normal・lamemask を自動ペアリング
   * - normal / lamemask の場合：対応スロットへ個別反映
   */
  public async selectPackageEntry(entry: UnityPackageTextureEntry): Promise<void> {
    this.errorMessage = '';
    const file = UnityPackageParser.entryToFile(entry);

    if (entry.mapKind === 'maintex') {
      this.selectedMainGuid = entry.guid;
      await this.assignFileToSlot(file, 'maintex', false);
      if (entry.shape) {
        this.shape = entry.shape;
      }

      // 関連する normal / lamemask を自動ペアリング
      if (this.parsedPackage) {
        const companions = UnityPackageParser.findCompanionMaps(this.parsedPackage.textures, entry);
        if (companions.normals.length > 0) {
          const norm = companions.normals[0];
          this.selectedNormalGuid = norm.guid;
          await this.assignFileToSlot(UnityPackageParser.entryToFile(norm), 'normal', false);
        } else {
          this.normalFile = null;
          this.normalImg = null;
          this.selectedNormalGuid = null;
        }

        this.companionLameMasks = companions.lameMasks;
        if (companions.lameMasks.length > 0) {
          const lame = companions.lameMasks[0];
          this.selectedLameGuid = lame.guid;
          await this.assignFileToSlot(UnityPackageParser.entryToFile(lame), 'lamemask', false);
        } else {
          this.lameMaskFile = null;
          this.lameMaskImg = null;
          this.selectedLameGuid = null;
        }
      }

      this.renderPreview();
      return;
    }

    if (entry.mapKind === 'normal') {
      this.selectedNormalGuid = entry.guid;
      await this.assignFileToSlot(file, 'normal', true);
      return;
    }

    if (entry.mapKind === 'lamemask') {
      this.selectedLameGuid = entry.guid;
      await this.assignFileToSlot(file, 'lamemask', true);
    }
  }

  public async selectCompanionLame(lame: UnityPackageTextureEntry): Promise<void> {
    this.selectedLameGuid = lame.guid;
    await this.assignFileToSlot(UnityPackageParser.entryToFile(lame), 'lamemask', true);
  }

  private async assignFileToSlot(
    file: File,
    kind: MDollnailMapKind,
    refreshPreview = true
  ): Promise<void> {
    try {
      const img = await loadImageElement(file);
      if (kind === 'maintex') {
        this.mainTexFile = file;
        this.mainTexImg = img;
        const shapeGuess = detectMDollnailShape(file.name);
        if (shapeGuess) {
          this.shape = shapeGuess;
        }
        this.textureName = this.formatDisplayName(file.name);
      } else if (kind === 'normal') {
        this.normalFile = file;
        this.normalImg = img;
      } else if (kind === 'lamemask') {
        this.lameMaskFile = file;
        this.lameMaskImg = img;
      }
      if (refreshPreview) {
        this.renderPreview();
      }
    } catch (err: any) {
      this.errorMessage = err?.message || String(this.$t('texture.mdollErrorLoad'));
    }
  }

  private formatDisplayName(fileName: string): string {
    const base = fileName.replace(/\.[^/.]+$/, '');
    const cleaned = base
      .replace(/[_-]?maintex/i, ' ')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || base;
  }

  public setShape(shape: MDollnailShape): void {
    this.shape = shape;
    this.schedulePreview();
  }

  public setHandMode(mode: MDollnailHandMode): void {
    this.handMode = mode;
    this.schedulePreview();
  }

  public resetAdjustments(): void {
    this.scale = 1.0;
    this.offsetY = 0.0;
    this.lameStrength = 0.4;
    this.swapHands = false;
    this.renderPreview();
  }

  public schedulePreview(): void {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
    }
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = null;
      this.renderPreview();
    }, 60);
  }

  private renderPreview(): void {
    if (!this.mainTexImg) {
      this.previewLeftUrl = '';
      this.previewRightUrl = '';
      return;
    }

    try {
      // プレビューは高速応答のため 512px で生成
      const result = MDollnailTextureConverter.convert(
        this.mainTexImg,
        {
          shape: this.shape,
          handMode: this.handMode,
          swapHands: this.swapHands,
          scale: this.scale,
          offsetY: this.offsetY,
          outputSize: 512,
          lameStrength: this.lameStrength
        },
        null,
        this.lameMaskImg
      );
      this.previewLeftUrl = result.leftDataUrl;
      this.previewRightUrl = result.rightDataUrl || '';
    } catch (err: any) {
      console.error('[MDollnailImportModal] preview error:', err);
      this.errorMessage = err?.message || String(this.$t('texture.mdollErrorConvert'));
    }
  }

  public async applyConversion(): Promise<void> {
    if (!this.mainTexImg || this.isConverting) return;
    this.isConverting = true;
    this.errorMessage = '';

    // UI 更新を描画させてから本番 1024px 変換を実行
    await this.$nextTick();
    window.setTimeout(() => {
      try {
        if (!this.mainTexImg) return;
        const result = MDollnailTextureConverter.convert(
          this.mainTexImg,
          {
            shape: this.shape,
            handMode: this.handMode,
            swapHands: this.swapHands,
            scale: this.scale,
            offsetY: this.offsetY,
            outputSize: 1024,
            lameStrength: this.lameStrength
          },
          this.normalImg,
          this.lameMaskImg
        );

        const now = Date.now();
        const item: CustomTextureItem = {
          id: `mdoll_${now}`,
          name: (this.textureName || this.mainTexFile?.name || 'MDollnail').trim(),
          dataUrl: result.leftDataUrl,
          createdAt: now,
          sourceFormat: 'mdollnail',
          mdollnailShape: this.shape,
          rightHandDataUrl: result.rightDataUrl,
          normalDataUrl: result.leftNormalDataUrl,
          rightHandNormalDataUrl: result.rightNormalDataUrl,
          ormDataUrl: result.leftOrmDataUrl,
          rightHandOrmDataUrl: result.rightOrmDataUrl,
          thumbnailDataUrl: result.thumbnailDataUrl
        };

        this.$emit('imported', item);
        this.closeModal();
      } catch (err: any) {
        console.error('[MDollnailImportModal] convert error:', err);
        this.errorMessage = err?.message || String(this.$t('texture.mdollErrorConvert'));
      } finally {
        this.isConverting = false;
      }
    }, 20);
  }

  public emitRawFallback(): void {
    if (!this.mainTexFile) return;
    this.$emit('use-raw', this.mainTexFile);
    this.closeModal();
  }
}
</script>

<style lang="scss" scoped>
.mdoll-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: rgba(24, 22, 34, 0.58);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.mdoll-modal {
  width: 100%;
  max-width: 560px;
  max-height: 90vh;
  background: #ffffff;
  border: 1px solid $border-subtle;
  border-radius: $radius-lg;
  box-shadow: 0 20px 50px rgba(20, 16, 36, 0.25);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: max-width 0.2s ease;

  &--package {
    max-width: 740px;
  }

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 18px;
    border-bottom: 1px solid $border-subtle;
    background: linear-gradient(135deg, rgba(255, 117, 151, 0.08), rgba(147, 112, 219, 0.06));
  }

  &__title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  &__badge {
    font-size: 10px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: $radius-full;
    background: $accent-pink;
    color: #ffffff;
    flex-shrink: 0;
  }

  &__title {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: $text-primary;
  }

  &__close {
    width: 28px;
    height: 28px;
    border: none;
    background: transparent;
    color: $text-muted;
    border-radius: 50%;
    cursor: pointer;
    font-size: 14px;
    display: flex;
    align-items: center;
    justify-content: center;

    &:hover {
      background: rgba(0, 0, 0, 0.06);
      color: $text-primary;
    }
  }

  &__body {
    padding: 16px 18px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  &__desc {
    margin: 0;
    font-size: 11px;
    line-height: 1.5;
    color: $text-secondary;
  }

  &__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 18px;
    border-top: 1px solid $border-subtle;
    background: $bg-tertiary;
  }

  &__footer-right {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }
}

.mdoll-dropzone {
  padding: 12px 14px;
  background: $bg-tertiary;
  border: 1.5px dashed $border-medium;
  border-radius: $radius-md;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  transition: all $transition-fast;

  &:hover,
  &--dragover {
    border-color: $accent-pink;
    background: rgba(255, 117, 151, 0.08);
  }

  &__icon {
    font-size: 20px;
  }

  &__text {
    display: flex;
    flex-direction: column;
    text-align: left;
  }

  &__main {
    font-size: 12px;
    font-weight: 600;
    color: $text-primary;
  }

  &__sub {
    font-size: 10px;
    color: $text-muted;
  }
}

.mdoll-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  background: rgba(255, 117, 151, 0.08);
  border: 1px solid rgba(255, 117, 151, 0.25);
  border-radius: $radius-md;
  font-size: 12px;
  font-weight: 600;
  color: $accent-pink;

  &__spinner {
    font-size: 14px;
  }
}

/* .unitypackage テクスチャブラウザ */
.upkg-browser {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: $bg-tertiary;
  border: 1px solid rgba(255, 117, 151, 0.3);
  border-radius: $radius-md;

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  &__title-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }

  &__pkg-badge {
    font-size: 10px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 4px;
    background: rgba(147, 112, 219, 0.16);
    color: #6b4cb8;
    flex-shrink: 0;
  }

  &__pkg-name {
    font-size: 12px;
    font-weight: 700;
    color: $text-primary;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__count {
    font-size: 10px;
    font-weight: 600;
    color: $text-muted;
    flex-shrink: 0;
  }

  &__hint {
    margin: 0;
    font-size: 10px;
    color: $text-secondary;
  }
}

.upkg-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.upkg-shape-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.upkg-chip {
  padding: 4px 8px;
  font-size: 10px;
  font-weight: 600;
  border: 1px solid $border-subtle;
  border-radius: $radius-full;
  background: #ffffff;
  color: $text-secondary;
  cursor: pointer;
  transition: all $transition-fast;

  &:hover {
    border-color: $border-medium;
    color: $text-primary;
  }

  &--active {
    background: rgba(255, 117, 151, 0.14);
    border-color: $accent-pink;
    color: $accent-pink;
  }

  &--sm {
    padding: 3px 7px;
    font-size: 9px;
  }
}

.upkg-kind-toggle {
  display: inline-flex;
  background: #ffffff;
  border: 1px solid $border-subtle;
  border-radius: $radius-sm;
  padding: 2px;
  gap: 2px;
}

.upkg-kind-btn {
  padding: 3px 7px;
  font-size: 10px;
  font-weight: 600;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: $text-muted;
  cursor: pointer;

  &--active {
    background: $accent-pink;
    color: #ffffff;
  }
}

.upkg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 8px;
  max-height: 240px;
  overflow-y: auto;
  padding: 2px;
}

.upkg-card {
  display: flex;
  flex-direction: column;
  padding: 5px;
  background: #ffffff;
  border: 1.5px solid $border-subtle;
  border-radius: $radius-sm;
  cursor: pointer;
  text-align: left;
  transition: all $transition-fast;

  &:hover {
    border-color: $border-medium;
    transform: translateY(-1px);
    box-shadow: $shadow-sm;
  }

  &--selected {
    border-color: $accent-pink;
    box-shadow: 0 2px 10px rgba(255, 117, 151, 0.25);
    background: rgba(255, 117, 151, 0.04);
  }

  &__thumb {
    position: relative;
    width: 100%;
    aspect-ratio: 1 / 1;
    border-radius: 4px;
    overflow: hidden;
    background: #141720;

    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
  }

  &__shape-tag {
    position: absolute;
    left: 4px;
    bottom: 4px;
    padding: 1px 5px;
    font-size: 9px;
    font-weight: 700;
    border-radius: 3px;
    background: rgba(20, 22, 32, 0.78);
    color: #ffffff;
  }

  &__kind-tag {
    position: absolute;
    right: 4px;
    top: 4px;
    padding: 1px 4px;
    font-size: 8px;
    font-weight: 700;
    border-radius: 3px;
    color: #ffffff;

    &--normal {
      background: #5b6ee1;
    }

    &--lamemask {
      background: #d9822b;
    }
  }

  &__info {
    display: flex;
    flex-direction: column;
    margin-top: 4px;
    min-width: 0;
  }

  &__name {
    font-size: 10px;
    font-weight: 600;
    color: $text-primary;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__size {
    font-size: 9px;
    color: $text-muted;
  }
}

.upkg-empty {
  margin: 4px 0;
  font-size: 11px;
  color: $text-muted;
  text-align: center;
}

.upkg-companions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed $border-subtle;

  &__label {
    font-size: 10px;
    font-weight: 700;
    color: $text-secondary;
  }

  &__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
}

.mdoll-slots {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mdoll-slot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: $bg-tertiary;
  border: 1px solid $border-subtle;
  border-radius: $radius-sm;

  &--filled {
    background: #ffffff;
    border-color: rgba(255, 117, 151, 0.4);
  }

  &__meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }

  &__tag {
    font-size: 10px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 4px;
    background: rgba(120, 120, 145, 0.14);
    color: $text-secondary;
    flex-shrink: 0;

    &--req {
      background: rgba(255, 117, 151, 0.16);
      color: $accent-pink;
    }
  }

  &__filename {
    font-size: 11px;
    color: $text-primary;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
}

.mdoll-mini-btn {
  padding: 3px 8px;
  font-size: 10px;
  font-weight: 600;
  border: 1px solid $border-medium;
  border-radius: 4px;
  background: #ffffff;
  color: $text-primary;
  cursor: pointer;

  &:hover {
    border-color: $accent-pink;
    color: $accent-pink;
  }

  &--clear:hover {
    border-color: $color-error;
    color: $color-error;
  }
}

.mdoll-config {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 4px;
  border-top: 1px solid $border-subtle;
}

.mdoll-field {
  display: flex;
  flex-direction: column;
  gap: 5px;

  &__label {
    font-size: 11px;
    font-weight: 700;
    color: $text-secondary;
  }
}

.mdoll-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 10px;
  font-size: 12px;
  border: 1px solid $border-medium;
  border-radius: $radius-sm;
  color: $text-primary;
  background: #ffffff;

  &:focus {
    outline: none;
    border-color: $accent-pink;
  }
}

.mdoll-pill-group {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;

  &--3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.mdoll-pill {
  padding: 6px 8px;
  font-size: 11px;
  font-weight: 600;
  background: $bg-tertiary;
  border: 1px solid $border-subtle;
  border-radius: $radius-sm;
  color: $text-secondary;
  cursor: pointer;
  transition: all $transition-fast;

  &:hover {
    border-color: $border-medium;
    color: $text-primary;
  }

  &--active {
    background: rgba(255, 117, 151, 0.12);
    border-color: $accent-pink;
    color: $accent-pink;
  }
}

.mdoll-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: $text-secondary;
  margin-top: 2px;
  cursor: pointer;
}

.mdoll-sliders {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  background: $bg-tertiary;
  border-radius: $radius-sm;
  border: 1px solid $border-subtle;
}

.mdoll-slider-row {
  display: grid;
  grid-template-columns: 92px 1fr 44px;
  align-items: center;
  gap: 8px;

  &__label {
    font-size: 10px;
    font-weight: 600;
    color: $text-secondary;
  }

  input[type='range'] {
    width: 100%;
    accent-color: $accent-pink;
  }

  &__val {
    font-size: 10px;
    font-weight: 600;
    color: $text-primary;
    text-align: right;
  }
}

.mdoll-preview {
  display: flex;
  flex-direction: column;
  gap: 6px;

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  &__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;

    &--single {
      grid-template-columns: 1fr;
    }
  }

  &__box {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    background: $bg-tertiary;
    border: 1px solid $border-subtle;
    border-radius: $radius-sm;
  }

  &__caption {
    font-size: 10px;
    font-weight: 600;
    color: $text-secondary;
    text-align: center;
  }

  &__img-wrap {
    width: 100%;
    aspect-ratio: 2 / 1;
    overflow: hidden;
    border-radius: 4px;
    background: #1a1d26;

    img {
      width: 100%;
      height: 200%;
      object-fit: cover;
      object-position: top center;
      display: block;
    }
  }
}

.mdoll-error {
  margin: 0;
  font-size: 11px;
  color: $color-error;
  font-weight: 600;
}

.mdoll-btn {
  padding: 7px 14px;
  font-size: 12px;
  font-weight: 600;
  border-radius: $radius-sm;
  cursor: pointer;
  transition: all $transition-fast;

  &--primary {
    background: $accent-pink;
    border: 1px solid $accent-pink;
    color: #ffffff;

    &:hover:not(:disabled) {
      filter: brightness(0.95);
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  &--cancel {
    background: #ffffff;
    border: 1px solid $border-medium;
    color: $text-secondary;

    &:hover {
      color: $text-primary;
    }
  }

  &--ghost {
    background: transparent;
    border: 1px dashed $border-medium;
    color: $text-secondary;
    font-size: 11px;
    padding: 6px 10px;

    &:hover {
      border-color: $accent-pink;
      color: $accent-pink;
    }
  }
}

.file-input-hidden {
  display: none;
}
</style>
