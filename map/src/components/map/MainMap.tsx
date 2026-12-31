import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapGL, { Marker, NavigationControl, Source, Layer } from 'react-map-gl/maplibre';
import type { MapRef, MapLayerMouseEvent } from 'react-map-gl/maplibre';
import type { StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Copy, Check, MapPin, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { absApiUrl, apiUrl } from '../../services/api';
import { formatCoordDD, formatCoordDMS } from '../../utils/geo';
import {
  distanceMeters,
  extendLineFromEnd,
  extractLineParts,
  measureLineMeters,
  measurePolygonAreaSqm,
  measurePolygonPerimeterMeters,
  splitLineAtPoint,
  type LngLat
} from '../../utils/lineGeometry';
import { CompassControl, type CompassControlHandle } from './CompassControl';
import { ToolsRibbon } from './ToolsRibbon';
import { Terrain3DPanel } from './Terrain3DPanel';
import { PlaceProposalModal } from './PlaceProposalModal';
import { EditToolbar } from './EditToolbar';
import { MeasureToolbar } from './MeasureToolbar';
import { ElevationProfileCard } from './ElevationProfileCard';
import { BatchPreviewBar, type BatchPreviewMeta } from './BatchPreviewBar';
import { ProposalDetailCard } from './ProposalDetailCard';
import { ProposalListPopup } from './ProposalListPopup';
import { PlaceListDrawer } from './PlaceListDrawer';
import { ReshapeMarkers } from './ReshapeMarkers';
import {
  PLACE_LAYER_META,
  PROPOSAL_STATUS_META,
  ROLE_META,
  resolveForestComparePair,
  type BufferPlaceItem,
  type ElevationProfileExtremes,
  type ElevationProfileSample,
  type ForestBufferPlacesResponse,
  type ForestCompareMode,
  type ForestHotspotItem,
  type ForestHotspotsResponse,
  type ForestPatchTerrainInfo,
  type LineEditKind,
  type MeasureMode,
  type PlaceGroup,
  type ProposalAction,
  type ProposalRecord,
  type SelectedPlaceFeature
} from '../../types/domain';

const PinMarkerGraphic: React.FC = () => (
  <div className="relative pointer-events-none select-none">
    <span
      aria-hidden="true"
      className="absolute -bottom-[2px] left-1/2 -translate-x-1/2 w-2.5 h-1 rounded-full bg-slate-900/30 blur-[1.5px]"
    />
    <svg
      width={24}
      height={31}
      viewBox="0 0 24 31"
      className="relative block overflow-visible"
      aria-hidden="true"
    >
      <path
        d="M12 0.8C6 0.8 1.2 5.6 1.2 11.6C1.2 19.2 10.7 29.4 11.55 30.35C11.8 30.62 12.2 30.62 12.45 30.35C13.3 29.4 22.8 19.2 22.8 11.6C22.8 5.6 18 0.8 12 0.8Z"
        fill="#ea4335"
        stroke="#b31412"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="11.2" r="3.9" fill="#b31412" />
    </svg>
  </div>
);

interface SelectedForestZone {
  lng: number;
  lat: number;
  kind: 'loss' | 'gain';
  areaHa: number;
  pixelCount: number;
  from: number;
  to: number;
  mode: ForestCompareMode;
  filter: string;
  commune?: { ma_xa: string; ten_xa: string } | null;
  terrain?: ForestPatchTerrainInfo | null;
  feature: GeoJSON.Feature | null;
}

const BUFFER_GROUP_SHORT_LABEL: Record<PlaceGroup, string> = {
  dan_cu: 'Dân cư',
  hanh_chinh: 'Trụ sở',
  tv_tuyen: 'Sông suối',
  kx_tuyen: 'Đường',
  kx_diem: 'KT-XH',
  tv_diem: 'Thủy văn',
  sv_diem: 'Sơn văn'
};

const BUFFER_GROUP_ORDER: PlaceGroup[] = [
  'dan_cu',
  'tv_tuyen',
  'kx_tuyen',
  'hanh_chinh',
  'kx_diem',
  'tv_diem',
  'sv_diem'
];

function formatBufferDistanceVi(distanceM: number): string {
  if (!Number.isFinite(distanceM) || distanceM < 0) return '';
  if (distanceM <= 15) return 'tại tâm';
  if (distanceM < 1000) return `~${Math.round(distanceM)} m`;
  return `~${(distanceM / 1000).toFixed(1).replace('.', ',')} km`;
}

/**
 * Tạo GeoJSON Polygon hình tròn xấp xỉ trắc địa từ tâm (lng, lat) và bán kính km.
 */
function buildGeodesicCircle(lng: number, lat: number, radiusKm: number, steps = 64): GeoJSON.Feature<GeoJSON.Polygon> {
  const R = 6371.0088;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const d = radiusKm / R;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinD = Math.sin(d);
  const cosD = Math.cos(d);
  const coords: [number, number][] = [];

  for (let i = 0; i <= steps; i += 1) {
    const brng = (2 * Math.PI * i) / steps;
    const pLat = Math.asin(sinLat * cosD + cosLat * sinD * Math.cos(brng));
    const pLng = lngRad + Math.atan2(Math.sin(brng) * sinD * cosLat, cosD - sinLat * Math.sin(pLat));
    coords.push([
      Number(((pLng * 180) / Math.PI).toFixed(6)),
      Number(((pLat * 180) / Math.PI).toFixed(6))
    ]);
  }

  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [coords]
    }
  };
}

interface InspectedTerrainPoint {
  lng: number;
  lat: number;
  elevationM: number | null;
  slopeDeg: number | null;
  slopeClass: string | null;
  aspectDeg: number | null;
  aspectDirection: string | null;
  communeName: string | null;
  placeInfo?: SelectedPlaceFeature | null;
  placePublicPreview?: {
    source_table: PlaceGroup;
    id: number;
    ten: string;
    geometry: GeoJSON.Geometry;
  } | null;
}

// Phạm vi khung nhìn toàn tỉnh Thái Nguyên (92 xã/phường)
const PROVINCE_BOUNDS: [[number, number], [number, number]] = [
  [105.432993, 21.326084],
  [106.247189, 22.741215]
];

// Phạm vi phủ bộ raster tiles (khớp tiles/metadata.json)
const RASTER_BOUNDS: [number, number, number, number] = [105.428087, 21.323479, 106.251527, 22.742493];

const INITIAL_VIEW_STATE = {
  bounds: PROVINCE_BOUNDS,
  fitBoundsOptions: { padding: 40 },
  pitch: 0,
  bearing: 0
};

// Bản đồ nền hỗ trợ Google Maps (gl=VN&hl=vi), ArcGIS World Topo & OpenStreetMap; vệ tinh hỗ trợ Google & ArcGIS World Imagery
const MAP4D_API_KEY = (import.meta.env.VITE_MAP4D_API_KEY || '').trim();

const BASE_MAP_STYLE: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    'base-tiles': {
      type: 'raster',
      tiles: [
        'https://mt1.google.com/vt/lyrs=m&gl=VN&hl=vi&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=m&gl=VN&hl=vi&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=m&gl=VN&hl=vi&x={x}&y={y}&z={z}'
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution: '&copy; Google Maps'
    },
    'base-arcgis-tiles': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'
      ],
      tileSize: 256,
      // Vùng nông thôn Thái Nguyên chưa có tile z17+; khóa 15 để MapLibre tự overzoom thay vì hiện ô xám lỗi
      maxzoom: 15,
      attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap contributors'
    },
    'base-osm-tiles': {
      type: 'raster',
      tiles: [
        'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    },
    'satellite-tiles': {
      type: 'raster',
      tiles: [
        'https://mt1.google.com/vt/lyrs=s&gl=VN&hl=vi&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=s&gl=VN&hl=vi&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=s&gl=VN&hl=vi&x={x}&y={y}&z={z}'
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution: '&copy; Google Satellite'
    },
    'satellite-arcgis-tiles': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; Esri, Maxar, Earthstar Geographics'
    },
    ...(MAP4D_API_KEY
      ? {
          'map4d-tiles': {
            type: 'raster' as const,
            tiles: [`https://api.map4d.vn/sdk/tile/raster/{z}/{x}/{y}?key=${encodeURIComponent(MAP4D_API_KEY)}`],
            tileSize: 256,
            maxzoom: 18,
            attribution: '&copy; Map4D'
          }
        }
      : {})
  },
  layers: [
    {
      id: 'base-tiles-layer',
      type: 'raster',
      source: 'base-tiles',
      minzoom: 0,
      layout: { visibility: 'visible' },
      paint: { 'raster-opacity': 0.94 }
    },
    {
      id: 'base-arcgis-tiles-layer',
      type: 'raster',
      source: 'base-arcgis-tiles',
      minzoom: 0,
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.96 }
    },
    {
      id: 'base-osm-tiles-layer',
      type: 'raster',
      source: 'base-osm-tiles',
      minzoom: 0,
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.96 }
    },
    {
      id: 'satellite-tiles-layer',
      type: 'raster',
      source: 'satellite-tiles',
      minzoom: 0,
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.96 }
    },
    {
      id: 'satellite-arcgis-tiles-layer',
      type: 'raster',
      source: 'satellite-arcgis-tiles',
      minzoom: 0,
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.96 }
    },
    ...(MAP4D_API_KEY
      ? [
          {
            id: 'map4d-tiles-layer',
            type: 'raster' as const,
            source: 'map4d-tiles',
            minzoom: 0,
            layout: { visibility: 'none' as const },
            paint: { 'raster-opacity': 0.96 }
          }
        ]
      : []),
    // Neo cố định để giữ đúng thứ tự: hillshade < lớp phủ phân tích < ranh giới xã < tuyến địa danh < điểm địa danh
    {
      id: 'hillshade-top-anchor',
      type: 'background',
      layout: { visibility: 'none' },
      paint: { 'background-opacity': 0 }
    },
    {
      id: 'raster-top-anchor',
      type: 'background',
      layout: { visibility: 'none' },
      paint: { 'background-opacity': 0 }
    },
    {
      id: 'communes-top-anchor',
      type: 'background',
      layout: { visibility: 'none' },
      paint: { 'background-opacity': 0 }
    },
    {
      id: 'place-lines-top-anchor',
      type: 'background',
      layout: { visibility: 'none' },
      paint: { 'background-opacity': 0 }
    },
    {
      id: 'place-points-top-anchor',
      type: 'background',
      layout: { visibility: 'none' },
      paint: { 'background-opacity': 0 }
    },
    {
      id: 'place-labels-top-anchor',
      type: 'background',
      layout: { visibility: 'none' },
      paint: { 'background-opacity': 0 }
    }
  ]
};

function ringSignedArea(ring: GeoJSON.Position[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    sum += (ring[i + 1][0] - ring[i][0]) * (ring[i + 1][1] + ring[i][1]);
  }
  return sum;
}

/**
 * Tạo polygon phủ toàn thế giới và đục lỗ đúng theo ranh giới tỉnh Thái Nguyên để làm mờ vùng bên ngoài.
 */
function buildInverseProvinceMask(boundary: GeoJSON.Feature | null): GeoJSON.Feature<GeoJSON.Polygon> | null {
  const geom = boundary?.geometry;
  if (!geom) return null;

  const worldRing: GeoJSON.Position[] = [
    [-180, -85],
    [-180, 85],
    [180, 85],
    [180, -85],
    [-180, -85]
  ];
  const holes: GeoJSON.Position[][] = [];
  const pushHole = (ring: GeoJSON.Position[] | undefined) => {
    if (!ring || ring.length < 4) return;
    // Giữ hướng ngược chiều vòng ngoài thế giới để MapLibre đục lỗ ổn định
    holes.push(ringSignedArea(ring) < 0 ? [...ring].reverse() : ring);
  };

  if (geom.type === 'Polygon') {
    pushHole(geom.coordinates[0]);
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      pushHole(poly[0]);
    }
  } else {
    return null;
  }

  if (holes.length === 0) return null;
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [worldRing, ...holes]
    }
  };
}

const PLACE_POINT_HIT_RADIUS_PX = 14;
const PLACE_LINE_HIT_HALF_PX = 6;
const EMPTY_PLACE_GROUPS: PlaceGroup[] = [];
const EMPTY_MEASURE_POINTS: LngLat[] = [];

interface PlaceHitResult {
  source_table: PlaceGroup;
  id: number;
  ten: string;
  geometry: GeoJSON.Geometry;
}

/**
 * Tìm chính xác điểm/tuyến địa danh ngay dưới con trỏ chuột theo khoảng cách pixel màn hình.
 * Tránh bắt nhầm điểm ở xa do cache hover của react-map-gl hoặc vùng hit quá rộng.
 */
function findExactPlaceAtPoint(
  map: ReturnType<MapRef['getMap']> | undefined,
  point: { x: number; y: number },
  groups: PlaceGroup[]
): PlaceHitResult | null {
  if (!map || groups.length === 0) return null;

  const pointLayers: string[] = [];
  const lineLayers: string[] = [];
  for (const g of groups) {
    const id = PLACE_LAYER_META[g].geomKind === 'line' ? `place-line-${g}` : `place-pt-${g}`;
    if (!map.getLayer(id)) continue;
    if (PLACE_LAYER_META[g].geomKind === 'line') lineLayers.push(id);
    else pointLayers.push(id);
  }

  if (pointLayers.length > 0) {
    const r = PLACE_POINT_HIT_RADIUS_PX;
    const candidates = map.queryRenderedFeatures(
      [
        [point.x - r, point.y - r],
        [point.x + r, point.y + r]
      ],
      { layers: pointLayers }
    );
    let best: PlaceHitResult | null = null;
    let bestDist = r;
    for (const f of candidates) {
      if (f.geometry.type !== 'Point') continue;
      const sourceTable = f.properties?.source_table as PlaceGroup | undefined;
      const id = Number(f.properties?.id);
      if (!sourceTable || !Number.isInteger(id) || id <= 0) continue;
      const coords = f.geometry.coordinates as [number, number];
      const screen = map.project(coords);
      const dist = Math.hypot(screen.x - point.x, screen.y - point.y);
      if (dist <= bestDist) {
        bestDist = dist;
        best = {
          source_table: sourceTable,
          id,
          ten: String(f.properties?.ten || '(Không tên)'),
          geometry: f.geometry
        };
      }
    }
    if (best) return best;
  }

  if (lineLayers.length > 0) {
    const d = PLACE_LINE_HIT_HALF_PX;
    const lineHits = map.queryRenderedFeatures(
      [
        [point.x - d, point.y - d],
        [point.x + d, point.y + d]
      ],
      { layers: lineLayers }
    );
    for (const f of lineHits) {
      const sourceTable = f.properties?.source_table as PlaceGroup | undefined;
      const id = Number(f.properties?.id);
      if (!sourceTable || !Number.isInteger(id) || id <= 0) continue;
      return {
        source_table: sourceTable,
        id,
        ten: String(f.properties?.ten || '(Không tên)'),
        geometry: f.geometry
      };
    }
  }

  return null;
}

/**
 * Bản đồ WebGIS trung tâm (MapLibre GL JS): hiển thị ranh giới 92 xã từ PostGIS
 * và sẵn sàng gắn các lớp điểm/tuyến 1:25.000, Sentinel-2 và DEM 3D.
 */
