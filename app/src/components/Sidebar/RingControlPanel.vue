<template>
  <div class="ring-control-panel">
    <!-- Master Header -->
    <div class="panel-header">
      <div class="panel-header__left">
        <h3 class="section-title">{{ $t('ringPanel.title') }}</h3>
        <span
          class="status-pill"
          :class="{ 'status-pill--active': attachedCount > 0 }"
        >
          {{ attachedCount > 0 ? $t('ringPanel.statusAttached', { count: attachedCount }) : $t('ringPanel.statusUnattached') }}
        </span>
      </div>
      <button
        v-if="attachedCount > 0"
        type="button"
        class="btn-text-danger"
        :disabled="isLoading"
        @click="onDetachAll"
      >
        {{ $t('ringPanel.detachAll') }}
      </button>
    </div>

    <div v-if="!hasModel" class="empty-hint">
      {{ $t('ringPanel.noAvatarHint') }}
    </div>

    <div v-else class="panel-body">
      <!-- Loading Notice -->
      <div v-if="isLoading" class="loading-bar-inline">
        <span class="mini-spinner"></span>
        <span>{{ $t('ringPanel.loadingModel') }}</span>
      </div>

      <!-- Step 1: Ring Model Select & Upload -->
      <div class="ring-card">
        <div class="ring-card__header">
          <span class="ring-card__title">{{ $t('ringPanel.stepModel') }}</span>
          <span class="ring-card__badge">GLB</span>
        </div>

        <!-- Ring Asset List -->
        <div class="ring-asset-list">
          <button
            v-for="asset in allRings"
            :key="asset.id"
            type="button"
            class="ring-asset-item"
            :class="{ 'ring-asset-item--active': selectedAssetId === asset.id }"
            @click="onSelectAsset(asset.id)"
          >
            <div class="ring-asset-item__thumb">
              <img
                v-if="asset.previewUrl"
                :src="asset.previewUrl"
                :alt="getAssetDisplayName(asset)"
                class="ring-asset-item__img"
              />
              <span v-else class="ring-asset-item__placeholder">💍</span>
            </div>
            <div class="ring-asset-item__info">
              <span class="ring-asset-item__name">{{ getAssetDisplayName(asset) }}</span>
              <span class="ring-asset-item__meta">
                {{ asset.source === 'preset' ? $t('ringPanel.presetBadge') : $t('ringPanel.uploadBadge') }}
                <template v-if="asset.triangleCount">
                  · {{ asset.triangleCount.toLocaleString() }} tris
                </template>
              </span>
            </div>
          </button>
        </div>

        <!-- Upload GLB Dropzone -->
        <div
          class="glb-dropzone"
          :class="{ 'glb-dropzone--over': isDragOver }"
          @click="triggerFileInput"
          @dragover.prevent="isDragOver = true"
          @dragleave.prevent="isDragOver = false"
          @drop.prevent="onDropGlb"
        >
          <input
            ref="glbInput"
            type="file"
            accept=".glb,.gltf"
            style="display: none;"
            @change="onFileSelected"
          />
          <span class="glb-dropzone__title">{{ $t('ringPanel.uploadGlbBtn') }}</span>
          <span class="glb-dropzone__sub">{{ $t('ringPanel.uploadGlbHint') }}</span>
        </div>
      </div>

      <!-- Step 2: Finger Slot Selection -->
      <div class="ring-card">
        <div class="ring-card__header">
          <span class="ring-card__title">{{ $t('ringPanel.stepFinger') }}</span>
          <button
            type="button"
            class="btn-mini-focus"
            :title="$t('ringPanel.focusFingerTitle')"
            @click="onFocusSelectedFinger"
          >
            {{ $t('ringPanel.focusFinger') }}
          </button>
        </div>

        <!-- Hand Tabs -->
        <div class="hand-tabs">
          <button
            type="button"
            class="hand-tab"
            :class="{ 'hand-tab--active': activeHand === 'left' }"
            @click="switchHand('left')"
          >
            {{ $t('fingerSelector.leftHand') }}
          </button>
          <button
            type="button"
            class="hand-tab"
            :class="{ 'hand-tab--active': activeHand === 'right' }"
            @click="switchHand('right')"
          >
            {{ $t('fingerSelector.rightHand') }}
          </button>
        </div>

        <!-- 5 Finger Buttons -->
        <div class="finger-grid">
          <button
            v-for="finger in handFingers"
            :key="finger.id"
            type="button"
            class="finger-btn"
            :class="{
              'finger-btn--selected': selectedFinger === finger.id,
              'finger-btn--attached': isFingerAttached(finger.id)
            }"
            @click="onSelectFinger(finger.id)"
          >
            <span class="finger-btn__label">{{ $t('fingerSelector.fingers.' + finger.type) }}</span>
            <span v-if="isFingerAttached(finger.id)" class="finger-btn__dot" title="装着中"></span>
          </button>
        </div>

        <!-- Symmetry Toggle -->
        <label class="symmetry-toggle" :title="$t('ringPanel.symmetryTitle')">
          <input
            type="checkbox"
            :checked="symmetrySync"
            @change="onToggleSymmetry($event.target.checked)"
          />
          <span>{{ $t('ringPanel.symmetry') }}</span>
        </label>

        <!-- Attach / Detach Action Bar -->
        <div class="slot-actions">
          <button
            type="button"
            class="btn btn--primary btn--flex"
            :disabled="!selectedAssetId || isLoading"
            @click="onAttachSelectedFinger"
          >
            {{
              activeSlot.enabled && activeSlot.assetId === selectedAssetId
                ? $t('ringPanel.refitBtn')
                : activeSlot.enabled
                  ? $t('ringPanel.replaceBtn')
                  : $t('ringPanel.attachBtn')
            }}
          </button>
          <button
            v-if="activeSlot.enabled"
            type="button"
            class="btn btn--secondary"
            :disabled="isLoading"
            @click="onDetachSelectedFinger"
          >
            {{ $t('ringPanel.detachBtn') }}
          </button>
        </div>

        <!-- Joint Segment Switch -->
        <div v-if="activeSlot.enabled" class="segment-row">
          <span class="segment-row__label">{{ $t('ringPanel.jointLabel') }}</span>
          <div class="segment-pills">
            <button
              type="button"
              class="segment-pill"
              :class="{ 'segment-pill--active': activeSlot.boneSegment === 'proximal' }"
              @click="onChangeSegment('proximal')"
            >
              {{ $t('ringPanel.jointProximal') }}
            </button>
            <button
              type="button"
              class="segment-pill"
              :class="{ 'segment-pill--active': activeSlot.boneSegment === 'intermediate' }"
              @click="onChangeSegment('intermediate')"
            >
              {{ $t('ringPanel.jointIntermediate') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Step 3: Transform Controls (when selected finger has ring) -->
      <div v-if="activeSlot.enabled" class="ring-card">
        <div class="ring-card__header">
          <span class="ring-card__title">{{ $t('ringPanel.stepAdjust') }}</span>
          <button
            type="button"
            class="btn-mini-reset"
            @click="onResetTransform"
          >
            {{ $t('ringPanel.resetTransform') }}
          </button>
        </div>

        <!-- Quick 90-degree Axis Rotation Buttons -->
        <div class="quick-rotate-block">
          <span class="sub-label">{{ $t('ringPanel.quickRotateTitle') }}</span>
          <div class="quick-rotate-btns">
            <button type="button" class="btn-axis" @click="onRotate90('pitch')">X +90°</button>
            <button type="button" class="btn-axis" @click="onRotate90('yaw')">Y +90°</button>
            <button type="button" class="btn-axis" @click="onRotate90('roll')">Z +90°</button>
          </div>
        </div>

        <!-- Position Sliders (mm) -->
        <div class="slider-group">
          <span class="sub-label">{{ $t('transform.positionTitle') }}</span>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('transform.forward') }}</span>
              <span class="slider-val">{{ activeSlot.transform.offsetForward.toFixed(1) }} mm</span>
            </div>
            <input
              type="range"
              min="-25"
              max="25"
              step="0.5"
              :value="activeSlot.transform.offsetForward"
              @input="onTransformInput('offsetForward', $event.target.value)"
            />
          </div>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('transform.side') }}</span>
              <span class="slider-val">{{ activeSlot.transform.offsetSide.toFixed(1) }} mm</span>
            </div>
            <input
              type="range"
              min="-15"
              max="15"
              step="0.5"
              :value="activeSlot.transform.offsetSide"
              @input="onTransformInput('offsetSide', $event.target.value)"
            />
          </div>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('transform.height') }}</span>
              <span class="slider-val">{{ activeSlot.transform.offsetHeight.toFixed(1) }} mm</span>
            </div>
            <input
              type="range"
              min="-15"
              max="15"
              step="0.5"
              :value="activeSlot.transform.offsetHeight"
              @input="onTransformInput('offsetHeight', $event.target.value)"
            />
          </div>
        </div>

        <!-- Rotation Sliders (deg) -->
        <div class="slider-group">
          <span class="sub-label">{{ $t('transform.rotationTitle') }}</span>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('transform.pitch') }}</span>
              <span class="slider-val">{{ activeSlot.transform.pitch }}°</span>
            </div>
            <input
              type="range"
              min="-180"
              max="180"
              step="1"
              :value="activeSlot.transform.pitch"
              @input="onTransformInput('pitch', $event.target.value)"
            />
          </div>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('transform.yaw') }}</span>
              <span class="slider-val">{{ activeSlot.transform.yaw }}°</span>
            </div>
            <input
              type="range"
              min="-180"
              max="180"
              step="1"
              :value="activeSlot.transform.yaw"
              @input="onTransformInput('yaw', $event.target.value)"
            />
          </div>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('transform.roll') }}</span>
              <span class="slider-val">{{ activeSlot.transform.roll }}°</span>
            </div>
            <input
              type="range"
              min="-180"
              max="180"
              step="1"
              :value="activeSlot.transform.roll"
              @input="onTransformInput('roll', $event.target.value)"
            />
          </div>
        </div>

        <!-- Scale Sliders -->
        <div class="slider-group">
          <span class="sub-label">{{ $t('ringPanel.scaleTitle') }}</span>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('transform.scaleAll') }}</span>
              <span class="slider-val">{{ activeSlot.transform.scaleAll.toFixed(2) }}x</span>
            </div>
            <input
              type="range"
              min="0.4"
              max="2.5"
              step="0.02"
              :value="activeSlot.transform.scaleAll"
              @input="onTransformInput('scaleAll', $event.target.value)"
            />
          </div>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('ringPanel.scaleRadius') }}</span>
              <span class="slider-val">{{ activeSlot.transform.scaleRadius.toFixed(2) }}x</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="2.0"
              step="0.02"
              :value="activeSlot.transform.scaleRadius"
              @input="onTransformInput('scaleRadius', $event.target.value)"
            />
          </div>

          <div class="slider-row">
            <div class="slider-row__head">
              <span>{{ $t('ringPanel.scaleBandWidth') }}</span>
              <span class="slider-val">{{ activeSlot.transform.scaleWidth.toFixed(2) }}x</span>
            </div>
            <input
              type="range"
              min="0.4"
              max="2.5"
              step="0.02"
              :value="activeSlot.transform.scaleWidth"
              @input="onTransformInput('scaleWidth', $event.target.value)"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Ref } from 'vue-property-decorator';
