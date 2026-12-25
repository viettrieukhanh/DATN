import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Loader2, MapPin, Building2, Crosshair } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../services/api';
import { PLACE_LAYER_META, type PlaceGroup, type SearchPlaceTarget } from '../../types/domain';
import { formatCoordDD, formatCoordDMS, parseCoordinateInput } from '../../utils/geo';
import { normalizeViText } from '../../utils/text';

interface PointApiRow {
  id: number;
  source_table: PlaceGroup;
  ten_dia_danh: string;
  ten_xa: string | null;
  geometry: GeoJSON.Geometry | null;
}

interface LineApiRow {
  id: number;
  source_table: PlaceGroup;
  ten_tuyen: string;
  ten_xa: string | null;
  geometry: GeoJSON.Geometry | null;
}

type SearchEntry =
  | { kind: 'coord'; lat: number; lng: number }
  | { kind: 'commune'; ma_xa: string; ten_xa: string }
  | { kind: 'place'; item: SearchPlaceTarget };

/**
 * Ô tìm kiếm hợp nhất: lọc tức thì 92 xã/phường, tìm kiếm địa danh (điểm/tuyến) trong CSDL
 * và nhận diện tọa độ WGS84 (DD / DMS) để bay thẳng tới vị trí.
 * Hỗ trợ phím tắt Ctrl+K và điều hướng bằng mũi tên / Enter.
 */
