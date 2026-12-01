"""Serve the built dist and the local GEBCO terrain API on one port.

This script is copied into dist/ by `npm run package:dist`. The target computer
only needs Python with h5py/numpy; it does not need Node or the source project.

    python serve_dist.py --nc "D:\JD\HYdata\GEBCO_2026_sub_ice.nc"

Then open http://127.0.0.1:8080 in a browser.
"""
import argparse
import datetime
import glob
import importlib.util
import json
import math
import os
import re
import sys
import threading
import time
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

try:
    import h5py
    import numpy as np
except ImportError as error:
    raise SystemExit("需要 Python 依赖，请先执行：pip install h5py numpy") from error

DEFAULT_NC_PATH = r"D:\JD\HYdata\GEBCO_2026_sub_ice.nc"


def axis_window(axis, minimum, maximum, requested):
    """选择覆盖请求范围的采样窗口；返回窗口、输出节点数与高端索引。"""
    first = int(np.searchsorted(axis, minimum, side="right")) - 1
    last = int(np.searchsorted(axis, maximum, side="left"))
    first = max(0, min(len(axis) - 1, first))
    last = max(first, min(len(axis) - 1, last))
    count = max(2, min(512, int(requested)))
    stride = max(1, int(np.ceil((last - first) / (count - 1))))
    start = max(0, last - stride * (count - 1))
    return slice(start, last + 1, stride), count, last


def read_window(elevation, lat, lon, lat_window, lon_window, last_lat_index, last_lon_index):
    """读取窗口内的高程，并补齐请求范围的高端格点。"""
    lat_base = np.arange(lat_window.start, lat_window.stop, lat_window.step, dtype=np.int64)
    lon_base = np.arange(lon_window.start, lon_window.stop, lon_window.step, dtype=np.int64)
    values = np.asarray(elevation[lat_window, lon_window], dtype=np.float32)
    src_lat = np.asarray(lat[lat_base], dtype=np.float64)
    src_lon = np.asarray(lon[lon_base], dtype=np.float64)

    if lon_base[-1] != last_lon_index:
        extra_col = np.asarray(elevation[lat_window, last_lon_index], dtype=np.float32)
        values = np.concatenate([values, extra_col.reshape(-1, 1)], axis=1)
        src_lon = np.append(src_lon, float(lon[last_lon_index]))
    if lat_base[-1] != last_lat_index:
        extra_row = np.asarray(elevation[last_lat_index, lon_base], dtype=np.float32)
        if lon_base[-1] != last_lon_index:
            extra_row = np.append(extra_row, float(elevation[last_lat_index, last_lon_index]))
        values = np.concatenate([values, extra_row.reshape(1, -1)], axis=0)
        src_lat = np.append(src_lat, float(lat[last_lat_index]))
    return values, src_lat, src_lon


ERA5_FILE_PATTERN = "ERA5-10m-*_ws.nc"
ERA5_FILE_RE = re.compile(r"ERA5-10m-(\d{8})_(\d{2})_0000_ws\.nc$")
ERA5_DEFAULT_DIR = r"D:\JD\HYdata"
HYCOM_CURRENT_DEFAULT_DIR = r"D:\JD\HYdata"
_hycom_current_module = None