import { FingerId, FingerType, HandSide } from '@/modules/nail/types';
import {
  RingAssetMeta,
  FingerRingConfig,
  RingBoneSegment,
  RingTransform,
} from '@/modules/ring/types';

interface HandFingerOption {
  id: FingerId;
  type: FingerType;
}

@Component
export default class RingControlPanel extends Vue {
  @Ref('glbInput') readonly glbInput!: HTMLInputElement;

  private isDragOver = false;

  get hasModel(): boolean {
    return this.$store.getters.hasModel;
  }

  get isLoading(): boolean {
    return this.$store.state.ring?.isLoading || false;
  }

  get allRings(): RingAssetMeta[] {
    return this.$store.getters['ring/allRings'] || [];
  }

  get selectedAssetId(): string {
    return this.$store.state.ring?.selectedAssetId || '';
  }

  get selectedFinger(): FingerId {
    return this.$store.state.ring?.selectedFinger || 'leftRing';
  }

  get symmetrySync(): boolean {
    return this.$store.state.ring?.symmetrySync || false;
  }

  get attachedCount(): number {
    return this.$store.getters['ring/attachedCount'] || 0;
  }

  get activeSlot(): FingerRingConfig {
    return this.$store.getters['ring/activeSlot'];
  }

  get activeHand(): HandSide {
    return this.selectedFinger.startsWith('right') ? 'right' : 'left';
  }