export const CommuneSearch: React.FC = () => {
  const communes = useAppStore((state) => state.communes);
  const authToken = useAppStore((state) => state.authToken);
  const setSelectedCommuneId = useAppStore((state) => state.setSelectedCommuneId);
  const setFocusPlaceTarget = useAppStore((state) => state.setFocusPlaceTarget);
  const setCoordJumpTarget = useAppStore((state) => state.setCoordJumpTarget);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [placeResults, setPlaceResults] = useState<SearchPlaceTarget[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const trimmedQuery = query.trim();
  const parsedCoord = useMemo(() => parseCoordinateInput(trimmedQuery), [trimmedQuery]);

  const communeResults = useMemo(() => {
    const q = normalizeViText(trimmedQuery);
    if (!q) return [];
    return communes
      .filter(
        (c) =>
          normalizeViText(c.ten_xa).includes(q) ||
          (c.ma_xa || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [trimmedQuery, communes]);

  // Tìm kiếm địa danh (tên mới tendiadanh) trên CSDL qua API sẵn có với debounce 250ms
  useEffect(() => {
    if (trimmedQuery.length < 2 || parsedCoord) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearchingPlaces(true);
      try {
        const q = encodeURIComponent(trimmedQuery);
        const headers: Record<string, string> = authToken ? { Authorization: `Bearer ${authToken}` } : {};
        const [ptsRes, linesRes] = await Promise.all([
          fetch(apiUrl(`/api/places/points?q=${q}&limit=6`), { signal: controller.signal, headers }),
          fetch(apiUrl(`/api/places/lines?q=${q}&limit=6`), { signal: controller.signal, headers })
        ]);
        const ptsJson = ptsRes.ok ? ((await ptsRes.json()) as { data?: PointApiRow[] }) : { data: [] };
        const linesJson = linesRes.ok ? ((await linesRes.json()) as { data?: LineApiRow[] }) : { data: [] };

        const merged: SearchPlaceTarget[] = [
          ...(ptsJson.data || [])
            .filter((r) => r.geometry && r.source_table in PLACE_LAYER_META)
            .map((r) => ({
              id: r.id,
              source_table: r.source_table,
              ten: r.ten_dia_danh,
              ten_xa: r.ten_xa || null,
              geometry: r.geometry!
            })),
          ...(linesJson.data || [])
            .filter((r) => r.geometry && r.source_table in PLACE_LAYER_META)
            .map((r) => ({
              id: r.id,
              source_table: r.source_table,
              ten: r.ten_tuyen,
              ten_xa: r.ten_xa || null,
              geometry: r.geometry!
            }))
        ].slice(0, 8);

        if (!controller.signal.aborted) {
          setPlaceResults(merged);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setPlaceResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingPlaces(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, authToken, parsedCoord]);

  const visiblePlaceResults = useMemo(
    () => (trimmedQuery.length >= 2 && !parsedCoord ? placeResults : []),
    [trimmedQuery.length, parsedCoord, placeResults]
  );
  const entries = useMemo<SearchEntry[]>(
    () => [
      ...(parsedCoord ? [{ kind: 'coord' as const, lat: parsedCoord.lat, lng: parsedCoord.lng }] : []),
      ...communeResults.map((c) => ({ kind: 'commune' as const, ma_xa: c.ma_xa, ten_xa: c.ten_xa })),
      ...visiblePlaceResults.map((item) => ({ kind: 'place' as const, item }))
    ],
    [parsedCoord, communeResults, visiblePlaceResults]
  );

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      } else if (e.key === 'Escape') {
        setIsOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handlePick = (entry: SearchEntry) => {
    if (entry.kind === 'coord') {
      setFocusPlaceTarget(null);
      setCoordJumpTarget({
        lat: entry.lat,
        lng: entry.lng,
        label: formatCoordDD(entry.lat, entry.lng)
      });
    } else if (entry.kind === 'commune') {
      setFocusPlaceTarget(null);
      setSelectedCommuneId(entry.ma_xa);
    } else {
      setFocusPlaceTarget(entry.item);
    }
    setQuery('');
    setIsOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (entries.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, entries.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = entries[activeIndex] || entries[0];
      if (target) handlePick(target);
    }
  };

  return (
    <div ref={containerRef} className="relative z-20">
      <label className="h-9 px-2.5 flex items-center gap-2 rounded-lg bg-[#f4f8f7] border border-[#d8e4e0] focus-within:border-[#0f766e] focus-within:bg-white text-[#475e58] transition-colors">
        {isSearchingPlaces && trimmedQuery.length >= 2 ? (
          <Loader2 className="w-4 h-4 shrink-0 text-[#0f766e] animate-spin" aria-hidden="true" />
        ) : (
          <Search className="w-4 h-4 shrink-0 text-[#475e58]" aria-hidden="true" />
        )}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setActiveIndex(0);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Tìm xã, địa danh hoặc tọa độ..."
          className="w-full bg-transparent text-xs text-[#0f241f] placeholder-[#475e58]/70 focus:outline-none"
        />
      </label>

      {isOpen && trimmedQuery.length > 0 && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-[#d8e4e0] rounded-xl shadow-xl overflow-hidden max-h-80 overflow-y-auto">
          {entries.length === 0 ? (
            <div className="px-3 py-3 text-xs text-[#475e58]">
              {isSearchingPlaces ? 'Đang tìm kiếm trên CSDL...' : 'Không tìm thấy xã hoặc địa danh phù hợp.'}
            </div>
          ) : (
            <div>
              {parsedCoord && (
                <div>
                  <div className="px-3 py-1.5 bg-[#f4f8f7] border-b border-[#edf4f2] text-[10.5px] font-semibold uppercase tracking-wider text-[#475e58] flex items-center gap-1.5">
                    <Crosshair className="w-3 h-3 text-[#0f766e]" />
                    Tọa độ (WGS84)
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePick({ kind: 'coord', lat: parsedCoord.lat, lng: parsedCoord.lng })}
                    className={`w-full text-left px-3 py-2 text-xs transition-colors ${
                      activeIndex === 0 ? 'bg-[#edf4f2] text-[#0f766e]' : 'text-[#0f241f] hover:bg-[#f4f8f7]'
                    }`}
                  >
                    <div className="font-mono font-semibold">{formatCoordDD(parsedCoord.lat, parsedCoord.lng)}</div>
                    <div className="text-[10.5px] text-[#475e58] font-mono">
                      {formatCoordDMS(parsedCoord.lat, parsedCoord.lng)} · Đi tới vị trí
                    </div>
                  </button>
                </div>
              )}

              {communeResults.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 bg-[#f4f8f7] border-b border-[#edf4f2] text-[10.5px] font-semibold uppercase tracking-wider text-[#475e58] flex items-center gap-1.5">
                    <Building2 className="w-3 h-3 text-[#0f766e]" />
                    Xã / phường ({communeResults.length})
                  </div>
                  <ul className="divide-y divide-[#edf4f2]">
                    {communeResults.map((item, idx) => {
                      const entryIdx = (parsedCoord ? 1 : 0) + idx;
                      return (
                        <li key={`c-${item.ma_xa}`}>
                          <button
                            type="button"
                            onClick={() => handlePick({ kind: 'commune', ma_xa: item.ma_xa, ten_xa: item.ten_xa })}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between text-xs transition-colors ${
                              entryIdx === activeIndex ? 'bg-[#edf4f2] text-[#0f766e] font-medium' : 'text-[#0f241f] hover:bg-[#f4f8f7]'
                            }`}
                          >
                            <span className="truncate">{item.ten_xa}</span>
                            <span className="ml-2 text-[10.5px] font-mono text-[#475e58] shrink-0">{item.ma_xa}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {visiblePlaceResults.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 bg-[#f4f8f7] border-y border-[#edf4f2] text-[10.5px] font-semibold uppercase tracking-wider text-[#475e58] flex items-center gap-1.5">
                    <MapPin className="w-3 h-3 text-[#0284c7]" />
                    Địa danh CSDL ({visiblePlaceResults.length})
                  </div>
                  <ul className="divide-y divide-[#edf4f2]">
                    {visiblePlaceResults.map((item, pIdx) => {
                      const entryIdx = (parsedCoord ? 1 : 0) + communeResults.length + pIdx;
                      const meta = PLACE_LAYER_META[item.source_table];
                      return (
                        <li key={`p-${item.source_table}-${item.id}`}>
                          <button
                            type="button"
                            onClick={() => handlePick({ kind: 'place', item })}
                            className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 text-xs transition-colors ${
                              entryIdx === activeIndex ? 'bg-[#edf4f2] text-[#0f766e]' : 'text-[#0f241f] hover:bg-[#f4f8f7]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0 border border-[#0f241f]/25"
                                  style={{ backgroundColor: meta.color }}
                                />
                                <span className="font-medium truncate">{item.ten}</span>
                              </div>
                              {item.ten_xa && (
                                <p className="text-[10.5px] text-[#475e58] pl-3.5 truncate">{item.ten_xa}</p>
                              )}
                            </div>
                            <span className="px-1.5 py-0.5 rounded bg-[#f4f8f7] border border-[#d8e4e0] text-[10px] text-[#475e58] shrink-0">
                              {meta.label}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