def load_hycom_current_module():
    """延迟加载同目录的 hycom_current_server.py（由 package-dist 复制到 dist）。"""
    global _hycom_current_module
    if _hycom_current_module is not None:
        return _hycom_current_module
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hycom_current_server.py")
    if not os.path.exists(script):
        raise FileNotFoundError(f"缺少 HYCOM 海流读取脚本：{script}")
    spec = importlib.util.spec_from_file_location("hycom_current_server", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    _hycom_current_module = module
    return module


def era5_axis_indices(values, low, high, stride):
    indices = np.nonzero((values >= low) & (values <= high))[0]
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


class Era5Wind:
    """读取本机 ERA5 10 m 风场 NetCDF，输出全球规则网格。"""

    def __init__(self, directory):
        self.directory = os.path.abspath(directory)
        self.lock = threading.Lock()

    def _file_time(self, path):
        match = ERA5_FILE_RE.search(os.path.basename(path))
        if match:
            return datetime.datetime.strptime(
                match.group(1) + match.group(2), "%Y%m%d%H"
            ).replace(tzinfo=datetime.timezone.utc)
        with h5py.File(path, "r") as handle:
            seconds = float(np.asarray(handle["valid_time"][()]).reshape(-1)[0])
        return datetime.datetime.fromtimestamp(seconds, tz=datetime.timezone.utc)

    def records(self):
        paths = sorted(glob.glob(os.path.join(self.directory, ERA5_FILE_PATTERN)))
        records = []
        for item in paths:
            try:
                records.append((self._file_time(item), item))
            except Exception as error:  # noqa: BLE001
                print(f"[dist] 跳过无法读取的 ERA5 文件 {item}: {error}", flush=True)
        records.sort(key=lambda entry: entry[0])
        if not records:
            raise FileNotFoundError(
                f"{self.directory} 中没有 {ERA5_FILE_PATTERN} 文件"
            )
        return records

    def subset(self, requested, resolution, bbox=None):
        records = self.records()
        if requested:
            try:
                target = datetime.datetime.fromisoformat(
                    str(requested).replace("Z", "+00:00")
                )
            except ValueError as error:
                raise ValueError(f"无法解析 ERA5 时次 {requested!r}") from error
            if target.tzinfo is None:
                target = target.replace(tzinfo=datetime.timezone.utc)
            target = target.astimezone(datetime.timezone.utc)
            moment, path = min(
                records,
                key=lambda entry: abs((entry[0] - target).total_seconds()),
            )
        else:
            moment, path = records[-1]

        try:
            resolution = max(0.25, min(2.0, float(resolution)))
        except (TypeError, ValueError):
            resolution = 2.0
        stride = max(1, min(40, int(round(resolution / 0.25))))
        with h5py.File(path, "r") as handle:
            u_full = np.asarray(handle["u10"][0], dtype=np.float64)
            v_full = np.asarray(handle["v10"][0], dtype=np.float64)
            latitudes = np.asarray(handle["latitude"][:], dtype=np.float64)
            longitudes = np.asarray(handle["longitude"][:], dtype=np.float64)
        if u_full.shape != v_full.shape or u_full.ndim != 2:
            raise ValueError(f"ERA5 风场维度不正确：{u_full.shape} / {v_full.shape}")
        if u_full.shape != (latitudes.size, longitudes.size):
            raise ValueError("ERA5 风场维度与经纬度轴不一致")

        regional = bbox is not None and (float(bbox[2]) - float(bbox[0])) < 350.0
        if regional:
            west, south, east, north = (float(item) for item in bbox)
            west = max(-180.0, min(180.0, west))
            east = max(-180.0, min(180.0, east))
            south = max(-90.0, min(90.0, south))
            north = max(-90.0, min(90.0, north))
            if east <= west:
                raise ValueError("区域经度必须满足 west < east")
            lat_indices = era5_axis_indices(latitudes, south, north, stride)
            lon_indices = era5_axis_indices(longitudes, west, east, stride)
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

        u = u[::-1]
        v = v[::-1]
        if not regional:
            # 原生经度到 179.75，补一列 180° 与 -180° 接缝重合。
            u = np.concatenate([u, u[:, :1]], axis=1)
            v = np.concatenate([v, v[:, :1]], axis=1)
        u = np.round(np.nan_to_num(u, nan=0.0, posinf=0.0, neginf=0.0), 2)
        v = np.round(np.nan_to_num(v, nan=0.0, posinf=0.0, neginf=0.0), 2)

        speed = np.hypot(u, v)
        valid = speed[np.isfinite(speed) & (speed > 0)]
        speed_range = (
            [round(float(np.min(valid)), 2), round(float(np.max(valid)), 2)]
            if valid.size
            else [0.0, 1.0]
        )
        return {
            "source": "ERA5 0.25° (10 m)",
            "demo": False,
            "validTime": moment.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "availableTimes": [
                item[0].strftime("%Y-%m-%dT%H:%M:%SZ") for item in records
            ],
            "file": os.path.basename(path),
            "width": int(u.shape[1]),
            "height": int(u.shape[0]),
            "bounds": bounds,
            "regional": regional,
            "u": u.ravel().tolist(),
            "v": v.ravel().tolist(),
            "speedRange": speed_range,
            "uRange": [round(float(np.min(u)), 2), round(float(np.max(u)), 2)],
            "vRange": [round(float(np.min(v)), 2), round(float(np.max(v)), 2)],
            "resolutionDeg": int(round(0.25 * stride * 100)) / 100,
            "units": "m/s",
            "fetchedAt": datetime.datetime.now(datetime.timezone.utc).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            ),
        }



