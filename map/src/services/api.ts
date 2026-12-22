/**
 * Cấu hình base URL cho Backend API.
 * Nếu không cấu hình VITE_API_BASE_URL, mặc định dùng đường dẫn tương đối (qua Vite Proxy hoặc cùng host).
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

export const apiUrl = (endpoint: string): string => {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return API_BASE_URL ? `${API_BASE_URL}${cleanEndpoint}` : cleanEndpoint;
};

/**
 * Trả về URL tuyệt đối (kèm origin hiện tại) để Web Worker của MapLibre GL JS (blob:)
 * luôn phân giải đúng đường dẫn /tiles/* khi chạy qua Ngrok, LAN hoặc reverse proxy.
 */
export const absApiUrl = (endpoint: string): string => {
  const resolved = apiUrl(endpoint);
  if (/^https?:\/\//i.test(resolved)) return resolved;
  return typeof window !== 'undefined' ? `${window.location.origin}${resolved}` : resolved;
};