  get handFingers(): HandFingerOption[] {
    if (this.activeHand === 'left') {
      return [
        { id: 'leftThumb', type: 'thumb' },
        { id: 'leftIndex', type: 'index' },
        { id: 'leftMiddle', type: 'middle' },
        { id: 'leftRing', type: 'ring' },
        { id: 'leftLittle', type: 'little' },
      ];
    }
    return [
      { id: 'rightThumb', type: 'thumb' },
      { id: 'rightIndex', type: 'index' },
      { id: 'rightMiddle', type: 'middle' },
      { id: 'rightRing', type: 'ring' },
      { id: 'rightLittle', type: 'little' },
    ];
  }

  private isFingerAttached(fingerId: FingerId): boolean {
    const slot = this.$store.state.ring?.slots?.[fingerId];
    return !!(slot && slot.enabled && slot.assetId);
  }

  private getAssetDisplayName(asset: RingAssetMeta): string {
    if (asset.nameKey && this.$te(asset.nameKey)) {
      return this.$t(asset.nameKey) as string;
    }
    return asset.name;
  }

  private switchHand(side: HandSide): void {
    const typeMap: Record<FingerId, FingerType> = {
      leftThumb: 'thumb',
      leftIndex: 'index',
      leftMiddle: 'middle',
      leftRing: 'ring',
      leftLittle: 'little',
      rightThumb: 'thumb',
      rightIndex: 'index',
      rightMiddle: 'middle',
      rightRing: 'ring',
      rightLittle: 'little',
    };
    const suffix = typeMap[this.selectedFinger] || 'ring';
    const capitalized = suffix.charAt(0).toUpperCase() + suffix.slice(1);
    const nextFinger = `${side}${capitalized}` as FingerId;
    this.onSelectFinger(nextFinger);
  }