export const MainMap: React.FC = () => {
  const mapRef = useRef<MapRef>(null);
  const hoveredIdRef = useRef<string | number | null>(null);
  const hoveredPlaceKeyRef = useRef<string | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const featureClickAbortRef = useRef<AbortController | null>(null);
  const terrainAbortRef = useRef<AbortController | null>(null);
  const mouseMoveRafRef = useRef<number | null>(null);
  const pendingMouseMoveRef = useRef<{ point: MapLayerMouseEvent['point']; features?: MapLayerMouseEvent['features'] } | null>(null);
  const outsideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTerrain3DRef = useRef(false);
  const proposalQueryHandledRef = useRef(false);
  const zoomBadgeRef = useRef<HTMLDivElement>(null);
  const compassRef = useRef<CompassControlHandle>(null);
  const lastSyncedZoomRef = useRef<number>(8.5);

  const [mapLoaded, setMapLoaded] = useState(false);
  const [provinceBoundary, setProvinceBoundary] = useState<GeoJSON.Feature | null>(null);
  const [hoveredPlace, setHoveredPlace] = useState<PlaceHitResult | null>(null);
  const [selectedZone, setSelectedZone] = useState<SelectedForestZone | null>(null);
  const [zoneCardExpanded, setZoneCardExpanded] = useState(true);
  const [isolateSelectedZone, setIsolateSelectedZone] = useState(true);
  const [bufferRadiusKm, setBufferRadiusKm] = useState<number>(0);
  const [bufferState, setBufferState] = useState<{
    key: string;
    result: ForestBufferPlacesResponse | null;
  }>({ key: '', result: null });
  const [activeBufferGroup, setActiveBufferGroup] = useState<PlaceGroup | 'all'>('all');
  const [highlightedBufferPlace, setHighlightedBufferPlace] = useState<BufferPlaceItem | null>(null);
  const bufferAbortRef = useRef<AbortController | null>(null);
  const [inspectedPoint, setInspectedPoint] = useState<InspectedTerrainPoint | null>(null);
  const [inspectCardExpanded, setInspectCardExpanded] = useState(true);
  const [outsideNotice, setOutsideNotice] = useState<string | null>(null);
  const [copiedCoordKind, setCopiedCoordKind] = useState<'dd' | 'dms' | 'zone' | null>(null);
  const [measureSession, setMeasureSession] = useState<{ mode: MeasureMode; points: LngLat[] }>({
    mode: 'none',
    points: []
  });
  const [hoverProfileSample, setHoverProfileSample] = useState<ElevationProfileSample | null>(null);
  const [profileExtremes, setProfileExtremes] = useState<ElevationProfileExtremes | null>(null);
  const [batchPreview, setBatchPreview] = useState<{
    meta: BatchPreviewMeta;
    geojson: GeoJSON.FeatureCollection;
  } | null>(null);
  const [showBatchBaseLayer, setShowBatchBaseLayer] = useState(true);
  const [showBatchProposalLayer, setShowBatchProposalLayer] = useState(true);
  const [showBatchSubmittedLayer, setShowBatchSubmittedLayer] = useState(true);
  const [batchPickedFeature, setBatchPickedFeature] = useState<{ name: string; maXa: string } | null>(null);
  const [placeTileVersion, setPlaceTileVersion] = useState<number>(0);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState<SelectedPlaceFeature | null>(null);
  const [editingProposal, setEditingProposal] = useState<ProposalRecord | null>(null);
  const [proposalAction, setProposalAction] = useState<ProposalAction>('sua');
  const [lineEditKind, setLineEditKind] = useState<LineEditKind | null>(null);
  const [baseLineMeta, setBaseLineMeta] = useState<{
    kind?: LineEditKind;
    mergeTargetId?: number;
    tenDoan2?: string;
  }>({});
  const [tenDoan2, setTenDoan2] = useState('');
  const [geometryHistory, setGeometryHistory] = useState<{
    geometry: GeoJSON.Geometry;
    meta: { kind?: LineEditKind; mergeTargetId?: number; tenDoan2?: string };
  }[]>([]);
  const [reshapeParts, setReshapeParts] = useState<LngLat[][] | null>(null);
  const [reshapeHistory, setReshapeHistory] = useState<LngLat[][][]>([]);
  const [reshapeChangeCount, setReshapeChangeCount] = useState<number>(0);
  const reshapePartsRef = useRef<LngLat[][] | null>(null);
  const reshapeDragSnapshotRef = useRef<LngLat[][] | null>(null);
  useEffect(() => {
    reshapePartsRef.current = reshapeParts;
  }, [reshapeParts]);
  const [mapBounds, setMapBounds] = useState<[number, number, number, number] | null>(null);
  const [keepPart, setKeepPart] = useState<'A' | 'B'>('A');
  const [draftState, setDraftState] = useState<{
    mode: string;
    point: [number, number] | null;
    line: [number, number][];
    relocating: boolean;
  }>({ mode: 'none', point: null, line: [], relocating: false });

  const selectedCommuneId = useAppStore((state) => state.selectedCommuneId);
  const setSelectedCommuneId = useAppStore((state) => state.setSelectedCommuneId);
  const isTerrain3D = useAppStore((state) => state.isTerrain3D);
  const terrainExaggeration = useAppStore((state) => state.terrainExaggeration);
  const showHillshade = useAppStore((state) => state.showHillshade);
  const showContours = useAppStore((state) => state.showContours);
  const baseMapKind = useAppStore((state) => state.baseMapKind);
  const streetProvider = useAppStore((state) => state.streetProvider);
  const satelliteProvider = useAppStore((state) => state.satelliteProvider);
  const activeRasterLayer = useAppStore((state) => state.activeRasterLayer);
  const rasterOpacity = useAppStore((state) => state.rasterOpacity);
  const activeForestYear = useAppStore((state) => state.activeForestYear);
  const forestCompareMode = useAppStore((state) => state.forestCompareMode);
  const forestChangeFilter = useAppStore((state) => state.forestChangeFilter);
  const forestYearFrom = useAppStore((state) => state.forestYearFrom);
  const forestYearTo = useAppStore((state) => state.forestYearTo);
  const setActiveRasterLayer = useAppStore((state) => state.setActiveRasterLayer);
  const setForestCompareMode = useAppStore((state) => state.setForestCompareMode);
  const setForestChangeFilter = useAppStore((state) => state.setForestChangeFilter);
  const setForestYearRange = useAppStore((state) => state.setForestYearRange);
  const showForestHotspots = useAppStore((state) => state.showForestHotspots);
  const forestHotspotKind = useAppStore((state) => state.forestHotspotKind);
  const forestHotspots = useAppStore((state) => state.forestHotspots);
  const setForestHotspots = useAppStore((state) => state.setForestHotspots);
  const focusHotspotTarget = useAppStore((state) => state.focusHotspotTarget);
  const isSidebarCollapsed = useAppStore((state) => state.isSidebarCollapsed);
  const showCommuneBorders = useAppStore((state) => state.showCommuneBorders);
  const isPointInspectMode = useAppStore((state) => state.isPointInspectMode);
  const setIsPointInspectMode = useAppStore((state) => state.setIsPointInspectMode);
  const isPlaceEditMode = useAppStore((state) => state.isPlaceEditMode);
  const setIsPlaceEditMode = useAppStore((state) => state.setIsPlaceEditMode);
  const measureMode = useAppStore((state) => state.measureMode);
  const setMeasureMode = useAppStore((state) => state.setMeasureMode);
  const measurePoints = measureSession.mode === measureMode ? measureSession.points : EMPTY_MEASURE_POINTS;
  const coordJumpTarget = useAppStore((state) => state.coordJumpTarget);
  const setCoordJumpTarget = useAppStore((state) => state.setCoordJumpTarget);
  const moduleMode = useAppStore((state) => state.moduleMode);
  const setModuleMode = useAppStore((state) => state.setModuleMode);
  const setBaseMapKind = useAppStore((state) => state.setBaseMapKind);
  const activePlaceGroups = useAppStore((state) => state.activePlaceGroups);
  const setActivePlaceGroups = useAppStore((state) => state.setActivePlaceGroups);
  const refPlaceGroups = useAppStore((state) => state.refPlaceGroups);
  const visiblePlaceGroups =
    moduleMode === 'places'
      ? activePlaceGroups
      : moduleMode === 'forest'
        ? refPlaceGroups
        : EMPTY_PLACE_GROUPS;
  const fetchDataStatus = useAppStore((state) => state.fetchDataStatus);
  const isProposalListOpen = useAppStore((state) => state.isProposalListOpen);
  const setProposalListOpen = useAppStore((state) => state.setProposalListOpen);
  const showMyProposals = useAppStore((state) => state.showMyProposals);
  const setShowMyProposals = useAppStore((state) => state.setShowMyProposals);
  const proposals = useAppStore((state) => state.proposals);
  const isLoadingProposals = useAppStore((state) => state.isLoadingProposals);
  const proposalsLoaded = useAppStore((state) => state.proposalsLoaded);
  const fetchProposals = useAppStore((state) => state.fetchProposals);
  const selectedProposal = useAppStore((state) => state.selectedProposal);
  const setSelectedProposal = useAppStore((state) => state.setSelectedProposal);
  const placeTableLayer = useAppStore((state) => state.placeTableLayer);
  const setPlaceTableLayer = useAppStore((state) => state.setPlaceTableLayer);
  const setMapZoom = useAppStore((state) => state.setMapZoom);
  const userRole = useAppStore((state) => state.userRole);
  const authUser = useAppStore((state) => state.authUser);
  const authToken = useAppStore((state) => state.authToken);
  const logout = useAppStore((state) => state.logout);
  const setSessionNotice = useAppStore((state) => state.setSessionNotice);
  const proposalMode = useAppStore((state) => state.proposalMode);
  const setProposalMode = useAppStore((state) => state.setProposalMode);
  const selectedPlaceFeature = useAppStore((state) => state.selectedPlaceFeature);
  const setSelectedPlaceFeature = useAppStore((state) => state.setSelectedPlaceFeature);
  const focusPlaceTarget = useAppStore((state) => state.focusPlaceTarget);
  const setFocusPlaceTarget = useAppStore((state) => state.setFocusPlaceTarget);
  const communes = useAppStore((state) => state.communes);
  const fetchCommunes = useAppStore((state) => state.fetchCommunes);

  const comparePair = useMemo(
    () => resolveForestComparePair(forestCompareMode, activeForestYear, forestYearFrom, forestYearTo),
    [forestCompareMode, activeForestYear, forestYearFrom, forestYearTo]
  );

  const showChangeZones =
    activeRasterLayer === 'forest' && forestCompareMode !== 'single' && comparePair.from < comparePair.to;
  const visibleSelectedZone =
    !isPointInspectMode
    && showChangeZones
    && selectedZone?.from === comparePair.from
    && selectedZone?.to === comparePair.to
    && selectedZone?.mode === forestCompareMode
    && selectedZone?.filter === forestChangeFilter
      ? selectedZone
      : null;

  const visibleInspectedPoint = isPointInspectMode ? inspectedPoint : null;
  const visibleOutsideNotice = outsideNotice;
  const isIsolatingZone = Boolean(visibleSelectedZone?.feature && isolateSelectedZone);

  const lastHandledHotspotSeqRef = useRef<number>(0);

  // Tự tải danh sách điểm nóng ở phân hệ Rừng để marker #1..#10 luôn đồng bộ
  useEffect(() => {
    if (activeRasterLayer !== 'forest') return;
    const fromY = forestCompareMode === 'single'
      ? (activeForestYear > 2017 ? activeForestYear - 1 : activeForestYear)
      : comparePair.from;
    const toY = forestCompareMode === 'single' ? activeForestYear : comparePair.to;
    if (fromY >= toY) return;
    const controller = new AbortController();
    const qs = new URLSearchParams({
      from: String(fromY),
      to: String(toY),
      kind: forestHotspotKind,
      limit: '10'
    });
    if (selectedCommuneId) qs.set('ma_xa', selectedCommuneId);

    fetch(apiUrl(`/api/forest/hotspots?${qs.toString()}`), { signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as ForestHotspotsResponse) : null))
      .then((payload) => {
        if (payload && payload.ready) setForestHotspots(Array.isArray(payload.data) ? payload.data : []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [
    activeRasterLayer,
    forestCompareMode,
    activeForestYear,
    comparePair.from,
    comparePair.to,
    forestHotspotKind,
    selectedCommuneId,
    setForestHotspots
  ]);

  const handleSelectHotspot = useCallback(async (hotspot: ForestHotspotItem) => {
    setActiveRasterLayer('forest');
    const nextMode: ForestCompareMode = forestCompareMode === 'single' ? 'pair' : forestCompareMode;
    if (forestCompareMode === 'single') {
      setForestCompareMode('pair');
      setForestYearRange(hotspot.from, hotspot.to);
    }
    const nextFilter =
      (hotspot.kind === 'loss' && forestChangeFilter === 'gain')
      || (hotspot.kind === 'gain' && forestChangeFilter === 'loss')
        ? 'all'
        : forestChangeFilter;
    if (nextFilter !== forestChangeFilter) {
      setForestChangeFilter(nextFilter);
    }
    if (isPointInspectMode) {
      setIsPointInspectMode(false);
    }

    const mapInstance = mapRef.current;
    if (mapInstance) {
      const currentZoom = mapInstance.getZoom();
      mapInstance.flyTo({
        center: [hotspot.lng, hotspot.lat],
        zoom: Math.max(currentZoom, 13.5),
        duration: 750
      });
    }

    // Hiện ngay thông tin khoảnh biến động, sau đó bổ sung đường viền & tâm chuẩn từ /api/forest/inspect
    setZoneCardExpanded(true);
    setIsolateSelectedZone(true);
    setHighlightedBufferPlace(null);
    setSelectedZone({
      lng: hotspot.lng,
      lat: hotspot.lat,
      kind: hotspot.kind,
      areaHa: hotspot.area_ha,
      pixelCount: 0,
      from: hotspot.from,
      to: hotspot.to,
      mode: nextMode,
      filter: nextFilter,
      commune: { ma_xa: hotspot.ma_xa, ten_xa: hotspot.ten_xa },
      terrain: {
        steep_ha: 0,
        steep_pct: hotspot.steep_pct,
        high_elev_ha: 0,
        high_elev_pct: hotspot.high_elev_pct,
        very_high_ha: 0,
        dominant_elev_band: hotspot.dominant_elev_band,
        dominant_slope_band: hotspot.dominant_slope_band,
        max_slope_band: null
      },
      feature: null
    });

    inspectAbortRef.current?.abort();
    const controller = new AbortController();
    inspectAbortRef.current = controller;
    try {
      const res = await fetch(
        apiUrl(`/api/forest/inspect?lng=${hotspot.lng.toFixed(6)}&lat=${hotspot.lat.toFixed(6)}&from=${hotspot.from}&to=${hotspot.to}&show=${nextFilter}`),
        { signal: controller.signal }
      );
      if (!res.ok || controller.signal.aborted) return;
      const payload = (await res.json()) as {
        found?: boolean;
        kind?: 'loss' | 'gain';
        center?: { lng: number; lat: number };
        area_ha?: number;
        pixel_count?: number;
        commune?: { ma_xa: string; ten_xa: string } | null;
        terrain?: ForestPatchTerrainInfo | null;
        feature?: GeoJSON.Feature | null;
      };
      if (payload.found && payload.kind && typeof payload.area_ha === 'number' && !controller.signal.aborted) {
        setSelectedZone({
          lng: payload.center?.lng ?? hotspot.lng,
          lat: payload.center?.lat ?? hotspot.lat,
          kind: payload.kind,
          areaHa: payload.area_ha,
          pixelCount: payload.pixel_count || 0,
          from: hotspot.from,
          to: hotspot.to,
          mode: nextMode,
          filter: nextFilter,
          commune: payload.commune || { ma_xa: hotspot.ma_xa, ten_xa: hotspot.ten_xa },
          terrain: payload.terrain || null,
          feature: payload.feature || null
        });
      }
    } catch {
      // Giữ thẻ fallback từ dữ liệu điểm nóng
    }
  }, [
    forestCompareMode,
    forestChangeFilter,
    isPointInspectMode,
    setActiveRasterLayer,
    setForestCompareMode,
    setForestYearRange,
    setForestChangeFilter,
    setIsPointInspectMode
  ]);

  useEffect(() => {
    if (!focusHotspotTarget || focusHotspotTarget.seq === lastHandledHotspotSeqRef.current) return;
    lastHandledHotspotSeqRef.current = focusHotspotTarget.seq;
    void handleSelectHotspot(focusHotspotTarget.hotspot);
  }, [focusHotspotTarget, handleSelectHotspot]);

  // Quét địa danh nằm trong vòng đệm tròn 0–10 km lấy tâm khoảnh rừng làm trung tâm (debounce 250 ms)
  const selectedZoneLng = visibleSelectedZone?.lng ?? null;
  const selectedZoneLat = visibleSelectedZone?.lat ?? null;
  const bufferReqKey =
    selectedZoneLng !== null && selectedZoneLat !== null && bufferRadiusKm > 0
      ? `${selectedZoneLng.toFixed(6)}:${selectedZoneLat.toFixed(6)}:${Math.round(bufferRadiusKm * 1000)}`
      : '';
  const bufferResult = bufferReqKey && bufferState.key === bufferReqKey ? bufferState.result : null;
  const bufferLoading = Boolean(bufferReqKey && bufferState.key !== bufferReqKey);

  useEffect(() => {
    bufferAbortRef.current?.abort();
    if (!bufferReqKey || selectedZoneLng === null || selectedZoneLat === null || bufferRadiusKm <= 0) {
      return;
    }

    const controller = new AbortController();
    bufferAbortRef.current = controller;
    const radiusM = Math.round(bufferRadiusKm * 1000);
    const timer = setTimeout(() => {
      fetch(
        apiUrl(`/api/forest/buffer-places?lng=${selectedZoneLng.toFixed(6)}&lat=${selectedZoneLat.toFixed(6)}&radius_m=${radiusM}`),
        { signal: controller.signal }
      )
        .then(async (res) => {
          if (!res.ok) return null;
          return (await res.json()) as ForestBufferPlacesResponse;
        })
        .then((payload) => {
          if (controller.signal.aborted) return;
          setBufferState({
            key: bufferReqKey,
            result: payload && payload.ready ? payload : null
          });
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (!controller.signal.aborted) {
            setBufferState({ key: bufferReqKey, result: null });
          }
        });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [bufferReqKey, selectedZoneLng, selectedZoneLat, bufferRadiusKm]);

  const bufferCircleGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!visibleSelectedZone || bufferRadiusKm <= 0) return null;
    const circle = buildGeodesicCircle(visibleSelectedZone.lng, visibleSelectedZone.lat, bufferRadiusKm);
    const centerPt: GeoJSON.Feature<GeoJSON.Point> = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Point',
        coordinates: [visibleSelectedZone.lng, visibleSelectedZone.lat]
      }
    };
    return {
      type: 'FeatureCollection',
      features: [circle, centerPt]
    };
  }, [visibleSelectedZone, bufferRadiusKm]);

  const bufferItems = useMemo(() => {
    if (!bufferResult || !bufferResult.groups) return [];
    const list: BufferPlaceItem[] = [];
    for (const grp of BUFFER_GROUP_ORDER) {
      if (activeBufferGroup !== 'all' && activeBufferGroup !== grp) continue;
      const bucket = bufferResult.groups[grp];
      if (bucket && Array.isArray(bucket.items)) {
        list.push(...bucket.items);
      }
    }
    return list.sort((a, b) => a.distance_m - b.distance_m || a.name.localeCompare(b.name, 'vi'));
  }, [bufferResult, activeBufferGroup]);

  const highlightedBufferGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!visibleSelectedZone || bufferRadiusKm <= 0 || !highlightedBufferPlace?.geometry) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: highlightedBufferPlace.name },
          geometry: highlightedBufferPlace.geometry
        }
      ]
    };
  }, [visibleSelectedZone, bufferRadiusKm, highlightedBufferPlace]);

  const handleFitBufferCircle = useCallback(() => {
    if (!visibleSelectedZone || bufferRadiusKm <= 0 || !mapRef.current) return;
    const circle = buildGeodesicCircle(visibleSelectedZone.lng, visibleSelectedZone.lat, bufferRadiusKm, 32);
    const ring = circle.geometry.coordinates[0];
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [x, y] of ring) {
      if (x < minLng) minLng = x;
      if (x > maxLng) maxLng = x;
      if (y < minLat) minLat = y;
      if (y > maxLat) maxLat = y;
    }
    const containerW = mapRef.current.getContainer()?.clientWidth || 1024;
    mapRef.current.fitBounds(
      [[minLng, minLat], [maxLng, maxLat]],
      {
        padding: {
          left: containerW >= 820 ? 330 : 50,
          top: 60,
          right: 60,
          bottom: 60
        },
        duration: 550
      }
    );
  }, [visibleSelectedZone, bufferRadiusKm]);

  const showHotspotMarkers =
    activeRasterLayer === 'forest' && showForestHotspots && forestHotspots.length > 0;

  const selectedPlaceTarget = useMemo(() => {
    if (moduleMode === 'places' && selectedPlaceFeature) {
      return { source_table: selectedPlaceFeature.source_table, id: selectedPlaceFeature.id };
    }
    if (visibleInspectedPoint?.placeInfo) {
      return { source_table: visibleInspectedPoint.placeInfo.source_table, id: visibleInspectedPoint.placeInfo.id };
    }
    if (visibleInspectedPoint?.placePublicPreview) {
      return {
        source_table: visibleInspectedPoint.placePublicPreview.source_table,
        id: visibleInspectedPoint.placePublicPreview.id
      };
    }
    if (focusPlaceTarget) {
      return { source_table: focusPlaceTarget.source_table, id: focusPlaceTarget.id };
    }
    return null;
  }, [moduleMode, selectedPlaceFeature, visibleInspectedPoint, focusPlaceTarget]);

  // Ẩn ghim đỏ khi đã chọn trúng địa danh vì đã có vòng/tuyến nổi bật màu vàng hổ phách
  const showInspectedPin = Boolean(
    visibleInspectedPoint && !visibleInspectedPoint.placeInfo && !visibleInspectedPoint.placePublicPreview
  );

  const liveEditingProposal = editingProposal
    ? (proposals.find((p) => p.id === editingProposal.id && p.kind === editingProposal.kind) || editingProposal)
    : null;
  const workingGeometry = geometryHistory.length > 0 ? geometryHistory[geometryHistory.length - 1].geometry : null;
  const appliedLineMeta = geometryHistory.length > 0 ? geometryHistory[geometryHistory.length - 1].meta : baseLineMeta;
  const activeTargetTable = liveEditingProposal?.source_table || selectedPlaceFeature?.source_table || '';
  const activeTargetId = liveEditingProposal
    ? `prop-${liveEditingProposal.kind}-${liveEditingProposal.id}`
    : (selectedPlaceFeature?.id || '');
  const activeDraftKey = `${proposalMode}:${activeTargetTable}:${activeTargetId}`;
  const activeBaseGeometry = workingGeometry
    || (liveEditingProposal ? (liveEditingProposal.geom_moi || liveEditingProposal.geom_cu) : (selectedPlaceFeature?.geometry || null));
  const activeTargetTableKind = activeTargetTable ? PLACE_LAYER_META[activeTargetTable as PlaceGroup]?.geomKind || null : null;
  const targetGeomKind: 'point' | 'line' | null =
    (liveEditingProposal || selectedPlaceFeature)
    && proposalAction !== 'xoa'
    && proposalMode !== 'add_point'
    && proposalMode !== 'add_line'
      ? activeTargetTableKind
      : null;
  const basePointCoords = useMemo<LngLat | null>(() => {
    if (
      targetGeomKind !== 'point'
      || activeBaseGeometry?.type !== 'Point'
      || !Array.isArray(activeBaseGeometry.coordinates)
      || activeBaseGeometry.coordinates.length < 2
    ) {
      return null;
    }
    return [Number(activeBaseGeometry.coordinates[0]), Number(activeBaseGeometry.coordinates[1])];
  }, [targetGeomKind, activeBaseGeometry]);
  const draftPoint = draftState.mode === activeDraftKey ? draftState.point : null;
  const draftLine = useMemo(
    () => (draftState.mode === activeDraftKey ? draftState.line : []),
    [draftState, activeDraftKey]
  );
  const isRelocating = draftState.mode === activeDraftKey && draftState.relocating;

  const activeHoveredPlaceTarget = useMemo(() => {
    if (!hoveredPlace || moduleMode !== 'places') return null;
    if (!isPointInspectMode && !(isPlaceEditMode && proposalMode === 'none' && !isRelocating)) {
      return null;
    }
    return { source_table: hoveredPlace.source_table, id: hoveredPlace.id };
  }, [hoveredPlace, moduleMode, isPointInspectMode, isPlaceEditMode, proposalMode, isRelocating]);

  const reshapeGeometry = useMemo<GeoJSON.LineString | GeoJSON.MultiLineString | null>(() => {
    if (proposalMode !== 'reshape_line' || !reshapeParts) return null;
    const valid = reshapeParts.filter((p) => p.length >= 2);
    if (valid.length === 0) return null;
    return valid.length === 1
      ? { type: 'LineString', coordinates: valid[0] }
      : { type: 'MultiLineString', coordinates: valid };
  }, [proposalMode, reshapeParts]);

  const MAX_RESHAPE_VERTICES = 120;
  const visibleReshapeHandles = useMemo(() => {
    if (proposalMode !== 'reshape_line' || !reshapeParts || !mapBounds) {
      return {
        vertices: [] as { pIdx: number; vIdx: number; pt: LngLat }[],
        midpoints: [] as { pIdx: number; vIdx: number; pt: LngLat }[],
        totalInView: 0,
        tooMany: false
      };
    }
    const [west, south, east, north] = mapBounds;
    const padLng = (east - west) * 0.1;
    const padLat = (north - south) * 0.1;
    const inView = (pt: LngLat) =>
      pt[0] >= west - padLng && pt[0] <= east + padLng && pt[1] >= south - padLat && pt[1] <= north + padLat;

    const vertices: { pIdx: number; vIdx: number; pt: LngLat }[] = [];
    const midpoints: { pIdx: number; vIdx: number; pt: LngLat }[] = [];
    reshapeParts.forEach((part, pIdx) => {
      part.forEach((pt, vIdx) => {
        if (inView(pt)) {
          vertices.push({ pIdx, vIdx, pt });
        }
        if (vIdx < part.length - 1) {
          const next = part[vIdx + 1];
          const mid: LngLat = [
            Number(((pt[0] + next[0]) / 2).toFixed(7)),
            Number(((pt[1] + next[1]) / 2).toFixed(7))
          ];
          if (inView(mid)) {
            midpoints.push({ pIdx, vIdx, pt: mid });
          }
        }
      });
    });

    const tooMany = vertices.length > MAX_RESHAPE_VERTICES;
    return {
      vertices: tooMany ? [] : vertices,
      midpoints: tooMany ? [] : midpoints,
      totalInView: vertices.length,
      tooMany
    };
  }, [proposalMode, reshapeParts, mapBounds]);

  const draftProposalGeoJson = useMemo(() => {
    const features: GeoJSON.Feature[] = [];

    if (proposalMode === 'reshape_line' && reshapeGeometry) {
      features.push({
        type: 'Feature',
        geometry: reshapeGeometry,
        properties: { kind: 'reshape' }
      });
      return { type: 'FeatureCollection' as const, features };
    }

    if (workingGeometry) {
      features.push({
        type: 'Feature',
        geometry: workingGeometry,
        properties: { kind: 'working' }
      });
    }

    if (proposalMode === 'cut_line' && draftPoint && activeBaseGeometry) {
      const split = splitLineAtPoint(activeBaseGeometry, draftPoint);
      if (split) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: split.partA },
          properties: { kind: 'partA' }
        });
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: split.partB },
          properties: { kind: 'partB' }
        });
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: split.cutPoint },
          properties: { kind: 'cut' }
        });
      }
    } else if (proposalMode === 'extend_line' && activeBaseGeometry) {
      const ext = draftLine.length > 0 ? extendLineFromEnd(activeBaseGeometry, draftLine) : null;
      if (ext) {
        features.push({
          type: 'Feature',
          geometry: ext.geometry,
          properties: { kind: 'extend' }
        });
      }
      // Hiển thị các đỉnh hiện có của tuyến gốc và làm nổi bật 2 đầu mút có thể nối đỉnh
      const baseParts = extractLineParts(activeBaseGeometry);
      let mainIdx = 0;
      let maxLen = -1;
      baseParts.forEach((part, idx) => {
        let len = 0;
        for (let i = 0; i < part.length - 1; i++) len += distanceMeters(part[i], part[i + 1]);
        if (len > maxLen) {
          maxLen = len;
          mainIdx = idx;
        }
      });
      const endpointFeatures: GeoJSON.Feature[] = [];
      baseParts.forEach((part, pIdx) => {
        const lastIdx = part.length - 1;
        part.forEach((pt, vIdx) => {
          const isMainEndpoint = pIdx === mainIdx && (vIdx === 0 || vIdx === lastIdx);
          if (isMainEndpoint) {
            const isActiveEnd =
              ext !== null
              && ((ext.attachedEnd === 'start' && vIdx === 0)
                || (ext.attachedEnd === 'end' && vIdx === lastIdx));
            endpointFeatures.push({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: pt },
              properties: { kind: isActiveEnd ? 'endpoint_active' : 'endpoint' }
            });
          } else {
            features.push({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: pt },
              properties: { kind: 'base_vertex' }
            });
          }
        });
      });
      features.push(...endpointFeatures);
      for (const pt of draftLine) {
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: pt },
          properties: { kind: 'vertex' }
        });
      }
    } else if (proposalMode === 'merge_line' && mergeTarget?.geometry) {
      features.push({
        type: 'Feature',
        geometry: mergeTarget.geometry,
        properties: { kind: 'merge' }
      });
    } else {
      if (targetGeomKind === 'point' && basePointCoords && draftPoint) {
        if (distanceMeters(basePointCoords, draftPoint) > 0.5) {
          features.push({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [basePointCoords, draftPoint] },
            properties: { kind: 'relocate_link' }
          });
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: basePointCoords },
            properties: { kind: 'origin' }
          });
        }
      }
      if (draftPoint && !isRelocating && proposalMode !== 'add_point') {
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: draftPoint },
          properties: { kind: 'point' }
        });
      }
      if (draftLine.length >= 2) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: draftLine },
          properties: { kind: 'line' }
        });
      }
      for (const pt of draftLine) {
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: pt },
          properties: { kind: 'vertex' }
        });
      }
    }
    if (features.length === 0) return null;
    return { type: 'FeatureCollection' as const, features };
  }, [proposalMode, draftPoint, draftLine, activeBaseGeometry, workingGeometry, reshapeGeometry, mergeTarget, targetGeomKind, basePointCoords, isRelocating]);

  const visibleProposals = useMemo(() => {
    if (batchPreview) {
      return proposals.filter((p) => p.source_table === batchPreview.meta.source_table);
    }
    if (selectedProposal) {
      return proposals.filter((p) => p.source_table === selectedProposal.source_table);
    }
    return proposals;
  }, [proposals, batchPreview, selectedProposal]);

  const liveSelectedProposal = useMemo(() => {
    if (!selectedProposal) return null;
    return proposals.find((p) => p.id === selectedProposal.id && p.kind === selectedProposal.kind) || selectedProposal;
  }, [selectedProposal, proposals]);

  const proposalsGeoJson = useMemo(() => {
    if (!showMyProposals || visibleProposals.length === 0) return null;
    if (batchPreview && !showBatchProposalLayer) return null;
    const features: GeoJSON.Feature[] = [];
    for (const p of visibleProposals) {
      if (p.trang_thai === 'tu_choi') continue;
      const geom = p.geom_moi || p.geom_cu;
      if (!geom) continue;
      const meta = PROPOSAL_STATUS_META[p.trang_thai];
      features.push({
        type: 'Feature',
        geometry: geom,
        properties: {
          proposal_id: p.id,
          kind: p.kind,
          color: meta.color,
          label: `#${p.id} ${p.ten_hien_thi || ''}`.trim()
        }
      });
    }
    if (features.length === 0) return null;
    return { type: 'FeatureCollection' as const, features };
  }, [showMyProposals, visibleProposals, batchPreview, showBatchProposalLayer]);

  const batchPreviewGeoJson = useMemo(() => {
    if (!batchPreview || !showBatchSubmittedLayer) return null;
    const rawFeatures = Array.isArray(batchPreview.geojson?.features) ? batchPreview.geojson.features : [];
    const features: GeoJSON.Feature[] = [];
    for (const ft of rawFeatures) {
      if (!ft?.geometry) continue;
      const props = (ft.properties || {}) as Record<string, unknown>;
      const rawName = props.tendiadanh || props.tt_diadanh || props.danhturieng || props.ten || '(Không tên)';
      const rawMaxa = props.maxa || props.ma_xa || '';
      features.push({
        type: 'Feature',
        geometry: ft.geometry,
        properties: {
          _preview_name: String(rawName),
          _preview_maxa: String(rawMaxa)
        }
      });
    }
    if (features.length === 0) return null;
    return { type: 'FeatureCollection' as const, features };
  }, [batchPreview, showBatchSubmittedLayer]);

  const proposalCompareGeoJson = useMemo(() => {
    if (!liveSelectedProposal || liveSelectedProposal.loai_thao_tac !== 'sua' || !liveSelectedProposal.geom_cu) {
      return null;
    }
    const features: GeoJSON.Feature[] = [
      {
        type: 'Feature',
        geometry: liveSelectedProposal.geom_cu,
        properties: { kind: 'old_geom', label: 'Vị trí gốc' }
      }
    ];
    if (
      liveSelectedProposal.geom_cu.type === 'Point'
      && liveSelectedProposal.geom_moi?.type === 'Point'
      && Array.isArray(liveSelectedProposal.geom_cu.coordinates)
      && Array.isArray(liveSelectedProposal.geom_moi.coordinates)
    ) {
      const oldPt: LngLat = [
        Number(liveSelectedProposal.geom_cu.coordinates[0]),
        Number(liveSelectedProposal.geom_cu.coordinates[1])
      ];
      const newPt: LngLat = [
        Number(liveSelectedProposal.geom_moi.coordinates[0]),
        Number(liveSelectedProposal.geom_moi.coordinates[1])
      ];
      const shiftM = distanceMeters(oldPt, newPt);
      if (shiftM > 0.5) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [oldPt, newPt] },
          properties: { kind: 'shift_link' }
        });
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [(oldPt[0] + newPt[0]) / 2, (oldPt[1] + newPt[1]) / 2] },
          properties: {
            kind: 'shift_label',
            label: shiftM >= 1000
              ? `Dời ${(shiftM / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
              : `Dời ${Math.round(shiftM).toLocaleString('vi-VN')} m`
          }
        });
      }
    }
    return { type: 'FeatureCollection' as const, features };
  }, [liveSelectedProposal]);

  const measureGeoJson = useMemo(() => {
    if (measureMode === 'none') return null;
    const features: GeoJSON.Feature[] = [];

    if (measureMode === 'distance' || measureMode === 'profile') {
      if (measurePoints.length >= 2) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: measurePoints },
          properties: { kind: 'measure_line' }
        });
        const totalM = measureLineMeters({ type: 'LineString', coordinates: measurePoints });
        if (measureMode === 'distance') {
          const lastPt = measurePoints[measurePoints.length - 1];
          const labelText = totalM >= 1000
            ? `${(totalM / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
            : `${Math.round(totalM).toLocaleString('vi-VN')} m`;
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: lastPt },
            properties: { kind: 'measure_label', label: labelText }
          });
        }
      }
      if (measureMode === 'distance') {
        for (const pt of measurePoints) {
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: pt },
            properties: { kind: 'measure_vertex' }
          });
        }
      } else if (measureMode === 'profile') {
        measurePoints.forEach((pt, idx) => {
          let n = idx;
          let label = '';
          do {
            label = String.fromCharCode(65 + (n % 26)) + label;
            n = Math.floor(n / 26) - 1;
          } while (n >= 0);
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: pt },
            properties: { kind: 'profile_vertex', label }
          });
        });

        const nearAnyVertex = (lng: number, lat: number) =>
          measurePoints.some((p) => distanceMeters(p, [lng, lat]) < 80);

        const pushExtreme = (
          pt: { lng: number; lat: number; elevation_m: number | null; slope_deg: number | null } | null | undefined,
          color: string,
          label: string
        ) => {
          if (!pt) return;
          const nearVertex = nearAnyVertex(pt.lng, pt.lat);
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] },
            properties: { kind: 'profile_extreme', color, label, nearVertex }
          });
        };

        if (profileExtremes?.max && profileExtremes.max.elevation_m !== null) {
          pushExtreme(profileExtremes.max, '#dc2626', `▲ Cao ${Math.round(profileExtremes.max.elevation_m).toLocaleString('vi-VN')} m`);
        }
        if (profileExtremes?.min && profileExtremes.min.elevation_m !== null) {
          pushExtreme(profileExtremes.min, '#059669', `▼ Thấp ${Math.round(profileExtremes.min.elevation_m).toLocaleString('vi-VN')} m`);
        }
        if (profileExtremes?.steepest && profileExtremes.steepest.slope_deg !== null) {
          pushExtreme(profileExtremes.steepest, '#7c3aed', `◿ Dốc ${profileExtremes.steepest.slope_deg.toLocaleString('vi-VN')}°`);
        }
      }
    } else if (measureMode === 'area') {
      if (measurePoints.length >= 3) {
        const closedRing = [...measurePoints, measurePoints[0]];
        features.push({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [closedRing] },
          properties: { kind: 'measure_area' }
        });
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: closedRing },
          properties: { kind: 'measure_line' }
        });
        const areaSqm = measurePolygonAreaSqm(measurePoints);
        const perimM = measurePolygonPerimeterMeters(measurePoints);
        const cLng = measurePoints.reduce((s, p) => s + p[0], 0) / measurePoints.length;
        const cLat = measurePoints.reduce((s, p) => s + p[1], 0) / measurePoints.length;
        const areaHa = areaSqm / 10000;
        const perimText = perimM >= 1000
          ? `${(perimM / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
          : `${Math.round(perimM).toLocaleString('vi-VN')} m`;
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [cLng, cLat] },
          properties: {
            kind: 'measure_label',
            label: `${areaHa.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ha (${perimText})`
          }
        });
      } else if (measurePoints.length === 2) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: measurePoints },
          properties: { kind: 'measure_line' }
        });
      }
      for (const pt of measurePoints) {
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: pt },
          properties: { kind: 'measure_vertex' }
        });
      }
    }

    if (features.length === 0) return null;
    return { type: 'FeatureCollection' as const, features };
  }, [measureMode, measurePoints, profileExtremes]);

  const profileHoverGeoJson = useMemo(() => {
    if (measureMode !== 'profile' || !hoverProfileSample) return null;
    const parts: string[] = [];
    if (hoverProfileSample.elevation_m !== null) {
      parts.push(`${hoverProfileSample.elevation_m.toLocaleString('vi-VN')} m`);
    }
    if (hoverProfileSample.slope_deg !== null) {
      parts.push(`${hoverProfileSample.slope_deg.toLocaleString('vi-VN')}°`);
    }
    if (hoverProfileSample.commune_name) {
      parts.push(hoverProfileSample.commune_name);
    }
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [hoverProfileSample.lng, hoverProfileSample.lat] },
          properties: { label: parts.join(' · ') }
        }
      ]
    };
  }, [measureMode, hoverProfileSample]);

  const showTemporaryNotice = useCallback((message: string) => {
    setOutsideNotice(message);
    if (outsideTimerRef.current) clearTimeout(outsideTimerRef.current);
    outsideTimerRef.current = setTimeout(() => {
      setOutsideNotice(null);
    }, 2800);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawBatchId = new URLSearchParams(window.location.search).get('preview_batch')?.trim();
    if (!rawBatchId || !authToken || (userRole !== 'quan_tri' && userRole !== 'quan_ly' && userRole !== 'bien_tap')) return;
    const batchId = Number(rawBatchId);
    if (!Number.isInteger(batchId) || batchId <= 0) return;

    let ignore = false;
    fetch(apiUrl(`/api/admin/import/batches/${batchId}/geojson`), {
      headers: { Authorization: `Bearer ${authToken}` }
    })
      .then(async (res) => {
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(j.error || `Không tải được lô #${batchId} (HTTP ${res.status}).`);
        }
        return (await res.json()) as { batch: BatchPreviewMeta; geojson: GeoJSON.FeatureCollection };
      })
      .then((payload) => {
        if (ignore || !payload?.batch || !payload?.geojson) return;
        setBatchPreview({ meta: payload.batch, geojson: payload.geojson });
        setShowBatchBaseLayer(true);
        setShowBatchProposalLayer(true);
        setShowBatchSubmittedLayer(true);
        setBatchPickedFeature(null);
        setModuleMode('places');
        setActivePlaceGroups([payload.batch.source_table]);
        setBaseMapKind('satellite');
        setIsPlaceEditMode(false);
        setIsPointInspectMode(false);
        setMeasureMode('none');
        setShowMyProposals(true);
        fetchProposals();

        if (mapRef.current && Array.isArray(payload.geojson.features)) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          const walk = (c: unknown) => {
            if (!Array.isArray(c) || c.length === 0) return;
            if (typeof c[0] === 'number' && typeof c[1] === 'number') {
              if (c[0] < minX) minX = c[0];
              if (c[1] < minY) minY = c[1];
              if (c[0] > maxX) maxX = c[0];
              if (c[1] > maxY) maxY = c[1];
              return;
            }
            c.forEach(walk);
          };
          for (const ft of payload.geojson.features) {
            if (ft?.geometry && 'coordinates' in ft.geometry) walk(ft.geometry.coordinates);
          }
          if (Number.isFinite(minX)) {
            mapRef.current.fitBounds([[minX, minY], [maxX, maxY]], { padding: 80, maxZoom: 14, duration: 700 });
          }
        }
      })
      .catch((err) => {
        if (!ignore) {
          showTemporaryNotice(err instanceof Error ? err.message : 'Không tải được dữ liệu đối chiếu.');
        }
      });

    return () => {
      ignore = true;
    };
  }, [
    mapLoaded,
    authToken,
    userRole,
    setModuleMode,
    setActivePlaceGroups,
    setBaseMapKind,
    setIsPlaceEditMode,
    setIsPointInspectMode,
    setMeasureMode,
    setShowMyProposals,
    fetchProposals,
    showTemporaryNotice
  ]);

  useEffect(() => {
    if (typeof window === 'undefined' || proposalQueryHandledRef.current) return;
    const sp = new URLSearchParams(window.location.search);
    const rawKind = sp.get('proposal_kind')?.trim();
    const rawId = Number(sp.get('proposal_id'));
    if ((rawKind !== 'points' && rawKind !== 'lines') || !Number.isInteger(rawId) || rawId <= 0) return;
    if (!authToken || (userRole !== 'dia_chinh' && userRole !== 'bien_tap' && userRole !== 'quan_ly' && userRole !== 'quan_tri')) {
      return;
    }
    if (!proposalsLoaded) {
      setShowMyProposals(true);
      if (!isLoadingProposals) {
        fetchProposals();
      }
      return;
    }
    proposalQueryHandledRef.current = true;
    const found = proposals.find((p) => p.id === rawId && p.kind === rawKind);
    if (found) {
      setModuleMode('places');
      setBaseMapKind('satellite');
      setActivePlaceGroups([found.source_table]);
      setShowMyProposals(true);
      setSelectedProposal(found);
    } else {
      setActivePlaceGroups(['hanh_chinh']);
      const timer = window.setTimeout(() => {
        showTemporaryNotice(`Không tìm thấy đề xuất #${rawId} trong danh sách đang mở.`);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [
    authToken,
    userRole,
    proposals,
    proposalsLoaded,
    isLoadingProposals,
    setModuleMode,
    setBaseMapKind,
    setActivePlaceGroups,
    setShowMyProposals,
    fetchProposals,
    setSelectedProposal,
    showTemporaryNotice
  ]);

  useEffect(() => {
    if (!coordJumpTarget || !mapRef.current) return;
    mapRef.current.flyTo({
      center: [coordJumpTarget.lng, coordJumpTarget.lat],
      zoom: Math.max(mapRef.current.getZoom(), 15),
      duration: 750
    });
  }, [coordJumpTarget, mapLoaded]);

  useEffect(() => {
    fetchCommunes();
  }, [fetchCommunes]);

  useEffect(() => {
    if (!selectedProposal || !mapRef.current) return;
    const geom = selectedProposal.geom_moi || selectedProposal.geom_cu;
    if (!geom) return;
    if (geom.type === 'Point' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
      mapRef.current.flyTo({
        center: [Number(geom.coordinates[0]), Number(geom.coordinates[1])],
        zoom: Math.max(mapRef.current.getZoom(), 14.5),
        duration: 650
      });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const visit = (c: unknown) => {
      if (!Array.isArray(c) || c.length === 0) return;
      if (typeof c[0] === 'number' && typeof c[1] === 'number') {
        if (c[0] < minX) minX = c[0];
        if (c[1] < minY) minY = c[1];
        if (c[0] > maxX) maxX = c[0];
        if (c[1] > maxY) maxY = c[1];
        return;
      }
      c.forEach(visit);
    };
    if ('coordinates' in geom) visit(geom.coordinates);
    if (Number.isFinite(minX)) {
      mapRef.current.fitBounds(
        [[minX, minY], [maxX, maxY]],
        { padding: 90, maxZoom: 15, duration: 650 }
      );
    }
  }, [selectedProposal, mapLoaded]);

  useEffect(() => {
    let ignore = false;
    const token = useAppStore.getState().authToken;
    fetch(
      apiUrl('/api/map/province-boundary.geojson?v=2'),
      token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((feature) => {
        if (!ignore && feature && typeof feature === 'object' && 'geometry' in feature) {
          setProvinceBoundary(feature as GeoJSON.Feature);
        }
      })
      .catch(() => {
        // Bỏ qua nếu API ranh giới tỉnh chưa sẵn sàng
      });
    return () => {
      ignore = true;
    };
  }, []);

  const provinceMaskGeoJson = useMemo(
    () => buildInverseProvinceMask(provinceBoundary),
    [provinceBoundary]
  );

  useEffect(() => {
    if (!isPointInspectMode) {
      terrainAbortRef.current?.abort();
    }
    const map = mapRef.current?.getMap();
    if (map && (isPointInspectMode || isPlaceEditMode) && hoveredIdRef.current !== null && map.getSource('communes-mvt-src')) {
      map.setFeatureState({ source: 'communes-mvt-src', sourceLayer: 'communes', id: hoveredIdRef.current }, { hover: false });
      hoveredIdRef.current = null;
    }
  }, [isPointInspectMode, isPlaceEditMode]);

  useEffect(() => {
    return () => {
      inspectAbortRef.current?.abort();
      featureClickAbortRef.current?.abort();
      terrainAbortRef.current?.abort();
      if (mouseMoveRafRef.current !== null) {
        cancelAnimationFrame(mouseMoveRafRef.current);
        mouseMoveRafRef.current = null;
      }
      pendingMouseMoveRef.current = null;
      if (outsideTimerRef.current) clearTimeout(outsideTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;
    const canvas = map.getCanvas();
    const onLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Trình duyệt bị mất ngữ cảnh WebGL (GPU yếu hoặc tắt Tăng tốc phần cứng). Hãy chuyển về 2D hoặc bật Hardware Acceleration.');
    };
    const onRestored = () => setWebglError(null);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [mapLoaded]);

  // Tách riêng nguồn 'terrain-dem' cho 3D Terrain và 'terrain-hillshade-src' cho Hillshade để tránh
  // xung đột tileSize/demTexture trong maplibre-gl 3.6.2 (luôn gọi setTerrain(null) trước khi xóa 'terrain-dem').
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;

    const wasTerrain3D = prevTerrain3DRef.current;
    prevTerrain3DRef.current = isTerrain3D;

    if (isTerrain3D) {
      if (!map.getSource('terrain-dem')) {
        map.addSource('terrain-dem', {
          type: 'raster-dem',
          tiles: [absApiUrl('/tiles/terrain/{z}/{x}/{y}.png?v=3')],
          encoding: 'mapbox',
          tileSize: 256,
          minzoom: 7,
          maxzoom: 14,
          bounds: RASTER_BOUNDS
        });
      }
      // Tắt bám cao độ tâm camera để tránh recalculateZoomAndCenter() gây nhảy/giật khi dừng zoom 3D hoặc flyTo
      if (typeof map.setCenterClampedToGround === 'function' && map.getCenterClampedToGround()) {
        map.setCenterClampedToGround(false);
      }
      // Dừng animation 2D đang chạy trước khi bật terrain để _prepareElevation luôn được gọi
      if (!map.getTerrain()) {
        map.stop();
      }
      map.setTerrain({ source: 'terrain-dem', exaggeration: terrainExaggeration });
      if (!wasTerrain3D) {
        map.easeTo({
          pitch: 52,
          bearing: -15,
          duration: 500
        });
      }
    } else {
      if (wasTerrain3D) {
        map.stop();
      }
      if (map.getTerrain()) {
        map.setTerrain(null);
      }
      if (map.getSource('terrain-dem')) {
        map.removeSource('terrain-dem');
      }
      if (wasTerrain3D) {
        map.easeTo({
          pitch: 0,
          bearing: 0,
          duration: 500
        });
      }
    }
  }, [mapLoaded, isTerrain3D, terrainExaggeration]);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;

    if (showHillshade) {
      if (!map.getSource('terrain-hillshade-src')) {
        map.addSource('terrain-hillshade-src', {
          type: 'raster-dem',
          tiles: [absApiUrl('/tiles/terrain/{z}/{x}/{y}.png?v=3')],
          encoding: 'mapbox',
          tileSize: 256,
          minzoom: 7,
          maxzoom: 14,
          bounds: RASTER_BOUNDS
        });
      }
      if (!map.getLayer('terrain-hillshade')) {
        map.addLayer(
          {
            id: 'terrain-hillshade',
            type: 'hillshade',
            source: 'terrain-hillshade-src',
            paint: {
              'hillshade-exaggeration': 0.55,
              'hillshade-shadow-color': '#1e293b',
              'hillshade-highlight-color': '#fefce8',
              'hillshade-accent-color': '#059669'
            }
          },
          map.getLayer('hillshade-top-anchor') ? 'hillshade-top-anchor' : undefined
        );
      }
    } else {
      if (map.getLayer('terrain-hillshade')) {
        map.removeLayer('terrain-hillshade');
      }
      if (map.getSource('terrain-hillshade-src')) {
        map.removeSource('terrain-hillshade-src');
      }
    }
  }, [mapLoaded, showHillshade]);

  // Chuyển nền Bản đồ (Google / ArcGIS Topo / OSM) / Vệ tinh (Google / ArcGIS) / Map4D không làm mất trạng thái 3D
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;
    if (map.getLayer('base-tiles-layer')) {
      map.setLayoutProperty(
        'base-tiles-layer',
        'visibility',
        baseMapKind === 'street' && streetProvider === 'google' ? 'visible' : 'none'
      );
    }
    if (map.getLayer('base-arcgis-tiles-layer')) {
      map.setLayoutProperty(
        'base-arcgis-tiles-layer',
        'visibility',
        baseMapKind === 'street' && streetProvider === 'arcgis' ? 'visible' : 'none'
      );
    }
    if (map.getLayer('base-osm-tiles-layer')) {
      map.setLayoutProperty(
        'base-osm-tiles-layer',
        'visibility',
        baseMapKind === 'street' && streetProvider === 'osm' ? 'visible' : 'none'
      );
    }
    if (map.getLayer('satellite-tiles-layer')) {
      map.setLayoutProperty(
        'satellite-tiles-layer',
        'visibility',
        baseMapKind === 'satellite' && satelliteProvider === 'google' ? 'visible' : 'none'
      );
    }
    if (map.getLayer('satellite-arcgis-tiles-layer')) {
      map.setLayoutProperty(
        'satellite-arcgis-tiles-layer',
        'visibility',
        baseMapKind === 'satellite' && satelliteProvider === 'arcgis' ? 'visible' : 'none'
      );
    }
    if (map.getLayer('map4d-tiles-layer')) {
      map.setLayoutProperty('map4d-tiles-layer', 'visibility', baseMapKind === 'map4d' ? 'visible' : 'none');
    }
  }, [mapLoaded, baseMapKind, streetProvider, satelliteProvider]);

  // Bay tới vị trí địa danh được chọn từ thanh tìm kiếm CSDL
  useEffect(() => {
    if (!focusPlaceTarget || !mapRef.current) return;
    const geom = focusPlaceTarget.geometry;
    if (geom.type === 'Point' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
      mapRef.current.flyTo({
        center: [Number(geom.coordinates[0]), Number(geom.coordinates[1])],
        zoom: 14.5,
        duration: 750
      });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const visit = (c: unknown) => {
      if (!Array.isArray(c) || c.length === 0) return;
      if (typeof c[0] === 'number' && typeof c[1] === 'number') {
        if (c[0] < minX) minX = c[0];
        if (c[1] < minY) minY = c[1];
        if (c[0] > maxX) maxX = c[0];
        if (c[1] > maxY) maxY = c[1];
        return;
      }
      c.forEach(visit);
    };
    if ('coordinates' in geom) visit(geom.coordinates);
    if (Number.isFinite(minX)) {
      mapRef.current.fitBounds(
        [[minX, minY], [maxX, maxY]],
        { padding: 80, maxZoom: 14.5, duration: 750 }
      );
    }
  }, [focusPlaceTarget, mapLoaded]);

  // Bay tới tâm xã khi chọn từ ô tìm kiếm hoặc click trên bản đồ (dùng centroid từ /api/communes, không tải GeoJSON thô)
  useEffect(() => {
    if (!selectedCommuneId || !mapRef.current) return;
    const target = communes.find((c) => c.ma_xa === selectedCommuneId);
    const coords = target?.centroid?.coordinates;
    if (!coords || coords.length < 2) return;
    mapRef.current.flyTo({
      center: [coords[0], coords[1]],
      zoom: 11.5,
      duration: 700
    });
  }, [selectedCommuneId, communes, mapLoaded]);

  const handleFitBounds = useCallback(() => {
    mapRef.current?.fitBounds(PROVINCE_BOUNDS, {
      padding: 40,
      duration: 600,
      pitch: isTerrain3D ? 52 : 0,
      bearing: 0
    });
  }, [isTerrain3D]);

  const handleMouseMove = useCallback(
    (event: MapLayerMouseEvent) => {
      pendingMouseMoveRef.current = { point: event.point, features: event.features };
      if (mouseMoveRafRef.current !== null) return;
      mouseMoveRafRef.current = requestAnimationFrame(() => {
        mouseMoveRafRef.current = null;
        const latest = pendingMouseMoveRef.current;
        pendingMouseMoveRef.current = null;
        if (!latest) return;
        const map = mapRef.current?.getMap();
        if (!map) return;

        if (measureMode !== 'none') {
          if (hoveredIdRef.current !== null && map.getSource('communes-mvt-src')) {
            map.setFeatureState({ source: 'communes-mvt-src', sourceLayer: 'communes', id: hoveredIdRef.current }, { hover: false });
            hoveredIdRef.current = null;
          }
          if (hoveredPlaceKeyRef.current !== null) {
            hoveredPlaceKeyRef.current = null;
            setHoveredPlace(null);
          }
          map.getCanvas().style.cursor = 'crosshair';
          return;
        }

        const canPickPlace =
          moduleMode === 'places'
          && (isPointInspectMode || (isPlaceEditMode && proposalMode === 'none' && !isRelocating));
        const suppressCommuneHover = isPointInspectMode || isPlaceEditMode || proposalMode !== 'none' || isRelocating;

        const placeMatch = canPickPlace
          ? findExactPlaceAtPoint(map, latest.point, activePlaceGroups)
          : null;
        const nextPlaceKey = placeMatch ? `${placeMatch.source_table}:${placeMatch.id}` : null;
        if (nextPlaceKey !== hoveredPlaceKeyRef.current) {
          hoveredPlaceKeyRef.current = nextPlaceKey;
          setHoveredPlace(placeMatch);
        }

        const feature = latest.features?.[0];
        const nextCommuneId =
          !suppressCommuneHover && feature?.layer?.id === 'communes-fill'
            ? (feature?.properties?.ma_xa ?? feature?.id ?? null)
            : null;

        if (hoveredIdRef.current !== null && hoveredIdRef.current !== nextCommuneId && map.getSource('communes-mvt-src')) {
          map.setFeatureState({ source: 'communes-mvt-src', sourceLayer: 'communes', id: hoveredIdRef.current }, { hover: false });
        }
        if (nextCommuneId !== null && hoveredIdRef.current !== nextCommuneId && map.getSource('communes-mvt-src')) {
          map.setFeatureState({ source: 'communes-mvt-src', sourceLayer: 'communes', id: nextCommuneId }, { hover: true });
        }
        hoveredIdRef.current = nextCommuneId;

        const canPickProposal =
          showMyProposals
          && !isPointInspectMode
          && proposalMode === 'none'
          && !isRelocating;
        const proposalLayers = canPickProposal
          ? ['proposals-point', 'proposals-line', 'batch-preview-point', 'batch-preview-line'].filter((id) => Boolean(map.getLayer(id)))
          : [];
        const proposalHit = proposalLayers.length > 0
          ? map.queryRenderedFeatures(
              [[latest.point.x - 6, latest.point.y - 6], [latest.point.x + 6, latest.point.y + 6]],
              { layers: proposalLayers }
            ).length > 0
          : false;

        map.getCanvas().style.cursor = proposalHit || placeMatch
          ? 'pointer'
          : isPointInspectMode || showChangeZones || proposalMode !== 'none'
            ? 'crosshair'
            : nextCommuneId !== null
              ? 'pointer'
              : '';
      });
    },
    [moduleMode, activePlaceGroups, isPointInspectMode, isPlaceEditMode, showMyProposals, showChangeZones, proposalMode, isRelocating, measureMode]
  );

  const handleMouseLeave = useCallback(() => {
    if (mouseMoveRafRef.current !== null) {
      cancelAnimationFrame(mouseMoveRafRef.current);
      mouseMoveRafRef.current = null;
    }
    pendingMouseMoveRef.current = null;
    const map = mapRef.current?.getMap();
    if (!map) return;
    if (hoveredIdRef.current !== null && map.getSource('communes-mvt-src')) {
      map.setFeatureState({ source: 'communes-mvt-src', sourceLayer: 'communes', id: hoveredIdRef.current }, { hover: false });
      hoveredIdRef.current = null;
    }
    if (hoveredPlaceKeyRef.current !== null) {
      hoveredPlaceKeyRef.current = null;
      setHoveredPlace(null);
    }
    map.getCanvas().style.cursor = '';
  }, []);

  const handleCopyCoord = useCallback(async (text: string, kind: 'dd' | 'dms' | 'zone') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCoordKind(kind);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedCoordKind(null);
      }, 1500);
    } catch {
      // Bỏ qua nếu trình duyệt chặn quyền clipboard
    }
  }, []);

  const interactiveLayers = useMemo(() => {
    const layers: string[] = [];
    const wantPlaces =
      moduleMode === 'places'
      && ((isPlaceEditMode && proposalMode === 'none' && !isRelocating) || isPointInspectMode);
    if (wantPlaces) {
      for (const group of activePlaceGroups) {
        const meta = PLACE_LAYER_META[group];
        if (meta.geomKind === 'line') {
          layers.push(`place-line-${group}`, `place-line-lbl-${group}`);
        } else {
          layers.push(`place-pt-${group}`, `place-lbl-${group}`);
        }
      }
      if (isPlaceEditMode) return layers;
    }
    if (showCommuneBorders) layers.push('communes-fill');
    return layers;
  }, [moduleMode, isPlaceEditMode, isPointInspectMode, proposalMode, isRelocating, activePlaceGroups, showCommuneBorders]);

  const clearMeasureState = useCallback(() => {
    setMeasureSession({ mode: 'none', points: [] });
    setHoverProfileSample(null);
    setProfileExtremes(null);
  }, []);

  const handleMeasureUndo = useCallback(() => {
    setMeasureSession((prev) => ({
      mode: measureMode,
      points: prev.mode === measureMode ? prev.points.slice(0, -1) : []
    }));
  }, [measureMode]);

  const handleSelectProfileSample = useCallback((sample: ElevationProfileSample) => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    map.flyTo({
      center: [sample.lng, sample.lat],
      zoom: Math.max(map.getZoom(), 15),
      duration: 600
    });
  }, []);

  const handleSelectMeasureMode = useCallback(
    (nextMode: Exclude<MeasureMode, 'none'>) => {
      clearMeasureState();
      setMeasureMode(nextMode);
    },
    [clearMeasureState, setMeasureMode]
  );

  const handleClick = useCallback(
    async (event: MapLayerMouseEvent) => {
      const mapInstance = mapRef.current?.getMap();

      if (measureMode !== 'none') {
        const pt: LngLat = [Number(event.lngLat.lng.toFixed(6)), Number(event.lngLat.lat.toFixed(6))];
        setMeasureSession((prev) => ({
          mode: measureMode,
          points: prev.mode === measureMode ? [...prev.points, pt] : [pt]
        }));
        return;
      }

      // Truy vấn trực tiếp tại pixel click (không dùng event.features vì react-map-gl có thể tái dùng _hoveredFeatures cũ).
      const validClickLayers = interactiveLayers.filter((id) => Boolean(mapInstance?.getLayer(id)));
      const exactFeatures =
        mapInstance && validClickLayers.length > 0
          ? mapInstance.queryRenderedFeatures(event.point, { layers: validClickLayers })
          : [];
      const clickedCommune = exactFeatures.find((f) => f.layer?.id === 'communes-fill');
      const clickedMaXa = clickedCommune?.properties?.ma_xa;
      const clickedTenXa = clickedCommune?.properties?.ten_xa;
      const findPlaceHit = () =>
        moduleMode === 'places' ? findExactPlaceAtPoint(mapInstance, event.point, activePlaceGroups) : null;

      // Chế độ vẽ/chấm đề xuất địa danh mới, cắt tuyến, nối đỉnh hoặc chọn tuyến gộp
      if (
        moduleMode === 'places'
        && isPlaceEditMode
        && (proposalMode === 'add_point' || proposalMode === 'cut_line')
      ) {
        const pt: [number, number] = [Number(event.lngLat.lng.toFixed(6)), Number(event.lngLat.lat.toFixed(6))];
        setDraftState({ mode: activeDraftKey, point: pt, line: [], relocating: false });
        return;
      }
      if (moduleMode === 'places' && isPlaceEditMode && isRelocating) {
        return;
      }
      if (
        moduleMode === 'places'
        && isPlaceEditMode
        && (proposalMode === 'add_line' || proposalMode === 'extend_line')
      ) {
        const pt: [number, number] = [Number(event.lngLat.lng.toFixed(6)), Number(event.lngLat.lat.toFixed(6))];
        setDraftState((prev) => ({
          mode: activeDraftKey,
          point: null,
          line: prev.mode === activeDraftKey ? [...prev.line, pt] : [pt],
          relocating: false
        }));
        return;
      }
      const mergeSourceTable = liveEditingProposal?.source_table || selectedPlaceFeature?.source_table;
      const mergeSelfId = liveEditingProposal ? liveEditingProposal.object_id : selectedPlaceFeature?.id;
      if (moduleMode === 'places' && isPlaceEditMode && proposalMode === 'merge_line' && mergeSourceTable) {
        const hit = findExactPlaceAtPoint(mapInstance, event.point, [mergeSourceTable]);
        if (!hit || (mergeSelfId && hit.id === mergeSelfId)) {
          showTemporaryNotice(`Hãy nhấn vào 1 tuyến khác thuộc lớp ${PLACE_LAYER_META[mergeSourceTable].label}.`);
          return;
        }
        if (!authToken) {
          showTemporaryNotice('Vui lòng đăng nhập để chọn tuyến gộp.');
          return;
        }
        try {
          const res = await fetch(apiUrl(`/api/places/feature/${hit.source_table}/${hit.id}`), {
            headers: { Authorization: `Bearer ${authToken}` }
          });
          if (res.ok) {
            const payload = (await res.json()) as { data?: SelectedPlaceFeature };
            if (payload.data) {
              setMergeTarget(payload.data);
              return;
            }
          }
          showTemporaryNotice('Không tải được dữ liệu tuyến cần gộp.');
        } catch {
          showTemporaryNotice('Không kết nối được API chi tiết tuyến.');
        }
        return;
      }

      // Click vào đề xuất trên lớp phủ "Đề xuất" (cả khi xem lẫn khi đang ở chế độ chỉnh sửa chọn mặc định)
      if (showMyProposals && !isPointInspectMode && proposalMode === 'none' && !isRelocating && mapInstance) {
        const pLayers = ['proposals-point', 'proposals-line'].filter((id) => Boolean(mapInstance.getLayer(id)));
        if (pLayers.length > 0) {
          const pHits = mapInstance.queryRenderedFeatures(
            [[event.point.x - 6, event.point.y - 6], [event.point.x + 6, event.point.y + 6]],
            { layers: pLayers }
          );
          const pHit = pHits[0];
          const pId = Number(pHit?.properties?.proposal_id);
          const pKind = pHit?.properties?.kind;
          const found = visibleProposals.find((item) => item.id === pId && item.kind === pKind);
          if (found) {
            setBatchPickedFeature(null);
            setSelectedPlaceFeature(null);
            setEditingProposal(null);
            setGeometryHistory([]);
            setReshapeParts(null);
            setReshapeChangeCount(0);
            setLineEditKind(null);
            setBaseLineMeta({});
            setTenDoan2('');
            setMergeTarget(null);
            setDraftState({ mode: 'none', point: null, line: [], relocating: false });
            setSelectedProposal(found);
            return;
          }
        }
      }

      // Click vào đối tượng bên xử lý gửi lên trong chế độ đối chiếu
      if (batchPreview && showBatchSubmittedLayer && !isPointInspectMode && proposalMode === 'none' && !isRelocating && mapInstance) {
        const bLayers = ['batch-preview-point', 'batch-preview-line'].filter((id) => Boolean(mapInstance.getLayer(id)));
        if (bLayers.length > 0) {
          const bHits = mapInstance.queryRenderedFeatures(
            [[event.point.x - 6, event.point.y - 6], [event.point.x + 6, event.point.y + 6]],
            { layers: bLayers }
          );
          const bHit = bHits[0];
          if (bHit) {
            setSelectedProposal(null);
            setBatchPickedFeature({
              name: String(bHit.properties?._preview_name || '(Không tên)'),
              maXa: String(bHit.properties?._preview_maxa || '')
            });
            return;
          }
        }
      }

      if (isPointInspectMode) {
        terrainAbortRef.current?.abort();
        const controller = new AbortController();
        terrainAbortRef.current = controller;
        const { lng, lat } = event.lngLat;

        const placeHit = moduleMode === 'places' ? findPlaceHit() : null;
        const hitTable = placeHit?.source_table;
        const hitId = placeHit ? placeHit.id : NaN;

        try {
          const url = apiUrl(`/api/terrain/elevation?lng=${lng.toFixed(6)}&lat=${lat.toFixed(6)}`);
          const shouldFetchFullPlace = Boolean(authToken && hitTable && Number.isInteger(hitId) && hitId > 0);
          const [res, placeRes] = await Promise.all([
            fetch(url, { signal: controller.signal }),
            shouldFetchFullPlace
              ? fetch(apiUrl(`/api/places/feature/${hitTable}/${hitId}`), {
                  signal: controller.signal,
                  headers: { Authorization: `Bearer ${authToken}` }
                }).catch(() => null)
              : Promise.resolve(null)
          ]);
          const payload = res.ok
            ? ((await res.json()) as {
                ready?: boolean;
                inside?: boolean;
                elevation_m?: number | null;
                slope_deg?: number | null;
                slope_class?: string | null;
                aspect_deg?: number | null;
                aspect_direction?: string | null;
                commune?: { ma_xa?: string; ten_xa?: string } | null;
                message?: string;
              })
            : null;
          const placePayload = placeRes && placeRes.ok
            ? ((await placeRes.json()) as { data?: SelectedPlaceFeature })
            : null;

          if (!res.ok || !payload || !payload.ready) {
            showTemporaryNotice(payload?.message || 'Không tra cứu được dữ liệu địa hình.');
            return;
          }

          if (!payload.inside) {
            setInspectedPoint(null);
            showTemporaryNotice('Điểm nằm ngoài phạm vi tỉnh Thái Nguyên');
            return;
          }

          const preview =
            !placePayload?.data && placeHit
              ? {
                  source_table: placeHit.source_table,
                  id: placeHit.id,
                  ten: placeHit.ten,
                  geometry: placeHit.geometry
                }
              : null;

          setOutsideNotice(null);
          setInspectCardExpanded(true);
          if (typeof window !== 'undefined' && window.innerHeight < 900) {
            useAppStore.getState().setLayersPanelOpen(false);
          }
          setInspectedPoint({
            lng,
            lat,
            elevationM: typeof payload.elevation_m === 'number' ? payload.elevation_m : null,
            slopeDeg: typeof payload.slope_deg === 'number' ? payload.slope_deg : null,
            slopeClass: payload.slope_class || null,
            aspectDeg: typeof payload.aspect_deg === 'number' ? payload.aspect_deg : null,
            aspectDirection: payload.aspect_direction || null,
            communeName: payload.commune?.ten_xa || (typeof clickedTenXa === 'string' ? clickedTenXa : null),
            placeInfo: placePayload?.data || null,
            placePublicPreview: preview
          });
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          showTemporaryNotice('Không tra cứu được dữ liệu địa hình.');
        }
        return;
      }

      if (showChangeZones) {
        inspectAbortRef.current?.abort();
        const controller = new AbortController();
        inspectAbortRef.current = controller;
        const { lng, lat } = event.lngLat;

        try {
          const url = apiUrl(
            `/api/forest/inspect?lng=${lng.toFixed(6)}&lat=${lat.toFixed(6)}&from=${comparePair.from}&to=${comparePair.to}&show=${forestChangeFilter}`
          );
          const res = await fetch(url, { signal: controller.signal });
          if (res.ok) {
            const payload = (await res.json()) as {
              found?: boolean;
              kind?: 'loss' | 'gain';
              center?: { lng: number; lat: number };
              area_ha?: number;
              pixel_count?: number;
              commune?: { ma_xa: string; ten_xa: string } | null;
              terrain?: ForestPatchTerrainInfo | null;
              feature?: GeoJSON.Feature | null;
            };
            if (payload.found && payload.kind && typeof payload.area_ha === 'number') {
              setZoneCardExpanded(true);
              setIsolateSelectedZone(true);
              setHighlightedBufferPlace(null);
              setSelectedZone({
                lng: payload.center?.lng ?? lng,
                lat: payload.center?.lat ?? lat,
                kind: payload.kind,
                areaHa: payload.area_ha,
                pixelCount: payload.pixel_count || 0,
                from: comparePair.from,
                to: comparePair.to,
                mode: forestCompareMode,
                filter: forestChangeFilter,
                commune: payload.commune || null,
                terrain: payload.terrain || null,
                feature: payload.feature || null
              });
              return;
            }
          }
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
        }
        setSelectedZone(null);
        setBufferRadiusKm(0);
        setBufferState({ key: '', result: null });
        setHighlightedBufferPlace(null);
      }

      // Chỉ chọn đối tượng địa danh khi bật "Chỉnh sửa địa danh" (tắt tra cứu điểm & tắt chỉnh sửa -> chỉ chọn xã)
      if (moduleMode === 'places' && isPlaceEditMode) {
        const placeHit = findPlaceHit();
        const hitTable = placeHit?.source_table;
        const hitId = placeHit ? placeHit.id : NaN;
        if (hitTable && Number.isInteger(hitId) && hitId > 0) {
          if (!authToken) {
            showTemporaryNotice('Vui lòng đăng nhập để xem đầy đủ thuộc tính và gửi đề xuất.');
            return;
          }
          featureClickAbortRef.current?.abort();
          const controller = new AbortController();
          featureClickAbortRef.current = controller;
          try {
            const res = await fetch(apiUrl(`/api/places/feature/${hitTable}/${hitId}`), {
              signal: controller.signal,
              headers: { Authorization: `Bearer ${authToken}` }
            });
            if (controller.signal.aborted) return;
            if (res.ok) {
              const payload = (await res.json()) as { data?: SelectedPlaceFeature };
              if (controller.signal.aborted) return;
              if (payload.data) {
                setDraftState({ mode: 'none', point: null, line: [], relocating: false });
                setEditingProposal(null);
                setSelectedProposal(null);
                setProposalAction('sua');
                setLineEditKind(null);
                setBaseLineMeta({});
                setTenDoan2('');
                setGeometryHistory([]);
                setReshapeParts(null);
                setReshapeChangeCount(0);
                setMergeTarget(null);
                setFocusPlaceTarget(null);
                setSelectedPlaceFeature(payload.data);
                return;
              }
            }
            showTemporaryNotice(
              res.status === 401
                ? 'Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại để xem chi tiết.'
                : `Không tải được chi tiết đối tượng (HTTP ${res.status}).`
            );
            return;
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            showTemporaryNotice('Không kết nối được API chi tiết đối tượng.');
            return;
          }
        }
        return;
      }

      if (typeof clickedMaXa === 'string' && clickedMaXa) {
        setSelectedCommuneId(selectedCommuneId === clickedMaXa ? null : clickedMaXa);
      }
    },
    [
      moduleMode,
      isPlaceEditMode,
      proposalMode,
      isRelocating,
      activeDraftKey,
      isPointInspectMode,
      showTemporaryNotice,
      showChangeZones,
      comparePair.from,
      comparePair.to,
      forestChangeFilter,
      forestCompareMode,
      selectedCommuneId,
      authToken,
      setFocusPlaceTarget,
      setSelectedPlaceFeature,
      setSelectedCommuneId,
      interactiveLayers,
      activePlaceGroups,
      selectedPlaceFeature,
      liveEditingProposal,
      showMyProposals,
      visibleProposals,
      batchPreview,
      showBatchSubmittedLayer,
      setSelectedProposal,
      measureMode
    ]
  );

  const syncMapBounds = useCallback(() => {
    const b = mapRef.current?.getMap().getBounds();
    if (!b) return;
    setMapBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  }, []);

  const resetEditToolState = useCallback(() => {
    setLineEditKind(null);
    setMergeTarget(null);
    reshapeDragSnapshotRef.current = null;
    setReshapeParts(null);
    setReshapeHistory([]);
    setReshapeChangeCount(0);
    setDraftState({ mode: 'none', point: null, line: [], relocating: false });
  }, []);

  const resetAllEditState = useCallback(() => {
    resetEditToolState();
    setGeometryHistory([]);
    setBaseLineMeta({});
    setTenDoan2('');
    setEditingProposal(null);
    setProposalAction('sua');
  }, [resetEditToolState]);

  const handleSelectLineTool = useCallback(
    (kind: LineEditKind) => {
      const nextKind = lineEditKind === kind ? null : kind;
      setLineEditKind(nextKind);
      setMergeTarget(null);
      setDraftState({ mode: 'none', point: null, line: [], relocating: false });
      reshapeDragSnapshotRef.current = null;
      setReshapeHistory([]);
      if (nextKind === 'cat_bo' || nextKind === 'tach') {
        setProposalMode('cut_line');
        setReshapeParts(null);
        setReshapeChangeCount(0);
      } else if (nextKind === 'noi_dai') {
        setProposalMode('extend_line');
        setReshapeParts(null);
        setReshapeChangeCount(0);
      } else if (nextKind === 'gop') {
        setProposalMode('merge_line');
        setReshapeParts(null);
        setReshapeChangeCount(0);
      } else if (nextKind === 'nan_chinh') {
        setProposalMode('reshape_line');
        setReshapeParts(extractLineParts(activeBaseGeometry));
        setReshapeChangeCount(0);
        syncMapBounds();
      } else {
        setProposalMode('none');
        setReshapeParts(null);
        setReshapeChangeCount(0);
      }
    },
    [lineEditKind, activeBaseGeometry, setProposalMode, syncMapBounds]
  );

  const handleConfirmLineTool = useCallback(
    (
      nextGeom: GeoJSON.Geometry,
      meta: { kind: LineEditKind; mergeTargetId?: number; tenDoan2?: string }
    ) => {
      setGeometryHistory((prev) => {
        const prevMeta = prev.length > 0 ? prev[prev.length - 1].meta : baseLineMeta;
        const nextMeta = {
          kind: meta.kind ?? prevMeta.kind,
          mergeTargetId: meta.mergeTargetId ?? prevMeta.mergeTargetId,
          tenDoan2: meta.tenDoan2 !== undefined ? meta.tenDoan2 : prevMeta.tenDoan2
        };
        return [...prev, { geometry: nextGeom, meta: nextMeta }];
      });
      resetEditToolState();
      setProposalMode('none');
      showTemporaryNotice('Đã xác nhận bước chỉnh sửa hình học. Có thể sửa tiếp hoặc Gửi đề xuất.');
    },
    [baseLineMeta, resetEditToolState, setProposalMode, showTemporaryNotice]
  );

  const removeReshapeVertex = useCallback(
    (pIdx: number, vIdx: number) => {
      const current = reshapePartsRef.current;
      if (current && current[pIdx] && current[pIdx].length <= 2) {
        showTemporaryNotice('Mỗi đoạn tuyến phải giữ tối thiểu 2 đỉnh.');
        return;
      }
      if (!current || !current[pIdx]) return;
      reshapeDragSnapshotRef.current = null;
      setReshapeHistory((prev) => [...prev, current]);
      setReshapeParts((prev) => {
        if (!prev || !prev[pIdx] || prev[pIdx].length <= 2) return prev;
        return prev.map((part, idx) =>
          idx === pIdx ? part.filter((_, j) => j !== vIdx) : part
        );
      });
      setReshapeChangeCount((c) => c + 1);
    },
    [showTemporaryNotice]
  );

  const handleInsertReshapeMidpoint = useCallback((pIdx: number, vIdx: number, pt: LngLat) => {
    const snap = reshapePartsRef.current;
    if (snap && snap[pIdx]) {
      reshapeDragSnapshotRef.current = null;
      setReshapeHistory((prev) => [...prev, snap]);
    }
    setReshapeParts((prev) => {
      if (!prev || !prev[pIdx]) return prev;
      return prev.map((part, idx) =>
        idx === pIdx ? [...part.slice(0, vIdx + 1), pt, ...part.slice(vIdx + 1)] : part
      );
    });
    setReshapeChangeCount((c) => c + 1);
  }, []);

  const handleMoveReshapeVertex = useCallback((pIdx: number, vIdx: number, pt: LngLat, commit: boolean) => {
    if (!reshapeDragSnapshotRef.current && reshapePartsRef.current) {
      reshapeDragSnapshotRef.current = reshapePartsRef.current;
    }
    setReshapeParts((prev) => {
      if (!prev || !prev[pIdx]) return prev;
      return prev.map((part, idx) =>
        idx === pIdx ? part.map((item, j) => (j === vIdx ? pt : item)) : part
      );
    });
    if (commit) {
      const snap = reshapeDragSnapshotRef.current ?? reshapePartsRef.current;
      reshapeDragSnapshotRef.current = null;
      if (snap) {
        setReshapeHistory((prev) => [...prev, snap]);
      }
      setReshapeChangeCount((c) => c + 1);
    }
  }, []);

  const handleUndoReshapeStep = useCallback(() => {
    reshapeDragSnapshotRef.current = null;
    if (reshapeHistory.length === 0) return;
    const lastSnapshot = reshapeHistory[reshapeHistory.length - 1];
    setReshapeParts(lastSnapshot);
    setReshapeHistory((prev) => prev.slice(0, -1));
    setReshapeChangeCount((c) => Math.max(0, c - 1));
  }, [reshapeHistory]);

  const handleResetRelocate = useCallback(() => {
    setDraftState({ mode: activeDraftKey, point: null, line: [], relocating: true });
  }, [activeDraftKey]);

  const handleResetReshape = useCallback(() => {
    reshapeDragSnapshotRef.current = null;
    setReshapeParts(extractLineParts(activeBaseGeometry));
    setReshapeHistory([]);
    setReshapeChangeCount(0);
  }, [activeBaseGeometry]);

  const handleUndoGeometryStep = useCallback(() => {
    setGeometryHistory((prev) => prev.slice(0, -1));
  }, []);

  const handleResetGeometry = useCallback(() => {
    setGeometryHistory([]);
    setBaseLineMeta({});
    setTenDoan2('');
    resetEditToolState();
    setProposalMode('none');
  }, [resetEditToolState, setProposalMode]);

  const handleUndoDraftVertex = useCallback(() => {
    setDraftState((prev) => ({
      mode: activeDraftKey,
      point: null,
      line: prev.mode === activeDraftKey ? prev.line.slice(0, -1) : [],
      relocating: false
    }));
  }, [activeDraftKey]);

  const handleClearToolDraft = useCallback(() => {
    setDraftState({ mode: activeDraftKey, point: null, line: [], relocating: false });
  }, [activeDraftKey]);

  const handleClearMergeTarget = useCallback(() => {
    setMergeTarget(null);
  }, []);

  const noop = useCallback(() => {}, []);

  const ribbonAction = useMemo(() => {
    if (measureMode !== 'none') {
      const hasPoints = measurePoints.length > 0;
      return {
        canUndo: hasPoints,
        canClear: hasPoints,
        undoTitle: 'Hoàn tác điểm đo vừa chấm',
        clearTitle: 'Xóa kết quả đo',
        onUndo: handleMeasureUndo,
        onClear: clearMeasureState
      };
    }

    if (moduleMode === 'places' && isPlaceEditMode && ROLE_META[userRole].canEdit) {
      if (proposalMode === 'add_point') {
        const hasPt = draftPoint !== null;
        return {
          canUndo: hasPt,
          canClear: hasPt,
          undoTitle: 'Hoàn tác điểm vừa chấm',
          clearTitle: 'Xóa điểm vừa chấm',
          onUndo: handleClearToolDraft,
          onClear: handleClearToolDraft
        };
      }
      if (proposalMode === 'add_line') {
        const hasVertices = draftLine.length > 0;
        return {
          canUndo: hasVertices,
          canClear: hasVertices,
          undoTitle: 'Hoàn tác đỉnh vừa vẽ',
          clearTitle: 'Xóa nét vẽ tuyến',
          onUndo: handleUndoDraftVertex,
          onClear: handleClearToolDraft
        };
      }
      if (targetGeomKind === 'point' && isRelocating) {
        const hasPt = draftPoint !== null;
        return {
          canUndo: hasPt,
          canClear: hasPt,
          undoTitle: 'Hoàn tác vị trí vừa dời',
          clearTitle: 'Đặt lại vị trí điểm ban đầu',
          onUndo: handleResetRelocate,
          onClear: handleResetRelocate
        };
      }
      if (targetGeomKind === 'line' && lineEditKind === 'nan_chinh') {
        return {
          canUndo: reshapeHistory.length > 0,
          canClear: reshapeChangeCount > 0,
          undoTitle: 'Hoàn tác thao tác nắn đỉnh vừa rồi',
          clearTitle: 'Đặt lại toàn bộ thao tác nắn đỉnh',
          onUndo: handleUndoReshapeStep,
          onClear: handleResetReshape
        };
      }
      if (targetGeomKind === 'line' && lineEditKind === 'noi_dai') {
        const hasVertices = draftLine.length > 0;
        return {
          canUndo: hasVertices,
          canClear: hasVertices,
          undoTitle: 'Hoàn tác đỉnh nối vừa chấm',
          clearTitle: 'Xóa nét nối để vẽ lại',
          onUndo: handleUndoDraftVertex,
          onClear: handleClearToolDraft
        };
      }
      if (targetGeomKind === 'line' && (lineEditKind === 'cat_bo' || lineEditKind === 'tach')) {
        const hasPt = draftPoint !== null;
        return {
          canUndo: hasPt,
          canClear: hasPt,
          undoTitle: 'Bỏ điểm cắt vừa chọn',
          clearTitle: 'Xóa điểm cắt để chọn lại',
          onUndo: handleClearToolDraft,
          onClear: handleClearToolDraft
        };
      }
      if (targetGeomKind === 'line' && lineEditKind === 'gop') {
        const hasMerge = mergeTarget !== null;
        return {
          canUndo: hasMerge,
          canClear: hasMerge,
          undoTitle: 'Bỏ tuyến gộp vừa chọn',
          clearTitle: 'Xóa tuyến gộp để chọn lại',
          onUndo: handleClearMergeTarget,
          onClear: handleClearMergeTarget
        };
      }
      if (targetGeomKind === 'line' && lineEditKind === null && geometryHistory.length > 0) {
        return {
          canUndo: true,
          canClear: true,
          undoTitle: `Hoàn tác bước sửa hình học (còn ${geometryHistory.length} bước)`,
          clearTitle: 'Khôi phục tuyến về hình học gốc',
          onUndo: handleUndoGeometryStep,
          onClear: handleResetGeometry
        };
      }
    }

    return {
      canUndo: false,
      canClear: false,
      undoTitle: 'Hoàn tác thao tác vừa rồi',
      clearTitle: 'Xóa thao tác hiện tại',
      onUndo: noop,
      onClear: noop
    };
  }, [
    measureMode,
    measurePoints.length,
    handleMeasureUndo,
    clearMeasureState,
    moduleMode,
    isPlaceEditMode,
    userRole,
    proposalMode,
    draftPoint,
    draftLine.length,
    targetGeomKind,
    isRelocating,
    lineEditKind,
    reshapeHistory.length,
    reshapeChangeCount,
    mergeTarget,
    geometryHistory.length,
    handleClearToolDraft,
    handleUndoDraftVertex,
    handleResetRelocate,
    handleUndoReshapeStep,
    handleResetReshape,
    handleClearMergeTarget,
    handleUndoGeometryStep,
    handleResetGeometry,
    noop
  ]);

  // Cập nhật trực tiếp DOM để tránh re-render MainMap và vòng lặp setProps() của react-map-gl khi đang zoom 3D
  const updateZoomBadge = useCallback((rawZoom: number) => {
    const rounded = Number(rawZoom.toFixed(1));
    if (zoomBadgeRef.current) {
      zoomBadgeRef.current.textContent = `Z ${rounded.toFixed(1)}`;
    }
    return rounded;
  }, []);

  const syncZoom = useCallback(
    (rawZoom: number) => {
      const rounded = updateZoomBadge(rawZoom);
      if (rounded !== lastSyncedZoomRef.current) {
        lastSyncedZoomRef.current = rounded;
        setMapZoom(rounded);
      }
    },
    [updateZoomBadge, setMapZoom]
  );

  useEffect(() => {
    if (userRole !== 'quan_tri' || !zoomBadgeRef.current) return;
    const z = mapRef.current?.getMap()?.getZoom() ?? lastSyncedZoomRef.current;
    zoomBadgeRef.current.textContent = `Z ${Number(z.toFixed(1)).toFixed(1)}`;
  }, [userRole, mapLoaded]);

  const showProposalModal =
    moduleMode === 'places'
    && isPlaceEditMode
    && (proposalMode === 'add_point' || proposalMode === 'add_line' || Boolean(selectedPlaceFeature) || Boolean(liveEditingProposal));
  const hasFocusPlaceCard = Boolean(
    focusPlaceTarget && !selectedPlaceFeature && !visibleInspectedPoint && !coordJumpTarget && !visibleSelectedZone
  );
  const hasProposalDetailCard = Boolean(moduleMode === 'places' && liveSelectedProposal && !liveEditingProposal);
  const hasBatchPickedCard = Boolean(batchPreview && batchPickedFeature && !liveSelectedProposal);
  const canViewPlaceTable = Boolean(
    authToken && (userRole === 'dia_chinh' || userRole === 'bien_tap' || userRole === 'quan_ly' || userRole === 'quan_tri')
  );
  const hasPlaceListDrawer = Boolean(moduleMode === 'places' && placeTableLayer && canViewPlaceTable);
  const hasElevationProfile = measureMode === 'profile' && measurePoints.length >= 2;
  const showCompassWidget = true;

  const updateCompassBearing = useCallback((bearing: number) => {
    compassRef.current?.updateBearing(bearing);
  }, []);

  useEffect(() => {
    if (!showCompassWidget) return;
    const bearing = mapRef.current?.getMap()?.getBearing() ?? 0;
    updateCompassBearing(bearing);
  }, [mapLoaded, showCompassWidget, updateCompassBearing]);

  const handleMapLoad = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (map) {
      if (typeof map.setCenterClampedToGround === 'function') {
        map.setCenterClampedToGround(false);
      }
      syncZoom(map.getZoom());
      syncMapBounds();
    }
    setMapLoaded(true);
  }, [syncZoom, syncMapBounds]);

  const leftClearCls = isSidebarCollapsed
    ? 'left-3 sm:left-4'
    : 'left-3 sm:left-4 md:left-[376px]';

  return (
    <main className="relative w-full h-full bg-slate-200">
      {/* Lớp phủ flex 2 tầng: tránh thanh pill trên cùng và cột kính mờ bên trái */}
      <div
        className={`pointer-events-none absolute inset-0 z-20 flex flex-col pt-[68px] sm:pt-[72px] pb-3 sm:pb-4 pr-3 sm:pr-4 gap-2 overflow-hidden transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isSidebarCollapsed ? 'pl-3 sm:pl-4' : 'pl-3 sm:pl-4 md:pl-[376px]'
        }`}
      >
        <div className="w-full flex flex-col items-end gap-2 shrink-0 pr-11 sm:pr-12 empty:hidden">
          <ToolsRibbon
            canUndo={ribbonAction.canUndo}
            canClear={ribbonAction.canClear}
            undoTitle={ribbonAction.undoTitle}
            clearTitle={ribbonAction.clearTitle}
            onUndo={ribbonAction.onUndo}
            onClear={ribbonAction.onClear}
            onClearEditDraft={resetAllEditState}
          />
          <EditToolbar
            targetGeomKind={targetGeomKind}
            targetTable={(activeTargetTable || null) as PlaceGroup | null}
            effectiveGeometry={activeBaseGeometry}
            lineEditKind={lineEditKind}
            onSelectLineTool={handleSelectLineTool}
            isRelocating={isRelocating}
            onToggleRelocate={() =>
              setDraftState((prev) => ({
                mode: activeDraftKey,
                point: prev.mode === activeDraftKey ? prev.point : null,
                line: prev.mode === activeDraftKey ? prev.line : [],
                relocating: prev.mode === activeDraftKey ? !prev.relocating : true
              }))
            }
            onResetRelocate={handleResetRelocate}
            draftPoint={draftPoint}
            draftLine={draftLine}
            mergeTarget={mergeTarget}
            onClearMergeTarget={handleClearMergeTarget}
            keepPart={keepPart}
            onChangeKeepPart={setKeepPart}
            tenDoan2={tenDoan2}
            onChangeTenDoan2={setTenDoan2}
            reshapeGeometry={reshapeGeometry}
            reshapeChangeCount={reshapeChangeCount}
            reshapeTooManyVertices={visibleReshapeHandles.tooMany ? visibleReshapeHandles.totalInView : 0}
            onResetReshape={handleResetReshape}
            editStepCount={geometryHistory.length}
            onConfirmLineTool={handleConfirmLineTool}
            onUndoGeometryStep={handleUndoGeometryStep}
            onResetGeometry={handleResetGeometry}
            onUndoVertex={handleUndoDraftVertex}
            onClearToolDraft={handleClearToolDraft}
            onClearAllDraft={resetAllEditState}
          />
          <MeasureToolbar
            measurePoints={measurePoints}
            onChangeMode={handleSelectMeasureMode}
            onUndo={handleMeasureUndo}
            onClear={clearMeasureState}
            onClose={() => {
              clearMeasureState();
              setMeasureMode('none');
            }}
          />
      {batchPreview && (
        <BatchPreviewBar
          batch={batchPreview.meta}
          userRole={userRole}
          proposalCount={visibleProposals.length}
          batchFeatureCount={Array.isArray(batchPreview.geojson?.features) ? batchPreview.geojson.features.length : 0}
          showBaseLayer={showBatchBaseLayer}
          showProposalLayer={showBatchProposalLayer}
          showBatchLayer={showBatchSubmittedLayer}
          onToggleBaseLayer={() => {
            const next = !showBatchBaseLayer;
            setShowBatchBaseLayer(next);
            setActivePlaceGroups(next ? [batchPreview.meta.source_table] : []);
          }}
          onToggleProposalLayer={() => setShowBatchProposalLayer((v) => !v)}
          onToggleBatchLayer={() => setShowBatchSubmittedLayer((v) => !v)}
          onStepProposal={(delta) => {
            if (visibleProposals.length === 0) return;
            const curIdx = selectedProposal
              ? visibleProposals.findIndex((p) => p.id === selectedProposal.id && p.kind === selectedProposal.kind)
              : -1;
            const nextIdx =
              curIdx < 0
                ? (delta > 0 ? 0 : visibleProposals.length - 1)
                : (curIdx + delta + visibleProposals.length) % visibleProposals.length;
            setBatchPickedFeature(null);
            setSelectedProposal(visibleProposals[nextIdx]);
          }}
          onApprove={async () => {
            if (!authToken) return;
            try {
              const res = await fetch(apiUrl(`/api/admin/import/batches/${batchPreview.meta.id}/approve`), {
                method: 'POST',
                headers: { Authorization: `Bearer ${authToken}` }
              });
              const data = (await res.json().catch(() => ({}))) as {
                error?: string;
                previous_count?: number;
                inserted_count?: number;
                nguoi_duyet?: string;
                ngay_duyet?: string;
                archived_proposals_count?: number;
              };
              if (res.status === 401) {
                setSessionNotice(data.error || 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.');
                logout(false);
                return;
              }
              if (!res.ok) {
                showTemporaryNotice(data.error || 'Phê duyệt lô thất bại.');
                return;
              }
              setBatchPreview((prev) => (prev ? {
                ...prev,
                meta: {
                  ...prev.meta,
                  trang_thai: 'da_duyet',
                  nguoi_duyet: data.nguoi_duyet || authUser?.ho_ten || prev.meta.nguoi_duyet,
                  ngay_duyet: data.ngay_duyet || new Date().toISOString()
                }
              } : null));
              setPlaceTileVersion((v) => v + 1);
              fetchDataStatus();
              fetchProposals();
              try { window.localStorage.setItem('webgis_portal_sync', String(Date.now())); } catch { /* ignore */ }
              const archivedNote = data.archived_proposals_count
                ? `, tự động chuyển ${data.archived_proposals_count} đề xuất sang Đã xử lý`
                : '';
              showTemporaryNotice(
                `Dữ liệu đã được phê duyệt và cập nhật (${data.previous_count ?? 0} → ${data.inserted_count ?? 0} dòng), đã xóa file tạm${archivedNote}.`
              );
            } catch {
              showTemporaryNotice('Không thể kết nối máy chủ khi phê duyệt lô.');
            }
          }}
          onReject={async (reason) => {
            if (!authToken) return;
            try {
              const res = await fetch(apiUrl(`/api/admin/import/batches/${batchPreview.meta.id}/reject`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                body: JSON.stringify({ ly_do_tu_choi: reason })
              });
              const data = (await res.json().catch(() => ({}))) as {
                error?: string;
                data?: { nguoi_duyet?: string; ngay_duyet?: string };
              };
              if (res.status === 401) {
                setSessionNotice(data.error || 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.');
                logout(false);
                return;
              }
              if (!res.ok) {
                showTemporaryNotice(data.error || 'Từ chối lô thất bại.');
                return;
              }
              setBatchPreview((prev) => (prev ? {
                ...prev,
                meta: {
                  ...prev.meta,
                  trang_thai: 'tu_choi',
                  ly_do_tu_choi: reason,
                  nguoi_duyet: data.data?.nguoi_duyet || authUser?.ho_ten || prev.meta.nguoi_duyet,
                  ngay_duyet: data.data?.ngay_duyet || new Date().toISOString()
                }
              } : null));
              try { window.localStorage.setItem('webgis_portal_sync', String(Date.now())); } catch { /* ignore */ }
              showTemporaryNotice(`Đã từ chối lô #${batchPreview.meta.id}.`);
            } catch {
              showTemporaryNotice('Không thể kết nối máy chủ khi từ chối lô.');
            }
          }}
          onExit={() => {
            setBatchPreview(null);
            setBatchPickedFeature(null);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('preview_batch');
              window.history.replaceState({}, '', url.toString());
            }
          }}
        />
      )}
          {visibleOutsideNotice && (
            <div className="pointer-events-none bg-[#0f172a]/90 text-white px-3.5 py-2 rounded-lg shadow-md text-xs font-medium max-w-full text-center">
              {visibleOutsideNotice}
            </div>
          )}
          {webglError && (
            <div className="pointer-events-auto max-w-md bg-amber-50 border border-amber-300 text-amber-950 px-3.5 py-2.5 rounded-xl shadow-lg text-xs flex items-start gap-2">
              <span className="flex-1">{webglError}</span>
              <button
                type="button"
                onClick={() => setWebglError(null)}
                className="p-0.5 rounded hover:bg-amber-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 flex items-stretch justify-between gap-2">
          <div className="min-w-0 flex-1" />
          <div className="flex flex-col items-end gap-2 min-h-0 max-h-full pr-11 sm:pr-12 pb-6">
            <div className="pointer-events-auto flex flex-col min-h-0 max-h-full">
              <Terrain3DPanel />
            </div>

            {moduleMode === 'places' && isProposalListOpen && showMyProposals && canViewPlaceTable && (
              <ProposalListPopup onClose={() => setProposalListOpen(false)} />
            )}

            {hasProposalDetailCard && liveSelectedProposal && (
              <ProposalDetailCard
                key={`${liveSelectedProposal.kind}-${liveSelectedProposal.id}`}
                proposal={liveSelectedProposal}
                userRole={userRole}
                authToken={authToken}
                onEdit={() => {
                  const dm = liveSelectedProposal.du_lieu_moi;
                  const rawKind = typeof dm?.kieu_chinh_sua === 'string' ? (dm.kieu_chinh_sua as LineEditKind) : undefined;
                  const rawMerge =
                    dm?.tuyen_gop_id !== undefined && dm?.tuyen_gop_id !== null && String(dm.tuyen_gop_id) !== ''
                      ? Number(dm.tuyen_gop_id)
                      : undefined;
                  const rawTen2 = typeof dm?.ten_doan_2 === 'string' ? dm.ten_doan_2 : '';
                  setIsPlaceEditMode(true);
                  setProposalMode('none');
                  setSelectedPlaceFeature(null);
                  resetEditToolState();
                  setGeometryHistory([]);
                  setProposalAction(liveSelectedProposal.loai_thao_tac);
                  setBaseLineMeta({
                    kind: rawKind,
                    mergeTargetId: Number.isFinite(rawMerge) ? rawMerge : undefined,
                    tenDoan2: rawTen2 || undefined
                  });
                  setTenDoan2(rawTen2);
                  setEditingProposal(liveSelectedProposal);
                }}
                onUpdated={(info) => {
                  try { window.localStorage.setItem('webgis_portal_sync', String(Date.now())); } catch { /* ignore */ }
                  if (info?.status === 'tu_choi' || info?.archived) {
                    setSelectedProposal(null);
                    if (typeof window !== 'undefined') {
                      const url = new URL(window.location.href);
                      if (url.searchParams.has('proposal_id') || url.searchParams.has('proposal_kind')) {
                        url.searchParams.delete('proposal_id');
                        url.searchParams.delete('proposal_kind');
                        window.history.replaceState({}, '', url.toString());
                      }
                    }
                    fetchProposals();
                    showTemporaryNotice('Đã từ chối đề xuất và chuyển vào lịch sử rà soát.');
                    return;
                  }
                  fetchProposals();
                  showTemporaryNotice('Đã tiếp thu đề xuất.');
                }}
                onDeleted={() => {
                  setSelectedProposal(null);
                  fetchProposals();
                }}
                onClose={() => setSelectedProposal(null)}
              />
            )}

            {visibleInspectedPoint && !showProposalModal && (
              <div
                className="ui-slide-down pointer-events-auto w-[290px] sm:w-[318px] min-h-0 flex flex-col bg-white border border-slate-200 rounded-xl shadow-lg text-[#1e293b] overflow-hidden"
                onMouseEnter={(e) => e.stopPropagation()}
                onMouseMove={(e) => e.stopPropagation()}
              >
            <div className="flex items-center justify-between bg-[#f1f5f9]/90 border-b border-[#e6ebf1] shrink-0">
              <button
                type="button"
                onClick={() => setInspectCardExpanded((v) => !v)}
                className="flex-1 min-w-0 px-3 py-2 flex items-center justify-between gap-2 text-[13px] font-semibold text-[#1e293b] hover:bg-[#f1f5f9] text-left"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-4 h-4 text-[#059669] shrink-0" />
                  <span className="truncate">Thông tin địa danh, địa hình</span>
                </span>
                {inspectCardExpanded ? (
                  <ChevronUp className="w-4 h-4 text-[#334155] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#334155] shrink-0" />
                )}
              </button>
              <button
                type="button"
                title="Đóng và bỏ ghim"
                onClick={() => setInspectedPoint(null)}
                className="px-2.5 py-2 text-[#334155] hover:text-[#1e293b] hover:bg-[#f1f5f9] border-l border-[#e6ebf1]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {inspectCardExpanded && (
              <div className="p-2.5 space-y-2 overflow-y-auto min-h-0">
                {visibleInspectedPoint.placeInfo && (() => {
                  const pInfo = visibleInspectedPoint.placeInfo;
                  const props = pInfo.properties;
                  const meta = PLACE_LAYER_META[pInfo.source_table];
                  const newName = typeof props.tendiadanh === 'string' ? props.tendiadanh.trim() : '';
                  const oldName = typeof props.tt_diadanh === 'string' ? props.tt_diadanh.trim() : '';
                  const generic = typeof props.danhtuchung === 'string' ? props.danhtuchung.trim() : '';
                  const code = typeof props.madoituong === 'string' ? props.madoituong.trim() : '';
                  const note = typeof props.ghichu === 'string' ? props.ghichu.trim() : '';
                  return (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/75 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f172a]/25"
                            style={{ backgroundColor: meta.color }}
                          />
                          {meta.label}
                        </span>
                        <span className="font-mono text-[11px] text-amber-800">#{pInfo.id}</span>
                      </div>
                      <p className="text-[14px] font-semibold text-[#1e293b] leading-snug">
                        {newName || '(Không tên)'}
                      </p>
                      {oldName && oldName !== newName && (
                        <p className="text-[11.5px] text-[#334155]">
                          Tên cũ: <span className="font-medium text-[#1e293b]">{oldName}</span>
                        </p>
                      )}
                      {(generic || code) && (
                        <p className="text-[11.5px] text-[#334155]">
                          {generic && <span>Loại: <strong className="text-[#1e293b]">{generic}</strong></span>}
                          {generic && code && ' · '}
                          {code && <span>Mã: <span className="font-mono">{code}</span></span>}
                        </p>
                      )}
                      {note && <p className="text-[11.5px] text-[#334155] italic">Ghi chú: {note}</p>}
                    </div>
                  );
                })()}

                {!visibleInspectedPoint.placeInfo && visibleInspectedPoint.placePublicPreview && (() => {
                  const pv = visibleInspectedPoint.placePublicPreview;
                  const meta = PLACE_LAYER_META[pv.source_table];
                  return (
                    <div className="rounded-lg border border-[#e6ebf1] bg-[#f8fafc] p-2.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#059669]">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f172a]/25"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span>{meta.label}</span>
                      </div>
                      <p className="text-[14px] font-semibold text-[#1e293b] leading-snug">{pv.ten}</p>
                      <p className="text-[11.5px] text-[#334155] italic">
                        Đăng nhập để xem đầy đủ thuộc tính chi tiết địa danh.
                      </p>
                    </div>
                  );
                })()}

                {visibleInspectedPoint.communeName && (
                  <p className="text-[13px] font-semibold text-slate-900 border-b border-slate-100 pb-1.5">
                    {visibleInspectedPoint.communeName}
                  </p>
                )}

                <div className="rounded-lg bg-[#f8fafc] border border-[#e6ebf1] divide-y divide-[#e2e8f0]/70 text-xs">
                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#334155]">Độ cao</span>
                    <strong className="font-medium text-slate-900 tabular-nums">
                      {visibleInspectedPoint.elevationM !== null
                        ? `${visibleInspectedPoint.elevationM.toLocaleString('vi-VN', {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1
                          })} m`
                        : '—'}
                    </strong>
                  </div>

                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#334155]">Độ dốc</span>
                    <strong className="font-medium text-slate-900 text-right tabular-nums">
                      {visibleInspectedPoint.slopeDeg !== null
                        ? `${visibleInspectedPoint.slopeDeg.toLocaleString('vi-VN', {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1
                          })}°`
                        : '—'}
                      {visibleInspectedPoint.slopeClass ? ` (${visibleInspectedPoint.slopeClass})` : ''}
                    </strong>
                  </div>

                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#334155]">Hướng sườn</span>
                    <strong className="font-medium text-slate-900 text-right tabular-nums">
                      {visibleInspectedPoint.aspectDeg !== null
                        ? `${visibleInspectedPoint.aspectDeg.toLocaleString('vi-VN', {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1
                          })}° · ${visibleInspectedPoint.aspectDirection || ''}`
                        : visibleInspectedPoint.aspectDirection || '—'}
                    </strong>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 bg-[#f8fafc] border border-[#e6ebf1]/70 rounded-lg px-2.5 py-1.5">
                    <div className="min-w-0">
                      <span className="text-[11px] font-medium text-slate-600 mr-1.5">DD</span>
                      <span className="font-sans tabular-nums font-medium text-xs text-slate-900 select-all">
                        {formatCoordDD(visibleInspectedPoint.lat, visibleInspectedPoint.lng)}
                      </span>
                    </div>
                    <button
                      type="button"
                      title="Sao chép tọa độ DD"
                      onClick={() =>
                        handleCopyCoord(formatCoordDD(visibleInspectedPoint.lat, visibleInspectedPoint.lng), 'dd')
                      }
                      className="p-1.5 rounded-md hover:bg-[#e2e8f0]/70 text-[#059669] shrink-0"
                    >
                      {copiedCoordKind === 'dd' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-[#f8fafc] border border-[#e6ebf1]/70 rounded-lg px-2.5 py-1.5">
                    <div className="min-w-0">
                      <span className="text-[11px] font-medium text-slate-600 mr-1.5">DMS</span>
                      <span className="font-sans tabular-nums font-medium text-xs text-slate-900 select-all">
                        {formatCoordDMS(visibleInspectedPoint.lat, visibleInspectedPoint.lng)}
                      </span>
                    </div>
                    <button
                      type="button"
                      title="Sao chép tọa độ DMS"
                      onClick={() =>
                        handleCopyCoord(formatCoordDMS(visibleInspectedPoint.lat, visibleInspectedPoint.lng), 'dms')
                      }
                      className="p-1.5 rounded-md hover:bg-[#e2e8f0]/70 text-[#059669] shrink-0"
                    >
                      {copiedCoordKind === 'dms' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            )}
              </div>
            )}
          </div>
        </div>
      </div>

      {hasElevationProfile && (
        <ElevationProfileCard
          points={measurePoints}
          onHoverSample={setHoverProfileSample}
          onSelectSample={handleSelectProfileSample}
          onExtremesChange={setProfileExtremes}
          onClose={() => {
            clearMeasureState();
            setMeasureMode('none');
          }}
        />
      )}

      {(visibleSelectedZone || coordJumpTarget) && (
        <div
          className={`pointer-events-none absolute bottom-10 ${leftClearCls} z-20 flex flex-col items-start gap-2 transition-[left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]`}
          onMouseEnter={(e) => e.stopPropagation()}
          onMouseMove={(e) => e.stopPropagation()}
        >
          {visibleSelectedZone && (
            <div className="pointer-events-auto w-[290px] sm:w-[320px] max-h-[70vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-lg text-xs text-[#1e293b] overflow-hidden">
              <div
                className={`flex items-center justify-between border-b shrink-0 ${
                  visibleSelectedZone.kind === 'loss'
                    ? 'bg-red-50/95 border-red-100'
                    : 'bg-cyan-50/95 border-cyan-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setZoneCardExpanded((v) => !v)}
                  className="flex-1 min-w-0 px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-black/[0.03] transition-colors"
                >
                  <span className="flex items-center gap-1.5 font-semibold min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: visibleSelectedZone.kind === 'loss' ? '#dc2626' : '#0891b2'
                      }}
                    />
                    <span className="truncate">
                      {visibleSelectedZone.kind === 'loss'
                        ? visibleSelectedZone.mode === 'cumulative'
                          ? 'Rừng mất tích lũy'
                          : 'Khoảnh rừng bị mất'
                        : visibleSelectedZone.mode === 'cumulative'
                          ? 'Rừng bổ sung tích lũy'
                          : 'Khoảnh trồng/tăng rừng'}
                    </span>
                  </span>
                  {zoneCardExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#334155] shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-[#334155] shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedZone(null);
                    setBufferRadiusKm(0);
                    setBufferState({ key: '', result: null });
                    setActiveBufferGroup('all');
                    setHighlightedBufferPlace(null);
                  }}
                  title="Đóng"
                  className="px-2.5 py-2 text-[#334155] hover:text-[#1e293b] hover:bg-black/[0.04] border-l border-[#e6ebf1]/70 transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {zoneCardExpanded && (
                <div className="p-3 space-y-2 overflow-y-auto min-h-0">
                  {visibleSelectedZone.commune?.ten_xa && (
                    <p className="text-[11px] font-semibold text-[#059669]">
                      {visibleSelectedZone.commune.ten_xa}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-3 text-[11px]">
                    <span className="text-[#334155]">Giai đoạn</span>
                    <span className="px-2 py-0.5 rounded-md bg-[#f8fafc] border border-[#e6ebf1] font-semibold text-[#1e293b] tabular-nums">
                      {visibleSelectedZone.from} → {visibleSelectedZone.to}
                    </span>
                  </div>

                  <div className="pt-1.5 border-t border-[#f1f5f9] flex items-baseline justify-between gap-3">
                    <span className="text-[11px] text-[#334155]">Diện tích</span>
                    <div className="text-right tabular-nums">
                      <strong className={`text-sm font-semibold ${visibleSelectedZone.kind === 'loss' ? 'text-red-700' : 'text-cyan-700'}`}>
                        {visibleSelectedZone.areaHa.toLocaleString('vi-VN')} ha
                      </strong>
                      <span className="block text-[11px] text-[#334155]">
                        ({Math.round(visibleSelectedZone.areaHa * 10000).toLocaleString('vi-VN')} m²)
                      </span>
                    </div>
                  </div>

                  {visibleSelectedZone.terrain && (visibleSelectedZone.terrain.dominant_elev_band || visibleSelectedZone.terrain.dominant_slope_band) && (
                    <div className="pt-1.5 border-t border-[#f1f5f9] space-y-0.5 text-[11px] text-[#334155]">
                      <p>
                        Địa hình chủ đạo:{' '}
                        <strong className="text-[#1e293b]">
                          {[
                            visibleSelectedZone.terrain.dominant_elev_band,
                            visibleSelectedZone.terrain.dominant_slope_band
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </strong>
                      </p>
                    </div>
                  )}

                  {/* Thanh kéo vùng đệm tròn (Buffer 0–10 km) lấy từ tâm khoảnh */}
                  <div className="pt-2 border-t border-[#f1f5f9] space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#1e293b]">Vùng đệm địa danh</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[#059669] tabular-nums">
                          {bufferRadiusKm > 0 ? `${bufferRadiusKm.toLocaleString('vi-VN')} km` : 'Tắt'}
                        </span>
                        {bufferRadiusKm > 0 && (
                          <button
                            type="button"
                            onClick={handleFitBufferCircle}
                            className="px-1.5 py-0.5 rounded border border-[#047857]/30 bg-[#f1f5f9] text-[#059669] text-[11px] font-medium hover:bg-[#e2e8f0]"
                          >
                            Vừa vòng
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={0.5}
                      value={bufferRadiusKm}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setBufferRadiusKm(next);
                        if (next <= 0) {
                          setActiveBufferGroup('all');
                          setHighlightedBufferPlace(null);
                        }
                      }}
                      className="w-full accent-[#059669]"
                    />

                    <div className="grid grid-cols-4 gap-1 text-[11px]">
                      {[0, 2, 5, 10].map((km) => (
                        <button
                          key={km}
                          type="button"
                          onClick={() => {
                            setBufferRadiusKm(km);
                            if (km <= 0) {
                              setActiveBufferGroup('all');
                              setHighlightedBufferPlace(null);
                            }
                          }}
                          className={`py-0.5 rounded border font-medium tabular-nums transition-colors ${
                            bufferRadiusKm === km
                              ? 'bg-[#059669] border-[#047857] text-white'
                              : 'bg-white border-[#e6ebf1] text-[#334155] hover:bg-[#f8fafc]'
                          }`}
                        >
                          {km === 0 ? 'Tắt' : `${km} km`}
                        </button>
                      ))}
                    </div>

                    {bufferRadiusKm > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {bufferLoading ? (
                          <p className="text-[11px] text-[#334155]">Đang quét địa danh trong {bufferRadiusKm.toLocaleString('vi-VN')} km…</p>
                        ) : !bufferResult || bufferResult.total === 0 ? (
                          <p className="text-[11px] text-[#334155]">
                            Không có điểm/tuyến địa danh (<span className="font-mono">tendiadanh</span>) trong {bufferRadiusKm.toLocaleString('vi-VN')} km.
                          </p>
                        ) : (
                          <>
                            <p className="text-[11px] text-[#334155]">
                              Tìm thấy <strong className="text-[#1e293b] tabular-nums">{bufferResult.total.toLocaleString('vi-VN')}</strong> địa danh trong {bufferRadiusKm.toLocaleString('vi-VN')} km
                            </p>

                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={() => setActiveBufferGroup('all')}
                                className={`px-1.5 py-0.5 rounded-full border text-[11px] font-medium tabular-nums ${
                                  activeBufferGroup === 'all'
                                    ? 'bg-[#059669] border-[#047857] text-white'
                                    : 'bg-white border-[#e6ebf1] text-[#334155] hover:bg-[#f8fafc]'
                                }`}
                              >
                                Tất cả ({bufferResult.total})
                              </button>
                              {BUFFER_GROUP_ORDER.map((grp) => {
                                const cnt = bufferResult.groups[grp]?.total || 0;
                                if (cnt === 0) return null;
                                const active = activeBufferGroup === grp;
                                return (
                                  <button
                                    key={grp}
                                    type="button"
                                    onClick={() => setActiveBufferGroup(active ? 'all' : grp)}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[11px] font-medium tabular-nums ${
                                      active
                                        ? 'bg-[#f1f5f9] border-[#047857]/60 text-[#1e293b]'
                                        : 'bg-white border-[#e6ebf1] text-[#334155] hover:bg-[#f8fafc]'
                                    }`}
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full border border-slate-500/40 shrink-0"
                                      style={{ backgroundColor: PLACE_LAYER_META[grp].color }}
                                    />
                                    {BUFFER_GROUP_SHORT_LABEL[grp]} ({cnt})
                                  </button>
                                );
                              })}
                            </div>

                            <div className="max-h-44 overflow-y-auto rounded-lg border border-[#f1f5f9] divide-y divide-[#f1f5f9] bg-white">
                              {bufferItems.map((item) => {
                                const isActive =
                                  highlightedBufferPlace?.source_table === item.source_table
                                  && highlightedBufferPlace?.id === item.id;
                                return (
                                  <button
                                    key={`${item.source_table}-${item.id}`}
                                    type="button"
                                    onClick={() => setHighlightedBufferPlace(isActive ? null : item)}
                                    className={`w-full px-2 py-1.5 text-left flex items-center justify-between gap-2 text-[11px] transition-colors ${
                                      isActive ? 'bg-amber-50 text-amber-950 font-semibold' : 'hover:bg-[#f8fafc] text-[#1e293b]'
                                    }`}
                                  >
                                    <span className="inline-flex items-center gap-1.5 min-w-0">
                                      <span
                                        className="w-2 h-2 rounded-full border border-slate-500/40 shrink-0"
                                        style={{ backgroundColor: PLACE_LAYER_META[item.source_table].color }}
                                      />
                                      <span className="truncate">{item.name}</span>
                                    </span>
                                    <span className="text-[11px] text-[#334155] tabular-nums shrink-0">
                                      {formatBufferDistanceVi(item.distance_m)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5 pt-1">
                    {visibleSelectedZone.feature && (
                      <button
                        type="button"
                        onClick={() => setIsolateSelectedZone((v) => !v)}
                        className={`w-full py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                          isolateSelectedZone
                            ? 'border-[#047857]/40 bg-[#f1f5f9] text-[#059669] hover:bg-[#e2e8f0]'
                            : 'border-[#e6ebf1] bg-white text-[#334155] hover:bg-[#f8fafc]'
                        }`}
                      >
                        {isolateSelectedZone ? 'Hiện lại lớp rừng' : 'Chỉ xem khoảnh này'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const parts = [
                          `${visibleSelectedZone.kind === 'loss' ? 'Khoảnh mất rừng' : 'Khoảnh trồng/tăng rừng'} ${visibleSelectedZone.areaHa.toLocaleString('vi-VN')} ha (${visibleSelectedZone.from}→${visibleSelectedZone.to})`,
                          visibleSelectedZone.commune?.ten_xa || '',
                          visibleSelectedZone.terrain?.dominant_elev_band || visibleSelectedZone.terrain?.dominant_slope_band
                            ? [visibleSelectedZone.terrain.dominant_elev_band, visibleSelectedZone.terrain.dominant_slope_band].filter(Boolean).join(' · ')
                            : '',
                          bufferRadiusKm > 0 && bufferResult
                            ? `trong ${bufferRadiusKm.toLocaleString('vi-VN')} km có ${bufferResult.total} địa danh`
                            : '',
                          `(${formatCoordDD(visibleSelectedZone.lat, visibleSelectedZone.lng)})`
                        ].filter(Boolean);
                        handleCopyCoord(parts.join(' — '), 'zone');
                      }}
                      className="w-full py-1.5 px-2 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] hover:bg-[#f1f5f9] text-[#059669] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {copiedCoordKind === 'zone' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedCoordKind === 'zone' ? 'Đã chép mô tả thực địa' : 'Sao chép mô tả thực địa'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {coordJumpTarget && (
            <div className="pointer-events-auto bg-white border border-slate-200 rounded-xl shadow-lg px-3 py-2 flex items-center gap-2.5 text-xs max-w-[320px]">
              <MapPin className="w-4 h-4 text-[#dc2626] shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-mono font-semibold text-[#1e293b] truncate">{formatCoordDD(coordJumpTarget.lat, coordJumpTarget.lng)}</p>
                <p className="text-[11px] font-mono text-[#334155] truncate">
                  {formatCoordDMS(coordJumpTarget.lat, coordJumpTarget.lng)}
                </p>
              </div>
              <button
                type="button"
                title="Sao chép tọa độ"
                onClick={() => handleCopyCoord(formatCoordDD(coordJumpTarget.lat, coordJumpTarget.lng), 'dd')}
                className="p-1 rounded hover:bg-[#f1f5f9] text-[#059669]"
              >
                {copiedCoordKind === 'dd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setCoordJumpTarget(null)}
                title="Bỏ ghim tọa độ"
                className="p-0.5 rounded hover:bg-[#f1f5f9] text-[#334155]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {hasFocusPlaceCard && focusPlaceTarget && (
        <div className={`ui-pop-in absolute bottom-10 ${leftClearCls} z-20 bg-white border border-slate-200 rounded-2xl shadow-lg px-3 py-2 flex items-center gap-2.5 text-xs max-w-[300px] transition-[left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]`}>
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f172a]/25"
            style={{ backgroundColor: PLACE_LAYER_META[focusPlaceTarget.source_table].color }}
          />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[#1e293b] truncate">{focusPlaceTarget.ten}</p>
            <p className="text-[11px] text-[#334155] truncate">
              {PLACE_LAYER_META[focusPlaceTarget.source_table].label}
              {focusPlaceTarget.ten_xa ? ` · ${focusPlaceTarget.ten_xa}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setFocusPlaceTarget(null)}
            title="Bỏ ghim tìm kiếm"
            className="p-0.5 rounded hover:bg-[#f1f5f9] text-[#334155]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {showProposalModal && (
        <PlaceProposalModal
          key={
            liveEditingProposal
              ? `prop:${liveEditingProposal.kind}:${liveEditingProposal.id}`
              : proposalMode === 'add_point' || proposalMode === 'add_line'
                ? proposalMode
                : `edit:${selectedPlaceFeature?.source_table || ''}:${selectedPlaceFeature?.id || ''}`
          }
          mode={proposalMode === 'add_point' || proposalMode === 'add_line' ? proposalMode : 'view_edit'}
          action={
            proposalMode === 'add_point' || proposalMode === 'add_line'
              ? 'them'
              : liveEditingProposal
                ? liveEditingProposal.loai_thao_tac
                : proposalAction
          }
          onChangeAction={(nextAction) => {
            setProposalAction(nextAction);
            if (nextAction === 'xoa') {
              resetEditToolState();
              setProposalMode('none');
            }
          }}
          userRole={userRole}
          authToken={authToken}
          feature={selectedPlaceFeature}
          editingProposal={liveEditingProposal}
          workingGeometry={workingGeometry}
          editStepCount={geometryHistory.length}
          appliedLineMeta={appliedLineMeta}
          hasPendingLineTool={Boolean(targetGeomKind === 'line' && lineEditKind !== null)}
          draftPoint={draftPoint}
          draftLine={draftLine}
          onClearDraft={() => {
            resetEditToolState();
            setProposalMode('none');
          }}
          onSubmitted={() => {
            setShowMyProposals(true);
            fetchProposals();
            setGeometryHistory([]);
            setBaseLineMeta({});
            if (!liveEditingProposal) {
              setSelectedPlaceFeature(null);
              setProposalMode('none');
              resetAllEditState();
            }
          }}
          onClose={() => {
            setProposalMode('none');
            setSelectedPlaceFeature(null);
            setSelectedProposal(null);
            resetAllEditState();
          }}
        />
      )}

      {hasBatchPickedCard && batchPreview && batchPickedFeature && (
        <div
          className={`ui-pop-in absolute bottom-10 ${leftClearCls} z-30 w-[290px] bg-white border border-emerald-300 rounded-2xl shadow-lg px-3 py-2.5 text-xs text-[#1e293b] transition-[left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]`}
          onMouseEnter={(e) => e.stopPropagation()}
          onMouseMove={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Dữ liệu bên xử lý gửi (Lô #{batchPreview.meta.id})
            </span>
            <button
              type="button"
              onClick={() => setBatchPickedFeature(null)}
              className="p-0.5 rounded hover:bg-[#f1f5f9] text-[#334155]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[13px] font-semibold">{batchPickedFeature.name}</p>
          <p className="text-[11px] text-[#334155] mt-0.5">
            Bảng: <span className="font-mono text-[#1e293b]">{batchPreview.meta.source_table}</span>
            {batchPickedFeature.maXa ? ` · Mã xã: ${batchPickedFeature.maXa}` : ''}
          </p>
        </div>
      )}

      {hasPlaceListDrawer && placeTableLayer && (
        <PlaceListDrawer
          key={placeTableLayer}
          layer={placeTableLayer}
          onClose={() => setPlaceTableLayer(null)}
        />
      )}

      <div
        className="absolute top-[142px] right-[17px] z-20"
        onMouseEnter={(e) => e.stopPropagation()}
        onMouseMove={(e) => e.stopPropagation()}
      >
        <CompassControl
          ref={compassRef}
          getBearing={() => mapRef.current?.getMap()?.getBearing() ?? 0}
          setBearing={(b) => mapRef.current?.getMap()?.setBearing(b)}
          resetNorth={handleFitBounds}
        />
      </div>

      {userRole === 'quan_tri' && (
        <div
          ref={zoomBadgeRef}
          className="pointer-events-none absolute top-[181px] right-3 z-20 bg-white border border-slate-200 rounded-lg shadow-xs px-2 py-1 text-[11px] font-sans font-semibold text-slate-900 tabular-nums"
          title="Mức zoom bản đồ hiện tại"
        >
          Z 8.5
        </div>
      )}

      <MapGL
        ref={mapRef}
        initialViewState={INITIAL_VIEW_STATE}
        mapStyle={BASE_MAP_STYLE}
        maxZoom={19.5}
        maxPitch={isTerrain3D ? 68 : 0}
        touchPitch={isTerrain3D}
        interactiveLayerIds={interactiveLayers}
        onLoad={handleMapLoad}
        onError={(e) => {
          const msg = e?.error?.message || '';
          if (msg.toLowerCase().includes('webgl')) {
            setWebglError('Thiết bị này gặp lỗi WebGL khi dựng 3D. Hãy thử tắt 3D hoặc bật Tăng tốc phần cứng trong trình duyệt.');
          }
        }}
        onZoom={(e) => updateZoomBadge(e.viewState.zoom)}
        onZoomEnd={(e) => syncZoom(e.viewState.zoom)}
        onMove={(e) => updateCompassBearing(e.viewState.bearing)}
        onMoveEnd={() => {
          if (proposalMode === 'reshape_line') syncMapBounds();
        }}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        style={{ width: '100%', height: '100%' }}
      >
        <NavigationControl key={isTerrain3D ? 'nav-3d' : 'nav-2d'} position="top-right" showCompass={false} />

        {/* Hai nguồn DEM 'terrain-dem' (3D) và 'terrain-hillshade-src' (Đổ bóng) được quản lý tách biệt trong useEffect phía trên. */}

        {/* 3 nhóm lớp phủ raster đã chuẩn hóa (lazy-mount theo lớp đang chọn) */}
        {activeRasterLayer === 'elevation_bands' && (
          <Source
            id="elevation-bands-src"
            type="raster"
            tiles={[absApiUrl('/tiles/terrain-layer/elevation_bands/{z}/{x}/{y}.png?v=1')]}
            tileSize={256}
            minzoom={7}
            maxzoom={19}
            bounds={RASTER_BOUNDS}
          >
            <Layer
              id="elevation-bands-layer"
              type="raster"
              beforeId="raster-top-anchor"
              paint={{
                'raster-opacity': rasterOpacity,
                'raster-resampling': 'nearest',
                'raster-fade-duration': 0
              }}
            />
          </Source>
        )}

        {activeRasterLayer === 'slope' && (
          <Source
            id="slope-src"
            type="raster"
            tiles={[absApiUrl('/tiles/terrain-layer/slope/{z}/{x}/{y}.png?v=1')]}
            tileSize={256}
            minzoom={7}
            maxzoom={19}
            bounds={RASTER_BOUNDS}
          >
            <Layer
              id="slope-layer"
              type="raster"
              beforeId="raster-top-anchor"
              paint={{
                'raster-opacity': rasterOpacity,
                'raster-resampling': 'nearest',
                'raster-fade-duration': 0
              }}
            />
          </Source>
        )}

        {activeRasterLayer === 'forest' && (
          <Source
            id="forest-src"
            type="raster"
            tiles={[
              absApiUrl(`/tiles/forest-range/${comparePair.from}/${comparePair.to}/{z}/{x}/{y}.png?show=${forestChangeFilter}&v=9`)
            ]}
            tileSize={256}
            minzoom={7}
            maxzoom={19}
            bounds={RASTER_BOUNDS}
          >
            <Layer
              id="forest-layer"
              type="raster"
              beforeId="raster-top-anchor"
              paint={{
                'raster-opacity': isIsolatingZone ? 0 : rasterOpacity,
                'raster-resampling': 'nearest',
                'raster-fade-duration': 0
              }}
            />
          </Source>
        )}

        {showContours && (
          <Source
            id="contours-src"
            type="vector"
            tiles={[absApiUrl('/tiles/contours/{z}/{x}/{y}.pbf?v=3')]}
            minzoom={9}
            maxzoom={18}
          >
            <Layer
              id="contours-minor"
              type="line"
              source-layer="contours"
              beforeId="communes-top-anchor"
              minzoom={12}
              filter={['==', ['get', 'is_major'], false]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': baseMapKind === 'satellite' ? '#fde68a' : '#92400e',
                'line-width': 0.7,
                'line-opacity': baseMapKind === 'satellite' ? 0.42 : 0.38
              }}
            />
            <Layer
              id="contours-major"
              type="line"
              source-layer="contours"
              beforeId="communes-top-anchor"
              minzoom={9}
              filter={['==', ['get', 'is_major'], true]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': baseMapKind === 'satellite' ? '#fbbf24' : '#78350f',
                'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.9, 13, 1.5],
                'line-opacity': baseMapKind === 'satellite' ? 0.85 : 0.72
              }}
            />
            <Layer
              id="contours-major-lbl"
              type="symbol"
              source-layer="contour_labels"
              beforeId="communes-top-anchor"
              minzoom={9}
              layout={{
                'symbol-placement': 'point',
                'text-field': ['concat', ['to-string', ['get', 'elev']], ' m'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 13, 13],
                'text-padding': 8,
                'text-allow-overlap': false,
                'text-pitch-alignment': 'viewport',
                'text-rotation-alignment': 'viewport'
              }}
              paint={{
                'text-color': baseMapKind === 'satellite' ? '#fef08a' : '#451a03',
                'text-halo-color': baseMapKind === 'satellite' ? '#1c1917' : '#ffffff',
                'text-halo-width': 2.0,
                'text-halo-blur': 0.2
              }}
            />
          </Source>
        )}

        <Source
          id="communes-mvt-src"
          type="vector"
          tiles={[absApiUrl('/tiles/communes/{z}/{x}/{y}.pbf?v=1')]}
          minzoom={6}
          maxzoom={18}
          promoteId={{ communes: 'ma_xa' }}
        >
          <Layer
            id="communes-fill"
            type="fill"
            source-layer="communes"
            beforeId="communes-top-anchor"
            layout={{ visibility: showCommuneBorders ? 'visible' : 'none' }}
            paint={{
              'fill-color': '#10b981',
              'fill-opacity': [
                'case',
                ['boolean', ['feature-state', 'hover'], false],
                0.08,
                0.0
              ]
            }}
          />
          <Layer
            id="communes-line"
            type="line"
            source-layer="commune_borders"
            beforeId="communes-top-anchor"
            layout={{ visibility: showCommuneBorders ? 'visible' : 'none', 'line-join': 'round', 'line-cap': 'butt' }}
            paint={{
              'line-color': baseMapKind === 'satellite' ? '#f8fafc' : '#1e3a34',
              'line-width': baseMapKind === 'satellite' ? 1.5 : 1.15,
              'line-opacity': baseMapKind === 'satellite' ? 0.92 : 0.72,
              'line-dasharray': [6, 4]
            }}
          />
          <Layer
            id="communes-selected-line"
            type="line"
            source-layer="communes"
            beforeId="communes-top-anchor"
            filter={['==', ['get', 'ma_xa'], selectedCommuneId || '']}
            layout={{ visibility: showCommuneBorders ? 'visible' : 'none', 'line-join': 'round', 'line-cap': 'butt' }}
            paint={{
              'line-color': '#f59e0b',
              'line-width': 3.6,
              'line-opacity': 0.98,
              'line-dasharray': [4, 2.5]
            }}
          />
          <Layer
            id="commune-labels-layer"
            type="symbol"
            source-layer="commune_labels"
            beforeId="place-labels-top-anchor"
            minzoom={7.5}
            layout={{
              visibility: showCommuneBorders ? 'visible' : 'none',
              'text-field': ['get', 'ten_xa'],
              'text-font': ['Noto Sans Bold'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 11, 10, 12.5, 13, 14],
              'text-max-width': 8,
              'text-padding': 4,
              'text-allow-overlap': false,
              'text-pitch-alignment': 'viewport',
              'symbol-sort-key': ['case', ['==', ['get', 'ma_xa'], selectedCommuneId || ''], 0, 1]
            }}
            paint={{
              'text-color': [
                'case',
                ['==', ['get', 'ma_xa'], selectedCommuneId || ''],
                baseMapKind === 'satellite' ? '#fde047' : '#b45309',
                baseMapKind === 'satellite' ? '#f8fafc' : '#0f172a'
              ],
              'text-halo-color': baseMapKind === 'satellite' ? '#0f172a' : '#ffffff',
              'text-halo-width': 2.2,
              'text-halo-blur': 0.2
            }}
          />
        </Source>

        {/* Làm mờ vùng ngoài tỉnh Thái Nguyên để tập trung khung nhìn */}
        {provinceMaskGeoJson && (
          <Source id="province-mask-src" type="geojson" data={provinceMaskGeoJson}>
            <Layer
              id="province-mask-fill"
              type="fill"
              beforeId="raster-top-anchor"
              paint={{
                'fill-color': baseMapKind === 'satellite' ? '#0b1412' : '#dce6e3',
                'fill-opacity': baseMapKind === 'satellite' ? 0.5 : 0.42
              }}
            />
          </Source>
        )}

        {/* Viền ngoài tỉnh Thái Nguyên luôn hiển thị rõ ràng */}
        {provinceBoundary && (
          <Source id="province-border-src" type="geojson" data={provinceBoundary}>
            <Layer
              id="province-border-halo"
              type="line"
              beforeId="place-lines-top-anchor"
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': baseMapKind === 'satellite' ? '#0f172a' : '#ffffff',
                'line-width': 4.2,
                'line-opacity': 0.85
              }}
            />
            <Layer
              id="province-border-line"
              type="line"
              beforeId="place-lines-top-anchor"
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': baseMapKind === 'satellite' ? '#fde047' : '#059669',
                'line-width': 2.2,
                'line-opacity': 0.96
              }}
            />
          </Source>
        )}

        {visiblePlaceGroups.map((group) => {
          const meta = PLACE_LAYER_META[group];
          const maXaQuery = selectedCommuneId ? `&ma_xa=${encodeURIComponent(selectedCommuneId)}` : '';
          // Highlight trực tiếp trên cùng vector source (place-src-${group}) để trùng khít 0px ở mọi mức zoom.
          const isPlacesMode = moduleMode === 'places';
          const hoveredGroupId = isPlacesMode && activeHoveredPlaceTarget?.source_table === group ? activeHoveredPlaceTarget.id : -1;
          const selectedGroupId = isPlacesMode && selectedPlaceTarget?.source_table === group ? selectedPlaceTarget.id : -1;
          return (
            <Source
              key={group}
              id={`place-src-${group}`}
              type="vector"
              tiles={[absApiUrl(`/tiles/places/${group}/{z}/{x}/{y}.pbf?v=4&rv=${placeTileVersion}${maXaQuery}`)]}
              minzoom={Math.floor(meta.minZoom)}
              maxzoom={19}
            >
              {meta.geomKind === 'line' && meta.casingColor && (
                <Layer
                  id={`place-line-casing-${group}`}
                  type="line"
                  source-layer="places"
                  beforeId="place-lines-top-anchor"
                  minzoom={meta.minZoom}
                  layout={{ 'line-join': 'round', 'line-cap': 'round' }}
                  paint={{
                    'line-color': meta.casingColor,
                    'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.0, 12, 3.6, 15, 5.0],
                    'line-opacity': 0.7
                  }}
                />
              )}
              {meta.geomKind === 'line' && (
                <Layer
                  id={`place-line-${group}`}
                  type="line"
                  source-layer="places"
                  beforeId="place-lines-top-anchor"
                  minzoom={meta.minZoom}
                  layout={{ 'line-join': 'round', 'line-cap': 'round' }}
                  paint={{
                    'line-color': meta.color,
                    'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.0, 12, 2.0, 15, 3.0],
                    'line-opacity': 0.95
                  }}
                />
              )}
              {meta.geomKind === 'line' && (
                <Layer
                  id={`place-line-hover-${group}`}
                  type="line"
                  source-layer="places"
                  beforeId="place-lines-top-anchor"
                  minzoom={meta.minZoom}
                  filter={['==', ['get', 'id'], hoveredGroupId]}
                  layout={{ 'line-join': 'round', 'line-cap': 'round' }}
                  paint={{
                    'line-color': '#0284c7',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4.5, 12, 6.0, 15, 7.5],
                    'line-opacity': 0.72
                  }}
                />
              )}
              {meta.geomKind === 'line' && (
                <Layer
                  id={`place-line-selected-${group}`}
                  type="line"
                  source-layer="places"
                  beforeId="place-lines-top-anchor"
                  minzoom={meta.minZoom}
                  filter={['==', ['get', 'id'], selectedGroupId]}
                  layout={{ 'line-join': 'round', 'line-cap': 'round' }}
                  paint={{
                    'line-color': '#f59e0b',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4.0, 12, 5.5, 15, 7.0],
                    'line-opacity': 0.95
                  }}
                />
              )}
              {meta.geomKind === 'line' && (
                <Layer
                  id={`place-line-lbl-${group}`}
                  type="symbol"
                  source-layer="places"
                  minzoom={meta.labelMinZoom}
                  layout={{
                    'symbol-placement': 'line',
                    'symbol-spacing': 300,
                    'text-field': ['get', 'ten'],
                    'text-font': ['Noto Sans Bold'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11.5, 14, 13],
                    'text-pitch-alignment': 'viewport',
                    'text-rotation-alignment': 'map',
                    'text-max-angle': 35
                  }}
                  paint={{
                    'text-color': meta.textColor,
                    'text-halo-color': meta.haloColor,
                    'text-halo-width': 1.9,
                    'text-halo-blur': 0.2
                  }}
                />
              )}
              {meta.geomKind === 'point' && (
                <Layer
                  id={`place-pt-hover-${group}`}
                  type="circle"
                  source-layer="places"
                  beforeId="place-points-top-anchor"
                  minzoom={meta.minZoom}
                  filter={['==', ['get', 'id'], hoveredGroupId]}
                  paint={{
                    'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 6.5, 12, 8.5, 15, 11],
                    'circle-color': 'rgba(14, 165, 233, 0.25)',
                    'circle-stroke-width': 2.5,
                    'circle-stroke-color': '#0284c7',
                    'circle-pitch-alignment': 'viewport'
                  }}
                />
              )}
              {meta.geomKind === 'point' && (
                <Layer
                  id={`place-pt-selected-${group}`}
                  type="circle"
                  source-layer="places"
                  beforeId="place-points-top-anchor"
                  minzoom={meta.minZoom}
                  filter={['==', ['get', 'id'], selectedGroupId]}
                  paint={{
                    'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 6, 12, 8, 15, 10.5],
                    'circle-color': 'rgba(245, 158, 11, 0.28)',
                    'circle-stroke-width': 2.5,
                    'circle-stroke-color': '#f59e0b',
                    'circle-pitch-alignment': 'viewport'
                  }}
                />
              )}
              {meta.geomKind === 'point' && (
                <Layer
                  id={`place-pt-${group}`}
                  type="circle"
                  source-layer="places"
                  beforeId="place-labels-top-anchor"
                  minzoom={meta.minZoom}
                  paint={{
                    'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.6, 12, 4.0, 15, 5.8],
                    'circle-color': meta.color,
                    'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 0.55, 11, 0.9, 14, 1.2],
                    'circle-stroke-color': meta.haloColor,
                    'circle-pitch-alignment': 'viewport'
                  }}
                />
              )}
              {meta.geomKind === 'point' && (
                <Layer
                  id={`place-lbl-${group}`}
                  type="symbol"
                  source-layer="places"
                  minzoom={meta.labelMinZoom}
                  layout={{
                    'text-field': ['get', 'ten'],
                    'text-font': ['Noto Sans Bold'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11.5, 14, 13],
                    'text-offset': [0, -0.75],
                    'text-anchor': 'bottom',
                    'text-max-width': 9,
                    'text-allow-overlap': false,
                    'text-pitch-alignment': 'viewport'
                  }}
                  paint={{
                    'text-color': meta.textColor,
                    'text-halo-color': meta.haloColor,
                    'text-halo-width': 1.9,
                    'text-halo-blur': 0.2
                  }}
                />
              )}
            </Source>
          );
        })}

        {visibleSelectedZone?.feature && (
          <Source id="selected-forest-patch" type="geojson" data={visibleSelectedZone.feature}>
            <Layer
              id="selected-forest-patch-fill"
              type="fill"
              paint={{
                'fill-color': visibleSelectedZone.kind === 'loss' ? '#ef4444' : '#06b6d4',
                'fill-opacity': isIsolatingZone ? 0.36 : 0.28
              }}
            />
            <Layer
              id="selected-forest-patch-line"
              type="line"
              paint={{
                'line-color': '#facc15',
                'line-width': 2.5
              }}
            />
          </Source>
        )}

        {bufferCircleGeoJson && (
          <Source id="forest-buffer-src" type="geojson" data={bufferCircleGeoJson}>
            <Layer
              id="forest-buffer-fill"
              type="fill"
              filter={['==', ['geometry-type'], 'Polygon']}
              paint={{
                'fill-color': '#059669',
                'fill-opacity': 0.08
              }}
            />
            <Layer
              id="forest-buffer-outline"
              type="line"
              filter={['==', ['geometry-type'], 'Polygon']}
              paint={{
                'line-color': '#059669',
                'line-width': 2,
                'line-dasharray': [3, 2]
              }}
            />
            <Layer
              id="forest-buffer-center"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': 4.5,
                'circle-color': '#059669',
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
          </Source>
        )}

        {highlightedBufferGeoJson && (
          <Source id="buffer-highlight-src" type="geojson" data={highlightedBufferGeoJson}>
            <Layer
              id="buffer-highlight-line-casing"
              type="line"
              filter={['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]]}
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': '#ffffff',
                'line-width': 6
              }}
            />
            <Layer
              id="buffer-highlight-line"
              type="line"
              filter={['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]]}
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': '#f59e0b',
                'line-width': 3.5
              }}
            />
            <Layer
              id="buffer-highlight-point-halo"
              type="circle"
              filter={['in', ['geometry-type'], ['literal', ['Point', 'MultiPoint']]]}
              paint={{
                'circle-radius': 11,
                'circle-color': '#f59e0b',
                'circle-opacity': 0.32,
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="buffer-highlight-point"
              type="circle"
              filter={['in', ['geometry-type'], ['literal', ['Point', 'MultiPoint']]]}
              paint={{
                'circle-radius': 6,
                'circle-color': '#f59e0b',
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
          </Source>
        )}

        {visibleSelectedZone && bufferRadiusKm > 0 && highlightedBufferPlace && (
          <Marker
            longitude={highlightedBufferPlace.lng}
            latitude={highlightedBufferPlace.lat}
            anchor="bottom"
            offset={[0, -10]}
            style={{ zIndex: 4, pointerEvents: 'none' }}
          >
            <div className="px-2 py-0.5 rounded-md bg-amber-600 border border-white text-white shadow-md text-[11px] font-medium whitespace-nowrap">
              {highlightedBufferPlace.name} · <span className="tabular-nums opacity-95">{formatBufferDistanceVi(highlightedBufferPlace.distance_m)}</span>
            </div>
          </Marker>
        )}

        {showHotspotMarkers && forestHotspots.map((hs) => {
          const isSelected = Boolean(
            visibleSelectedZone
            && Math.abs(visibleSelectedZone.lng - hs.lng) < 0.0002
            && Math.abs(visibleSelectedZone.lat - hs.lat) < 0.0002
          );
          if (isIsolatingZone && !isSelected) return null;
          const isGain = hs.kind === 'gain';
          const bg = isGain ? '#0891b2' : '#dc2626';
          return (
            <Marker
              key={`hotspot-${hs.id}`}
              longitude={hs.lng}
              latitude={hs.lat}
              anchor="center"
              style={{ zIndex: isSelected ? 3 : 2 }}
            >
              <button
                type="button"
                title={`#${hs.rank} · ${isGain ? '+' : '-'}${hs.area_ha.toLocaleString('vi-VN')} ha · ${hs.ten_xa}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleSelectHotspot(hs);
                }}
                className={`rounded-full border-2 border-white text-white font-semibold flex items-center justify-center shadow-lg transition-transform hover:scale-115 tabular-nums ${
                  isSelected ? 'w-7 h-7 text-xs ring-2 ring-[#0f172a]' : 'w-6 h-6 text-[11px]'
                }`}
                style={{ backgroundColor: bg }}
              >
                {hs.rank}
              </button>
            </Marker>
          );
        })}

        {showInspectedPin && visibleInspectedPoint && (
          <Marker
            longitude={visibleInspectedPoint.lng}
            latitude={visibleInspectedPoint.lat}
            anchor="bottom"
            style={{ pointerEvents: 'none' }}
          >
            <PinMarkerGraphic />
          </Marker>
        )}

        {coordJumpTarget && (
          <Marker
            longitude={coordJumpTarget.lng}
            latitude={coordJumpTarget.lat}
            anchor="bottom"
            style={{ pointerEvents: 'none' }}
          >
            <PinMarkerGraphic />
          </Marker>
        )}

        {measureGeoJson && (
          <Source id="measure-src" type="geojson" data={measureGeoJson}>
            <Layer
              id="measure-area-fill"
              type="fill"
              filter={['==', ['get', 'kind'], 'measure_area']}
              paint={{
                'fill-color': '#0ea5e9',
                'fill-opacity': 0.2
              }}
            />
            <Layer
              id="measure-line"
              type="line"
              filter={['==', ['get', 'kind'], 'measure_line']}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': '#0284c7',
                'line-width': 3
              }}
            />
            <Layer
              id="measure-vertices"
              type="circle"
              filter={['==', ['get', 'kind'], 'measure_vertex']}
              paint={{
                'circle-radius': 4.5,
                'circle-color': '#ffffff',
                'circle-stroke-width': 2,
                'circle-stroke-color': '#0284c7',
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="profile-extremes-circle"
              type="circle"
              filter={['==', ['get', 'kind'], 'profile_extreme']}
              paint={{
                'circle-radius': 5,
                'circle-color': ['get', 'color'],
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="profile-vertices-circle"
              type="circle"
              filter={['==', ['get', 'kind'], 'profile_vertex']}
              paint={{
                'circle-radius': 10,
                'circle-color': '#d97706',
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="profile-vertices-label"
              type="symbol"
              filter={['==', ['get', 'kind'], 'profile_vertex']}
              layout={{
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Bold'],
                'text-size': 11,
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-pitch-alignment': 'viewport'
              }}
              paint={{
                'text-color': '#ffffff'
              }}
            />
            <Layer
              id="profile-extremes-label"
              type="symbol"
              filter={['==', ['get', 'kind'], 'profile_extreme']}
              layout={{
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Bold'],
                'text-size': 11,
                'text-offset': [
                  'case',
                  ['boolean', ['get', 'nearVertex'], false],
                  ['literal', [0, -2.1]],
                  ['literal', [0, -1.1]]
                ],
                'text-anchor': 'bottom',
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-pitch-alignment': 'viewport'
              }}
              paint={{
                'text-color': ['get', 'color'],
                'text-halo-color': '#ffffff',
                'text-halo-width': 2.4
              }}
            />
            <Layer
              id="measure-label"
              type="symbol"
              filter={['==', ['get', 'kind'], 'measure_label']}
              layout={{
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Bold'],
                'text-size': 12,
                'text-offset': [0, -1],
                'text-anchor': 'bottom',
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-pitch-alignment': 'viewport'
              }}
              paint={{
                'text-color': '#0f172a',
                'text-halo-color': '#ffffff',
                'text-halo-width': 2
              }}
            />
          </Source>
        )}

        {profileHoverGeoJson && (
          <Source id="profile-hover-src" type="geojson" data={profileHoverGeoJson}>
            <Layer
              id="profile-hover-circle"
              type="circle"
              paint={{
                'circle-radius': 6.5,
                'circle-color': '#f59e0b',
                'circle-stroke-width': 2.5,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="profile-hover-label"
              type="symbol"
              layout={{
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Bold'],
                'text-size': 11,
                'text-offset': [0, -1.2],
                'text-anchor': 'bottom',
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-pitch-alignment': 'viewport'
              }}
              paint={{
                'text-color': '#0f172a',
                'text-halo-color': '#ffffff',
                'text-halo-width': 2.6
              }}
            />
          </Source>
        )}

        {batchPreviewGeoJson && (
          <Source id="batch-preview-src" type="geojson" data={batchPreviewGeoJson}>
            <Layer
              id="batch-preview-line-halo"
              type="line"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': '#10b981',
                'line-width': 10,
                'line-opacity': 0.24
              }}
            />
            <Layer
              id="batch-preview-line-casing"
              type="line"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': '#ffffff',
                'line-width': 6,
                'line-opacity': 0.96
              }}
            />
            <Layer
              id="batch-preview-line"
              type="line"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': '#10b981',
                'line-width': 3.5,
                'line-opacity': 0.98
              }}
            />
            <Layer
              id="batch-preview-point-halo"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': 10,
                'circle-color': '#10b981',
                'circle-opacity': 0.22,
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="batch-preview-point"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': 6,
                'circle-color': '#10b981',
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="batch-preview-point-label"
              type="symbol"
              filter={['==', ['geometry-type'], 'Point']}
              layout={{
                'text-field': ['get', '_preview_name'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10.5, 14, 12.5],
                'text-offset': [0, -0.95],
                'text-anchor': 'bottom',
                'text-max-width': 10,
                'text-allow-overlap': false,
                'text-pitch-alignment': 'viewport'
              }}
              paint={{
                'text-color': '#065f46',
                'text-halo-color': '#ffffff',
                'text-halo-width': 1.8
              }}
            />
            <Layer
              id="batch-preview-line-label"
              type="symbol"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{
                'symbol-placement': 'line',
                'text-field': ['get', '_preview_name'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10.5, 14, 12],
                'text-max-angle': 35,
                'text-rotation-alignment': 'map'
              }}
              paint={{
                'text-color': '#065f46',
                'text-halo-color': '#ffffff',
                'text-halo-width': 1.8
              }}
            />
          </Source>
        )}

        {proposalCompareGeoJson && (
          <Source id="proposal-compare-src" type="geojson" data={proposalCompareGeoJson}>
            <Layer
              id="proposal-compare-old-line"
              type="line"
              filter={[
                'all',
                ['==', ['get', 'kind'], 'old_geom'],
                ['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]
              ]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': '#64748b',
                'line-width': 4,
                'line-dasharray': [2, 1.5],
                'line-opacity': 0.85
              }}
            />
            <Layer
              id="proposal-compare-shift-line"
              type="line"
              filter={['==', ['get', 'kind'], 'shift_link']}
              paint={{
                'line-color': '#f59e0b',
                'line-width': 2.5,
                'line-dasharray': [2, 2],
                'line-opacity': 0.9
              }}
            />
            <Layer
              id="proposal-compare-old-point"
              type="circle"
              filter={['all', ['==', ['get', 'kind'], 'old_geom'], ['==', ['geometry-type'], 'Point']]}
              paint={{
                'circle-radius': 6,
                'circle-color': '#64748b',
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="proposal-compare-label"
              type="symbol"
              filter={['in', ['get', 'kind'], ['literal', ['old_geom', 'shift_label']]]}
              layout={{
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Bold'],
                'text-size': 11,
                'text-offset': [0, -0.9],
                'text-anchor': 'bottom',
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-pitch-alignment': 'viewport'
              }}
              paint={{
                'text-color': '#334155',
                'text-halo-color': '#ffffff',
                'text-halo-width': 1.8
              }}
            />
          </Source>
        )}

        {proposalsGeoJson && (
          <Source id="proposals-src" type="geojson" data={proposalsGeoJson}>
            <Layer
              id="proposals-line-halo"
              type="line"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': ['get', 'color'],
                'line-width': 10,
                'line-opacity': 0.24
              }}
            />
            <Layer
              id="proposals-line-casing"
              type="line"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': '#ffffff',
                'line-width': 6,
                'line-opacity': 0.96
              }}
            />
            <Layer
              id="proposals-line"
              type="line"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': ['get', 'color'],
                'line-width': 3.5,
                'line-opacity': 0.98
              }}
            />
            <Layer
              id="proposals-point"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': 7,
                'circle-color': ['get', 'color'],
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
            <Layer
              id="proposals-point-label"
              type="symbol"
              filter={['==', ['geometry-type'], 'Point']}
              layout={{
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10.5, 14, 12.5],
                'text-offset': [0, 0.95],
                'text-anchor': 'top',
                'text-max-width': 10,
                'text-allow-overlap': false,
                'text-pitch-alignment': 'viewport'
              }}
              paint={{
                'text-color': '#92400e',
                'text-halo-color': '#ffffff',
                'text-halo-width': 1.8
              }}
            />
            <Layer
              id="proposals-line-label"
              type="symbol"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{
                'symbol-placement': 'line',
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10.5, 14, 12],
                'text-max-angle': 35,
                'text-rotation-alignment': 'map'
              }}
              paint={{
                'text-color': '#92400e',
                'text-halo-color': '#ffffff',
                'text-halo-width': 1.8
              }}
            />
          </Source>
        )}

        {draftProposalGeoJson && (
          <Source id="draft-proposal-src" type="geojson" data={draftProposalGeoJson}>
            <Layer
              id="draft-proposal-working-line"
              type="line"
              filter={[
                'all',
                ['in', ['get', 'kind'], ['literal', ['working', 'reshape']]],
                ['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]
              ]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': ['match', ['get', 'kind'], 'reshape', '#f97316', '#059669'],
                'line-width': 5,
                'line-opacity': 0.95
              }}
            />
            <Layer
              id="draft-proposal-line"
              type="line"
              filter={[
                'all',
                ['!', ['in', ['get', 'kind'], ['literal', ['working', 'reshape']]]],
                ['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]
              ]}
              paint={{
                'line-color': [
                  'match',
                  ['get', 'kind'],
                  'partA', '#10b981',
                  'partB', '#f43f5e',
                  'extend', '#10b981',
                  'merge', '#8b5cf6',
                  '#f59e0b'
                ],
                'line-width': [
                  'match',
                  ['get', 'kind'],
                  'partA', 5,
                  'partB', 5,
                  'extend', 4.5,
                  'merge', 5.5,
                  3
                ],
                'line-dasharray': [2, 1.5]
              }}
            />
            <Layer
              id="draft-proposal-point"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': [
                  'match',
                  ['get', 'kind'],
                  'base_vertex', 3.5,
                  'endpoint', 5.5,
                  'endpoint_active', 6.5,
                  'vertex', 4.5,
                  'origin', 5,
                  7.5
                ],
                'circle-color': [
                  'match',
                  ['get', 'kind'],
                  'base_vertex', '#ffffff',
                  'endpoint', '#059669',
                  'endpoint_active', '#10b981',
                  'cut', '#ef4444',
                  'origin', '#64748b',
                  '#f59e0b'
                ],
                'circle-stroke-width': [
                  'match',
                  ['get', 'kind'],
                  'base_vertex', 1.8,
                  'endpoint_active', 2.2,
                  2
                ],
                'circle-stroke-color': [
                  'match',
                  ['get', 'kind'],
                  'base_vertex', '#059669',
                  '#ffffff'
                ],
                'circle-pitch-alignment': 'viewport'
              }}
            />
          </Source>
        )}

        {moduleMode === 'places' && isPlaceEditMode && isRelocating && basePointCoords && (
          <Marker
            longitude={(draftPoint || basePointCoords)[0]}
            latitude={(draftPoint || basePointCoords)[1]}
            anchor="center"
            draggable
            onDrag={(e) => {
              const nextPt: [number, number] = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];
              setDraftState({ mode: activeDraftKey, point: nextPt, line: [], relocating: true });
            }}
            onDragEnd={(e) => {
              const nextPt: [number, number] = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];
              setDraftState({ mode: activeDraftKey, point: nextPt, line: [], relocating: true });
            }}
          >
            <div
              title="Kéo thả để dời vị trí điểm"
              onClick={(e) => e.stopPropagation()}
              className="w-6 h-6 rounded-full bg-amber-500/90 border-[2.5px] border-white shadow-lg ring-4 ring-amber-400/35 cursor-grab active:cursor-grabbing flex items-center justify-center"
            >
              <span className="w-2 h-2 rounded-full bg-white pointer-events-none" />
            </div>
          </Marker>
        )}

        {moduleMode === 'places' && isPlaceEditMode && proposalMode === 'add_point' && draftPoint && (
          <Marker
            longitude={draftPoint[0]}
            latitude={draftPoint[1]}
            anchor="center"
            draggable
            onDrag={(e) => {
              const nextPt: [number, number] = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];
              setDraftState({ mode: activeDraftKey, point: nextPt, line: [], relocating: false });
            }}
            onDragEnd={(e) => {
              const nextPt: [number, number] = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];
              setDraftState({ mode: activeDraftKey, point: nextPt, line: [], relocating: false });
            }}
          >
            <div
              title="Kéo thả để chỉnh vị trí điểm mới"
              onClick={(e) => e.stopPropagation()}
              className="w-6 h-6 rounded-full bg-amber-500/90 border-[2.5px] border-white shadow-lg ring-4 ring-amber-400/35 cursor-grab active:cursor-grabbing flex items-center justify-center"
            >
              <span className="w-2 h-2 rounded-full bg-white pointer-events-none" />
            </div>
          </Marker>
        )}

        {proposalMode === 'reshape_line' && !visibleReshapeHandles.tooMany && (
          <ReshapeMarkers
            midpoints={visibleReshapeHandles.midpoints}
            vertices={visibleReshapeHandles.vertices}
            onInsertMidpoint={handleInsertReshapeMidpoint}
            onMoveVertex={handleMoveReshapeVertex}
            onRemoveVertex={removeReshapeVertex}
          />
        )}
      </MapGL>
    </main>
  );
};
