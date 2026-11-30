#!/usr/bin/env python3
"""
シンプルデザイン指輪 3D モデル (GLB / glTF 2.0) およびプレビュー画像 (PNG) の
パラメトリック生成スクリプト。

特徴:
- 調整・再利用可能: バンド幅・厚み・内径・丸み・金属色・スタイル（プレーン甲丸 / 一粒ソリティア）を CLI 引数で指定可能
- 正確な座標系: 指穴中心=(0, 0, 0)、指穴軸=+Z、飾り=+Y（VRMNailAttacher の RingModelLoader と完全整合）
- 超軽量: テクスチャレス PBR マテリアル、約 35〜65 KB / 約 1,000〜1,600 tris
- プレビュー生成: numpy + Pillow による 3/4 スタジオライティング透過 PNG（512x512）を自動出力
"""

from __future__ import annotations

import argparse
import json
import math
import struct
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image


COLOR_PRESETS: Dict[str, Dict[str, object]] = {
    "silver": {
        "name": "SimpleSilverMaterial",
        "base_color": [0.93, 0.95, 0.98, 1.0],
        "metallic": 0.94,
        "roughness": 0.16,
    },
    "gold": {
        "name": "SimpleGoldMaterial",
        "base_color": [0.96, 0.82, 0.54, 1.0],
        "metallic": 0.95,
        "roughness": 0.18,
    },
    "pink-gold": {
        "name": "SimplePinkGoldMaterial",
        "base_color": [0.95, 0.75, 0.71, 1.0],
        "metallic": 0.94,
        "roughness": 0.18,
    },
}