  private onSelectFinger(fingerId: FingerId): void {
    this.$store.commit('ring/setSelectedFinger', fingerId);
    const slot = this.$store.state.ring?.slots?.[fingerId];
    if (slot && slot.enabled && slot.assetId) {
      this.$store.commit('ring/setSelectedAssetId', slot.assetId);
    }
    this.$emit('select-ring-finger', fingerId);
  }

  private onSelectAsset(assetId: string): void {
    this.$store.commit('ring/setSelectedAssetId', assetId);
  }

  private onToggleSymmetry(checked: boolean): void {
    this.$store.commit('ring/setSymmetrySync', checked);
  }

  private onFocusSelectedFinger(): void {
    this.$emit('focus-ring-finger', this.selectedFinger);
  }

  private triggerFileInput(): void {
    if (this.glbInput) {
      this.glbInput.click();
    }
  }

  private onFileSelected(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.emitGlbFile(input.files[0]);
      input.value = '';
    }
  }

  private onDropGlb(e: DragEvent): void {
    this.isDragOver = false;
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      this.emitGlbFile(files[0]);
    }
  }

  private emitGlbFile(file: File): void {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.glb') && !lower.endsWith('.gltf')) {
      alert(this.$t('ringPanel.invalidFileAlert') as string);
      return;
    }
    this.$emit('upload-ring-glb', {
      file,
      fingerId: this.selectedFinger,
    });
  }

  private onAttachSelectedFinger(): void {
    if (!this.selectedAssetId) return;
    this.$emit('attach-ring', {
      fingerId: this.selectedFinger,
      assetId: this.selectedAssetId,
    });
  }

  private onDetachSelectedFinger(): void {
    this.$emit('detach-ring', this.selectedFinger);
  }

  private onDetachAll(): void {
    this.$emit('detach-all-rings');
  }

  private onChangeSegment(segment: RingBoneSegment): void {
    this.$store.commit('ring/setBoneSegment', {
      fingerId: this.selectedFinger,
      segment,
    });
    this.$emit('change-ring-segment', {
      fingerId: this.selectedFinger,
      segment,
    });
  }

  private onTransformInput(key: keyof RingTransform, rawValue: string): void {
    const value = parseFloat(rawValue);
    if (Number.isNaN(value)) return;
    this.$store.commit('ring/updateTransform', {
      fingerId: this.selectedFinger,
      key,
      value,
    });
    this.$emit('ring-transform-change', this.selectedFinger);
  }

  private onRotate90(axis: 'pitch' | 'yaw' | 'roll'): void {
    this.$store.commit('ring/rotateBy90', {
      fingerId: this.selectedFinger,
      axis,
    });
    this.$emit('ring-transform-change', this.selectedFinger);
  }

  private onResetTransform(): void {
    this.$store.commit('ring/resetTransform', this.selectedFinger);
    this.$emit('ring-transform-change', this.selectedFinger);
  }
}
</script>

