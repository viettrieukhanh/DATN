import { create } from 'zustand';
import { apiUrl } from '../services/api';
import type {
  AuthUser,
  BaseMapKind,
  CommuneSummary,
  CoordinateJumpTarget,
  ForestChangeFilter,
  ForestCompareMode,
  ForestHotspotItem,
  ForestHotspotKind,
  MeasureMode,
  ModuleMode,
  PlaceGroup,
  ProposalHistoryRecord,
  ProposalMode,
  ProposalRecord,
  ProvinceSummary,
  RasterOverlayLayer,
  SearchPlaceTarget,
  SelectedPlaceFeature,
  SystemDataStatus,
  UserRole
} from '../types/domain';

const TOKEN_STORAGE_KEY = 'webgis_auth_token';

function isPersistentSessionRole(role: UserRole): boolean {
  return role === 'quan_tri' || role === 'quan_ly';
}

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY) || window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredToken(token: string, role: UserRole) {
  if (typeof window === 'undefined') return;
  try {
    if (isPersistentSessionRole(role)) {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
  } catch { /* ignore */ }
}

function clearStoredToken() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch { /* ignore */ }
}

interface AppState {
  moduleMode: ModuleMode;
  userRole: UserRole;
  authUser: AuthUser | null;
  authToken: string | null;
  isSidebarCollapsed: boolean;
  isToolsRibbonOpen: boolean;
  isLayersPanelOpen: boolean;
  isTerrain3D: boolean;
  terrainExaggeration: number;
  showHillshade: boolean;
  showContours: boolean;
  baseMapKind: BaseMapKind;
  streetProvider: 'google' | 'arcgis' | 'osm';
  satelliteProvider: 'google' | 'arcgis';
  activeRasterLayer: RasterOverlayLayer;
  rasterOpacity: number;
  forestCompareMode: ForestCompareMode;
  forestChangeFilter: ForestChangeFilter;
  activeForestYear: number;
  showForestHotspots: boolean;
  forestHotspotKind: ForestHotspotKind;
  forestHotspots: ForestHotspotItem[];
  focusHotspotTarget: { hotspot: ForestHotspotItem; seq: number } | null;
  showCommuneBorders: boolean;
  showSlopeLayer: boolean;
  isPointInspectMode: boolean;
  isPlaceEditMode: boolean;
  measureMode: MeasureMode;
  coordJumpTarget: CoordinateJumpTarget | null;
  forestYearFrom: number;
  forestYearTo: number;
  activePlaceGroups: PlaceGroup[];
  refPlaceGroups: PlaceGroup[];
  showMyProposals: boolean;
  isProposalListOpen: boolean;
  proposals: ProposalRecord[];
  proposalHistory: ProposalHistoryRecord[];
  isLoadingProposals: boolean;
  proposalsLoaded: boolean;
  selectedProposal: ProposalRecord | null;
  placeTableLayer: PlaceGroup | null;
  mapZoom: number;
  proposalMode: ProposalMode;
  selectedPlaceFeature: SelectedPlaceFeature | null;
  focusPlaceTarget: SearchPlaceTarget | null;

  province: ProvinceSummary | null;
  communes: CommuneSummary[];
  selectedCommuneId: string | null;
  dataStatus: SystemDataStatus | null;
  isLoadingCommunes: boolean;
  communesError: string | null;
  sessionNotice: string | null;

