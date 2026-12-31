export type LngLat = [number, number];

const METERS_PER_DEG_LAT = 110540;

function metersPerDegLng(lat: number): number {
  return 111320 * Math.cos((lat * Math.PI) / 180);
}

export function distanceMeters(a: LngLat, b: LngLat): number {
  const mx = metersPerDegLng((a[1] + b[1]) / 2);
  const dx = (b[0] - a[0]) * mx;
  const dy = (b[1] - a[1]) * METERS_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

export function extractLineParts(geom: GeoJSON.Geometry | null | undefined): LngLat[][] {
  if (!geom) return [];
  if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
    const pts = geom.coordinates
      .filter((c) => Array.isArray(c) && c.length >= 2)
      .map((c) => [Number(c[0]), Number(c[1])] as LngLat);
    return pts.length >= 2 ? [pts] : [];
  }
  if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
    return geom.coordinates
      .map((part) =>
        part
          .filter((c) => Array.isArray(c) && c.length >= 2)
          .map((c) => [Number(c[0]), Number(c[1])] as LngLat)
      )
      .filter((part) => part.length >= 2);
  }
  return [];
}

function roundPt(pt: LngLat): LngLat {
  return [Number(pt[0].toFixed(7)), Number(pt[1].toFixed(7))];
}

function dedupeConsecutive(pts: LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  for (const pt of pts) {
    const prev = out[out.length - 1];
    if (!prev || distanceMeters(prev, pt) > 0.05) {
      out.push(roundPt(pt));
    }
  }
  return out;
}

export function measureLineMeters(geom: GeoJSON.Geometry | null | undefined): number {
  const parts = extractLineParts(geom);
  let total = 0;
  for (const part of parts) {
    for (let i = 0; i < part.length - 1; i++) {
      total += distanceMeters(part[i], part[i + 1]);
    }
  }
  return total;
}

function projectPointOntoSegment(p: LngLat, a: LngLat, b: LngLat): { pt: LngLat; t: number; dist: number } {
  const mx = metersPerDegLng((a[1] + b[1]) / 2);
  const ax = 0;
  const ay = 0;
  const bx = (b[0] - a[0]) * mx;
  const by = (b[1] - a[1]) * METERS_PER_DEG_LAT;
  const px = (p[0] - a[0]) * mx;
  const py = (p[1] - a[1]) * METERS_PER_DEG_LAT;

  const lenSq = bx * bx + by * by;
  const rawT = lenSq > 0 ? ((px - ax) * bx + (py - ay) * by) / lenSq : 0;
  const t = Math.max(0, Math.min(1, rawT));
  const qx = ax + t * bx;
  const qy = ay + t * by;
  const pt: LngLat = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { pt: roundPt(pt), t, dist: Math.hypot(px - qx, py - qy) };
}

export interface SplitLineResult {
  partA: LngLat[];
  partB: LngLat[];
  otherParts: LngLat[][];
  cutPoint: LngLat;
  distMeters: number;
}

/**
 * Cắt 1 tuyến thành 2 đoạn tại hình chiếu gần nhất của điểm click lên tuyến.
 */
export function splitLineAtPoint(
  geom: GeoJSON.Geometry | null | undefined,
  clickPt: LngLat
): SplitLineResult | null {
  const parts = extractLineParts(geom);
  if (parts.length === 0) return null;

  let bestPartIdx = -1;
  let bestSegIdx = -1;
  let bestProj: { pt: LngLat; t: number; dist: number } | null = null;

  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    const part = parts[pIdx];
    for (let sIdx = 0; sIdx < part.length - 1; sIdx++) {
      const proj = projectPointOntoSegment(clickPt, part[sIdx], part[sIdx + 1]);
      if (!bestProj || proj.dist < bestProj.dist) {
        bestProj = proj;
        bestPartIdx = pIdx;
        bestSegIdx = sIdx;
      }
    }
  }

  if (!bestProj || bestPartIdx < 0 || bestSegIdx < 0) return null;

  const target = parts[bestPartIdx];
  const partA = dedupeConsecutive([...target.slice(0, bestSegIdx + 1), bestProj.pt]);
  const partB = dedupeConsecutive([bestProj.pt, ...target.slice(bestSegIdx + 1)]);
  if (partA.length < 2 || partB.length < 2) return null;

  return {
    partA,
    partB,
    otherParts: parts.filter((_, idx) => idx !== bestPartIdx),
    cutPoint: bestProj.pt,
    distMeters: bestProj.dist
  };
}