def build_comfort_fit_band(
    inner_radius: float,
    band_thickness: float,
    band_width: float,
    radial_segments: int,
    profile_segments: int,
    bevel_power: float = 2.3,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    甲丸・コンフォートフィット断面のリングバンドメッシュを生成する。
    座標系: XY 平面上に円環、穴軸 = +Z、中心 = (0, 0, 0)。
    """
    half_t = band_thickness * 0.5
    half_w = band_width * 0.5
    mid_r = inner_radius + half_t

    # 断面プロファイル (ローカル座標: dr=半径方向, dz=幅方向)
    # 外側 (cos(phi) >= 0) は優雅な甲丸ドーム、内側 (cos(phi) < 0) は指に優しい緩やかコンフォートカーブ
    phis = np.linspace(0.0, 2.0 * math.pi, profile_segments + 1)
    cos_p = np.cos(phis)
    sin_p = np.sin(phis)

    # スーパエリプス形状: sign(c) * |c|^(2/p)
    exp_outer = 2.0 / bevel_power
    exp_inner = 2.0 / (bevel_power + 0.6)

    dr = np.where(
        cos_p >= 0.0,
        half_t * np.power(np.abs(cos_p), exp_outer),
        -half_t * np.power(np.abs(cos_p), exp_inner),
    )
    dz = half_w * np.sign(sin_p) * np.power(np.abs(sin_p), exp_outer)

    # 断面接線ベクトルから正確な外側法線 (nr, nz) を数値微分で算出
    d_dr = np.gradient(dr, phis)
    d_dz = np.gradient(dz, phis)
    # 周期端の連続性を保証
    d_dr[0] = d_dr[-1] = 0.5 * (d_dr[0] + d_dr[-1])
    d_dz[0] = d_dz[-1] = 0.5 * (d_dz[0] + d_dz[-1])

    # phi 増加方向 (外+r -> +z -> 内-r -> -z) に対する外向き法線は (d_dz, -d_dr)
    nr = d_dz
    nz = -d_dr
    n_len = np.hypot(nr, nz)
    n_len = np.where(n_len < 1e-8, 1.0, n_len)
    nr = nr / n_len
    nz = nz / n_len

    thetas = np.linspace(0.0, 2.0 * math.pi, radial_segments + 1)

    num_u = radial_segments + 1
    num_v = profile_segments + 1
    positions = np.zeros((num_u, num_v, 3), dtype=np.float32)
    normals = np.zeros((num_u, num_v, 3), dtype=np.float32)
    uvs = np.zeros((num_u, num_v, 2), dtype=np.float32)

    for iu, theta in enumerate(thetas):
        ct = math.cos(theta)
        st = math.sin(theta)
        r = mid_r + dr
        positions[iu, :, 0] = r * ct
        positions[iu, :, 1] = r * st
        positions[iu, :, 2] = dz

        normals[iu, :, 0] = nr * ct
        normals[iu, :, 1] = nr * st
        normals[iu, :, 2] = nz

        uvs[iu, :, 0] = iu / radial_segments
        uvs[iu, :, 1] = np.linspace(0.0, 1.0, num_v)

    positions = positions.reshape(-1, 3)
    normals = normals.reshape(-1, 3)
    uvs = uvs.reshape(-1, 2)

    # インデックス生成（右手法則・外向き CCW）
    indices: List[int] = []
    for iu in range(radial_segments):
        for iv in range(profile_segments):
            a = iu * num_v + iv
            b = (iu + 1) * num_v + iv
            c = (iu + 1) * num_v + (iv + 1)
            d = iu * num_v + (iv + 1)
            indices.extend([a, b, c, a, c, d])

    return positions, normals, uvs, np.array(indices, dtype=np.uint16)


def build_solitaire_gem(
    outer_radius: float,
    gem_radius: float,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    控えめな一粒ファセット宝石（ブリリアント風カット）を +Y 頂上に生成する。
    """
    cy = outer_radius + gem_radius * 0.55
    sides = 8
    crown_h = gem_radius * 0.42
    pavilion_h = gem_radius * 0.72
    table_r = gem_radius * 0.56

    angles = [2.0 * math.pi * i / sides for i in range(sides)]
    table_pts = [(table_r * math.cos(a), cy + crown_h, table_r * math.sin(a)) for a in angles]
    girdle_pts = [(gem_radius * math.cos(a), cy, gem_radius * math.sin(a)) for a in angles]
    top_center = (0.0, cy + crown_h, 0.0)
    culet = (0.0, cy - pavilion_h, 0.0)

    tri_verts: List[Tuple[float, float, float]] = []

    def add_tri(p0, p1, p2):
        tri_verts.extend([p0, p1, p2])

    for i in range(sides):
        j = (i + 1) % sides
        # テーブル上面
        add_tri(top_center, table_pts[j], table_pts[i])
        # クラウン側面
        add_tri(table_pts[i], table_pts[j], girdle_pts[j])
        add_tri(table_pts[i], girdle_pts[j], girdle_pts[i])
        # パビリオン下面
        add_tri(girdle_pts[i], girdle_pts[j], culet)

    pos = np.array(tri_verts, dtype=np.float32)
    norms = np.zeros_like(pos)
    for k in range(0, len(pos), 3):
        e1 = pos[k + 1] - pos[k]
        e2 = pos[k + 2] - pos[k]
        n = np.cross(e1, e2)
        ln = np.linalg.norm(n)
        n = n / ln if ln > 1e-8 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
        norms[k : k + 3] = n

    uvs = np.zeros((len(pos), 2), dtype=np.float32)
    uvs[:, 0] = (pos[:, 0] / (2.0 * gem_radius)) + 0.5
    uvs[:, 1] = (pos[:, 2] / (2.0 * gem_radius)) + 0.5
    idx = np.arange(len(pos), dtype=np.uint16)
    return pos, norms, uvs, idx


def build_solitaire_setting(
    outer_radius: float,
    gem_radius: float,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    一粒宝石を支える極小ベゼル台座を生成する（金属マテリアル用）。
    """
    cy_bottom = outer_radius - gem_radius * 0.25
    cy_top = outer_radius + gem_radius * 0.52
    r_bottom = gem_radius * 0.72
    r_top = gem_radius * 1.08
    sides = 16

    pos_list: List[List[float]] = []
    norm_list: List[List[float]] = []
    uv_list: List[List[float]] = []
    idx_list: List[int] = []

    for i in range(sides + 1):
        a = 2.0 * math.pi * i / sides
        ca = math.cos(a)
        sa = math.sin(a)
        slope_n = np.array([ca, -0.35, sa], dtype=np.float32)
        slope_n /= np.linalg.norm(slope_n)

        pos_list.append([r_bottom * ca, cy_bottom, r_bottom * sa])
        norm_list.append(slope_n.tolist())
        uv_list.append([i / sides, 0.0])

        pos_list.append([r_top * ca, cy_top, r_top * sa])
        norm_list.append(slope_n.tolist())
        uv_list.append([i / sides, 1.0])

    for i in range(sides):
        b0 = i * 2
        t0 = b0 + 1
        b1 = (i + 1) * 2
        t1 = b1 + 1
        idx_list.extend([b0, b1, t1, b0, t1, t0])

    return (
        np.array(pos_list, dtype=np.float32),
        np.array(norm_list, dtype=np.float32),
        np.array(uv_list, dtype=np.float32),
        np.array(idx_list, dtype=np.uint16),
    )


def pack_glb(
    primitives_data: List[Dict[str, object]],
    materials: List[Dict[str, object]],
    node_name: str,
    mesh_name: str,
) -> bytes:
    """
    複数のプリミティブデータから標準 glTF 2.0 バイナリ (.glb) をパッキングする。
    """
    bin_chunks: List[bytes] = []
    bin_offset = 0
    buffer_views: List[Dict[str, object]] = []
    accessors: List[Dict[str, object]] = []
    gltf_primitives: List[Dict[str, object]] = []

    def append_bin(raw: bytes, alignment: int = 4) -> Tuple[int, int]:
        nonlocal bin_offset
        pad = (alignment - (bin_offset % alignment)) % alignment
        if pad:
            bin_chunks.append(b"\x00" * pad)
            bin_offset += pad
        start = bin_offset
        bin_chunks.append(raw)
        bin_offset += len(raw)
        return start, len(raw)

    for prim in primitives_data:
        pos = np.ascontiguousarray(prim["positions"], dtype=np.float32)
        norm = np.ascontiguousarray(prim["normals"], dtype=np.float32)
        uv = np.ascontiguousarray(prim["uvs"], dtype=np.float32)
        idx = np.ascontiguousarray(prim["indices"], dtype=np.uint16)

        p_off, p_len = append_bin(pos.tobytes(), 4)
        p_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": p_off, "byteLength": p_len, "target": 34962})
        p_acc = len(accessors)
        accessors.append(
            {
                "bufferView": p_bv,
                "byteOffset": 0,
                "componentType": 5126,
                "count": int(pos.shape[0]),
                "type": "VEC3",
                "min": [float(v) for v in pos.min(axis=0)],
                "max": [float(v) for v in pos.max(axis=0)],
            }
        )

        n_off, n_len = append_bin(norm.tobytes(), 4)
        n_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": n_off, "byteLength": n_len, "target": 34962})
        n_acc = len(accessors)
        accessors.append(
            {
                "bufferView": n_bv,
                "byteOffset": 0,
                "componentType": 5126,
                "count": int(norm.shape[0]),
                "type": "VEC3",
            }
        )

        u_off, u_len = append_bin(uv.tobytes(), 4)
        u_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": u_off, "byteLength": u_len, "target": 34962})
        u_acc = len(accessors)
        accessors.append(
            {
                "bufferView": u_bv,
                "byteOffset": 0,
                "componentType": 5126,
                "count": int(uv.shape[0]),
                "type": "VEC2",
            }
        )

        i_off, i_len = append_bin(idx.tobytes(), 2)
        i_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": i_off, "byteLength": i_len, "target": 34963})
        i_acc = len(accessors)
        accessors.append(
            {
                "bufferView": i_bv,
                "byteOffset": 0,
                "componentType": 5123,
                "count": int(idx.shape[0]),
                "type": "SCALAR",
            }
        )

        gltf_primitives.append(
            {
                "attributes": {"POSITION": p_acc, "NORMAL": n_acc, "TEXCOORD_0": u_acc},
                "indices": i_acc,
                "material": int(prim["material_index"]),
            }
        )

    bin_pad = (4 - (bin_offset % 4)) % 4
    if bin_pad:
        bin_chunks.append(b"\x00" * bin_pad)
        bin_offset += bin_pad
    bin_bytes = b"".join(bin_chunks)

    gltf = {
        "asset": {"version": "2.0", "generator": "VRMNailAttacher simple-ring-generator"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": node_name, "mesh": 0}],
        "meshes": [{"name": mesh_name, "primitives": gltf_primitives}],
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": bin_offset}],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * json_pad

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    chunk0 = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    chunk1 = struct.pack("<I4s", len(bin_bytes), b"BIN\x00") + bin_bytes
    return header + chunk0 + chunk1


def render_studio_preview(
    out_path: Path,
    inner_radius: float,
    band_thickness: float,
    band_width: float,
    base_color: List[float],
    style: str,
    size: int = 512,
) -> None:
    """
    numpy による解析的レイマーチングで、透過背景・スタジオ反射付きの
    高品質な指輪プレビューサムネイル (PNG) を生成する。
    """
    ss = 2  # 2x スーパーサンプリング
    res = size * ss

    half_t = band_thickness * 0.5
    half_w = band_width * 0.5
    mid_r = inner_radius + half_t
    outer_r = inner_radius + band_thickness
    gem_r = band_width * 0.42

    # カメラ設定（美しいジュエリー斜め 3/4 アングル）
    cam_pos = np.array([0.52, 0.34, 0.72], dtype=np.float32)
    target = np.array([0.0, 0.02 if style == "solitaire" else 0.0, 0.0], dtype=np.float32)
    fwd = target - cam_pos
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)

    lin = np.linspace(-1.0, 1.0, res, dtype=np.float32)
    gx, gy = np.meshgrid(lin, -lin)
    fov_scale = 0.46
    rd = (
        fwd[None, None, :]
        + gx[:, :, None] * fov_scale * right[None, None, :]
        + gy[:, :, None] * fov_scale * up[None, None, :]
    )
    rd /= np.linalg.norm(rd, axis=-1, keepdims=True)

    # リング SDF（甲丸スーパーエリプス断面）
    def sdf_band(p: np.ndarray) -> np.ndarray:
        q_r = np.hypot(p[..., 0], p[..., 1]) - mid_r
        q_z = p[..., 2]
        # 楕円断面距離近似
        er = q_r / half_t
        ez = q_z / half_w
        k0 = np.hypot(er, ez)
        k1 = np.hypot(er / half_t, ez / half_w)
        return np.where(k0 < 1e-6, -min(half_t, half_w), k0 * (k0 - 1.0) / np.maximum(k1, 1e-6))

    def sdf_gem(p: np.ndarray) -> np.ndarray:
        cy = outer_r + gem_r * 0.50
        return np.linalg.norm(p - np.array([0.0, cy, 0.0], dtype=np.float32), axis=-1) - gem_r

    def sdf_scene(p: np.ndarray) -> np.ndarray:
        d_b = sdf_band(p)
        if style == "solitaire":
            return np.minimum(d_b, sdf_gem(p))
        return d_b

    t = np.zeros((res, res), dtype=np.float32)
    active = np.ones((res, res), dtype=bool)
    hit = np.zeros((res, res), dtype=bool)

    for _ in range(56):
        if not np.any(active):
            break
        p = cam_pos[None, None, :] + rd * t[:, :, None]
        d = sdf_scene(p)
        newly_hit = active & (d < 0.0005)
        hit |= newly_hit
        active &= ~newly_hit
        t = np.where(active, t + d * 0.92, t)
        active &= t < 2.2

    rgba = np.zeros((res, res, 4), dtype=np.float32)
    if np.any(hit):
        p_hit = cam_pos[None, None, :][0, 0] + rd[hit] * t[hit][:, None]
        eps = 0.0012
        ex = np.array([eps, 0.0, 0.0], dtype=np.float32)
        ey = np.array([0.0, eps, 0.0], dtype=np.float32)
        ez = np.array([0.0, 0.0, eps], dtype=np.float32)
        nx = sdf_scene(p_hit + ex) - sdf_scene(p_hit - ex)
        ny = sdf_scene(p_hit + ey) - sdf_scene(p_hit - ey)
        nz = sdf_scene(p_hit + ez) - sdf_scene(p_hit - ez)
        n = np.stack([nx, ny, nz], axis=-1)
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)

        v = -rd[hit]
        ndotv = np.clip(np.sum(n * v, axis=-1, keepdims=True), 0.0, 1.0)
        refl = 2.0 * ndotv * n - v

        # 360° ジュエリースタジオ環境反射（白背景サムネイルでも輪郭が映えるシルバーコントラスト）
        ry = refl[:, 1]
        rx = refl[:, 0]
        rz = refl[:, 2]
        env = np.full((len(p_hit), 3), 0.72, dtype=np.float32)
        # 上部メインソフトボックス
        env += np.clip((ry - 0.18) * 1.15, 0.0, 0.30)[:, None]
        # 金属の立体感と輪郭を出すスタジオ暗帯
        side_band = np.exp(-((ry - 0.02) ** 2) / 0.05) * (0.52 + 0.48 * np.sin(rx * 4.5 + rz * 2.5))
        env -= np.clip(side_band * 0.46, 0.0, 0.48)[:, None]
        # リム（輪郭）にわずかな金属反射の引き締めを入れて白背景との視認性を高める
        rim_darken = np.power(1.0 - ndotv, 2.2) * 0.24
        env -= rim_darken
        # シャープなスタジオライト反射
        l1 = np.array([0.55, 0.72, 0.42], dtype=np.float32)
        l1 /= np.linalg.norm(l1)
        l2 = np.array([-0.62, 0.45, 0.64], dtype=np.float32)
        l2 /= np.linalg.norm(l2)
        h1 = l1 + v
        h1 /= np.maximum(np.linalg.norm(h1, axis=-1, keepdims=True), 1e-6)
        h2 = l2 + v
        h2 /= np.maximum(np.linalg.norm(h2, axis=-1, keepdims=True), 1e-6)
        spec1 = np.power(np.clip(np.sum(n * h1, axis=-1, keepdims=True), 0.0, 1.0), 48.0)
        spec2 = np.power(np.clip(np.sum(n * h2, axis=-1, keepdims=True), 0.0, 1.0), 28.0)

        # Fresnel (Schlick)
        f0 = np.array(base_color[:3], dtype=np.float32) * 0.88
        fresnel = f0 + (1.0 - f0) * np.power(1.0 - ndotv, 5.0)
        col = np.clip(env, 0.12, 1.2) * fresnel + spec1 * 0.72 + spec2 * 0.32

        if style == "solitaire":
            is_gem = sdf_gem(p_hit) < sdf_band(p_hit)
            gem_col = (
                np.array([0.78, 0.92, 1.0], dtype=np.float32) * (0.7 + 0.5 * env)
                + spec1 * 1.1
                + spec2 * 0.6
            )
            col = np.where(is_gem[:, None], gem_col, col)

        # リニア -> sRGB ガンマ補正
        col = np.clip(col, 0.0, 1.0)
        col = np.power(col, 1.0 / 2.2)
        rgba[hit, :3] = col
        rgba[hit, 3] = 1.0

    img = Image.fromarray((rgba * 255.0).astype(np.uint8), mode="RGBA")
    img = img.resize((size, size), Image.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="シンプルデザイン指輪 GLB / プレビュー PNG 生成スクリプト"
    )
    parser.add_argument(
        "--style",
        choices=("plain", "solitaire"),
        default="plain",
        help="デザインタイプ（plain: プレーン甲丸バンド / solitaire: 極小一粒ストーン付き）",
    )
    parser.add_argument(
        "--color",
        choices=tuple(COLOR_PRESETS.keys()),
        default="silver",
        help="金属カラープリセット（既定: silver）",
    )
    parser.add_argument(
        "--inner-radius",
        type=float,
        default=0.25,
        help="指輪の内径半径（既定: 0.25 -> 内径 0.50）",
    )
    parser.add_argument(
        "--band-thickness",
        type=float,
        default=0.062,
        help="指輪バンドの径方向厚み（既定: 0.062）",
    )
    parser.add_argument(
        "--band-width",
        type=float,
        default=0.125,
        help="指輪バンドの指軸方向幅（既定: 0.125）",
    )
    parser.add_argument(
        "--radial-segments",
        type=int,
        default=48,
        help="円周分割数（既定: 48）",
    )
    parser.add_argument(
        "--profile-segments",
        type=int,
        default=16,
        help="断面分割数（既定: 16）",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        required=True,
        help="出力先ディレクトリ（model.glb と preview.png を生成）",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    preset = COLOR_PRESETS[args.color]
    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    materials: List[Dict[str, object]] = [
        {
            "name": preset["name"],
            "pbrMetallicRoughness": {
                "baseColorFactor": preset["base_color"],
                "metallicFactor": preset["metallic"],
                "roughnessFactor": preset["roughness"],
            },
            "doubleSided": False,
        }
    ]

    band_pos, band_norm, band_uv, band_idx = build_comfort_fit_band(
        inner_radius=args.inner_radius,
        band_thickness=args.band_thickness,
        band_width=args.band_width,
        radial_segments=args.radial_segments,
        profile_segments=args.profile_segments,
    )

    primitives_data: List[Dict[str, object]] = [
        {
            "positions": band_pos,
            "normals": band_norm,
            "uvs": band_uv,
            "indices": band_idx,
            "material_index": 0,
        }
    ]
    total_tris = len(band_idx) // 3

    if args.style == "solitaire":
        outer_r = args.inner_radius + args.band_thickness
        gem_r = args.band_width * 0.42
        set_pos, set_norm, set_uv, set_idx = build_solitaire_setting(outer_r, gem_r)
        primitives_data.append(
            {
                "positions": set_pos,
                "normals": set_norm,
                "uvs": set_uv,
                "indices": set_idx,
                "material_index": 0,
            }
        )
        total_tris += len(set_idx) // 3

        materials.append(
            {
                "name": "SimpleCrystalMaterial",
                "pbrMetallicRoughness": {
                    "baseColorFactor": [0.88, 0.96, 1.0, 1.0],
                    "metallicFactor": 0.15,
                    "roughnessFactor": 0.05,
                },
                "doubleSided": True,
            }
        )
        gem_pos, gem_norm, gem_uv, gem_idx = build_solitaire_gem(outer_r, gem_r)
        primitives_data.append(
            {
                "positions": gem_pos,
                "normals": gem_norm,
                "uvs": gem_uv,
                "indices": gem_idx,
                "material_index": 1,
            }
        )
        total_tris += len(gem_idx) // 3

    glb_bytes = pack_glb(
        primitives_data=primitives_data,
        materials=materials,
        node_name=f"simple_{args.color}_{args.style}_ring",
        mesh_name=f"SimpleRingMesh_{args.color}_{args.style}",
    )

    glb_path = out_dir / "model.glb"
    glb_path.write_bytes(glb_bytes)

    preview_path = out_dir / "preview.png"
    render_studio_preview(
        out_path=preview_path,
        inner_radius=args.inner_radius,
        band_thickness=args.band_thickness,
        band_width=args.band_width,
        base_color=preset["base_color"],  # type: ignore[arg-type]
        style=args.style,
    )

    result = {
        "style": args.style,
        "color": args.color,
        "triangles": total_tris,
        "glb_path": str(glb_path),
        "glb_bytes": len(glb_bytes),
        "preview_path": str(preview_path),
        "preview_bytes": preview_path.stat().st_size,
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
