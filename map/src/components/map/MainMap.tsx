import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapGL, { NavigationControl, Popup, Source, Layer } from 'react-map-gl/maplibre';
import type { MapRef, MapLayerMouseEvent } from 'react-map-gl/maplibre';
import type { StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Copy, Check, MapPin, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { absApiUrl, apiUrl } from '../../services/api';
import { formatCoordDD, formatCoordDMS } from '../../utils/geo';
import { MapControls } from './MapControls';
import { Terrain3DPanel } from './Terrain3DPanel';
import { PlaceProposalModal } from './PlaceProposalModal';
import {
  PLACE_LAYER_META,
  resolveForestComparePair,
  type ForestCompareMode,
  type PlaceGroup,
  type SelectedPlaceFeature
} from '../../types/domain';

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
  feature: GeoJSON.Feature | null;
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
  placePublicPreview?: { source_table: PlaceGroup; id: number; ten: string } | null;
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

// Bản đồ nền chuẩn gl=VN&hl=vi đảm bảo hiển thị đúng chủ quyền Việt Nam (Map4D đọc key từ map/.env)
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
      id: 'satellite-tiles-layer',
      type: 'raster',
      source: 'satellite-tiles',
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
    // Neo cố định để giữ đúng thứ tự: raster/hillshade < ranh giới xã < tuyến địa danh < điểm địa danh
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
    }
  ]
};

/**
 * Tạo ảnh ghim bản đồ sắc nét (64x80 @2x = 32x40px) để render bằng WebGL symbol layer,
 * đảm bảo bám sát bề mặt DEM 3D và không bị lệch chiếu CSS khi zoom/nghiêng.
 */