class GebcoGrid:
    def __init__(self, path):
        self.dataset = h5py.File(path, "r")
        self.lon = self.dataset["lon"][:]
        self.lat = self.dataset["lat"][:]
        self.elevation = self.dataset["elevation"]
        self.fill_value = self.elevation.fillvalue
        self.lock = threading.Lock()

    def subset(self, west, east, south, north, resolution):
        lat_window, count, last_lat = axis_window(self.lat, south, north, resolution)
        lon_window, _, last_lon = axis_window(self.lon, west, east, resolution)
        with self.lock:
            values, src_lat, src_lon = read_window(
                self.elevation, self.lat, self.lon,
                lat_window, lon_window, last_lat, last_lon,
            )

        values = values.astype(np.float64, copy=False)
        if self.fill_value is not None:
            values[values == float(self.fill_value)] = np.nan

        target_lat = np.linspace(south, north, count)
        target_lon = np.linspace(west, east, count)
        along_lon = np.empty((src_lat.size, count), dtype=np.float64)
        for row in range(src_lat.size):
            along_lon[row] = np.interp(target_lon, src_lon, values[row])
        result = np.empty((count, count), dtype=np.float64)
        for col in range(count):
            result[:, col] = np.interp(target_lat, src_lat, along_lon[:, col])

        # 行方向翻转为“北 → 南”，与前端纬度轴一致。
        rows = result[::-1]
        serialized = [
            None if not np.isfinite(value) else float(value)
            for value in rows.ravel()
        ]
        return {
            "width": int(count),
            "height": int(count),
            "values": serialized,
            "bounds": {
                "west": float(west), "east": float(east),
                "south": float(south), "north": float(north),
            },
            "source": "GEBCO_2026_sub_ice",
        }

    def close(self):
        self.dataset.close()


class AppHandler(SimpleHTTPRequestHandler):
    grid = None
    era5 = None
    hycom_current_dir = None
    server_version = "AcousticFieldDeploy/1.0"

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
        ".bin": "application/octet-stream",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
    }

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Accept, Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            return self.send_json(200, {"ok": True})
        if parsed.path == "/api/gebco":
            return self.handle_gebco(parsed)
        if parsed.path == "/api/era5/wind":
            return self.handle_era5_wind(parsed)
        if parsed.path == "/api/hycom/current":
            return self.handle_hycom_current(parsed)
        return super().do_GET()

    def send_json(self, status, payload):
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_gebco(self, parsed):
        try:
            query = parse_qs(parsed.query)
            params = {
                name: float(query[name][0])
                for name in ("west", "east", "south", "north")
                if name in query
            }
            resolution = int(float(query.get("resolution", ["96"])[0]))
            if (
                len(params) != 4
                or params["west"] >= params["east"]
                or params["south"] >= params["north"]
            ):
                return self.send_json(400, {"error": "无效的 GEBCO 选区参数"})
            payload = self.grid.subset(
                params["west"],
                params["east"],
                params["south"],
                params["north"],
                max(2, min(512, resolution)),
            )
            self.send_json(200, payload)
        except Exception as error:
            self.send_json(503, {"error": f"{type(error).__name__}: {error}"})

    def handle_era5_wind(self, parsed):
        try:
            query = parse_qs(parsed.query)
            time_value = query.get("time", [""])[0]
            resolution = float(query.get("resolution", ["2"])[0])
            bbox_text = query.get("bbox", [""])[0].strip()
            bbox = None
            if bbox_text:
                parts = [float(item) for item in bbox_text.split(",")]
                if len(parts) != 4:
                    raise ValueError("bbox 必须是 west,south,east,north")
                bbox = tuple(parts)
            payload = self.era5.subset(time_value, resolution, bbox)
            self.send_json(200, payload)
        except Exception as error:
            self.send_json(503, {"error": f"{type(error).__name__}: {error}"})

    def handle_hycom_current(self, parsed):
        try:
            query = parse_qs(parsed.query)
            time_value = query.get("time", [""])[0]
            resolution = float(query.get("resolution", ["2"])[0])
            bbox_text = query.get("bbox", [""])[0].strip()
            bbox = None
            if bbox_text:
                parts = [float(item) for item in bbox_text.split(",")]
                if len(parts) != 4:
                    raise ValueError("bbox 必须是 west,south,east,north")
                bbox = tuple(parts)
            module = load_hycom_current_module()
            payload = module.build_payload(
                self.hycom_current_dir, time_value, resolution, bbox
            )
            self.send_json(200, payload)
        except Exception as error:
            self.send_json(503, {"error": f"{type(error).__name__}: {error}"})

    def log_message(self, fmt, *args):
        print(f"[dist] {self.address_string()} {fmt % args}", flush=True)


