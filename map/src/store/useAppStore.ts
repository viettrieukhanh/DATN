import { create } from 'zustand';
import { apiUrl } from '../services/api';
import type {
  AuthUser,
  BaseMapKind,
  CommuneSummary,
  ForestChangeFilter,
  ForestCompareMode,
  ModuleMode,
  PlaceGroup,
  ProposalMode,
  ProvinceSummary,
  RasterOverlayLayer,
  SearchPlaceTarget,
  SelectedPlaceFeature,
  SystemDataStatus,
  UserRole
} from '../types/domain';

const TOKEN_STORAGE_KEY = 'webgis_auth_token';

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

interface AppState {
  moduleMode: ModuleMode;
  userRole: UserRole;
  authUser: AuthUser | null;
  authToken: string | null;
  isSidebarCollapsed: boolean;
  isTerrain3D: boolean;
  terrainExaggeration: number;
  showHillshade: boolean;
  showContours: boolean;
  baseMapKind: BaseMapKind;
  activeRasterLayer: RasterOverlayLayer;
  rasterOpacity: number;
  forestCompareMode: ForestCompareMode;
  forestChangeFilter: ForestChangeFilter;
  activeForestYear: number;
  showCommuneBorders: boolean;
  showSlopeLayer: boolean;
  isPointInspectMode: boolean;
  isPlaceEditMode: boolean;
  forestYearFrom: number;
  forestYearTo: number;
  activePlaceGroups: PlaceGroup[];
  proposalMode: ProposalMode;
  selectedPlaceFeature: SelectedPlaceFeature | null;
  focusPlaceTarget: SearchPlaceTarget | null;

  province: ProvinceSummary | null;
  communes: CommuneSummary[];
  selectedCommuneId: string | null;
  dataStatus: SystemDataStatus | null;
  isLoadingCommunes: boolean;
  communesError: string | null;

  initAuth: () => Promise<void>;
  setAuthSession: (token: string, user: AuthUser) => void;
  logout: () => void;
  fetchCommunes: () => Promise<void>;
  fetchDataStatus: () => Promise<void>;
  setModuleMode: (mode: ModuleMode) => void;
  setUserRole: (role: UserRole) => void;
  toggleSidebar: () => void;
  setIsTerrain3D: (enabled: boolean) => void;
  setTerrainExaggeration: (value: number) => void;
  setShowHillshade: (visible: boolean) => void;
  setShowContours: (visible: boolean) => void;
  setBaseMapKind: (kind: BaseMapKind) => void;
  setActiveRasterLayer: (layer: RasterOverlayLayer) => void;
  setRasterOpacity: (opacity: number) => void;
  setForestCompareMode: (mode: ForestCompareMode) => void;
  setForestChangeFilter: (filter: ForestChangeFilter) => void;
  setActiveForestYear: (year: number) => void;
  setShowCommuneBorders: (visible: boolean) => void;
  setShowSlopeLayer: (visible: boolean) => void;
  setIsPointInspectMode: (enabled: boolean) => void;
  setIsPlaceEditMode: (enabled: boolean) => void;
  setForestYearRange: (from: number, to: number) => void;
  togglePlaceGroup: (group: PlaceGroup) => void;
  setProposalMode: (mode: ProposalMode) => void;
  setSelectedPlaceFeature: (feature: SelectedPlaceFeature | null) => void;
  setFocusPlaceTarget: (target: SearchPlaceTarget | null) => void;
  setSelectedCommuneId: (maXa: string | null) => void;
}

const DEFAULT_PLACE_GROUPS: PlaceGroup[] = [];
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
  showCommuneBorders: false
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

/**
 * Zustand store trung tâm quản lý trạng thái phân hệ, vai trò, lớp bản đồ và dữ liệu xã.
 */