  initAuth: () => Promise<void>;
  setAuthSession: (token: string, user: AuthUser) => void;
  setSessionNotice: (notice: string | null) => void;
  logout: (notifyServer?: boolean) => void;
  fetchCommunes: () => Promise<void>;
  fetchDataStatus: () => Promise<void>;
  setModuleMode: (mode: ModuleMode) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleToolsRibbon: () => void;
  setToolsRibbonOpen: (open: boolean) => void;
  setLayersPanelOpen: (open: boolean) => void;
  setIsTerrain3D: (enabled: boolean) => void;
  setTerrainExaggeration: (value: number) => void;
  setShowHillshade: (visible: boolean) => void;
  setShowContours: (visible: boolean) => void;
  setBaseMapKind: (kind: BaseMapKind) => void;
  setStreetProvider: (provider: 'google' | 'arcgis' | 'osm') => void;
  setSatelliteProvider: (provider: 'google' | 'arcgis') => void;
  setActiveRasterLayer: (layer: RasterOverlayLayer) => void;
  setRasterOpacity: (opacity: number) => void;
  setForestCompareMode: (mode: ForestCompareMode) => void;
  setForestChangeFilter: (filter: ForestChangeFilter) => void;
  setActiveForestYear: (year: number) => void;
  setShowForestHotspots: (visible: boolean) => void;
  setForestHotspotKind: (kind: ForestHotspotKind) => void;
  setForestHotspots: (items: ForestHotspotItem[]) => void;
  triggerFocusHotspot: (hotspot: ForestHotspotItem) => void;
  setShowCommuneBorders: (visible: boolean) => void;
  setShowSlopeLayer: (visible: boolean) => void;
  setIsPointInspectMode: (enabled: boolean) => void;
  setIsPlaceEditMode: (enabled: boolean) => void;
  setMeasureMode: (mode: MeasureMode) => void;
  setCoordJumpTarget: (target: CoordinateJumpTarget | null) => void;
  setForestYearRange: (from: number, to: number) => void;
  togglePlaceGroup: (group: PlaceGroup) => void;
  toggleRefPlaceGroup: (group: PlaceGroup) => void;
  setActivePlaceGroups: (groups: PlaceGroup[]) => void;
  setShowMyProposals: (visible: boolean) => void;
  setProposalListOpen: (open: boolean) => void;
  fetchProposals: () => Promise<void>;
  setSelectedProposal: (proposal: ProposalRecord | null) => void;
  setPlaceTableLayer: (layer: PlaceGroup | null) => void;
  setMapZoom: (zoom: number) => void;
  setProposalMode: (mode: ProposalMode) => void;
  setSelectedPlaceFeature: (feature: SelectedPlaceFeature | null) => void;
  setFocusPlaceTarget: (target: SearchPlaceTarget | null) => void;
  setSelectedCommuneId: (maXa: string | null) => void;
}

const DEFAULT_PLACE_GROUPS: PlaceGroup[] = ['hanh_chinh'];
const DEFAULT_REF_PLACE_GROUPS: PlaceGroup[] = ['dan_cu', 'tv_tuyen', 'kx_tuyen'];
const ALL_PLACE_GROUPS: PlaceGroup[] = [
  'hanh_chinh',
  'dan_cu',
  'sv_diem',
  'tv_diem',
  'kx_diem',
  'kx_tuyen',
  'tv_tuyen'
];

const BASE_CLEAN_PRESET = {
  isTerrain3D: false,
  showHillshade: false,
  showContours: false,
  activeRasterLayer: 'none' as RasterOverlayLayer,
  showSlopeLayer: false,
  showCommuneBorders: true
};

function getModuleLayerPreset(moduleMode: ModuleMode) {
  if (moduleMode === 'forest') {
    return {
      isTerrain3D: false,
      showHillshade: false,
      activeRasterLayer: 'forest' as RasterOverlayLayer,
      showSlopeLayer: false,
      showCommuneBorders: true
    };
  }
  if (moduleMode === 'terrain') {
    return {
      isTerrain3D: false,
      showHillshade: true,
      activeRasterLayer: 'elevation_bands' as RasterOverlayLayer,
      showSlopeLayer: false,
      showCommuneBorders: true
    };
  }
  return {
    isTerrain3D: false,
    showHillshade: false,
    activeRasterLayer: 'none' as RasterOverlayLayer,
    showSlopeLayer: false,
    showCommuneBorders: true
  };
}

function getInitialSelectedCommune(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('ma_xa')?.trim();
  return value || null;
}

function hasPreviewQueryParam(): boolean {
  if (typeof window === 'undefined') return false;
  const sp = new URLSearchParams(window.location.search);
  if (sp.get('preview_batch')?.trim()) return true;
  const rawKind = sp.get('proposal_kind')?.trim();
  const rawId = Number(sp.get('proposal_id'));
  return (rawKind === 'points' || rawKind === 'lines') && Number.isInteger(rawId) && rawId > 0;
}

/**
 * Zustand store trung tâm quản lý trạng thái phân hệ, vai trò, lớp bản đồ và dữ liệu xã.
 */
