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
