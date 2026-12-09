"""Prepare the local Bryant Park map snapshot. Network is authoring time only."""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import urllib.parse
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
ORIGIN = {"lat": 40.7536, "lon": -73.9832}
BBOX = (40.7486, -73.9904, 40.75855, -73.9760)
OSM_ENDPOINT = "https://overpass-api.de/api/interpreter"
NYC_ENDPOINT = "https://data.cityofnewyork.us/resource/5zhs-2jue.json"


def request_json(url, payload=None):
    # Windows curl uses the operating system certificate store.
    if shutil.which("curl.exe"):
        command = ["curl.exe", "--fail", "--silent", "--show-error", "--max-time", "150",
                   "--user-agent", "RollTheWorld/0.1 (offline static game map preparation)"]
        if payload is not None:
            command += ["--header", "Content-Type: application/x-www-form-urlencoded", "--data-binary", "@-"]
        command.append(url)
        response = subprocess.run(command, input=payload, capture_output=True, check=True)
        return json.loads(response.stdout)
    headers = {"User-Agent": "RollTheWorld/0.1 (offline static game map preparation)"}
    request = urllib.request.Request(url, data=payload, headers=headers)
    with urllib.request.urlopen(request, timeout=150) as response:
        return json.load(response)


def download():
    south, west, north, east = BBOX
    box = f"({south},{west},{north},{east})"
    query = f'''[out:json][timeout:100];(
way["building"]{box};
way["building:part"]{box};
way["highway"]{box};
way["leisure"~"park|garden"]{box};
relation["building"]{box};
relation["type"="building"]{box};
relation["leisure"~"park|garden"]{box};
);out geom;'''
    osm_path = DATA / "source-osm.json.gz"
    nyc_path = DATA / "source-nyc-buildings.json.gz"
    if not osm_path.exists():
        print("Downloading OpenStreetMap snapshot", flush=True)
        osm = request_json(OSM_ENDPOINT, urllib.parse.urlencode({"data": query}).encode())
        with gzip.open(osm_path, "wt", encoding="utf-8") as stream:
            json.dump(osm, stream, separators=(",", ":"))
    if not nyc_path.exists():
        print("Downloading NYC roof heights", flush=True)
        params = {"$where": f"within_box(the_geom,{north},{west},{south},{east})", "$limit": 5000}
        nyc = request_json(NYC_ENDPOINT + "?" + urllib.parse.urlencode(params))
        with gzip.open(nyc_path, "wt", encoding="utf-8") as stream:
            json.dump(nyc, stream, separators=(",", ":"))


def project(lon, lat):
    return [round((lon - ORIGIN["lon"]) * 111320 * math.cos(math.radians(ORIGIN["lat"])), 2),
            round((ORIGIN["lat"] - lat) * 111320, 2)]


def ring(points):
    result = []
    for p in points:
        xy = project(p["lon"], p["lat"])
        if not result or xy != result[-1]:
            result.append(xy)
    if result and result[-1] == result[0]:
        result.pop()
    return result


def area(poly):
    return abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(poly, poly[1:] + poly[:1]))) / 2


def center(poly):
    return [sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly)]


def contains(poly, point):
    x, y = point
    inside = False
    for p, q in zip(poly, poly[1:] + poly[:1]):
        if ((p[1] > y) != (q[1] > y)) and x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0]:
            inside = not inside
    return inside


def numeric(value):
    if not value:
        return None
    match = re.search(r"[-+]?\d+(?:\.\d+)?", str(value))
    if not match:
        return None
    number = float(match.group())
    return number * 0.3048 if "ft" in str(value) or "'" in str(value) else number


def assemble_rings(members, role):
    pieces = [ring(m["geometry"]) for m in members if m.get("role", "outer") == role and m.get("geometry")]
    # Restore closing vertices for endpoints so adjacent member ways can join.
    for i, member in enumerate([m for m in members if m.get("role", "outer") == role and m.get("geometry")]):
        geom = member["geometry"]
        if geom[0] == geom[-1] and pieces[i]:
            pieces[i].append(pieces[i][0])
    result = []
    while pieces:
        current = pieces.pop(0)
        changed = True
        while changed and current and current[0] != current[-1]:
            changed = False
            for index, piece in enumerate(pieces):
                if current[-1] == piece[0]:
                    current.extend(piece[1:])
                elif current[-1] == piece[-1]:
                    current.extend(list(reversed(piece))[1:])
                elif current[0] == piece[-1]:
                    current = piece[:-1] + current
                elif current[0] == piece[0]:
                    current = list(reversed(piece))[:-1] + current
                else:
                    continue
                pieces.pop(index)
                changed = True
                break
        if len(current) > 3 and current[0] == current[-1]:
            result.append(current[:-1])
    return result