function createInspectPinImageData(): ImageData | null {
  const width = 64;
  const height = 80;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 36, 31, 0.35)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;

  ctx.beginPath();
  ctx.moveTo(32, 76);
  ctx.bezierCurveTo(22, 60, 10, 44, 10, 28);
  ctx.arc(32, 28, 22, Math.PI, 0, false);
  ctx.bezierCurveTo(54, 44, 42, 60, 32, 76);
  ctx.closePath();

  ctx.fillStyle = '#dc2626';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(32, 28, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

/**
 * Bản đồ WebGIS trung tâm (MapLibre GL JS): hiển thị ranh giới 92 xã từ PostGIS
 * và sẵn sàng gắn các lớp điểm/tuyến 1:25.000, Sentinel-2 và DEM 3D.
 */
export const MainMap: React.FC = () => {
  const mapRef = useRef<MapRef>(null);
  const hoveredIdRef = useRef<string | number | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const terrainAbortRef = useRef<AbortController | null>(null);
  const outsideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mapLoaded, setMapLoaded] = useState(false);
  const [selectedZone, setSelectedZone] = useState<SelectedForestZone | null>(null);
  const [inspectedPoint, setInspectedPoint] = useState<InspectedTerrainPoint | null>(null);
  const [inspectCardExpanded, setInspectCardExpanded] = useState(true);
  const [outsideNotice, setOutsideNotice] = useState<string | null>(null);
  const [copiedCoordKind, setCopiedCoordKind] = useState<'dd' | 'dms' | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(9.0);
  const [webglError, setWebglError] = useState<string | null>(null);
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
  const activeRasterLayer = useAppStore((state) => state.activeRasterLayer);
  const rasterOpacity = useAppStore((state) => state.rasterOpacity);
  const activeForestYear = useAppStore((state) => state.activeForestYear);
  const forestCompareMode = useAppStore((state) => state.forestCompareMode);
  const forestChangeFilter = useAppStore((state) => state.forestChangeFilter);
  const forestYearFrom = useAppStore((state) => state.forestYearFrom);
  const forestYearTo = useAppStore((state) => state.forestYearTo);
  const showCommuneBorders = useAppStore((state) => state.showCommuneBorders);
  const isPointInspectMode = useAppStore((state) => state.isPointInspectMode);
  const isPlaceEditMode = useAppStore((state) => state.isPlaceEditMode);
  const moduleMode = useAppStore((state) => state.moduleMode);
  const activePlaceGroups = useAppStore((state) => state.activePlaceGroups);
  const userRole = useAppStore((state) => state.userRole);
  const authToken = useAppStore((state) => state.authToken);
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

  const selectedPlaceGeoJson = useMemo(() => {
    const geom =
      (moduleMode === 'places' && selectedPlaceFeature?.geometry)
      || visibleInspectedPoint?.placeInfo?.geometry
      || focusPlaceTarget?.geometry
      || null;
    if (!geom) return null;
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          geometry: geom,
          properties: {}
        }
      ]
    };
  }, [moduleMode, selectedPlaceFeature, visibleInspectedPoint, focusPlaceTarget]);

  const inspectedPointGeoJson = useMemo(() => {
    if (!visibleInspectedPoint) return null;
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          geometry: {
            type: 'Point' as const,
            coordinates: [visibleInspectedPoint.lng, visibleInspectedPoint.lat] as [number, number]
          },
          properties: {}
        }
      ]
    };
  }, [visibleInspectedPoint]);

  const activeDraftKey = `${proposalMode}:${selectedPlaceFeature?.source_table || ''}:${selectedPlaceFeature?.id || ''}`;
  const draftPoint = draftState.mode === activeDraftKey ? draftState.point : null;
  const draftLine = useMemo(
    () => (draftState.mode === activeDraftKey ? draftState.line : []),
    [draftState, activeDraftKey]
  );
  const isRelocating = draftState.mode === activeDraftKey && draftState.relocating;

  const draftProposalGeoJson = useMemo(() => {
    const features: GeoJSON.Feature[] = [];
    if (draftPoint) {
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
    if (features.length === 0) return null;
    return { type: 'FeatureCollection' as const, features };
  }, [draftPoint, draftLine]);

  useEffect(() => {
    fetchCommunes();
  }, [fetchCommunes]);

  useEffect(() => {
    if (!isPointInspectMode) {
      terrainAbortRef.current?.abort();
    }
  }, [isPointInspectMode]);

  useEffect(() => {
    return () => {
      inspectAbortRef.current?.abort();
      terrainAbortRef.current?.abort();
      if (outsideTimerRef.current) clearTimeout(outsideTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Đồng bộ góc nghiêng camera khi chuyển đổi chế độ 2D / Địa hình nổi
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;
    map.easeTo({
      pitch: isTerrain3D ? 52 : 0,
      bearing: isTerrain3D ? -15 : 0,
      duration: 500
    });
  }, [mapLoaded, isTerrain3D]);

  // Kích hoạt hoặc tắt địa hình nổi 3D thực từ nguồn Terrain-RGB
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;

    const syncTerrain = () => {
      if (isTerrain3D && map.getSource('terrain-dem')) {
        map.setTerrain({ source: 'terrain-dem', exaggeration: terrainExaggeration });
      } else if (!isTerrain3D && map.getTerrain()) {
        map.setTerrain(null);
      }
    };

    syncTerrain();
    if (isTerrain3D && !map.getSource('terrain-dem')) {
      const onSourceData = (e: { sourceId?: string }) => {
        if (e.sourceId === 'terrain-dem') {
          syncTerrain();
          map.off('sourcedata', onSourceData);
        }
      };
      map.on('sourcedata', onSourceData);
      return () => {
        map.off('sourcedata', onSourceData);
      };
    }
  }, [mapLoaded, isTerrain3D, terrainExaggeration]);

  // Chuyển nền Đường phố / Vệ tinh / Map4D không làm mất trạng thái 3D
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapLoaded) return;
    if (map.getLayer('base-tiles-layer')) {
      map.setLayoutProperty('base-tiles-layer', 'visibility', baseMapKind === 'street' ? 'visible' : 'none');
    }
    if (map.getLayer('satellite-tiles-layer')) {
      map.setLayoutProperty('satellite-tiles-layer', 'visibility', baseMapKind === 'satellite' ? 'visible' : 'none');
    }
    if (map.getLayer('map4d-tiles-layer')) {
      map.setLayoutProperty('map4d-tiles-layer', 'visibility', baseMapKind === 'map4d' ? 'visible' : 'none');
    }
  }, [mapLoaded, baseMapKind]);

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
  }, [focusPlaceTarget]);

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
  }, [selectedCommuneId, communes]);

  const handleFitBounds = useCallback(() => {
    mapRef.current?.fitBounds(PROVINCE_BOUNDS, {
      padding: 40,
      duration: 600,
      pitch: isTerrain3D ? 52 : 0,
      bearing: isTerrain3D ? -15 : 0
    });
  }, [isTerrain3D]);

  const handleMouseMove = useCallback(
    (event: MapLayerMouseEvent) => {
      const map = mapRef.current?.getMap();
      if (!map) return;

      const feature = event.features?.[0];
      const isPlaceHit = Boolean(
        feature?.layer?.id?.startsWith('place-pt-')
        || feature?.layer?.id?.startsWith('place-lbl-')
        || feature?.layer?.id?.startsWith('place-line-')
      );
      const nextCommuneId = feature?.layer?.id === 'communes-fill' ? (feature?.properties?.ma_xa ?? feature?.id ?? null) : null;

      if (hoveredIdRef.current !== null && hoveredIdRef.current !== nextCommuneId && map.getSource('communes-mvt-src')) {
        map.setFeatureState({ source: 'communes-mvt-src', sourceLayer: 'communes', id: hoveredIdRef.current }, { hover: false });
      }
      if (nextCommuneId !== null && hoveredIdRef.current !== nextCommuneId && map.getSource('communes-mvt-src')) {
        map.setFeatureState({ source: 'communes-mvt-src', sourceLayer: 'communes', id: nextCommuneId }, { hover: true });
      }
      hoveredIdRef.current = nextCommuneId;

      map.getCanvas().style.cursor = isPointInspectMode || showChangeZones || proposalMode !== 'none' || isRelocating
        ? 'crosshair'
        : isPlaceHit || nextCommuneId !== null
          ? 'pointer'
          : '';
    },
    [isPointInspectMode, showChangeZones, proposalMode, isRelocating]
  );

  const handleMouseLeave = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    if (hoveredIdRef.current !== null && map.getSource('communes')) {
      map.setFeatureState({ source: 'communes', id: hoveredIdRef.current }, { hover: false });
      hoveredIdRef.current = null;
    }
    map.getCanvas().style.cursor = '';
  }, []);

  const showTemporaryNotice = useCallback((message: string) => {
    setOutsideNotice(message);
    if (outsideTimerRef.current) clearTimeout(outsideTimerRef.current);
    outsideTimerRef.current = setTimeout(() => {
      setOutsideNotice(null);
    }, 2800);
  }, []);

  const handleCopyCoord = useCallback(async (text: string, kind: 'dd' | 'dms') => {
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

  const handleClick = useCallback(
    async (event: MapLayerMouseEvent) => {
      const clickedMaXa = event.features?.[0]?.properties?.ma_xa;
      const clickedTenXa = event.features?.[0]?.properties?.ten_xa;

      // Chế độ vẽ/chấm đề xuất địa danh mới hoặc dời tọa độ điểm đang sửa
      if (moduleMode === 'places' && isPlaceEditMode && (proposalMode === 'add_point' || isRelocating)) {
        const pt: [number, number] = [Number(event.lngLat.lng.toFixed(6)), Number(event.lngLat.lat.toFixed(6))];
        setDraftState({ mode: activeDraftKey, point: pt, line: [], relocating: false });
        return;
      }
      if (moduleMode === 'places' && isPlaceEditMode && proposalMode === 'add_line') {
        const pt: [number, number] = [Number(event.lngLat.lng.toFixed(6)), Number(event.lngLat.lat.toFixed(6))];
        setDraftState((prev) => ({
          mode: activeDraftKey,
          point: null,
          line: prev.mode === activeDraftKey ? [...prev.line, pt] : [pt],
          relocating: false
        }));
        return;
      }

      if (isPointInspectMode) {
        terrainAbortRef.current?.abort();
        const controller = new AbortController();
        terrainAbortRef.current = controller;
        const { lng, lat } = event.lngLat;

        const placeHit = moduleMode === 'places'
          ? event.features?.find(
              (f) =>
                f.layer?.id?.startsWith('place-pt-')
                || f.layer?.id?.startsWith('place-lbl-')
                || f.layer?.id?.startsWith('place-line-')
            )
          : undefined;
        const hitTable = placeHit?.properties?.source_table as PlaceGroup | undefined;
        const hitId = Number(placeHit?.properties?.id);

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
            !placePayload?.data && hitTable && Number.isInteger(hitId) && hitId > 0
              ? {
                  source_table: hitTable,
                  id: hitId,
                  ten: String(placeHit?.properties?.ten || '(Không tên)')
                }
              : null;

          setOutsideNotice(null);
          setInspectCardExpanded(true);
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
              area_ha?: number;
              pixel_count?: number;
              feature?: GeoJSON.Feature | null;
            };
            if (payload.found && payload.kind && typeof payload.area_ha === 'number') {
              setSelectedZone({
                lng,
                lat,
                kind: payload.kind,
                areaHa: payload.area_ha,
                pixelCount: payload.pixel_count || 0,
                from: comparePair.from,
                to: comparePair.to,
                mode: forestCompareMode,
                filter: forestChangeFilter,
                feature: payload.feature || null
              });
              return;
            }
          }
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
        }
        setSelectedZone(null);
      }

      // Chỉ chọn đối tượng địa danh khi bật "Chỉnh sửa địa danh" (tắt tra cứu điểm & tắt chỉnh sửa -> chỉ chọn xã)
      if (moduleMode === 'places' && isPlaceEditMode) {
        const placeHit = event.features?.find(
          (f) =>
            f.layer?.id?.startsWith('place-pt-')
            || f.layer?.id?.startsWith('place-lbl-')
            || f.layer?.id?.startsWith('place-line-')
        );
        const hitTable = placeHit?.properties?.source_table as PlaceGroup | undefined;
        const hitId = Number(placeHit?.properties?.id);
        if (hitTable && Number.isInteger(hitId) && hitId > 0) {
          if (!authToken) {
            showTemporaryNotice('Vui lòng đăng nhập để xem đầy đủ thuộc tính và gửi đề xuất.');
            return;
          }
          try {
            const res = await fetch(apiUrl(`/api/places/feature/${hitTable}/${hitId}`), {
              headers: { Authorization: `Bearer ${authToken}` }
            });
            if (res.ok) {
              const payload = (await res.json()) as { data?: SelectedPlaceFeature };
              if (payload.data) {
                setDraftState({ mode: 'none', point: null, line: [], relocating: false });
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
          } catch {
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
      setSelectedCommuneId
    ]
  );

  const interactiveLayers = useMemo(() => {
    const layers: string[] = [];
    const wantPlaces =
      moduleMode === 'places'
      && ((isPlaceEditMode && proposalMode === 'none' && !isRelocating) || isPointInspectMode);
    if (wantPlaces) {
      for (const group of activePlaceGroups) {
        const meta = PLACE_LAYER_META[group];
        if (meta.geomKind === 'line') {
          layers.push(`place-line-hit-${group}`, `place-line-${group}`, `place-line-lbl-${group}`);
        } else {
          layers.push(`place-pt-${group}`, `place-lbl-${group}`);
        }
      }
      if (isPlaceEditMode) return layers;
    }
    if (showCommuneBorders) layers.push('communes-fill');
    return layers;
  }, [moduleMode, isPlaceEditMode, isPointInspectMode, proposalMode, isRelocating, activePlaceGroups, showCommuneBorders]);

  const handleMapLoad = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (map) {
      setZoomLevel(Number(map.getZoom().toFixed(1)));
      const canvas = map.getCanvas();
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        setWebglError('Trình duyệt bị mất ngữ cảnh WebGL (GPU yếu hoặc tắt Tăng tốc phần cứng). Hãy chuyển về 2D hoặc bật Hardware Acceleration.');
      });
      canvas.addEventListener('webglcontextrestored', () => {
        setWebglError(null);
      });
      if (!map.hasImage('inspect-pin')) {
        const pinImage = createInspectPinImageData();
        if (pinImage) {
          map.addImage('inspect-pin', pinImage, { pixelRatio: 2 });
        }
      }
    }
    setMapLoaded(true);
  }, []);

  return (
    <main className="relative flex-1 min-w-0 h-full bg-[#e6efec]">
      <MapControls onFitBounds={handleFitBounds} />
      <Terrain3DPanel />

      {focusPlaceTarget && !selectedPlaceFeature && !visibleInspectedPoint && (
        <div className="absolute bottom-8 left-3 sm:left-4 z-20 bg-white/95 backdrop-blur-sm border border-[#d8e4e0] rounded-xl shadow-lg px-3 py-2 flex items-center gap-2.5 text-xs max-w-[300px]">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f241f]/25"
            style={{ backgroundColor: PLACE_LAYER_META[focusPlaceTarget.source_table].color }}
          />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-[#0f241f] truncate">{focusPlaceTarget.ten}</p>
            <p className="text-[10.5px] text-[#475e58] truncate">
              {PLACE_LAYER_META[focusPlaceTarget.source_table].label}
              {focusPlaceTarget.ten_xa ? ` · ${focusPlaceTarget.ten_xa}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setFocusPlaceTarget(null)}
            title="Bỏ ghim tìm kiếm"
            className="p-0.5 rounded hover:bg-[#edf4f2] text-[#475e58]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {moduleMode === 'places' && isPlaceEditMode && (proposalMode !== 'none' || selectedPlaceFeature) && (
        <PlaceProposalModal
          key={activeDraftKey}
          mode={proposalMode !== 'none' ? proposalMode : 'view_edit'}
          userRole={userRole}
          authToken={authToken}
          feature={selectedPlaceFeature}
          draftPoint={draftPoint}
          draftLine={draftLine}
          isRelocating={isRelocating}
          onToggleRelocate={() =>
            setDraftState((prev) => ({
              mode: activeDraftKey,
              point: prev.mode === activeDraftKey ? prev.point : null,
              line: prev.mode === activeDraftKey ? prev.line : [],
              relocating: prev.mode === activeDraftKey ? !prev.relocating : true
            }))
          }
          onUndoVertex={() =>
            setDraftState((prev) => ({
              mode: activeDraftKey,
              point: null,
              line: prev.mode === activeDraftKey ? prev.line.slice(0, -1) : [],
              relocating: false
            }))
          }
          onClearDraft={() =>
            setDraftState({ mode: activeDraftKey, point: null, line: [], relocating: false })
          }
          onClose={() => {
            setProposalMode('none');
            setSelectedPlaceFeature(null);
            setDraftState({ mode: 'none', point: null, line: [], relocating: false });
          }}
        />
      )}

      {visibleInspectedPoint && (
        <div
          className="absolute bottom-8 left-3 sm:left-4 z-20 w-[285px] sm:w-[305px] bg-white/95 backdrop-blur-sm border border-[#d8e4e0] rounded-xl shadow-lg text-xs text-[#0f241f] overflow-hidden"
          onMouseEnter={(e) => e.stopPropagation()}
          onMouseMove={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between bg-[#edf4f2]/80 border-b border-[#d8e4e0]">
            <button
              type="button"
              onClick={() => setInspectCardExpanded((v) => !v)}
              className="flex-1 min-w-0 px-3 py-2.5 flex items-center justify-between gap-2 font-semibold text-[#0f241f] hover:bg-[#edf4f2] text-left"
            >
              <span className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-[#0f766e] shrink-0" />
                <span className="truncate">
                  {inspectCardExpanded
                    ? visibleInspectedPoint.placeInfo
                      ? 'Thông tin địa danh & địa hình'
                      : 'Thông tin điểm địa hình'
                    : visibleInspectedPoint.placeInfo
                      ? String(visibleInspectedPoint.placeInfo.properties.tendiadanh || visibleInspectedPoint.communeName || 'Địa danh')
                      : visibleInspectedPoint.communeName || 'Thông tin điểm địa hình'}
                </span>
              </span>
              {inspectCardExpanded ? (
                <ChevronDown className="w-4 h-4 text-[#475e58] shrink-0" />
              ) : (
                <ChevronUp className="w-4 h-4 text-[#475e58] shrink-0" />
              )}
            </button>
            <button
              type="button"
              title="Đóng và bỏ ghim"
              onClick={() => setInspectedPoint(null)}
              className="px-2.5 py-2.5 text-[#475e58] hover:text-[#0f241f] hover:bg-[#edf4f2] border-l border-[#d8e4e0]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {inspectCardExpanded && (
            <div className="p-3 space-y-2.5">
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
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-1 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f241f]/25"
                          style={{ backgroundColor: meta.color }}
                        />
                        {meta.label}
                      </span>
                      <span className="font-mono text-[10px] text-amber-800">#{pInfo.id}</span>
                    </div>
                    <p className="text-[13px] font-bold text-[#0f241f] leading-snug">
                      {newName || '(Không tên)'}
                    </p>
                    {oldName && oldName !== newName && (
                      <p className="text-[10.5px] text-[#475e58]">
                        Tên cũ: <span className="font-medium text-[#0f241f]">{oldName}</span>
                      </p>
                    )}
                    {(generic || code) && (
                      <p className="text-[10.5px] text-[#475e58]">
                        {generic && <span>Loại: <strong className="text-[#0f241f]">{generic}</strong></span>}
                        {generic && code && ' · '}
                        {code && <span>Mã: <span className="font-mono">{code}</span></span>}
                      </p>
                    )}
                    {note && <p className="text-[10.5px] text-[#475e58] italic">Ghi chú: {note}</p>}
                  </div>
                );
              })()}

              {!visibleInspectedPoint.placeInfo && visibleInspectedPoint.placePublicPreview && (() => {
                const pv = visibleInspectedPoint.placePublicPreview;
                const meta = PLACE_LAYER_META[pv.source_table];
                return (
                  <div className="rounded-lg border border-[#d8e4e0] bg-[#f4f8f7] p-2.5 space-y-1 text-[11px]">
                    <div className="flex items-center gap-1.5 font-semibold text-[#0f766e]">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f241f]/25"
                        style={{ backgroundColor: meta.color }}
                      />
                      <span>{meta.label}</span>
                    </div>
                    <p className="text-[13px] font-bold text-[#0f241f] leading-snug">{pv.ten}</p>
                    <p className="text-[10.5px] text-[#475e58] italic">
                      Đăng nhập để xem đầy đủ thuộc tính chi tiết địa danh.
                    </p>
                  </div>
                );
              })()}

              {visibleInspectedPoint.communeName && (
                <p className="text-[11px] font-semibold text-[#0f766e] border-b border-[#edf4f2] pb-1.5">
                  {visibleInspectedPoint.communeName}
                </p>
              )}

              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#475e58]">Độ cao:</span>
                  <strong className="text-[#0f241f]">
                    {visibleInspectedPoint.elevationM !== null
                      ? `${visibleInspectedPoint.elevationM.toLocaleString('vi-VN', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1
                        })} m`
                      : '—'}
                  </strong>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#475e58]">Độ dốc:</span>
                  <strong className="text-[#0f241f] text-right">
                    {visibleInspectedPoint.slopeDeg !== null
                      ? `${visibleInspectedPoint.slopeDeg.toLocaleString('vi-VN', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1
                        })}°`
                      : '—'}
                    {visibleInspectedPoint.slopeClass ? ` (${visibleInspectedPoint.slopeClass})` : ''}
                  </strong>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#475e58]">Hướng sườn:</span>
                  <strong className="text-[#0f241f] text-right">
                    {visibleInspectedPoint.aspectDeg !== null
                      ? `${visibleInspectedPoint.aspectDeg.toLocaleString('vi-VN', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1
                        })}° · ${visibleInspectedPoint.aspectDirection || ''}`
                      : visibleInspectedPoint.aspectDirection || '—'}
                  </strong>
                </div>
              </div>

              <div className="border-t border-[#d8e4e0] pt-2 space-y-1.5">
                <div className="flex items-center justify-between gap-1.5 bg-[#f4f8f6] rounded-md px-2 py-1">
                  <div className="min-w-0">
                    <span className="text-[10px] font-semibold text-[#475e58] mr-1">DD:</span>
                    <span className="font-mono text-[10.5px] text-[#0f241f] select-all">
                      {formatCoordDD(visibleInspectedPoint.lat, visibleInspectedPoint.lng)}
                    </span>
                  </div>
                  <button
                    type="button"
                    title="Sao chép tọa độ DD"
                    onClick={() =>
                      handleCopyCoord(formatCoordDD(visibleInspectedPoint.lat, visibleInspectedPoint.lng), 'dd')
                    }
                    className="p-1 rounded hover:bg-[#d8e4e0]/60 text-[#0f766e] shrink-0"
                  >
                    {copiedCoordKind === 'dd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-1.5 bg-[#f4f8f6] rounded-md px-2 py-1">
                  <div className="min-w-0">
                    <span className="text-[10px] font-semibold text-[#475e58] mr-1">DMS:</span>
                    <span className="font-mono text-[10px] text-[#0f241f] select-all">
                      {formatCoordDMS(visibleInspectedPoint.lat, visibleInspectedPoint.lng)}
                    </span>
                  </div>
                  <button
                    type="button"
                    title="Sao chép tọa độ DMS"
                    onClick={() =>
                      handleCopyCoord(formatCoordDMS(visibleInspectedPoint.lat, visibleInspectedPoint.lng), 'dms')
                    }
                    className="p-1 rounded hover:bg-[#d8e4e0]/60 text-[#0f766e] shrink-0"
                  >
                    {copiedCoordKind === 'dms' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {visibleOutsideNotice && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-[#0f241f]/90 text-white px-3.5 py-2 rounded-lg shadow-md text-xs font-medium">
          {visibleOutsideNotice}
        </div>
      )}

      {webglError && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 max-w-md bg-amber-50 border border-amber-300 text-amber-950 px-3.5 py-2.5 rounded-xl shadow-lg text-xs flex items-start gap-2">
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

      <div
        className="pointer-events-none absolute top-[116px] right-2.5 z-20 bg-white/90 backdrop-blur-sm border border-[#d8e4e0] rounded-lg shadow-xs px-2 py-1 text-[10.5px] font-mono font-semibold text-[#0f241f] tabular-nums"
        title="Mức zoom bản đồ hiện tại"
      >
        Z {zoomLevel.toFixed(1)}
      </div>

      <MapGL
        ref={mapRef}
        initialViewState={INITIAL_VIEW_STATE}
        mapStyle={BASE_MAP_STYLE}
        maxZoom={19.5}
        maxPitch={isTerrain3D ? 82 : 0}
        touchPitch={isTerrain3D}
        interactiveLayerIds={interactiveLayers}
        onLoad={handleMapLoad}
        onError={(e) => {
          const msg = e?.error?.message || '';
          if (msg.toLowerCase().includes('webgl')) {
            setWebglError('Thiết bị này gặp lỗi WebGL khi dựng 3D. Hãy thử tắt 3D hoặc bật Tăng tốc phần cứng trong trình duyệt.');
          }
        }}
        onZoom={(e) => setZoomLevel(e.viewState.zoom)}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        style={{ width: '100%', height: '100%' }}
      >
        <NavigationControl key={isTerrain3D ? 'nav-3d' : 'nav-2d'} position="top-right" visualizePitch={isTerrain3D} />

        {/* Chỉ mount nguồn DEM & raster khi thực sự bật để giảm mạnh tải mạng/RAM GPU trên máy khác */}
        {isTerrain3D && (
          <Source
            id="terrain-dem"
            type="raster-dem"
            tiles={[absApiUrl('/tiles/terrain/{z}/{x}/{y}.png?v=3')]}
            encoding="mapbox"
            tileSize={256}
            minzoom={7}
            maxzoom={14}
            bounds={RASTER_BOUNDS}
          />
        )}

        {showHillshade && (
          <Source
            id="terrain-hillshade-src"
            type="raster-dem"
            tiles={[absApiUrl('/tiles/terrain/{z}/{x}/{y}.png?v=3')]}
            encoding="mapbox"
            tileSize={256}
            minzoom={7}
            maxzoom={14}
            bounds={RASTER_BOUNDS}
          >
            <Layer
              id="terrain-hillshade"
              type="hillshade"
              beforeId="raster-top-anchor"
              paint={{
                'hillshade-exaggeration': 0.55,
                'hillshade-shadow-color': '#1e293b',
                'hillshade-highlight-color': '#fefce8',
                'hillshade-accent-color': '#0f766e'
              }}
            />
          </Source>
        )}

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
            key={`forest-${comparePair.from}-${comparePair.to}-${forestChangeFilter}`}
            type="raster"
            tiles={[
              absApiUrl(`/tiles/forest-range/${comparePair.from}/${comparePair.to}/{z}/{x}/{y}.png?show=${forestChangeFilter}&v=8`)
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
                'raster-opacity': rasterOpacity,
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
                'text-size': ['interpolate', ['linear'], ['zoom'], 9, 9.5, 13, 12],
                'text-padding': 8,
                'text-allow-overlap': false,
                'text-pitch-alignment': 'viewport',
                'text-rotation-alignment': 'viewport'
              }}
              paint={{
                'text-color': baseMapKind === 'satellite' ? '#fef08a' : '#451a03',
                'text-halo-color': baseMapKind === 'satellite' ? '#1c1917' : '#ffffff',
                'text-halo-width': 1.8,
                'text-halo-blur': 0.4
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
              'fill-color': '#0d9488',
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
            beforeId="communes-top-anchor"
            minzoom={7.5}
            layout={{
              visibility: showCommuneBorders ? 'visible' : 'none',
              'text-field': ['get', 'ten_xa'],
              'text-font': ['Noto Sans Bold'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 9.5, 10, 11.5, 13, 13.5],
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
                baseMapKind === 'satellite' ? '#f8fafc' : '#0f241f'
              ],
              'text-halo-color': baseMapKind === 'satellite' ? '#0f172a' : '#ffffff',
              'text-halo-width': 1.8,
              'text-halo-blur': 0.5
            }}
          />
        </Source>

        {moduleMode === 'places' && activePlaceGroups.map((group) => {
          const meta = PLACE_LAYER_META[group];
          const maXaQuery = selectedCommuneId ? `&ma_xa=${encodeURIComponent(selectedCommuneId)}` : '';
          return (
            <Source
              key={`${group}-${selectedCommuneId || 'all'}`}
              id={`place-src-${group}`}
              type="vector"
              tiles={[absApiUrl(`/tiles/places/${group}/{z}/{x}/{y}.pbf?v=2${maXaQuery}`)]}
              minzoom={8}
              maxzoom={19}
            >
              {meta.geomKind === 'line' && meta.casingColor && (
                <Layer
                  id={`place-line-casing-${group}`}
                  type="line"
                  source-layer="places"
                  beforeId="place-lines-top-anchor"
                  minzoom={8.5}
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
                  minzoom={8.5}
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
                  id={`place-line-hit-${group}`}
                  type="line"
                  source-layer="places"
                  beforeId="place-lines-top-anchor"
                  minzoom={8.5}
                  layout={{ 'line-join': 'round', 'line-cap': 'round' }}
                  paint={{
                    'line-color': '#000000',
                    'line-width': 16,
                    'line-opacity': 0.01
                  }}
                />
              )}
              {meta.geomKind === 'line' && (
                <Layer
                  id={`place-line-lbl-${group}`}
                  type="symbol"
                  source-layer="places"
                  beforeId="place-lines-top-anchor"
                  minzoom={meta.labelMinZoom}
                  layout={{
                    'symbol-placement': 'line',
                    'symbol-spacing': 300,
                    'text-field': ['get', 'ten'],
                    'text-font': ['Noto Sans Bold'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 12],
                    'text-pitch-alignment': 'viewport',
                    'text-rotation-alignment': 'map',
                    'text-max-angle': 35
                  }}
                  paint={{
                    'text-color': meta.textColor,
                    'text-halo-color': meta.haloColor,
                    'text-halo-width': 1.4,
                    'text-halo-blur': 0.3
                  }}
                />
              )}
              {meta.geomKind === 'point' && (
                <Layer
                  id={`place-pt-${group}`}
                  type="circle"
                  source-layer="places"
                  minzoom={8.5}
                  paint={{
                    'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.6, 12, 4.0, 15, 5.8],
                    'circle-color': meta.color,
                    'circle-stroke-width': 1.2,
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
                    'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 12],
                    'text-offset': [0, -0.75],
                    'text-anchor': 'bottom',
                    'text-max-width': 9,
                    'text-allow-overlap': false,
                    'text-pitch-alignment': 'viewport'
                  }}
                  paint={{
                    'text-color': meta.textColor,
                    'text-halo-color': meta.haloColor,
                    'text-halo-width': 1.4,
                    'text-halo-blur': 0.3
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
                'fill-opacity': 0.28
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

        {visibleSelectedZone && (
          <Popup
            longitude={visibleSelectedZone.lng}
            latitude={visibleSelectedZone.lat}
            anchor="bottom"
            offset={10}
            closeButton={false}
            closeOnClick={false}
            maxWidth="280px"
            className="webgis-popup"
            onClose={() => setSelectedZone(null)}
          >
            <div className="min-w-[235px] text-xs text-[#0f241f]">
              <div
                className={`px-3 py-2 border-b flex items-center justify-between gap-2 ${
                  visibleSelectedZone.kind === 'loss'
                    ? 'bg-red-50 border-red-100'
                    : 'bg-cyan-50 border-cyan-100'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: visibleSelectedZone.kind === 'loss' ? '#dc2626' : '#0891b2' }}
                  />
                  <span className="truncate">
                    {visibleSelectedZone.kind === 'loss'
                      ? visibleSelectedZone.mode === 'cumulative'
                        ? 'Rừng mất tích lũy'
                        : 'Khoảnh rừng bị mất'
                      : visibleSelectedZone.mode === 'cumulative'
                        ? 'Rừng bổ sung tích lũy'
                        : 'Khoảnh rừng bổ sung'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedZone(null)}
                  title="Đóng"
                  className="p-0.5 rounded-md text-[#475e58] hover:text-[#0f241f] hover:bg-white/80 transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-3 space-y-2">
                <div className="flex items-center justify-between gap-3 text-[11px]">
                  <span className="text-[#475e58]">Giai đoạn</span>
                  <span className="px-2 py-0.5 rounded-md bg-[#f4f8f7] border border-[#d8e4e0] font-semibold text-[#0f241f] tabular-nums">
                    {visibleSelectedZone.from} → {visibleSelectedZone.to}
                  </span>
                </div>

                <div className="pt-1.5 border-t border-[#edf4f2] flex items-baseline justify-between gap-3">
                  <span className="text-[11px] text-[#475e58]">Diện tích</span>
                  <div className="text-right tabular-nums">
                    <strong className={`text-sm font-bold ${visibleSelectedZone.kind === 'loss' ? 'text-red-700' : 'text-cyan-700'}`}>
                      {visibleSelectedZone.areaHa.toLocaleString('vi-VN')} ha
                    </strong>
                    <span className="block text-[10.5px] text-[#475e58]">
                      ({Math.round(visibleSelectedZone.areaHa * 10000).toLocaleString('vi-VN')} m²)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </Popup>
        )}

        {inspectedPointGeoJson && (
          <Source id="inspected-point-src" type="geojson" data={inspectedPointGeoJson}>
            <Layer
              id="inspected-point-shadow"
              type="circle"
              paint={{
                'circle-radius': 4,
                'circle-color': '#0f241f',
                'circle-opacity': 0.35,
                'circle-blur': 0.4,
                'circle-pitch-alignment': 'map'
              }}
            />
            <Layer
              id="inspected-point-pin"
              type="symbol"
              layout={{
                'icon-image': 'inspect-pin',
                'icon-size': 1,
                'icon-anchor': 'bottom',
                'icon-allow-overlap': true,
                'icon-ignore-placement': true,
                'icon-pitch-alignment': 'viewport',
                'icon-rotation-alignment': 'viewport'
              }}
            />
          </Source>
        )}

        {selectedPlaceGeoJson && (
          <Source id="selected-place-src" type="geojson" data={selectedPlaceGeoJson}>
            <Layer
              id="selected-place-line"
              type="line"
              filter={['any', ['==', ['geometry-type'], 'LineString'], ['==', ['geometry-type'], 'MultiLineString']]}
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{
                'line-color': '#f59e0b',
                'line-width': 5.5,
                'line-opacity': 0.95
              }}
            />
            <Layer
              id="selected-place-point"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': 9,
                'circle-color': 'rgba(245, 158, 11, 0.28)',
                'circle-stroke-width': 2.5,
                'circle-stroke-color': '#f59e0b',
                'circle-pitch-alignment': 'viewport'
              }}
            />
          </Source>
        )}

        {draftProposalGeoJson && (
          <Source id="draft-proposal-src" type="geojson" data={draftProposalGeoJson}>
            <Layer
              id="draft-proposal-line"
              type="line"
              filter={['==', ['geometry-type'], 'LineString']}
              paint={{
                'line-color': '#f59e0b',
                'line-width': 3,
                'line-dasharray': [2, 1.5]
              }}
            />
            <Layer
              id="draft-proposal-point"
              type="circle"
              filter={['==', ['geometry-type'], 'Point']}
              paint={{
                'circle-radius': ['case', ['==', ['get', 'kind'], 'vertex'], 4.5, 7],
                'circle-color': '#f59e0b',
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
                'circle-pitch-alignment': 'viewport'
              }}
            />
          </Source>
        )}
      </MapGL>
    </main>
  );
};