<style lang="scss" scoped>
.ring-control-panel {
  display: flex;
  flex-direction: column;
  gap: $space-sm;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  &__left {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

.section-title {
  font-size: $font-size-xs;
  font-weight: 700;
  color: $text-primary;
  margin: 0;
}

.status-pill {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: $radius-full;
  background: $bg-tertiary;
  color: $text-secondary;
  border: 1px solid $border-subtle;

  &--active {
    background: rgba(255, 117, 151, 0.14);
    color: $accent-pink;
    border-color: rgba(255, 117, 151, 0.35);
  }
}

.btn-text-danger {
  background: transparent;
  border: none;
  color: $color-error;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: $radius-sm;

  &:hover:not(:disabled) {
    background: rgba(244, 63, 94, 0.08);
  }
}

.empty-hint {
  font-size: 11px;
  color: $text-secondary;
  background: $bg-tertiary;
  border: 1px solid $border-subtle;
  border-radius: $radius-md;
  padding: 12px;
  line-height: 1.5;
}

.panel-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.loading-bar-inline {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: $radius-sm;
  background: $bg-elevated;
  color: $accent-pink;
  font-size: 11px;
  font-weight: 600;
}

.mini-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(255, 117, 151, 0.25);
  border-top-color: $accent-pink;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.ring-card {
  background: $bg-secondary;
  border: 1px solid $border-subtle;
  border-radius: $radius-md;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: $shadow-sm;

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  &__title {
    font-size: 12px;
    font-weight: 700;
    color: $text-primary;
  }

  &__badge {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 7px;
    border-radius: $radius-full;
    background: rgba(185, 155, 248, 0.16);
    color: #7c5fd4;
  }
}

.ring-asset-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ring-asset-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 8px;
  background: $bg-tertiary;
  border: 1.5px solid transparent;
  border-radius: $radius-sm;
  cursor: pointer;
  text-align: left;
  transition: all $transition-fast;

  &:hover {
    border-color: $border-medium;
  }

  &--active {
    background: #ffffff;
    border-color: $accent-pink;
    box-shadow: 0 0 0 2px rgba(255, 117, 151, 0.15);
  }

  &__thumb {
    width: 40px;
    height: 40px;
    border-radius: 8px;
    background: #ffffff;
    border: 1px solid $border-subtle;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
  }

  &__img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  &__placeholder {
    font-size: 18px;
  }

  &__info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  &__name {
    font-size: 11px;
    font-weight: 700;
    color: $text-primary;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__meta {
    font-size: 10px;
    color: $text-secondary;
  }
}

.glb-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 10px;
  border: 1.5px dashed $border-medium;
  border-radius: $radius-sm;
  background: rgba(255, 240, 243, 0.5);
  cursor: pointer;
  text-align: center;
  transition: all $transition-fast;

  &:hover,
  &--over {
    border-color: $accent-pink;
    background: rgba(255, 117, 151, 0.08);
  }

  &__title {
    font-size: 11px;
    font-weight: 700;
    color: $accent-pink;
  }

  &__sub {
    font-size: 10px;
    color: $text-secondary;
  }
}

.hand-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  background: $bg-tertiary;
  padding: 3px;
  border-radius: $radius-sm;
}

