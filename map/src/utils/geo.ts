import type { CommuneFeature } from '../types/domain';

export function getFeatureCenter(feature: CommuneFeature): [number, number] | null {
  const centroidCoords = feature.properties?.centroid?.coordinates;
  if (Array.isArray(centroidCoords) && centroidCoords.length === 2) {
    return [centroidCoords[0], centroidCoords[1]];
  }

  let lng = 0;
  let lat = 0;
  let count = 0;

  const traverse = (node: unknown): void => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      lng += node[0];
      lat += node[1];
      count += 1;
    } else {
      node.forEach(traverse);
    }
  };

  if (feature.geometry?.coordinates) {
    traverse(feature.geometry.coordinates);
  }

  return count > 0 ? [lng / count, lat / count] : null;
}

/**
 * Định dạng tọa độ WGS84 độ thập phân (DD) chuẩn dán trực tiếp vào Google Maps & ArcGIS Pro.
 */
export function formatCoordDD(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

function toDmsPart(value: number, positiveDir: string, negativeDir: string): string {
  const dir = value >= 0 ? positiveDir : negativeDir;
  const abs = Math.abs(value);
  let deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  let min = Math.floor(minFloat);
  let sec = Math.round((minFloat - min) * 600) / 10;

  if (sec >= 60) {
    sec = 0;
    min += 1;
  }
  if (min >= 60) {
    min = 0;
    deg += 1;
  }

  return `${deg}°${String(min).padStart(2, '0')}'${sec.toFixed(1).padStart(4, '0')}"${dir}`;
}

/**
 * Định dạng tọa độ WGS84 độ-phút-giây (DMS) chuẩn quốc tế cho Google Maps & ArcGIS Pro.
 */
export function formatCoordDMS(lat: number, lng: number): string {
  return `${toDmsPart(lat, 'N', 'S')} ${toDmsPart(lng, 'E', 'W')}`;
}

function parseDmsToken(token: string): { value: number; dir: string } | null {
  const m = token
    .trim()
    .match(/^([+-]?\d{1,3})\s*°\s*(?:(\d{1,2})\s*['′]\s*(?:(\d{1,2}(?:\.\d+)?)\s*["″]?)?)?\s*([NSEW])?$/i);
  if (!m) return null;
  const deg = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const sec = m[3] ? Number(m[3]) : 0;
  if (!Number.isFinite(deg) || min < 0 || min >= 60 || sec < 0 || sec >= 60) return null;
  const sign = deg < 0 ? -1 : 1;
  const absVal = Math.abs(deg) + min / 60 + sec / 3600;
  const dir = (m[4] || '').toUpperCase();
  const signed = dir === 'S' || dir === 'W' ? -absVal : sign * absVal;
  return { value: signed, dir };
}

/**
 * Phân tích chuỗi tọa độ WGS84 nhập tay/dán (hỗ trợ cả DD "21.5928, 105.8442" và DMS "21°35'34.1\"N 105°50'39.1\"E").
 */
export function parseCoordinateInput(raw: string): { lat: number; lng: number } | null {
  const trimmed = raw.trim();
  if (!trimmed || (!trimmed.includes('.') && !trimmed.includes('°'))) {
    return null;
  }

  // 1. Thử dạng DMS gồm 2 phần
  const dmsMatches = trimmed.match(/[+-]?\d{1,3}\s*°[^NSEW,;]*[NSEW]?/gi);
  if (dmsMatches && dmsMatches.length === 2) {
    const a = parseDmsToken(dmsMatches[0]);
    const b = parseDmsToken(dmsMatches[1]);
    if (a && b) {
      let lat = a.value;
      let lng = b.value;
      if ((a.dir === 'E' || a.dir === 'W') && (b.dir === 'N' || b.dir === 'S')) {
        lat = b.value;
        lng = a.value;
      } else if (!a.dir && !b.dir && a.value >= 100 && a.value <= 115 && b.value >= 8 && b.value <= 25) {
        lat = b.value;
        lng = a.value;
      }
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { lat, lng };
      }
    }
  }

  // 2. Thử dạng DD: "21.5928, 105.8442" hoặc "21.5928N 105.8442E"
  const ddMatch = trimmed.match(
    /^([+-]?\d{1,3}(?:\.\d+)?)\s*([NSns])?[\s,;]+([+-]?\d{1,3}(?:\.\d+)?)\s*([EWew])?$/
  );
  if (!ddMatch) return null;

  let first = Number(ddMatch[1]);
  const dir1 = (ddMatch[2] || '').toUpperCase();
  let second = Number(ddMatch[3]);
  const dir2 = (ddMatch[4] || '').toUpperCase();
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;

  if (dir1 === 'S') first = -Math.abs(first);
  if (dir2 === 'W') second = -Math.abs(second);

  let lat = first;
  let lng = second;
  if (!dir1 && !dir2 && first >= 100 && first <= 115 && second >= 8 && second <= 25) {
    lat = second;
    lng = first;
  }

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}