export const useAppStore = create<AppState>((set, get) => ({
  moduleMode: 'places',
  userRole: 'khach',
  authUser: null,
  authToken: readStoredToken(),
  isSidebarCollapsed: typeof window !== 'undefined' && window.innerWidth < 640,
  isToolsRibbonOpen: false,
  isLayersPanelOpen: false,
  ...BASE_CLEAN_PRESET,
  terrainExaggeration: 1.0,
  baseMapKind: 'street',
  streetProvider: 'google',
  satelliteProvider: 'google',
  rasterOpacity: 0.78,
  forestCompareMode: 'single',
  forestChangeFilter: 'all',
  activeForestYear: 2025,
  showForestHotspots: true,
  forestHotspotKind: 'loss',
  forestHotspots: [],
  focusHotspotTarget: null,
  isPointInspectMode: false,
  isPlaceEditMode: false,
  measureMode: 'none',
  coordJumpTarget: null,
  forestYearFrom: 2017,
  forestYearTo: 2025,
  activePlaceGroups: hasPreviewQueryParam() ? [] : DEFAULT_PLACE_GROUPS,
  refPlaceGroups: DEFAULT_REF_PLACE_GROUPS,
  showMyProposals: false,
  isProposalListOpen: false,
  proposals: [],
  proposalHistory: [],
  isLoadingProposals: false,
  proposalsLoaded: false,
  selectedProposal: null,
  placeTableLayer: null,
  mapZoom: 8.5,
  proposalMode: 'none',
  selectedPlaceFeature: null,
  focusPlaceTarget: null,

  province: null,
  communes: [],
  selectedCommuneId: getInitialSelectedCommune(),
  dataStatus: null,
  isLoadingCommunes: false,
  communesError: null,
  sessionNotice: null,

  initAuth: async () => {
    const token = get().authToken || readStoredToken();
    if (!token) return;
    try {
      const response = await fetch(apiUrl('/api/auth/me'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) {
        if (response.status !== 401 && response.status !== 403) {
          return;
        }
        const errPayload = (await response.json().catch(() => ({}))) as { code?: string; error?: string };
        const notice = errPayload.code === 'SESSION_REPLACED'
          || errPayload.code === 'SESSION_REVOKED'
          || errPayload.code === 'SESSION_EXPIRED'
          || errPayload.code === 'ACCOUNT_LOCKED'
          ? (errPayload.error || 'Phiên đăng nhập đã kết thúc.')
          : null;
        clearStoredToken();
        set({
          authToken: null,
          authUser: null,
          userRole: 'khach',
          ...(notice ? { sessionNotice: notice } : {}),
          isPlaceEditMode: false,
          showMyProposals: false,
          isProposalListOpen: false,
          proposals: [],
          proposalHistory: [],
          proposalsLoaded: false,
          selectedProposal: null,
          placeTableLayer: null,
          proposalMode: 'none',
          selectedPlaceFeature: null
        });
        return;
      }
      const payload = (await response.json()) as { authenticated?: boolean; user?: AuthUser };
      if (payload.authenticated && payload.user) {
        saveStoredToken(token, payload.user.vai_tro);
        const isPreview = hasPreviewQueryParam();
        const nextMode = payload.user.vai_tro === 'kiem_lam' ? 'forest' : 'places';
        const layerPreset = payload.user.vai_tro === 'dia_chinh' || payload.user.vai_tro === 'bien_tap' || payload.user.vai_tro === 'quan_ly'
          ? {
              moduleMode: 'places' as ModuleMode,
              ...getModuleLayerPreset('places'),
              baseMapKind: 'satellite' as BaseMapKind,
              ...(!isPreview ? { activePlaceGroups: ALL_PLACE_GROUPS } : {}),
              ...(payload.user.vai_tro !== 'dia_chinh' ? { showMyProposals: true } : {})
            }
          : payload.user.vai_tro === 'kiem_lam' && !isPreview
            ? { moduleMode: nextMode as ModuleMode, ...getModuleLayerPreset(nextMode) }
            : {};
        set({ authToken: token, authUser: payload.user, userRole: payload.user.vai_tro, ...layerPreset });
      }
    } catch {
      // Giữ nguyên khi server tạm ngắt
    }
  },

  setAuthSession: (token, user) => {
    saveStoredToken(token, user.vai_tro);
    const nextMode = user.vai_tro === 'kiem_lam' ? 'forest' : 'places';
    const layerPreset = user.vai_tro === 'dia_chinh' || user.vai_tro === 'bien_tap' || user.vai_tro === 'quan_ly'
      ? {
          moduleMode: 'places' as ModuleMode,
          ...getModuleLayerPreset('places'),
          baseMapKind: 'satellite' as BaseMapKind,
          activePlaceGroups: ALL_PLACE_GROUPS
        }
      : user.vai_tro === 'kiem_lam'
        ? {
            moduleMode: nextMode as ModuleMode,
            ...getModuleLayerPreset(nextMode),
            baseMapKind: 'street' as BaseMapKind,
            activePlaceGroups: [] as PlaceGroup[]
          }
        : { ...BASE_CLEAN_PRESET, baseMapKind: 'street' as BaseMapKind, activePlaceGroups: DEFAULT_PLACE_GROUPS };
    set({
      authToken: token,
      authUser: user,
      userRole: user.vai_tro,
      sessionNotice: null,
      ...layerPreset,
      isPlaceEditMode: false,
      showMyProposals: user.vai_tro === 'bien_tap' || user.vai_tro === 'quan_ly',
      isProposalListOpen: false,
      proposals: [],
      proposalHistory: [],
      isLoadingProposals: false,
      proposalsLoaded: false,
      selectedProposal: null,
      placeTableLayer: null,
      proposalMode: 'none',
      selectedPlaceFeature: null
    });
  },

  setSessionNotice: (sessionNotice) => set({ sessionNotice }),

  logout: (notifyServer = true) => {
    const token = get().authToken;
    if (notifyServer && token) {
      fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        keepalive: true
      }).catch(() => {});
    }
    clearStoredToken();
    set({
      authToken: null,
      authUser: null,
      userRole: 'khach',
      moduleMode: 'places',
      ...BASE_CLEAN_PRESET,
      baseMapKind: 'street',
      streetProvider: 'google',
      satelliteProvider: 'google',
      activePlaceGroups: DEFAULT_PLACE_GROUPS,
      isPlaceEditMode: false,
      showMyProposals: false,
      isProposalListOpen: false,
      proposals: [],
      proposalHistory: [],
      isLoadingProposals: false,
      proposalsLoaded: false,
      selectedProposal: null,
      placeTableLayer: null,
      proposalMode: 'none',
      selectedPlaceFeature: null
    });
  },

  fetchCommunes: async () => {
    if (get().isLoadingCommunes) return;
    set({ isLoadingCommunes: true, communesError: null });
    try {
      const token = get().authToken || readStoredToken();
      const response = await fetch(
        apiUrl('/api/communes'),
        token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = await response.json();
      set({
        province: payload.province || null,
        communes: Array.isArray(payload.communes) ? payload.communes : [],
        isLoadingCommunes: false
      });
    } catch (error) {
      set({
        isLoadingCommunes: false,
        communesError: error instanceof Error ? error.message : 'Không thể tải danh sách xã/phường.'
      });
    }
  },

  fetchDataStatus: async () => {
    try {
      const token = get().authToken || readStoredToken();
      const response = await fetch(
        apiUrl('/api/system/data-status'),
        token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
      );
      if (!response.ok) return;
      const payload = (await response.json()) as SystemDataStatus;
      set({ dataStatus: payload });
    } catch {
      // Giữ trạng thái im lặng khi server chưa sẵn sàng
    }
  },

  setModuleMode: (moduleMode) =>
    set((state) => ({
      moduleMode,
      ...getModuleLayerPreset(moduleMode),
      isPlaceEditMode: moduleMode === 'places' ? state.isPlaceEditMode : false,
      placeTableLayer: moduleMode === 'places' ? state.placeTableLayer : null,
      proposalMode: moduleMode === 'places' ? state.proposalMode : 'none',
      selectedPlaceFeature: moduleMode === 'places' ? state.selectedPlaceFeature : null
    })),
  toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
  setSidebarCollapsed: (isSidebarCollapsed) => set({ isSidebarCollapsed }),
  toggleToolsRibbon: () => set((state) => ({ isToolsRibbonOpen: !state.isToolsRibbonOpen })),
  setToolsRibbonOpen: (isToolsRibbonOpen) => set({ isToolsRibbonOpen }),
  setLayersPanelOpen: (isLayersPanelOpen) =>
    set((state) => ({
      isLayersPanelOpen,
      isProposalListOpen: isLayersPanelOpen ? false : state.isProposalListOpen
    })),
  setIsTerrain3D: (isTerrain3D) => set({ isTerrain3D }),
  setTerrainExaggeration: (terrainExaggeration) => set({ terrainExaggeration }),
  setShowHillshade: (showHillshade) => set({ showHillshade }),
  setShowContours: (showContours) => set({ showContours }),
  setBaseMapKind: (baseMapKind) => set({ baseMapKind }),
  setStreetProvider: (streetProvider) => set({ streetProvider }),
  setSatelliteProvider: (satelliteProvider) => set({ satelliteProvider }),
  setActiveRasterLayer: (activeRasterLayer) =>
    set({
      activeRasterLayer,
      showSlopeLayer: activeRasterLayer === 'slope'
    }),
  setRasterOpacity: (rasterOpacity) => set({ rasterOpacity }),
  setForestCompareMode: (forestCompareMode) =>
    set((state) => {
      if (forestCompareMode === 'pair' || forestCompareMode === 'cumulative') {
        const forestYearTo = Math.max(2018, state.forestYearTo);
        const forestYearFrom = Math.min(state.forestYearFrom, forestYearTo - 1);
        const activeForestYear =
          forestCompareMode === 'cumulative'
            ? forestYearFrom
            : state.activeForestYear;
        return { forestCompareMode, forestYearFrom, forestYearTo, activeForestYear };
      }
      return { forestCompareMode };
    }),
  setForestChangeFilter: (forestChangeFilter) => set({ forestChangeFilter }),
  setActiveForestYear: (activeForestYear) => set({ activeForestYear }),
  setShowForestHotspots: (showForestHotspots) => set({ showForestHotspots }),
  setForestHotspotKind: (forestHotspotKind) => set({ forestHotspotKind }),
  setForestHotspots: (forestHotspots) => set({ forestHotspots }),
  triggerFocusHotspot: (hotspot) =>
    set((state) => ({
      focusHotspotTarget: {
        hotspot,
        seq: (state.focusHotspotTarget?.seq || 0) + 1
      }
    })),
  setShowCommuneBorders: (showCommuneBorders) => set({ showCommuneBorders }),
  setIsPointInspectMode: (isPointInspectMode) =>
    set((state) => ({
      isPointInspectMode,
      isPlaceEditMode: isPointInspectMode ? false : state.isPlaceEditMode,
      measureMode: isPointInspectMode ? 'none' : state.measureMode,
      proposalMode: isPointInspectMode ? 'none' : state.proposalMode,
      selectedPlaceFeature: isPointInspectMode ? null : state.selectedPlaceFeature
    })),
  setIsPlaceEditMode: (isPlaceEditMode) =>
    set((state) => ({
      isPlaceEditMode,
      isPointInspectMode: isPlaceEditMode ? false : state.isPointInspectMode,
      measureMode: isPlaceEditMode ? 'none' : state.measureMode,
      proposalMode: isPlaceEditMode ? state.proposalMode : 'none',
      selectedPlaceFeature: isPlaceEditMode ? state.selectedPlaceFeature : null
    })),
  setMeasureMode: (measureMode) =>
    set(() => {
      if (measureMode === 'none') {
        return { measureMode: 'none' };
      }
      return {
        measureMode,
        isPointInspectMode: false,
        isPlaceEditMode: false,
        proposalMode: 'none',
        selectedPlaceFeature: null
      };
    }),
  setCoordJumpTarget: (coordJumpTarget) => set({ coordJumpTarget }),
  setShowSlopeLayer: (showSlopeLayer) =>
    set((state) => ({
      showSlopeLayer,
      activeRasterLayer: showSlopeLayer
        ? 'slope'
        : state.activeRasterLayer === 'slope'
          ? 'none'
          : state.activeRasterLayer
    })),
  setForestYearRange: (from, to) =>
    set((state) => {
      const forestYearFrom = Math.min(from, to);
      const forestYearTo = Math.max(from, to);
      const activeForestYear = Math.min(
        Math.max(state.activeForestYear, forestYearFrom),
        forestYearTo
      );
      return { forestYearFrom, forestYearTo, activeForestYear };
    }),

  togglePlaceGroup: (group) =>
    set((state) => {
      const exists = state.activePlaceGroups.includes(group);
      return {
        activePlaceGroups: exists
          ? state.activePlaceGroups.filter((item) => item !== group)
          : [...state.activePlaceGroups, group]
      };
    }),

  toggleRefPlaceGroup: (group) =>
    set((state) => {
      const exists = state.refPlaceGroups.includes(group);
      return {
        refPlaceGroups: exists
          ? state.refPlaceGroups.filter((item) => item !== group)
          : [...state.refPlaceGroups, group]
      };
    }),

  setActivePlaceGroups: (activePlaceGroups) => set({ activePlaceGroups }),
  setShowMyProposals: (showMyProposals) =>
    set((state) => ({
      showMyProposals,
      isProposalListOpen: showMyProposals,
      isLayersPanelOpen: showMyProposals ? false : state.isLayersPanelOpen,
      selectedProposal: showMyProposals ? state.selectedProposal : null
    })),
  setProposalListOpen: (isProposalListOpen) =>
    set((state) => ({
      isProposalListOpen,
      isLayersPanelOpen: isProposalListOpen ? false : state.isLayersPanelOpen
    })),
  setSelectedProposal: (selectedProposal) => set({ selectedProposal }),
  fetchProposals: async () => {
    const { authToken, userRole, isLoadingProposals } = get();
    if (!authToken || (userRole !== 'dia_chinh' && userRole !== 'bien_tap' && userRole !== 'quan_ly' && userRole !== 'quan_tri')) {
      set({ proposals: [], proposalHistory: [], isLoadingProposals: false, proposalsLoaded: false });
      return;
    }
    if (isLoadingProposals) return;
    set({ isLoadingProposals: true });
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [ptsRes, linesRes, histRes] = await Promise.all([
        fetch(apiUrl('/api/proposals/points'), { headers }),
        fetch(apiUrl('/api/proposals/lines'), { headers }),
        fetch(apiUrl('/api/proposals/history'), { headers })
      ]);
      if (get().authToken !== authToken) return;
      if (ptsRes.status === 401 || linesRes.status === 401 || histRes.status === 401) {
        const failedRes = ptsRes.status === 401 ? ptsRes : (linesRes.status === 401 ? linesRes : histRes);
        const errJson = (await failedRes.json().catch(() => ({}))) as { error?: string };
        get().logout(false);
        get().setSessionNotice(errJson.error || 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.');
        return;
      }
      const ptsJson = ptsRes.ok ? ((await ptsRes.json()) as { data?: Omit<ProposalRecord, 'kind'>[] }) : { data: [] };
      const linesJson = linesRes.ok ? ((await linesRes.json()) as { data?: Omit<ProposalRecord, 'kind'>[] }) : { data: [] };
      const histJson = histRes.ok ? ((await histRes.json()) as { data?: ProposalHistoryRecord[] }) : { data: [] };
      if (get().authToken !== authToken) return;
      const merged: ProposalRecord[] = [
        ...(ptsJson.data || []).map((r) => ({ ...r, kind: 'points' as const })),
        ...(linesJson.data || []).map((r) => ({ ...r, kind: 'lines' as const }))
      ].sort((a, b) => new Date(b.ngay_tao).getTime() - new Date(a.ngay_tao).getTime());
      set({
        proposals: merged,
        proposalHistory: Array.isArray(histJson.data) ? histJson.data : [],
        isLoadingProposals: false,
        proposalsLoaded: true
      });
    } catch {
      if (get().authToken === authToken) {
        set({ isLoadingProposals: false, proposalsLoaded: true });
      }
    }
  },
  setPlaceTableLayer: (placeTableLayer) => set({ placeTableLayer }),
  setMapZoom: (mapZoom) => set({ mapZoom }),

  setProposalMode: (proposalMode) =>
    set((state) => ({
      proposalMode,
      isPointInspectMode: proposalMode !== 'none' ? false : state.isPointInspectMode
    })),
  setSelectedPlaceFeature: (selectedPlaceFeature) => set({ selectedPlaceFeature }),
  setFocusPlaceTarget: (focusPlaceTarget) =>
    set((state) => {
      if (!focusPlaceTarget) return { focusPlaceTarget: null };
      const nextGroups = state.activePlaceGroups.includes(focusPlaceTarget.source_table)
        ? state.activePlaceGroups
        : [...state.activePlaceGroups, focusPlaceTarget.source_table];
      return {
        focusPlaceTarget,
        selectedPlaceFeature: null,
        moduleMode: 'places',
        showCommuneBorders: true,
        activePlaceGroups: nextGroups
      };
    }),
  setSelectedCommuneId: (selectedCommuneId) => set({ selectedCommuneId })
}));
