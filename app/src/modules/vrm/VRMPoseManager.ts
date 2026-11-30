import * as THREE from 'three';
import { VRM } from '@pixiv/three-vrm';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip, VRMAnimation } from '@pixiv/three-vrm-animation';

export type PoseCategory = 'all' | 'stream' | 'salon' | 'face' | 'cute' | 'basic';

export type PoseType =
  | 'tpose'
  | 'nail'
  | 'streamMic'
  | 'streamPeace'
  | 'streamController'
  | 'photoRight'
  | 'photoLeft'
  | 'photoBoth'
  | 'salonCupped'
  | 'salonChestCross'
  | 'salonMouthOverlap'
  | 'faceFrame'
  | 'faceCheekRest'
  | 'faceCheekTouch'
  | 'faceTriangle'
  | 'cuteCatClaw'
  | 'cutePrayer'
  | 'cuteLipTouch';

export interface PoseInfo {
  id: PoseType;
  labelKey: string;
  category: PoseCategory;
  icon: string;
  cameraFocus: 'right' | 'left' | 'both' | 'face';
  closeUp?: boolean;
}

export const POSE_LIST: PoseInfo[] = [
  // 配信・手元アップ確認（指曲げポーズ）
  { id: 'streamMic', labelKey: 'poses.streamMic', category: 'stream', icon: '', cameraFocus: 'right', closeUp: true },
  { id: 'streamPeace', labelKey: 'poses.streamPeace', category: 'stream', icon: '', cameraFocus: 'right', closeUp: true },
  { id: 'streamController', labelKey: 'poses.streamController', category: 'stream', icon: '', cameraFocus: 'both', closeUp: true },

  // サロン・両手見せ系
  { id: 'salonCupped', labelKey: 'poses.salonCupped', category: 'salon', icon: '', cameraFocus: 'both' },
  { id: 'salonChestCross', labelKey: 'poses.salonChestCross', category: 'salon', icon: '', cameraFocus: 'both' },
  { id: 'salonMouthOverlap', labelKey: 'poses.salonMouthOverlap', category: 'salon', icon: '', cameraFocus: 'both' },
  { id: 'photoBoth', labelKey: 'poses.photoBoth', category: 'salon', icon: '', cameraFocus: 'both' },
  { id: 'photoRight', labelKey: 'poses.photoRight', category: 'salon', icon: '', cameraFocus: 'right' },
  { id: 'photoLeft', labelKey: 'poses.photoLeft', category: 'salon', icon: '', cameraFocus: 'left' },

  // フェイス＆チーク系
  { id: 'faceFrame', labelKey: 'poses.faceFrame', category: 'face', icon: '', cameraFocus: 'face' },
  { id: 'faceCheekRest', labelKey: 'poses.faceCheekRest', category: 'face', icon: '', cameraFocus: 'face' },
  { id: 'faceCheekTouch', labelKey: 'poses.faceCheekTouch', category: 'face', icon: '', cameraFocus: 'face' },
  { id: 'faceTriangle', labelKey: 'poses.faceTriangle', category: 'face', icon: '', cameraFocus: 'face' },

  // キュート・仕草系
  { id: 'cuteCatClaw', labelKey: 'poses.cuteCatClaw', category: 'cute', icon: '', cameraFocus: 'both' },
  { id: 'cutePrayer', labelKey: 'poses.cutePrayer', category: 'cute', icon: '', cameraFocus: 'both' },
  { id: 'cuteLipTouch', labelKey: 'poses.cuteLipTouch', category: 'cute', icon: '', cameraFocus: 'face' },

  // 基本
  { id: 'nail', labelKey: 'poses.nail', category: 'basic', icon: '', cameraFocus: 'right' },
  { id: 'tpose', labelKey: 'poses.tpose', category: 'basic', icon: '', cameraFocus: 'both' },
];

export class VRMPoseManager {
  private loader: GLTFLoader;
  private animationCache: Map<string, VRMAnimation> = new Map();
  private currentMixer: THREE.AnimationMixer | null = null;
  private currentAction: THREE.AnimationAction | null = null;
  private currentPoseType: PoseType = 'tpose';

  constructor() {
    this.loader = new GLTFLoader();
    this.loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
  }

  /**
   * .vrma アニメーションファイルを読み込み、キャッシュする
   */
  public async loadVRMA(url: string): Promise<VRMAnimation | null> {
    const cached = this.animationCache.get(url);
    if (cached) {
      return cached;
    }

    try {
      const gltf = await this.loader.loadAsync(url);
      const vrmAnimations: VRMAnimation[] | undefined = gltf.userData.vrmAnimations;
      if (vrmAnimations && vrmAnimations.length > 0) {
        const anim = vrmAnimations[0];
        this.animationCache.set(url, anim);
        return anim;
      }
      return null;
    } catch (err) {
      console.error(`[VRMPoseManager] Failed to load VRMA: ${url}`, err);
      return null;
    }
  }

