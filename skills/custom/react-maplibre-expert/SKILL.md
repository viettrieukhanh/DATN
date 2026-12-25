---
name: react-maplibre-expert
description: >-
  Best practices for React, `react-map-gl/maplibre`, MapLibre GL JS, and Zustand map state
  integration. Use whenever building or modifying map components (`MainMap`), GeoJSON
  `<Source>`/`<Layer>` setups, hover/selection interactions, base map styles, or map
  rendering performance.
---

# React MapLibre GL JS Expert Guidelines

When working with `react-map-gl/maplibre` (v7+) and `maplibre-gl` in React + TypeScript projects:

1. **Dynamic Data Sources**: Never fallback to a string URL (e.g., `data={data || '/file.geojson'}`) if you intend to update `data` to a GeoJSON object later. Conditionally render `<Source>` only when the GeoJSON object is fully available.
2. **Memoization & O(N) Merging**: Wrap derived GeoJSON `FeatureCollection` and label collections in `useMemo`. When joining API attributes onto GeoJSON features, build lookup maps with `new window.Map(...)` (to avoid shadowing the `Map` component import) for $O(N)$ merging.
3. **Layer & Hover Management**: Toggle map modes via the `visibility` layout property (`'visible'` / `'none'`) instead of constantly mounting/unmounting `<Layer>` components. Track hovered feature IDs with `useRef` + `setFeatureState` (`promoteId` on `<Source>`) rather than triggering React state re-renders on every `mousemove`.
4. **Async Fetch & Style Invariants**: Guard GeoJSON `fetch` effects with a cancellation flag (`let ignore = false`) and expose clean error/retry handling. Preserve required Vietnamese sovereignty tile parameters (`gl=VN&hl=vi`) on custom raster base map `StyleSpecification`.
5. **State Management**: Keep shared map selection, view mode, and API/viewport state in Zustand (with in-flight request deduplication) when components outside the map need to react to it.