def prepare():
    with gzip.open(DATA / "source-osm.json.gz", "rt", encoding="utf-8") as stream:
        osm = json.load(stream)
    with gzip.open(DATA / "source-nyc-buildings.json.gz", "rt", encoding="utf-8") as stream:
        nyc = json.load(stream)
    nyc_polygons = []
    for feature in nyc:
        geometry = feature.get("the_geom", {})
        polygons = geometry.get("coordinates", [])
        if geometry.get("type") == "Polygon":
            polygons = [polygons]
        for polygon in polygons:
            if polygon and len(polygon[0]) >= 4:
                poly = [project(*p[:2]) for p in polygon[0][:-1]]
                nyc_polygons.append({"polygon": poly, "center": center(poly), "area": area(poly),
                                     "height": float(feature.get("height_roof", 0) or 0) * 0.3048,
                                     "bin": feature.get("bin")})
    roads, parks, buildings = [], [], []
    elements = osm["elements"]
    ways = {e["id"]: e for e in elements if e["type"] == "way"}
    # Relation outlines replace their constituent ways. Inner rings are retained as holes.
    relation_members = {m["ref"] for e in elements if e["type"] == "relation" and e.get("tags", {}).get("type") == "multipolygon"
                        for m in e.get("members", []) if m.get("role") in ("outer", "inner", "")}
    relation_members.update(m["ref"] for e in elements if e["type"] == "relation" and e.get("tags", {}).get("type") == "building"
                            for m in e.get("members", []) if m.get("role") == "outline")
    for e in elements:
        tags = e.get("tags", {})
        ident = f'osm-{e["type"]}-{e["id"]}'
        if e["type"] == "relation" and tags.get("type") == "building":
            outline_ids = [m["ref"] for m in e.get("members", []) if m.get("role") == "outline"]
            if len(outline_ids) == 1:
                outline = ways.get(outline_ids[0], {})
                tags = {**outline.get("tags", {}), **tags}
                tags.pop("building:part", None)
                ident = f"osm-way-{outline_ids[0]}"
        if e["type"] == "way" and "highway" in tags and e.get("geometry"):
            kind = tags["highway"]
            if kind in ("steps", "proposed", "construction", "elevator", "corridor") or tags.get("tunnel") == "yes" or tags.get("indoor") == "yes" or (numeric(tags.get("layer")) or 0) < 0:
                continue
            width = numeric(tags.get("width"))
            if not width:
                width = {"primary": 22, "secondary": 20, "tertiary": 17, "residential": 13,
                         "service": 5, "pedestrian": 8, "footway": 2.2, "path": 2.2, "cycleway": 2.2}.get(kind, 15)
            roads.append({"id": ident, "name": tags.get("name", ""), "points": [project(p["lon"], p["lat"]) for p in e["geometry"]],
                          "width": round(width, 2), "kind": kind,
                          "surface": tags.get("surface", ""), "layer": int(numeric(tags.get("layer")) or 0)})
        if e["type"] == "way":
            if e["id"] in relation_members or not e.get("geometry"):
                continue
            polygons = [ring(e["geometry"])]
            holes = []
        elif e["type"] == "relation":
            polygons = assemble_rings(e.get("members", []), "outline" if tags.get("type") == "building" else "outer")
            holes = assemble_rings(e.get("members", []), "inner")
        else:
            continue
        for index, poly in enumerate(polygons):
            if len(poly) < 3 or area(poly) < 2:
                continue
            feature_id = ident if len(polygons) == 1 else f"{ident}-{index}"
            if tags.get("leisure") in ("park", "garden"):
                parks.append({"id": feature_id, "name": tags.get("name", "Garden"), "polygon": poly})
            if "building" not in tags and "building:part" not in tags and tags.get("type") != "building":
                continue
            centroid = center(poly)
            height = numeric(tags.get("height"))
            source = "osm-height"
            levels = numeric(tags.get("building:levels"))
            match = None
            if not height or height <= 0:
                candidates = [p for p in nyc_polygons if p["height"] > 0 and str(p["bin"]) == str(tags.get("nycdoitt:bin", ""))]
                candidates = candidates or [p for p in nyc_polygons if p["height"] > 0 and
                              abs(p["center"][0] - centroid[0]) < 140 and abs(p["center"][1] - centroid[1]) < 140 and
                              (contains(p["polygon"], centroid) or contains(poly, p["center"]))]
                if candidates:
                    match = min(candidates, key=lambda p: abs(math.log(max(p["area"], 1) / area(poly))))
                    height = match["height"]
                    source = "nyc-roof-height"
                elif levels:
                    height = levels * 3.4
                    source = "osm-levels-estimated"
                else:
                    seed = int(hashlib.sha256(feature_id.encode()).hexdigest()[:8], 16)
                    height = (10 + seed % 21) if area(poly) < 500 else (35 + seed % 71)
                    if tags.get("building") in ("shed", "kiosk", "roof", "service"):
                        height = 4
                    source = "estimated"
            record = {"id": feature_id, "name": tags.get("name", ""), "footprint": poly,
                      "height": round(height, 2), "heightSource": source, "source": "OpenStreetMap",
                      "kind": tags.get("building:part", tags.get("building", "yes")),
                      "isPart": "building:part" in tags,
                      "minHeight": round(numeric(tags.get("min_height")) or 0, 2)}
            if levels:
                record["levels"] = levels
            if tags.get("nycdoitt:bin"):
                record["nycBin"] = tags["nycdoitt:bin"]
            if match:
                record["nycBin"] = match["bin"]
            feature_holes = [h for h in holes if contains(poly, center(h))]
            if feature_holes:
                record["holes"] = feature_holes
            buildings.append(record)
    parts = [b for b in buildings if b["isPart"]]
    outlines = [b for b in buildings if not b["isPart"]]
    orphan_parts = []
    # One parent entity owns each complete building, including all mapped parts.
    for part in parts:
        point = center(part["footprint"])
        parents = [b for b in outlines if contains(b["footprint"], point)]
        if not parents:
            city_matches = [p for p in nyc_polygons if contains(p["polygon"], point)]
            if city_matches:
                city = min(city_matches, key=lambda p: abs(math.log(max(p["area"], 1) / area(part["footprint"]))))
                city_id = f'nyc-building-{city["bin"]}'
                parents = [b for b in outlines if b["id"] == city_id or str(b.get("nycBin", "")) == str(city["bin"])]
                if not parents:
                    parent = {"id": city_id, "name": part["name"], "footprint": city["polygon"],
                              "height": round(city["height"] or part["height"], 2),
                              "heightSource": "nyc-roof-height" if city["height"] else part["heightSource"],
                              "source": "NYC Open Data", "nycBin": city["bin"],
                              "kind": "yes", "isPart": False, "minHeight": 0}
                    outlines.append(parent)
                    parents = [parent]
            else:
                orphan_parts.append(part)
                continue
        parent = min(parents, key=lambda b: area(b["footprint"]))
        parent.setdefault("parts", []).append({key: part[key] for key in ("footprint", "height", "minHeight", "heightSource")})
        if not parent["name"] and part["name"]:
            parent["name"] = part["name"]
        if (part["height"] > parent["height"] and part["heightSource"] not in ("estimated", "osm-levels-estimated")) or (parent["heightSource"] in ("estimated", "osm-levels-estimated") and part["heightSource"] not in ("estimated", "osm-levels-estimated")):
            parent["height"] = part["height"]
            parent["heightSource"] = part["heightSource"]
    buildings = outlines + orphan_parts
    south, west, north, east = BBOX
    nw, se = project(west, north), project(east, south)
    district = {"version": 1, "name": "Bryant Park, New York", "origin": ORIGIN,
                "bounds": {"minX": nw[0], "maxX": se[0], "minZ": nw[1], "maxZ": se[1]},
                "buildings": buildings, "roads": roads, "parks": parks,
                "cafe": {"x": -13.6125, "z": 64.5825, "yaw": -0.507,
                         "buildingId": "osm-way-702073637", "width": 6.16, "depth": 7.99},
                "attribution": "© OpenStreetMap contributors. Building heights supplemented by NYC Open Data.",
                "coordinateSystem": "Local meters, +x east, +z south. Flat ground at y=0.",
                "sourceTimestamp": osm.get("osm3s", {}).get("timestamp_osm_base")}
    (DATA / "district.json").write_text(json.dumps(district, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"buildings": len(buildings), "roads": len(roads), "parks": len(parks),
                      "heightSources": {s: sum(b["heightSource"] == s for b in buildings) for s in sorted({b["heightSource"] for b in buildings})},
                      "bytes": (DATA / "district.json").stat().st_size}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="Fetch missing authoring snapshots before preparing")
    options = parser.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    if options.download:
        download()
    prepare()