  /**
   * ポーズを適用する
   */
  public async applyPose(vrm: VRM, poseType: PoseType): Promise<void> {
    this.currentPoseType = poseType;

    // 既存のアニメーションを停止・解除
    this.stopAnimation(vrm);

    if (poseType === 'tpose') {
      this.resetToTPose(vrm);
      return;
    }

    if (poseType === 'nail') {
      // 作業用の手開きポーズ（ボーン直指定）
      this.applyNailInspectionPose(vrm);
      return;
    }

    if (poseType === 'streamMic') {
      this.applyMicHoldPose(vrm);
      return;
    }

    if (poseType === 'streamPeace') {
      this.applyPeacePose(vrm);
      return;
    }

    if (poseType === 'streamController') {
      this.applyControllerHoldPose(vrm);
      return;
    }

    // VRMA ファイル名のマッピング
    const vrmaFileMap: Partial<Record<PoseType, string>> = {
      photoRight: 'nail_photo_right.vrma',
      photoLeft: 'nail_photo_left.vrma',
      photoBoth: 'nail_photo_both.vrma',
      salonCupped: 'salon_cupped.vrma',
      salonChestCross: 'salon_chest_cross.vrma',
      salonMouthOverlap: 'salon_mouth_overlap.vrma',
      faceFrame: 'face_frame.vrma',
      faceCheekRest: 'face_cheek_rest.vrma',
      faceCheekTouch: 'face_cheek_touch.vrma',
      faceTriangle: 'face_triangle.vrma',
      cuteCatClaw: 'cute_cat_claw.vrma',
      cutePrayer: 'cute_prayer.vrma',
      cuteLipTouch: 'cute_lip_touch.vrma',
    };

    const fileName = vrmaFileMap[poseType];
    if (!fileName) return;

    const vrmaFile = `${process.env.BASE_URL || ''}models/poses/${fileName}`;

    // 先に T-Pose にリセットしてから VRMA をバインド
    this.resetToTPose(vrm);

    const vrmAnim = await this.loadVRMA(vrmaFile);
    if (!vrmAnim) {
      console.warn(`[VRMPoseManager] VRMA not loaded: ${vrmaFile}`);
      return;
    }

    // VRMC_vrm_animation を対象 VRM インスタンス用の AnimationClip に変換
    const clip = createVRMAnimationClip(vrmAnim, vrm);
    clip.name = poseType;

    const mixer = new THREE.AnimationMixer(vrm.scene);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();

    // 静止ポーズとして t=0 を評価・適用
    mixer.setTime(0);
    mixer.update(0);
    vrm.update(0);

    this.currentMixer = mixer;
    this.currentAction = action;
  }

  /**
   * フレーム毎の更新（アニメーション進行時用）
   */
  public update(delta: number): void {
    if (this.currentMixer) {
      this.currentMixer.update(delta);
    }
  }

  /**
   * アニメーションを停止しミキサーを解放
   */
  public stopAnimation(vrm: VRM): void {
    if (this.currentAction) {
      this.currentAction.stop();
      this.currentAction = null;
    }
    if (this.currentMixer) {
      this.currentMixer.stopAllAction();
      this.currentMixer.uncacheRoot(vrm.scene);
      this.currentMixer = null;
    }
  }

  /**
   * T-Pose に完全リセット
   */
  public resetToTPose(vrm: VRM): void {
    if (!vrm.humanoid) return;
    const allBones = [
      'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
      'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
      'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
      'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
      'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
      'leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal',
      'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
      'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
      'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
      'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
      'rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal',
      'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
      'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
      'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
      'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal'
    ] as const;

    for (const boneName of allBones) {
      const bone = vrm.humanoid.getNormalizedBoneNode(boneName as any);
      if (bone) {
        bone.rotation.set(0, 0, 0);
      }
    }
  }

  /**
   * VRM 1.0 かどうかを判定
   */
  private isVRM1(vrm: VRM): boolean {
    const rawMeta = vrm.meta as any;
    return rawMeta?.metaVersion === '1' || ('name' in (rawMeta || {}) && 'authors' in (rawMeta || {}));
  }

  /**
   * VRM 1.0 基準のローカル回転角を、対象モデルの規格（VRM 1.0 / VRM 0.x）に合わせて適用
   * VRM 0.x は Y 軸 180° 回転系のため (rx, ry, rz) -> (-rx, +ry, -rz) に変換する
   */
  private setBoneRotation(
    vrm: VRM,
    isV1: boolean,
    boneName: string,
    rx: number,
    ry: number,
    rz: number
  ): void {
    const bone = vrm.humanoid?.getNormalizedBoneNode(boneName as any);
    if (!bone) return;
    const sign = isV1 ? 1 : -1;
    bone.rotation.set(sign * rx, ry, sign * rz);
  }

