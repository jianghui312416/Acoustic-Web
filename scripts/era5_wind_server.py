"""读取本机 ERA5 10 m 风场 NetCDF，输出风场粒子图层需要的 JSON 网格。

数据文件形如：
    D:/JD/HYdata/ERA5-10m-20250102_12_0000_ws.nc

文件内变量：u10 / v10，全球 0.25° 网格（纬度 90→-90，经度 -180→179.75）。
本脚本把网格降采样到 2° 或 1°、翻转为南→北，并补一列 180° 经线，
供 Vite 开发代理或 dist 服务调用。
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import re
import sys
from datetime import datetime, timedelta, timezone

import h5py
import numpy as np

DEFAULT_DIR = r"D:\JD\HYdata"
FILE_PATTERN = "ERA5-10m-*_ws.nc"
FILE_RE = re.compile(r"ERA5-10m-(\d{8})_(\d{2})_0000_ws\.nc$")
NATIVE_RESOLUTION = 0.25


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_filename_time(path: str) -> datetime | None:
    match = FILE_RE.search(os.path.basename(path))
    if not match:
        return None
    try:
        return datetime.strptime(
            f"{match.group(1)}{match.group(2)}", "%Y%m%d%H"
        ).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _file_time(path: str) -> datetime:
    parsed = _parse_filename_time(path)
    if parsed is not None:
        return parsed
    with h5py.File(path, "r") as handle:
        value = handle["valid_time"][()]
    seconds = float(np.asarray(value).reshape(-1)[0])
    return datetime.fromtimestamp(seconds, tz=timezone.utc)


def discover_files(directory: str) -> list[tuple[datetime, str]]:
    paths = sorted(glob.glob(os.path.join(directory, FILE_PATTERN)))
    records = []
    for path in paths:
        try:
            records.append((_file_time(path), path))
        except Exception as error:  # noqa: BLE001 - 跳过坏文件
            print(f"[era5-wind] 跳过无法读取的文件 {path}: {error}", file=sys.stderr)
    records.sort(key=lambda item: item[0])
    return records


def pick_file(records: list[tuple[datetime, str]], requested: str | None):
    if not records:
        raise FileNotFoundError(f"目录中没有 {FILE_PATTERN} 文件")
    available = [moment for moment, _ in records]
    if not requested:
        return records[-1]
    text = str(requested).strip()
    if not text:
        return records[-1]
    try:
        target = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"无法解析 ERA5 时次 {requested!r}") from exc
    if target.tzinfo is None:
        target = target.replace(tzinfo=timezone.utc)
    target = target.astimezone(timezone.utc)
    chosen = min(records, key=lambda item: abs((item[0] - target).total_seconds()))
    return chosen


def _speed_range(u: np.ndarray, v: np.ndarray) -> list[float]:
    speed = np.hypot(u, v)
    valid = speed[np.isfinite(speed) & (speed > 0)]
    if valid.size == 0:
        return [0.0, 1.0]
    return [round(float(np.min(valid)), 2), round(float(np.max(valid)), 2)]


def _axis_indices(values: np.ndarray, low: float, high: float, stride: int) -> np.ndarray:
    mask = (values >= low) & (values <= high)
    indices = np.nonzero(mask)[0]
    if indices.size == 0:
        center = (float(low) + float(high)) * 0.5
        indices = np.array([int(np.argmin(np.abs(values - center)))])
    selected = indices[::stride]
    if selected[-1] != indices[-1]:
        selected = np.append(selected, indices[-1])
    if selected.size < 2:
        start = int(selected[0])
        stop = min(len(values) - 1, start + 1)
        selected = np.array([start, stop])
    return selected


def build_grid(path: str, resolution: float, bbox: tuple[float, float, float, float] | None = None) -> dict:
    stride = max(1, min(40, int(round(float(resolution) / NATIVE_RESOLUTION))))
    with h5py.File(path, "r") as handle:
        try:
            u_full = np.asarray(handle["u10"][0], dtype=np.float64)
            v_full = np.asarray(handle["v10"][0], dtype=np.float64)
            latitudes = np.asarray(handle["latitude"][:], dtype=np.float64)
            longitudes = np.asarray(handle["longitude"][:], dtype=np.float64)
        except KeyError as exc:
            raise ValueError(f"ERA5 文件缺少 u10/v10/latitude/longitude：{path}") from exc
    if u_full.shape != v_full.shape or u_full.ndim != 2:
        raise ValueError(f"ERA5 风场维度不正确：{u_full.shape} / {v_full.shape}")
    if u_full.shape != (latitudes.size, longitudes.size):
        raise ValueError("ERA5 风场维度与经纬度轴不一致")

    regional = bbox is not None and (bbox[2] - bbox[0]) < 350.0
    if regional:
        west, south, east, north = (float(item) for item in bbox)
        west = max(-180.0, min(180.0, west))
        east = max(-180.0, min(180.0, east))
        south = max(-90.0, min(90.0, south))
        north = max(-90.0, min(90.0, north))
        if east <= west:
            raise ValueError("区域经度必须满足 west < east")
        lat_indices = _axis_indices(latitudes, south, north, stride)
        lon_indices = _axis_indices(longitudes, west, east, stride)
        u = u_full[np.ix_(lat_indices, lon_indices)]
        v = v_full[np.ix_(lat_indices, lon_indices)]
        bounds = {
            "west": float(longitudes[lon_indices[0]]),
            "east": float(longitudes[lon_indices[-1]]),
            "south": float(min(latitudes[lat_indices[0]], latitudes[lat_indices[-1]])),
            "north": float(max(latitudes[lat_indices[0]], latitudes[lat_indices[-1]])),
        }
    else:
        u = u_full[::stride, ::stride]
        v = v_full[::stride, ::stride]
        bounds = {"west": -180.0, "south": -90.0, "east": 180.0, "north": 90.0}

    # NetCDF 纬度从北到南；风场纹理按南→北，翻转行。
    u = u[::-1]
    v = v[::-1]
    if not regional:
        # 全球经度到 179.75 结束；补一列 180° 与 -180° 重合，避免接缝。
        u = np.concatenate([u, u[:, :1]], axis=1)
        v = np.concatenate([v, v[:, :1]], axis=1)
    u = np.round(np.nan_to_num(u, nan=0.0, posinf=0.0, neginf=0.0), 2)
    v = np.round(np.nan_to_num(v, nan=0.0, posinf=0.0, neginf=0.0), 2)

    return {
        "source": "ERA5 0.25° (10 m)",
        "demo": False,
        "width": int(u.shape[1]),
        "height": int(u.shape[0]),
        "bounds": bounds,
        "u": u.ravel().tolist(),
        "v": v.ravel().tolist(),
        "speedRange": _speed_range(u, v),
        "uRange": [round(float(np.min(u)), 2), round(float(np.max(u)), 2)],
        "vRange": [round(float(np.min(v)), 2), round(float(np.max(v)), 2)],
        "resolutionDeg": int(round(0.25 * stride * 100)) / 100,
        "regional": regional,
        "units": "m/s",
    }


def build_payload(
    directory: str,
    requested: str | None,
    resolution: float,
    bbox: tuple[float, float, float, float] | None = None,
) -> dict:
    records = discover_files(directory)
    if not records:
        raise FileNotFoundError(
            f"{directory} 中没有 {FILE_PATTERN}；请放入 ERA5 10 m 风场文件。"
        )
    moment, path = pick_file(records, requested)
    grid = build_grid(path, resolution, bbox)
    grid["validTime"] = _iso(moment)
    grid["availableTimes"] = [_iso(item[0]) for item in records]
    grid["file"] = os.path.basename(path)
    grid["fetchedAt"] = _iso(datetime.now(timezone.utc))
    return grid


def _parse_bbox(value: str) -> tuple[float, float, float, float] | None:
    text = str(value or "").strip()
    if not text:
        return None
    parts = [float(item) for item in text.split(",")]
    if len(parts) != 4 or not all(math.isfinite(item) for item in parts):
        raise ValueError("bbox 必须是 west,south,east,north")
    return tuple(parts)


def main() -> int:
    parser = argparse.ArgumentParser(description="Read local ERA5 10m wind grid")
    parser.add_argument("--dir", default=os.environ.get("ERA5_WIND_DIR", DEFAULT_DIR))
    parser.add_argument("--time", default="")
    parser.add_argument("--resolution", type=float, default=2.0)
    parser.add_argument("--bbox", default="", help="west,south,east,north")
    args = parser.parse_args()

    try:
        payload = build_payload(
            args.dir,
            args.time,
            args.resolution,
            _parse_bbox(args.bbox),
        )
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps(payload, separators=(",", ":"), ensure_ascii=False))
        return 0
    except Exception as error:  # noqa: BLE001 - CLI 边界
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps({"error": f"{type(error).__name__}: {error}"}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
