import { Module } from 'vuex';
import {
  FingerId,
  ALL_FINGER_IDS,
  getOppositeFinger,
} from '@/modules/nail/types';
import {
  RingAssetMeta,
  FingerRingConfig,
  RingBoneSegment,
  RingTransform,
  createPresetRings,
  createDefaultFingerRingConfig,
  createDefaultRingTransform,
  cloneRingTransform,
} from '@/modules/ring/types';

export interface RingState {
  presetRings: RingAssetMeta[];
  uploadedRings: RingAssetMeta[];
  selectedAssetId: string;
  selectedFinger: FingerId;
  symmetrySync: boolean;
  isLoading: boolean;
  slots: Record<FingerId, FingerRingConfig>;
}

function createInitialSlots(): Record<FingerId, FingerRingConfig> {
  const slots = {} as Record<FingerId, FingerRingConfig>;
  for (const id of ALL_FINGER_IDS) {
    slots[id] = createDefaultFingerRingConfig();
  }
  return slots;
}

function normalizeAngleDeg(deg: number): number {
  let wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180) wrapped = 180;
  return Math.round(wrapped);
}

function mirrorTransform(src: RingTransform): RingTransform {
  return {
    ...cloneRingTransform(src),
    offsetSide: -src.offsetSide,
    yaw: normalizeAngleDeg(-src.yaw),
    roll: normalizeAngleDeg(-src.roll),
  };
}

const presetRings = createPresetRings();

export const ringModule: Module<RingState, any> = {
  namespaced: true,
  state: (): RingState => ({
    presetRings,
    uploadedRings: [],
    selectedAssetId: presetRings.length > 0 ? presetRings[0].id : '',
    selectedFinger: 'leftRing',
    symmetrySync: false,
    isLoading: false,
    slots: createInitialSlots(),
  }),
  getters: {
    allRings: (state): RingAssetMeta[] => [
      ...state.presetRings,
      ...state.uploadedRings,
    ],
    attachedFingerIds: (state): FingerId[] =>
      ALL_FINGER_IDS.filter(
        (id) => state.slots[id].enabled && !!state.slots[id].assetId
      ),
    attachedCount: (_state, getters): number =>
      (getters.attachedFingerIds as FingerId[]).length,
    activeSlot: (state): FingerRingConfig => state.slots[state.selectedFinger],
    getAssetById: (_state, getters) => (id: string): RingAssetMeta | undefined =>
      (getters.allRings as RingAssetMeta[]).find((r) => r.id === id),
  },
  mutations: {
    setLoading(state, val: boolean) {
      state.isLoading = val;
    },
    setSelectedFinger(state, fingerId: FingerId) {
      state.selectedFinger = fingerId;
    },
    setSelectedAssetId(state, assetId: string) {
      state.selectedAssetId = assetId;
    },
    setSymmetrySync(state, val: boolean) {
      state.symmetrySync = val;
    },
    addUploadedRing(state, meta: RingAssetMeta) {
      state.uploadedRings.unshift(meta);
      state.selectedAssetId = meta.id;
    },
    updateAssetTriangleCount(state, payload: { id: string; triangleCount: number }) {
      const target =
        state.presetRings.find((r) => r.id === payload.id) ||
        state.uploadedRings.find((r) => r.id === payload.id);
      if (target) {
        target.triangleCount = payload.triangleCount;
      }
    },
    attachToFinger(
      state,
      payload: { fingerId: FingerId; assetId: string; boneSegment?: RingBoneSegment }
    ) {
      const slot = state.slots[payload.fingerId];
      if (!slot) return;
      slot.enabled = true;
      slot.assetId = payload.assetId;
      if (payload.boneSegment) {
        slot.boneSegment = payload.boneSegment;
      }

      if (state.symmetrySync) {
        const opp = state.slots[getOppositeFinger(payload.fingerId)];
        if (opp) {
          opp.enabled = true;
          opp.assetId = payload.assetId;
          opp.boneSegment = slot.boneSegment;
          opp.transform = mirrorTransform(slot.transform);
        }
      }
    },
    detachFromFinger(state, fingerId: FingerId) {
      const slot = state.slots[fingerId];
      if (slot) {
        slot.enabled = false;
        slot.assetId = null;
      }
      if (state.symmetrySync) {
        const opp = state.slots[getOppositeFinger(fingerId)];
        if (opp) {
          opp.enabled = false;
          opp.assetId = null;
        }
      }
    },
    detachAll(state) {
      for (const id of ALL_FINGER_IDS) {
        state.slots[id].enabled = false;
        state.slots[id].assetId = null;
      }
    },
    setBoneSegment(state, payload: { fingerId: FingerId; segment: RingBoneSegment }) {
      const slot = state.slots[payload.fingerId];
      if (slot) {
        slot.boneSegment = payload.segment;
      }
      if (state.symmetrySync) {
        const opp = state.slots[getOppositeFinger(payload.fingerId)];
        if (opp && opp.enabled) {
          opp.boneSegment = payload.segment;
        }
      }
    },
    updateTransform(
      state,
      payload: { fingerId: FingerId; key: keyof RingTransform; value: number }
    ) {
      const slot = state.slots[payload.fingerId];
      if (!slot) return;
      slot.transform[payload.key] = payload.value;

      if (state.symmetrySync) {
        const opp = state.slots[getOppositeFinger(payload.fingerId)];
        if (opp && opp.enabled) {
          if (payload.key === 'offsetSide' || payload.key === 'yaw' || payload.key === 'roll') {
            opp.transform[payload.key] =
              payload.key === 'offsetSide'
                ? -payload.value
                : normalizeAngleDeg(-payload.value);
          } else {
            opp.transform[payload.key] = payload.value;
          }
        }
      }
    },
    rotateBy90(
      state,
      payload: { fingerId: FingerId; axis: 'pitch' | 'yaw' | 'roll' }
    ) {
      const slot = state.slots[payload.fingerId];
      if (!slot) return;
      const nextVal = normalizeAngleDeg(slot.transform[payload.axis] + 90);
      slot.transform[payload.axis] = nextVal;

      if (state.symmetrySync) {
        const opp = state.slots[getOppositeFinger(payload.fingerId)];
        if (opp && opp.enabled) {
          opp.transform[payload.axis] =
            payload.axis === 'pitch' ? nextVal : normalizeAngleDeg(-nextVal);
        }
      }
    },
    resetTransform(state, fingerId: FingerId) {
      const slot = state.slots[fingerId];
      if (slot) {
        slot.transform = createDefaultRingTransform();
      }
      if (state.symmetrySync) {
        const opp = state.slots[getOppositeFinger(fingerId)];
        if (opp && opp.enabled) {
          opp.transform = createDefaultRingTransform();
        }
      }
    },
  },
};