  /**
   * 指3関節に曲げ角を一括適用（VRM 1.0 基準: 左手は -Z、右手は +Z で内側へ曲がる）
   */
  private setFingerCurl(
    vrm: VRM,
    isV1: boolean,
    side: 'left' | 'right',
    finger: 'Index' | 'Middle' | 'Ring' | 'Little',
    proximalCurl: number,
    intermediateCurl: number,
    distalCurl: number,
    spreadY = 0
  ): void {
    const curlDir = side === 'left' ? -1 : 1;
    this.setBoneRotation(vrm, isV1, `${side}${finger}Proximal`, 0, spreadY, curlDir * proximalCurl);
    this.setBoneRotation(vrm, isV1, `${side}${finger}Intermediate`, 0, 0, curlDir * intermediateCurl);
    this.setBoneRotation(vrm, isV1, `${side}${finger}Distal`, 0, 0, curlDir * distalCurl);
  }

  /**
   * ネイル編集作業用の手開きポーズ
   */
  private applyNailInspectionPose(vrm: VRM): void {
    if (!vrm.humanoid) return;
    this.resetToTPose(vrm);

    const isV1 = this.isVRM1(vrm);
    this.setBoneRotation(vrm, isV1, 'leftUpperArm', 0.0, -0.25, -1.05);
    this.setBoneRotation(vrm, isV1, 'rightUpperArm', 0.0, 0.25, 1.05);
    this.setBoneRotation(vrm, isV1, 'leftLowerArm', 0.0, -0.65, 0.0);
    this.setBoneRotation(vrm, isV1, 'rightLowerArm', 0.0, 0.65, 0.0);
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
  }

  /**
   * 配信確認用: マイク持ちポーズ（右手でマイクを握り、爪の見え方を確認）
   */
  private applyMicHoldPose(vrm: VRM): void {
    if (!vrm.humanoid) return;
    this.resetToTPose(vrm);

    const isV1 = this.isVRM1(vrm);

    // 右腕: 胸〜口元付近へ持ち上げ、指先側がカメラに見えやすい手首角に調整
    this.setBoneRotation(vrm, isV1, 'rightUpperArm', 0.25, 0.35, 0.95);
    this.setBoneRotation(vrm, isV1, 'rightLowerArm', 0.0, 1.35, 0.25);
    this.setBoneRotation(vrm, isV1, 'rightHand', -0.35, 0.15, -0.15);

    // 右指: マイクグリップを握るカーブ
    this.setFingerCurl(vrm, isV1, 'right', 'Index', 0.95, 1.05, 0.65);
    this.setFingerCurl(vrm, isV1, 'right', 'Middle', 1.05, 1.15, 0.70);
    this.setFingerCurl(vrm, isV1, 'right', 'Ring', 1.10, 1.15, 0.75);
    this.setFingerCurl(vrm, isV1, 'right', 'Little', 1.05, 1.10, 0.70);
    this.setBoneRotation(vrm, isV1, 'rightThumbMetacarpal', 0.25, 0.45, -0.15);
    this.setBoneRotation(vrm, isV1, 'rightThumbProximal', 0.0, 0.35, 0.25);
    this.setBoneRotation(vrm, isV1, 'rightThumbDistal', 0.0, 0.25, 0.35);

    // 左腕: 自然に下ろして軽く指を添える
    this.setBoneRotation(vrm, isV1, 'leftUpperArm', 0.0, -0.15, -1.15);
    this.setBoneRotation(vrm, isV1, 'leftLowerArm', 0.0, -0.35, 0.0);
    this.setFingerCurl(vrm, isV1, 'left', 'Index', 0.22, 0.25, 0.15);
    this.setFingerCurl(vrm, isV1, 'left', 'Middle', 0.26, 0.28, 0.18);
    this.setFingerCurl(vrm, isV1, 'left', 'Ring', 0.30, 0.32, 0.20);
    this.setFingerCurl(vrm, isV1, 'left', 'Little', 0.34, 0.35, 0.22);

    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
  }