export const useAppStore = create<AppState>((set, get) => ({
  moduleMode: 'places',
  userRole: 'giao_vien',
  authUser: null,
  authToken: readStoredToken(),
  isSidebarCollapsed: false,
  ...BASE_CLEAN_PRESET,
  terrainExaggeration: 1.0,
  baseMapKind: 'street',
  rasterOpacity: 0.78,
  forestCompareMode: 'single',
  forestChangeFilter: 'all',
  activeForestYear: 2025,
  isPointInspectMode: false,
  isPlaceEditMode: false,
  forestYearFrom: 2017,
  forestYearTo: 2025,
  activePlaceGroups: DEFAULT_PLACE_GROUPS,
  proposalMode: 'none',
  selectedPlaceFeature: null,
  focusPlaceTarget: null,

  province: null,
  communes: [],
  selectedCommuneId: getInitialSelectedCommune(),
  dataStatus: null,
  isLoadingCommunes: false,
  communesError: null,

  initAuth: async () => {
    const token = get().authToken || readStoredToken();
    if (!token) return;
    try {
      const response = await fetch(apiUrl('/api/auth/me'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
        set({ authToken: null, authUser: null, userRole: 'giao_vien', isPlaceEditMode: false, proposalMode: 'none', selectedPlaceFeature: null });
        return;
      }
      const payload = (await response.json()) as { authenticated?: boolean; user?: AuthUser };
      if (payload.authenticated && payload.user) {
        const nextMode = payload.user.vai_tro === 'kiem_lam' ? 'forest' : 'places';
        const layerPreset = payload.user.vai_tro === 'dia_chinh'
          ? { moduleMode: 'places' as ModuleMode, ...getModuleLayerPreset('places'), activePlaceGroups: ALL_PLACE_GROUPS }
          : payload.user.vai_tro === 'kiem_lam'
            ? { moduleMode: nextMode as ModuleMode, ...getModuleLayerPreset(nextMode) }
            : {};
        set({ authToken: token, authUser: payload.user, userRole: payload.user.vai_tro, ...layerPreset });
      }
    } catch {
      // Giữ nguyên khi server tạm ngắt
    }
  },

  setAuthSession: (token, user) => {
    if (typeof window !== 'undefined') window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    const nextMode = user.vai_tro === 'kiem_lam' ? 'forest' : 'places';
    const layerPreset = user.vai_tro === 'dia_chinh'
      ? { moduleMode: 'places' as ModuleMode, ...getModuleLayerPreset('places'), activePlaceGroups: ALL_PLACE_GROUPS }
      : user.vai_tro === 'kiem_lam'
        ? { moduleMode: nextMode as ModuleMode, ...getModuleLayerPreset(nextMode), activePlaceGroups: [] as PlaceGroup[] }
        : { ...BASE_CLEAN_PRESET, activePlaceGroups: [] as PlaceGroup[] };
    set({
      authToken: token,
      authUser: user,
      userRole: user.vai_tro,
      ...layerPreset,
      isPlaceEditMode: false,
      proposalMode: 'none',
      selectedPlaceFeature: null
    });
  },

  logout: () => {
    if (typeof window !== 'undefined') window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    set({
      authToken: null,
      authUser: null,
      userRole: 'giao_vien',
      moduleMode: 'places',
      ...BASE_CLEAN_PRESET,
      activePlaceGroups: [],
      isPlaceEditMode: false,
      proposalMode: 'none',
      selectedPlaceFeature: null
    });
  },

  fetchCommunes: async () => {
    if (get().isLoadingCommunes) return;
    set({ isLoadingCommunes: true, communesError: null });
    try {
      const response = await fetch(apiUrl('/api/communes'));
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
      const response = await fetch(apiUrl('/api/system/data-status'));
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
      proposalMode: moduleMode === 'places' ? state.proposalMode : 'none',
      selectedPlaceFeature: moduleMode === 'places' ? state.selectedPlaceFeature : null
    })),
  setUserRole: (userRole) => set({ userRole }),
  toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
  setIsTerrain3D: (isTerrain3D) => set({ isTerrain3D }),
  setTerrainExaggeration: (terrainExaggeration) => set({ terrainExaggeration }),
  setShowHillshade: (showHillshade) => set({ showHillshade }),
  setShowContours: (showContours) => set({ showContours }),
  setBaseMapKind: (baseMapKind) => set({ baseMapKind }),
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
  setShowCommuneBorders: (showCommuneBorders) => set({ showCommuneBorders }),
  setIsPointInspectMode: (isPointInspectMode) =>
    set((state) => ({
      isPointInspectMode,
      isPlaceEditMode: isPointInspectMode ? false : state.isPlaceEditMode,
      proposalMode: isPointInspectMode ? 'none' : state.proposalMode,
      selectedPlaceFeature: isPointInspectMode ? null : state.selectedPlaceFeature
    })),
  setIsPlaceEditMode: (isPlaceEditMode) =>
    set((state) => ({
      isPlaceEditMode,
      isPointInspectMode: isPlaceEditMode ? false : state.isPointInspectMode,
      proposalMode: isPlaceEditMode ? state.proposalMode : 'none',
      selectedPlaceFeature: isPlaceEditMode ? state.selectedPlaceFeature : null
    })),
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

  setProposalMode: (proposalMode) =>
    set({
      proposalMode,
      isPointInspectMode: proposalMode !== 'none' ? false : undefined
    } as Partial<AppState>),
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
