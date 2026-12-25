---
name: postgis-spatial-queries
description: >-
  Advanced PostGIS and PostgreSQL rules for GIS, map, and disaster risk applications
  (including `thainguyen_ttdn`). Use whenever writing or reviewing SQL queries, `pg`
  database scripts, spatial migrations, materialized views, GeoJSON endpoints, or
  geographic table schemas.
---

# PostGIS and PostgreSQL Best Practices

Whenever interacting with PostgreSQL/PostGIS databases (such as `thainguyen_ttdn`) or geographic data:

1. **Materialized Views & Concurrency**: Use `MATERIALIZED VIEW` for heavy aggregations (e.g., `chi_so_nhan_khau`, risk indices). Run `REFRESH MATERIALIZED VIEW CONCURRENTLY <view_name>;` **outside** the write transaction (requires a `UNIQUE` index on the view) whenever underlying data changes.
2. **Safe Upserts & Transactions**: Prefer `INSERT ... ON CONFLICT (...) DO UPDATE` over dropping/truncating tables to preserve stability for connected clients. Wrap multi-statement writes in explicit `BEGIN` / `COMMIT` / `ROLLBACK` blocks via `pool.connect()` and always call `release()` in `finally`.
3. **Parameterized Queries**: Always use bound parameters (`$1`, `$2`, ...) with `pg` — never interpolate request or user values directly into SQL strings.
4. **Geometry & GeoJSON**: Standardize SRID to `4326` (WGS 84). Use `ST_AsGeoJSON(geom)::jsonb` for FeatureCollection responses, and prefer `ST_PointOnSurface(geom)` over `ST_Centroid(geom)` for polygon label coordinates so points stay inside concave boundaries.
5. **Indexing & Null Guards**: Ensure spatial indexes (`CREATE INDEX ... ON table USING GIST (geom);`) exist on geographic tables and filter `WHERE geom IS NOT NULL` when building GeoJSON collections.