.hand-tab {
  border: none;
  background: transparent;
  border-radius: 6px;
  padding: 5px;
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
  cursor: pointer;
  transition: all $transition-fast;

  &--active {
    background: #ffffff;
    color: $accent-pink;
    box-shadow: $shadow-sm;
  }
}

.finger-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
}

.finger-btn {
  position: relative;
  border: 1px solid $border-subtle;
  background: $bg-tertiary;
  border-radius: 8px;
  padding: 6px 2px;
  font-size: 10px;
  font-weight: 600;
  color: $text-primary;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  transition: all $transition-fast;

  &:hover {
    border-color: $border-medium;
  }

  &--selected {
    background: $accent-gradient;
    color: #ffffff;
    border-color: transparent;
  }

  &--attached:not(&--selected) {
    border-color: $accent-pink;
    background: #ffffff;
  }

  &__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: $accent-pink;
  }

  &--selected &__dot {
    background: #ffffff;
  }
}

.symmetry-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
  cursor: pointer;
  user-select: none;

  input {
    accent-color: $accent-pink;
  }
}

.slot-actions {
  display: flex;
  gap: 6px;
}

.btn {
  padding: 7px 12px;
  border-radius: $radius-full;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  border: none;
  transition: all $transition-fast;

  &--flex {
    flex: 1;
  }

  &--primary {
    background: $accent-gradient;
    color: #ffffff;
    box-shadow: 0 3px 10px rgba(255, 117, 151, 0.3);

    &:hover:not(:disabled) {
      background: $accent-gradient-hover;
    }
  }

  &--secondary {
    background: #ffffff;
    color: $text-primary;
    border: 1px solid $border-medium;

    &:hover:not(:disabled) {
      border-color: $accent-pink;
      color: $accent-pink;
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.segment-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px dashed $border-subtle;

  &__label {
    font-size: 11px;
    font-weight: 600;
    color: $text-secondary;
  }
}

.segment-pills {
  display: flex;
  gap: 4px;
}

.segment-pill {
  padding: 3px 8px;
  border-radius: $radius-full;
  border: 1px solid $border-medium;
  background: #ffffff;
  font-size: 10px;
  font-weight: 600;
  color: $text-secondary;
  cursor: pointer;

  &--active {
    background: rgba(255, 117, 151, 0.14);
    border-color: $accent-pink;
    color: $accent-pink;
  }
}

.btn-mini-focus,
.btn-mini-reset {
  background: $bg-tertiary;
  border: 1px solid $border-medium;
  color: $text-primary;
  font-size: 10px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: $radius-full;
  cursor: pointer;

  &:hover {
    border-color: $accent-pink;
    color: $accent-pink;
  }
}

.quick-rotate-block {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.quick-rotate-btns {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.btn-axis {
  padding: 5px 4px;
  border-radius: $radius-sm;
  border: 1px solid $border-medium;
  background: $bg-tertiary;
  color: $text-primary;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: all $transition-fast;

  &:hover {
    background: #ffffff;
    border-color: $accent-pink;
    color: $accent-pink;
  }
}

.slider-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed $border-subtle;
}

.sub-label {
  font-size: 10px;
  font-weight: 700;
  color: $text-secondary;
}

.slider-row {
  display: flex;
  flex-direction: column;
  gap: 2px;

  &__head {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: $text-primary;
  }

  input[type='range'] {
    width: 100%;
    accent-color: $accent-pink;
    cursor: pointer;
  }
}

.slider-val {
  font-family: monospace;
  font-size: 10px;
  color: $text-secondary;
}
</style>
