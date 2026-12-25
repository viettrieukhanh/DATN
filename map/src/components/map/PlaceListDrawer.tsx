import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { apiUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { PLACE_LAYER_META, type PlaceGroup } from '../../types/domain';

interface PlaceListRow {
  id: number;
  source_table: PlaceGroup;
  ten: string;
  danh_tu_chung: string | null;
  ma_doi_tuong: string | null;
  ma_xa: string | null;
  ten_xa: string | null;
  chieu_dai_m: number | string | null;
}

interface PlaceListResponse {
  ready?: boolean;
  total?: number;
  offset?: number;
  limit?: number;
  has_more?: boolean;
  message?: string;
  data?: PlaceListRow[];
}

const BATCH_SIZE = 100;

interface PlaceListDrawerProps {
  layer: PlaceGroup;
  onClose: () => void;
}

/**
 * Ngăn kéo trượt từ dưới bản đồ hiển thị danh sách cuộn tải dần (100 dòng/đợt) cho 1 lớp địa danh.
 * Không kèm geometry ở danh sách; chỉ tải hình học khi nhấn chọn 1 dòng để bay tới bản đồ.
 */
export const PlaceListDrawer: React.FC<PlaceListDrawerProps> = ({ layer, onClose }) => {
  const authToken = useAppStore((s) => s.authToken);
  const selectedCommuneId = useAppStore((s) => s.selectedCommuneId);
  const communes = useAppStore((s) => s.communes);
  const setFocusPlaceTarget = useAppStore((s) => s.setFocusPlaceTarget);

  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [jumpingId, setJumpingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fetchState, setFetchState] = useState<{
    key: string;
    rows: PlaceListRow[];
    total: number;
    hasMore: boolean;
    error: string | null;
  }>({ key: '', rows: [], total: 0, hasMore: false, error: null });

  const scrollRef = useRef<HTMLDivElement>(null);
  const moreAbortRef = useRef<AbortController | null>(null);
  const featureAbortRef = useRef<AbortController | null>(null);
  const loadingMoreRef = useRef(false);

  const meta = PLACE_LAYER_META[layer];
  const isLine = meta.geomKind === 'line';
  const activeCommune = selectedCommuneId
    ? communes.find((c) => c.ma_xa === selectedCommuneId) || null
    : null;
  const appliedMaXa = selectedCommuneId || '';
  const filterKey = `${layer}|${debouncedQuery}|${appliedMaXa}`;

  const loading = fetchState.key !== filterKey;
  const rows = loading ? [] : fetchState.rows;
  const total = fetchState.total;
  const hasMore = !loading && fetchState.hasMore;
  const errorMsg = loading ? null : fetchState.error;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    if (!authToken) return;
    moreAbortRef.current?.abort();
    loadingMoreRef.current = false;
    const controller = new AbortController();

    const params = new URLSearchParams({
      limit: String(BATCH_SIZE),
      offset: '0'
    });
    if (debouncedQuery) params.set('q', debouncedQuery);
    if (appliedMaXa) params.set('ma_xa', appliedMaXa);

    fetch(apiUrl(`/api/places/list/${layer}?${params.toString()}`), {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${authToken}` }
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(res.status === 401 ? 'Phiên đăng nhập hết hạn.' : `Lỗi tải danh sách (HTTP ${res.status}).`);
        }
        return (await res.json()) as PlaceListResponse;
      })
      .then((payload) => {
        const nextRows = Array.isArray(payload.data) ? payload.data : [];
        const nextTotal = typeof payload.total === 'number' ? payload.total : nextRows.length;
        setFetchState({
          key: filterKey,
          rows: nextRows,
          total: nextTotal,
          hasMore: typeof payload.has_more === 'boolean' ? payload.has_more : nextRows.length < nextTotal,
          error: null
        });
        setLoadingMore(false);
        setActionError(null);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setFetchState({
          key: filterKey,
          rows: [],
          total: 0,
          hasMore: false,
          error: err instanceof Error ? err.message : 'Không tải được dữ liệu.'
        });
        setLoadingMore(false);
      });

    return () => controller.abort();
  }, [layer, debouncedQuery, appliedMaXa, authToken, filterKey]);

  useEffect(() => {
    return () => {
      moreAbortRef.current?.abort();
      featureAbortRef.current?.abort();
    };
  }, []);

  const loadMore = useCallback(() => {
    const currentRows = loading ? [] : fetchState.rows;
    if (!authToken || loading || !hasMore || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);

    moreAbortRef.current?.abort();
    const controller = new AbortController();
    moreAbortRef.current = controller;

    const params = new URLSearchParams({
      limit: String(BATCH_SIZE),
      offset: String(currentRows.length)
    });
    if (debouncedQuery) params.set('q', debouncedQuery);
    if (appliedMaXa) params.set('ma_xa', appliedMaXa);

    fetch(apiUrl(`/api/places/list/${layer}?${params.toString()}`), {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${authToken}` }
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as PlaceListResponse;
      })
      .then((payload) => {
        const nextChunk = Array.isArray(payload.data) ? payload.data : [];
        const existingIds = new Set(currentRows.map((r) => r.id));
        const addedCount = nextChunk.filter((r) => !existingIds.has(r.id)).length;
        const expectedTotal = typeof payload.total === 'number' ? payload.total : total;

        setFetchState((prev) => {
          if (prev.key !== filterKey) return prev;
          const seen = new Set(prev.rows.map((r) => r.id));
          const appended = nextChunk.filter((r) => !seen.has(r.id));
          const merged = [...prev.rows, ...appended];
          const nextTotal = typeof payload.total === 'number' ? payload.total : prev.total;
          const hasMoreFromApi = typeof payload.has_more === 'boolean' ? payload.has_more : merged.length < nextTotal;
          return {
            ...prev,
            rows: merged,
            total: nextTotal,
            hasMore: appended.length > 0 && hasMoreFromApi
          };
        });

        if (addedCount === 0 && currentRows.length < expectedTotal) {
          setActionError('Không có dòng mới trả về. Hãy khởi động lại backend (CHAY_DU_AN.bat) nếu vừa cập nhật code.');
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setActionError('Không tải thêm được các dòng tiếp theo.');
      })
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  }, [authToken, loading, hasMore, fetchState.rows, total, debouncedQuery, appliedMaXa, layer, filterKey]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || loading || !hasMore || loadingMoreRef.current) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 140) {
      loadMore();
    }
  }, [loading, hasMore, loadMore]);

  const handleRowClick = async (row: PlaceListRow) => {
    if (!authToken) return;
    featureAbortRef.current?.abort();
    const controller = new AbortController();
    featureAbortRef.current = controller;
    setJumpingId(row.id);
    setActionError(null);

    try {
      const res = await fetch(apiUrl(`/api/places/feature/${layer}/${row.id}`), {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (!res.ok) {
        throw new Error(res.status === 401 ? 'Phiên đăng nhập hết hạn.' : `Không tải được vị trí (HTTP ${res.status}).`);
      }
      const payload = (await res.json()) as {
        data?: { geometry?: GeoJSON.Geometry | null };
      };
      const geometry = payload.data?.geometry;
      if (!geometry) {
        setActionError('Đối tượng này chưa có tọa độ trên bản đồ.');
        return;
      }
      setFocusPlaceTarget({
        id: row.id,
        source_table: layer,
        ten: row.ten,
        ten_xa: row.ten_xa,
        geometry
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setActionError(err instanceof Error ? err.message : 'Không kết nối được API.');
    } finally {
      if (featureAbortRef.current === controller) {
        setJumpingId(null);
      }
    }
  };

  return (
    <section
      aria-label={`Danh sách lớp ${meta.label}`}
      className="absolute left-0 right-0 bottom-0 z-30 h-[38%] min-h-[230px] max-h-[380px] bg-white border-t border-[#d8e4e0] shadow-[0_-8px_28px_rgba(15,36,31,0.14)] flex flex-col"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <div className="px-3 sm:px-4 py-2 bg-[#edf4f2] border-b border-[#d8e4e0] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={
              isLine
                ? 'w-3.5 h-1.5 rounded-full shrink-0 border border-[#0f241f]/30'
                : 'w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f241f]/35'
            }
            style={{ backgroundColor: meta.color }}
          />
          <h3 className="text-xs sm:text-sm font-bold text-[#0f241f] truncate">{meta.label}</h3>
          <span className="px-1.5 py-0.5 rounded bg-white border border-[#d8e4e0] text-[10.5px] font-mono text-[#0f766e] tabular-nums shrink-0">
            {total.toLocaleString('vi-VN')} đối tượng
          </span>
          {activeCommune && (
            <span className="px-1.5 py-0.5 rounded bg-[#0f766e]/10 border border-[#0f766e]/25 text-[10.5px] font-medium text-[#0f766e] truncate max-w-[160px]">
              {activeCommune.ten_xa}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <label className="h-8 px-2 flex items-center gap-1.5 rounded-lg bg-white border border-[#d8e4e0] focus-within:border-[#0f766e] w-48 sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#475e58] shrink-0" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Tìm địa danh..."
              className="w-full bg-transparent text-xs text-[#0f241f] placeholder-[#475e58]/70 focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={onClose}
            title="Đóng bảng danh sách"
            className="h-8 w-8 rounded-lg border border-[#d8e4e0] bg-white hover:bg-[#d8e4e0]/60 text-[#475e58] hover:text-[#0f241f] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 min-h-0 overflow-auto">
        {loading ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-[#475e58]">
            <Loader2 className="w-4 h-4 animate-spin text-[#0f766e]" />
            Đang tải danh sách...
          </div>
        ) : errorMsg ? (
          <div className="h-full flex items-center justify-center px-4 text-xs text-red-700">
            {errorMsg}
          </div>
        ) : rows.length === 0 ? (
          <div className="h-full flex items-center justify-center px-4 text-xs text-[#475e58]">
            Không có đối tượng phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <>
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#f4f8f7] border-b border-[#d8e4e0] text-[10.5px] font-semibold uppercase tracking-wide text-[#475e58]">
                <tr>
                  <th className="py-2 pl-3 sm:pl-4 pr-2 w-12">STT</th>
                  <th className="py-2 px-2">Tên đối tượng</th>
                  <th className="py-2 px-2 hidden sm:table-cell">Loại</th>
                  <th className="py-2 px-2">Xã / phường</th>
                  {isLine && <th className="py-2 px-2 text-right hidden md:table-cell">Chiều dài</th>}
                  <th className="py-2 pl-2 pr-3 sm:pr-4 text-right w-14">Vị trí</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf4f2]">
                {rows.map((row, idx) => {
                  const lengthM = row.chieu_dai_m !== null && row.chieu_dai_m !== undefined
                    ? Number(row.chieu_dai_m)
                    : NaN;
                  const isJumping = jumpingId === row.id;
                  return (
                    <tr
                      key={`${layer}-${row.id}`}
                      onClick={() => handleRowClick(row)}
                      className="cursor-pointer hover:bg-[#edf4f2]/70 transition-colors"
                    >
                      <td className="py-1.5 pl-3 sm:pl-4 pr-2 font-mono text-[11px] text-[#647a74] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2 font-medium text-[#0f241f]">{row.ten}</td>
                      <td className="py-1.5 px-2 text-[#475e58] hidden sm:table-cell">
                        {row.danh_tu_chung || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-[#475e58]">{row.ten_xa || '—'}</td>
                      {isLine && (
                        <td className="py-1.5 px-2 text-right font-mono text-[11px] text-[#475e58] tabular-nums hidden md:table-cell">
                          {Number.isFinite(lengthM) && lengthM > 0
                            ? lengthM >= 1000
                              ? `${(lengthM / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
                              : `${Math.round(lengthM).toLocaleString('vi-VN')} m`
                            : '—'}
                        </td>
                      )}
                      <td className="py-1.5 pl-2 pr-3 sm:pr-4 text-right">
                        <span className="inline-flex items-center text-[#0f766e]">
                          {isJumping ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <MapPin className="w-3.5 h-3.5" />
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {loadingMore ? (
              <div className="py-2.5 flex items-center justify-center gap-2 text-[11px] text-[#475e58]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0f766e]" />
                Đang tải thêm...
              </div>
            ) : hasMore ? (
              <div className="py-2 flex justify-center border-t border-[#edf4f2]">
                <button
                  type="button"
                  onClick={loadMore}
                  className="px-3 py-1 rounded-md border border-[#d8e4e0] bg-[#f4f8f7] hover:bg-[#edf4f2] text-[11px] font-medium text-[#0f766e] transition-colors"
                >
                  Tải thêm ({(total - rows.length).toLocaleString('vi-VN')} dòng còn lại)
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="px-3 sm:px-4 py-1.5 bg-[#f4f8f7] border-t border-[#d8e4e0] flex items-center justify-between gap-2 text-[11px] text-[#475e58] shrink-0">
        <span className={actionError ? 'text-red-700' : ''}>
          {actionError || 'Nhấn vào một dòng để bay tới vị trí trên bản đồ'}
        </span>
        {!loading && total > 0 && (
          <span className="font-mono tabular-nums text-[#0f241f] shrink-0">
            Đang hiện {rows.length.toLocaleString('vi-VN')} / {total.toLocaleString('vi-VN')}
          </span>
        )}
      </div>
    </section>
  );
};