/**
 * Nối dài tuyến từ đầu gần điểm chấm đầu tiên nhất (start hoặc end).
 */
export function extendLineFromEnd(
  geom: GeoJSON.Geometry | null | undefined,
  addedVertices: LngLat[]
): { geometry: GeoJSON.LineString | GeoJSON.MultiLineString; attachedEnd: 'start' | 'end' } | null {
  const parts = extractLineParts(geom);
  const cleanedAdded = dedupeConsecutive(addedVertices);
  if (parts.length === 0 || cleanedAdded.length === 0) return null;

  // Tìm đoạn dài nhất làm tuyến chính cần nối đỉnh
  let targetIdx = 0;
  let maxLen = -1;
  parts.forEach((part, idx) => {
    let l = 0;
    for (let i = 0; i < part.length - 1; i++) l += distanceMeters(part[i], part[i + 1]);
    if (l > maxLen) {
      maxLen = l;
      targetIdx = idx;
    }
  });

  const target = parts[targetIdx];
  const firstAdded = cleanedAdded[0];
  const dStart = distanceMeters(target[0], firstAdded);
  const dEnd = distanceMeters(target[target.length - 1], firstAdded);
  const attachedEnd: 'start' | 'end' = dStart < dEnd ? 'start' : 'end';

  const extended =
    attachedEnd === 'start'
      ? dedupeConsecutive([...[...cleanedAdded].reverse(), ...target])
      : dedupeConsecutive([...target, ...cleanedAdded]);

  const nextParts = parts.map((p, idx) => (idx === targetIdx ? extended : p));
  return {
    attachedEnd,
    geometry:
      nextParts.length === 1
        ? { type: 'LineString', coordinates: nextParts[0] }
        : { type: 'MultiLineString', coordinates: nextParts }
  };
}

/**
 * Gộp 2 tuyến cùng lớp: nếu 2 đầu gần nhau (<= snapMeters) thì nối liền thành 1 LineString, ngược lại giữ MultiLineString.
 */
export function mergeTwoLines(
  baseGeom: GeoJSON.Geometry | null | undefined,
  otherGeom: GeoJSON.Geometry | null | undefined,
  snapMeters = 50
): { geometry: GeoJSON.LineString | GeoJSON.MultiLineString; joined: boolean; gapMeters: number } | null {
  const partsA = extractLineParts(baseGeom);
  const partsB = extractLineParts(otherGeom);
  if (partsA.length === 0 || partsB.length === 0) return null;

  if (partsA.length === 1 && partsB.length === 1) {
    const a = partsA[0];
    const b = partsB[0];
    const combos: { dist: number; merged: LngLat[] }[] = [
      { dist: distanceMeters(a[a.length - 1], b[0]), merged: [...a, ...b] },
      { dist: distanceMeters(a[a.length - 1], b[b.length - 1]), merged: [...a, ...[...b].reverse()] },
      { dist: distanceMeters(a[0], b[b.length - 1]), merged: [...b, ...a] },
      { dist: distanceMeters(a[0], b[0]), merged: [...[...b].reverse(), ...a] }
    ];
    combos.sort((x, y) => x.dist - y.dist);
    const best = combos[0];
    if (best.dist <= snapMeters) {
      return {
        geometry: { type: 'LineString', coordinates: dedupeConsecutive(best.merged) },
        joined: true,
        gapMeters: best.dist
      };
    }
    return {
      geometry: { type: 'MultiLineString', coordinates: [a, b] },
      joined: false,
      gapMeters: best.dist
    };
  }

  return {
    geometry: { type: 'MultiLineString', coordinates: [...partsA, ...partsB] },
    joined: false,
    gapMeters: distanceMeters(partsA[0][partsA[0].length - 1], partsB[0][0])
  };
}

const EARTH_RADIUS_M = 6378137;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Tính diện tích đa giác địa trắc trên mặt cầu WGS84 (m²).
 */
export function measurePolygonAreaSqm(ring: LngLat[]): number {
  if (ring.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % ring.length];
    sum += (toRad(p2[0]) - toRad(p1[0])) * (2 + Math.sin(toRad(p1[1])) + Math.sin(toRad(p2[1])));
  }
  return Math.abs((sum * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

/**
 * Tính chu vi đa giác khép kín theo mét.
 */
export function measurePolygonPerimeterMeters(ring: LngLat[]): number {
  if (ring.length < 2) return 0;
  if (ring.length === 2) return distanceMeters(ring[0], ring[1]);
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    total += distanceMeters(ring[i], ring[(i + 1) % ring.length]);
  }
  return total;
}
