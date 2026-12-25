'use strict';

const fs = require('fs');
const path = require('path');
const { createPool } = require('../../config/db');

// Chi xoa cac bang phat sinh khi nguoi dung thao tac; tuyet doi khong dung du lieu ban do va tai khoan.
const RUNTIME_TABLES = [
  'de_xuat_hieu_chinh_diem',
  'de_xuat_tuyen',
  'lich_su_de_xuat',
  'lo_cap_nhat_geojson'
];

const STAGING_DIR = path.resolve(__dirname, '../../uploads_staging');
const VITE_CACHE_DIR = path.resolve(__dirname, '../../../map/node_modules/.vite');

/**
 * Xoa thu muc/file an toan, chi canh bao khi file dang bi khoa thay vi dung ca quy trinh.
 */
function safeRemovePath(targetPath, label, dryRun) {
  if (!fs.existsSync(targetPath)) {
    console.log(`  - ${label}: khong ton tai, bo qua.`);
    return;
  }
  if (dryRun) {
    console.log(`  - [DRY-RUN] Se xoa ${label}: ${targetPath}`);
    return;
  }
  try {
    fs.rmSync(targetPath, { recursive: true, force: true });
    console.log(`  - Da xoa ${label}`);
  } catch (err) {
    console.warn(`  ! Khong the xoa ${label} (${err.code || err.message})`);
  }
}

async function cleanRuntime() {
  const dryRun = process.argv.includes('--dry-run');
  const pool = createPool();
  const vacuumTargets = [];

  console.log(dryRun
    ? '=== CHE DO KIEM TRA (--dry-run): KHONG XOA DU LIEU ==='
    : '=== BAT DAU DON DEP DU LIEU VAN HANH & BO DEM ===');

  try {
    console.log('\n[1/4] Bang thao tac nguoi dung:');
    const existingRuntimeTables = [];
    for (const table of RUNTIME_TABLES) {
      const regRes = await pool.query('SELECT to_regclass($1) AS tbl', [`public.${table}`]);
      if (!regRes.rows[0]?.tbl) {
        console.log(`  - ${table}: chua ton tai, bo qua.`);
        continue;
      }
      const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM "${table}"`);
      const count = cntRes.rows[0]?.cnt ?? 0;
      existingRuntimeTables.push({ table, count });
      if (dryRun) {
        console.log(`  - [DRY-RUN] ${table}: ${count} ban ghi se bi xoa`);
      }
    }
    if (!dryRun && existingRuntimeTables.length > 0) {
      const tableListSql = existingRuntimeTables.map((item) => `"${item.table}"`).join(', ');
      await pool.query(`TRUNCATE TABLE ${tableListSql} RESTART IDENTITY`);
      for (const item of existingRuntimeTables) {
        console.log(`  - ${item.table}: da xoa ${item.count} ban ghi & reset ID`);
        vacuumTargets.push(item.table);
      }
    }

    console.log('\n[2/4] Bang sao luu tam (_backup_*):');
    const bkpRes = await pool.query(
      `SELECT tablename
       FROM pg_tables
       WHERE schemaname = 'public' AND tablename LIKE '\\_backup\\_%' ESCAPE '\\'
       ORDER BY tablename`
    );
    if (bkpRes.rows.length === 0) {
      console.log('  - Khong co bang _backup_* nao.');
    } else {
      for (const row of bkpRes.rows) {
        const name = row.tablename;
        if (!/^_backup_[a-z0-9_]+$/.test(name)) {
          console.warn(`  ! Bo qua ten bang khong hop le: ${name}`);
          continue;
        }
        if (dryRun) {
          console.log(`  - [DRY-RUN] Se xoa bang ${name}`);
        } else {
          await pool.query(`DROP TABLE IF EXISTS "${name}"`);
          console.log(`  - Da xoa bang ${name}`);
        }
      }
    }

    console.log('\n[3/4] Phien dang nhap trong nguoi_dung (giu nguyen tai khoan):');
    const userTbl = await pool.query('SELECT to_regclass($1) AS tbl', ['public.nguoi_dung']);
    if (!userTbl.rows[0]?.tbl) {
      console.log('  - Bang nguoi_dung chua ton tai, bo qua.');
    } else {
      const totalRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM nguoi_dung');
      const totalUsers = totalRes.rows[0]?.cnt ?? 0;

      const colRes = await pool.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'nguoi_dung'
           AND column_name IN ('active_session_id', 'session_last_seen')`
      );
      const hasSessionCols = colRes.rows.length === 2;

      if (!hasSessionCols) {
        console.log(`  - Giu nguyen ${totalUsers} tai khoan (chua co cot phien dang nhap).`);
      } else {
        const activeRes = await pool.query(
          `SELECT COUNT(*)::int AS cnt
           FROM nguoi_dung
           WHERE active_session_id IS NOT NULL OR session_last_seen IS NOT NULL`
        );
        const activeCount = activeRes.rows[0]?.cnt ?? 0;
        if (dryRun) {
          console.log(`  - [DRY-RUN] Se ngat ${activeCount} phien dang treo; giu nguyen ${totalUsers} tai khoan.`);
        } else {
          await pool.query(
            `UPDATE nguoi_dung
             SET active_session_id = NULL, session_last_seen = NULL
             WHERE active_session_id IS NOT NULL OR session_last_seen IS NOT NULL`
          );
          console.log(`  - Da ngat ${activeCount} phien dang treo; giu nguyen ${totalUsers} tai khoan.`);
          vacuumTargets.push('nguoi_dung');
        }
      }
    }

    if (!dryRun && vacuumTargets.length > 0) {
      console.log('\n[*] Thu hoi dung luong CSDL (VACUUM ANALYZE):');
      for (const tbl of vacuumTargets) {
        await pool.query(`VACUUM ANALYZE "${tbl}"`);
        console.log(`  - VACUUM ANALYZE ${tbl}: xong`);
      }
    }

    console.log('\n[4/4] Tep tam & bo dem tren o dia:');
    if (!fs.existsSync(STAGING_DIR)) {
      console.log('  - server/uploads_staging: khong ton tai, bo qua.');
    } else {
      const entries = fs.readdirSync(STAGING_DIR).filter((name) => name !== '.gitkeep');
      if (entries.length === 0) {
        console.log('  - server/uploads_staging: trong.');
      } else {
        for (const entry of entries) {
          safeRemovePath(path.join(STAGING_DIR, entry), `uploads_staging/${entry}`, dryRun);
        }
      }
    }

    safeRemovePath(VITE_CACHE_DIR, 'map/node_modules/.vite', dryRun);

    console.log('\n=== HOAN TAT ===');
    console.log('Da giu nguyen: nguoi_dung, 7 lop dia danh, xa/tinh, duong_dong_muc, tiles/, .backup/');
  } finally {
    await pool.end();
  }
}

cleanRuntime().catch((err) => {
  console.error('\n[LOI] Khong the don dep:', err.message);
  process.exit(1);
});