def find_nc_path(explicit):
    script_dir = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        explicit,
        os.environ.get("GEBCO_NC_PATH"),
        os.path.join(script_dir, "GEBCO_2026_sub_ice.nc"),
        os.path.join(script_dir, "..", "GEBCO_2026_sub_ice.nc"),
        DEFAULT_NC_PATH,
    ]
    tried = []
    for candidate in candidates:
        if not candidate:
            continue
        path = os.path.abspath(candidate)
        if path in tried:
            continue
        tried.append(path)
        if os.path.exists(path):
            return path
    raise SystemExit(
        "找不到 GEBCO 文件，请用 --nc 指定路径，例如：\n"
        '  python serve_dist.py --nc "D:\\JD\\HYdata\\GEBCO_2026_sub_ice.nc"\n'
        "已尝试：\n  " + "\n  ".join(tried)
    )


def find_dist_dir(explicit):
    script_dir = os.path.dirname(os.path.abspath(__file__))
    candidates = [explicit, script_dir, os.path.join(script_dir, "..", "dist")]
    for candidate in candidates:
        if candidate and os.path.exists(os.path.join(candidate, "index.html")):
            return os.path.abspath(candidate)
    raise SystemExit("找不到前端 dist/index.html，请把本脚本放在 dist 目录内运行")


def main():
    parser = argparse.ArgumentParser(description="Serve dist + local GEBCO on one port")
    parser.add_argument("--nc", help="GEBCO 2026 NetCDF 文件路径")
    parser.add_argument("--era5-dir", help="ERA5 10 m 风场 NetCDF 目录")
    parser.add_argument("--hycom-current-dir", help="HYCOM 表层海流 NetCDF 目录")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--dist", help="dist 目录（默认自动查找）")
    args = parser.parse_args()

    nc_path = find_nc_path(args.nc)
    dist_dir = find_dist_dir(args.dist)
    era5_dir = args.era5_dir or os.environ.get("ERA5_WIND_DIR", ERA5_DEFAULT_DIR)
    hycom_current_dir = (
        args.hycom_current_dir
        or os.environ.get("HYCOM_CURRENT_DIR", HYCOM_CURRENT_DEFAULT_DIR)
    )
    grid = GebcoGrid(nc_path)
    AppHandler.grid = grid
    AppHandler.era5 = Era5Wind(era5_dir)
    AppHandler.hycom_current_dir = hycom_current_dir
    handler = partial(AppHandler, directory=dist_dir)
    server = ThreadingHTTPServer((args.host, args.port), handler)
    server.daemon_threads = True

    print(f"[dist] 前端目录：{dist_dir}", flush=True)
    print(f"[dist] GEBCO 文件：{nc_path}", flush=True)
    print(f"[dist] ERA5 风场目录：{era5_dir}", flush=True)
    print(f"[dist] HYCOM 海流目录：{hycom_current_dir}", flush=True)
    print(f"[dist] 本机访问：http://127.0.0.1:{args.port}", flush=True)
    print(f"[dist] 局域网访问：http://<本机IP>:{args.port}", flush=True)
    print(f"[dist] 地形接口：http://127.0.0.1:{args.port}/api/gebco", flush=True)
    print(f"[dist] 风场接口：http://127.0.0.1:{args.port}/api/era5/wind", flush=True)
    print(f"[dist] 海流接口：http://127.0.0.1:{args.port}/api/hycom/current", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        grid.close()


if __name__ == "__main__":
    main()