  /**
   * 配信確認用: ピースサインポーズ（人差し指・中指を立てて配信映えを確認）
   */
  private applyPeacePose(vrm: VRM): void {
    if (!vrm.humanoid) return;
    this.resetToTPose(vrm);

    const isV1 = this.isVRM1(vrm);

    // 右腕: 胸前で軽く立ててピースサインを見せる
    this.setBoneRotation(vrm, isV1, 'rightUpperArm', 0.15, 0.25, 0.85);
    this.setBoneRotation(vrm, isV1, 'rightLowerArm', 0.0, 1.45, 0.45);
    this.setBoneRotation(vrm, isV1, 'rightHand', -0.45, 0.10, -0.12);

    // 人差し指・中指を V 字に広げ、薬指・小指・親指を折り込む
    this.setFingerCurl(vrm, isV1, 'right', 'Index', 0.04, 0.04, 0.04, 0.16);
    this.setFingerCurl(vrm, isV1, 'right', 'Middle', 0.04, 0.04, 0.04, -0.16);
    this.setFingerCurl(vrm, isV1, 'right', 'Ring', 1.35, 1.35, 0.85);
    this.setFingerCurl(vrm, isV1, 'right', 'Little', 1.35, 1.35, 0.85);
    this.setBoneRotation(vrm, isV1, 'rightThumbMetacarpal', 0.30, 0.65, 0.20);
    this.setBoneRotation(vrm, isV1, 'rightThumbProximal', 0.0, 0.45, 0.35);
    this.setBoneRotation(vrm, isV1, 'rightThumbDistal', 0.0, 0.35, 0.45);

    // 左腕: 自然にリラックス
    this.setBoneRotation(vrm, isV1, 'leftUpperArm', 0.0, -0.15, -1.15);
    this.setBoneRotation(vrm, isV1, 'leftLowerArm', 0.0, -0.35, 0.0);
    this.setFingerCurl(vrm, isV1, 'left', 'Index', 0.22, 0.25, 0.15);
    this.setFingerCurl(vrm, isV1, 'left', 'Middle', 0.26, 0.28, 0.18);
    this.setFingerCurl(vrm, isV1, 'left', 'Ring', 0.30, 0.32, 0.20);
    this.setFingerCurl(vrm, isV1, 'left', 'Little', 0.34, 0.35, 0.22);

    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
  }

  /**
   * 配信確認用: ゲームコントローラー持ちポーズ（両手でグリップ・トリガーを構える）
   */
  private applyControllerHoldPose(vrm: VRM): void {
    if (!vrm.humanoid) return;
    this.resetToTPose(vrm);

    const isV1 = this.isVRM1(vrm);

    // 両腕: 体の前でゲームパッドを構える位置へ
    this.setBoneRotation(vrm, isV1, 'leftUpperArm', 0.15, -0.25, -1.05);
    this.setBoneRotation(vrm, isV1, 'rightUpperArm', 0.15, 0.25, 1.05);
    this.setBoneRotation(vrm, isV1, 'leftLowerArm', 0.0, -1.05, 0.0);
    this.setBoneRotation(vrm, isV1, 'rightLowerArm', 0.0, 1.05, 0.0);
    this.setBoneRotation(vrm, isV1, 'leftHand', -0.25, -0.20, 0.10);
    this.setBoneRotation(vrm, isV1, 'rightHand', -0.25, 0.20, -0.10);

    // 人差し指: トリガーに添える緩やかな曲げ / 中指〜小指: グリップを握る曲げ
    this.setFingerCurl(vrm, isV1, 'left', 'Index', 0.45, 0.55, 0.35);
    this.setFingerCurl(vrm, isV1, 'left', 'Middle', 0.95, 1.10, 0.70);
    this.setFingerCurl(vrm, isV1, 'left', 'Ring', 1.10, 1.15, 0.75);
    this.setFingerCurl(vrm, isV1, 'left', 'Little', 1.15, 1.15, 0.75);
    this.setBoneRotation(vrm, isV1, 'leftThumbMetacarpal', 0.15, -0.25, -0.10);
    this.setBoneRotation(vrm, isV1, 'leftThumbProximal', 0.0, -0.15, -0.25);
    this.setBoneRotation(vrm, isV1, 'leftThumbDistal', 0.0, -0.10, -0.30);

    this.setFingerCurl(vrm, isV1, 'right', 'Index', 0.45, 0.55, 0.35);
    this.setFingerCurl(vrm, isV1, 'right', 'Middle', 0.95, 1.10, 0.70);
    this.setFingerCurl(vrm, isV1, 'right', 'Ring', 1.10, 1.15, 0.75);
    this.setFingerCurl(vrm, isV1, 'right', 'Little', 1.15, 1.15, 0.75);
    this.setBoneRotation(vrm, isV1, 'rightThumbMetacarpal', 0.15, 0.25, 0.10);
    this.setBoneRotation(vrm, isV1, 'rightThumbProximal', 0.0, 0.15, 0.25);
    this.setBoneRotation(vrm, isV1, 'rightThumbDistal', 0.0, 0.10, 0.30);

    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
  }

  public getCurrentPose(): PoseType {
    return this.currentPoseType;
  }
}
