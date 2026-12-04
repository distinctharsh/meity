import pool from '@/lib/db';
import fs from 'fs';
import path from 'path';

// 1. Log Login / Logout / Failed Login
export async function logAuditTrail(req, userId, username, action) {
  try {
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
    const userAgent = req.headers['user-agent'] || '';

    await pool.query(
      'INSERT INTO audit_trails (user_id, username, action, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
      [userId || null, username || 'Guest', action, ip, userAgent]
    );
  } catch (err) {
    console.error('Audit trail insert error:', err);
  }
}

// Footer JSON sync helper (server-side direct)
async function syncFooterJson() {
  try {
    const [rows] = await pool.query(
      `SELECT sections, social_links, copyright, updated_at FROM footer WHERE type = 'main' LIMIT 1`
    );

    if (!rows.length) return;

    const row = rows[0];
    const footerData = {
      sections: row.sections ? JSON.parse(row.sections) : [],
      social_links: row.social_links ? JSON.parse(row.social_links) : {},
      copyright: row.copyright || '',
      updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null
    };

    const filePath = path.join(process.cwd(), 'lib', 'footer.json');
    fs.writeFileSync(filePath, JSON.stringify(footerData, null, 2), 'utf8');
  } catch (err) {
    console.error('Footer JSON sync error:', err);
  }
}

// Recent Documents JSON sync helper


async function syncRecentDocs() {
  try {
    const [rows] = await pool.query(`
      SELECT
        r.id,
        rf.original_name AS title,
        rf.file_url,
        n.name AS nav_name,
        n.link AS nav_link
    FROM report_files rf
    INNER JOIN reports r
        ON r.id = rf.report_id
    LEFT JOIN navigation_items n
        ON n.id = r.nav_item_id
    WHERE r.is_active = 1
      AND rf.is_active = 1
      AND rf.publish_date >= MAKEDATE(YEAR(CURDATE()) - 1, 1)
      AND rf.publish_date <  MAKEDATE(YEAR(CURDATE()) + 1, 1)
    ORDER BY rf.created_at DESC
    LIMIT 4;
    `);

    const filePath = path.join(process.cwd(), 'lib', 'homeData.json');

    let homeData = {};

    if (fs.existsSync(filePath)) {
      homeData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }

    homeData.recentDocs = rows || [];

    fs.writeFileSync(
      filePath,
      JSON.stringify(homeData, null, 2),
      'utf8'
    );

    console.log('RecentDocs synced successfully');

  } catch (err) {
    console.error('RecentDocs sync error:', err);
  }
}



// 2. Log CRUD Actions (Create, Update, Delete)
export async function logAuditAction(req, userId, username, module, actionType, recordId, description) {
  try {
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';

    const [result] = await pool.query(
      `INSERT INTO audit_actions (user_id, username, module, action_type, record_id, description, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId || null, username || 'System Admin', module, actionType, recordId || null, description, ip]
    );
    

    const [rows] = await pool.query(
      `SELECT created_at FROM audit_actions WHERE id = ?`,
      [result.insertId]
    );

    if (rows.length) {
      await pool.query(
        `UPDATE footer SET updated_at = ? WHERE type = 'main'`,
        [rows[0].created_at]
      );
    }

    await syncFooterJson();

    const moduleName = String(module || '').trim().toLowerCase();

    if (
      moduleName === 'reports' ||
      moduleName === 'report_files'
    ) {
      await syncRecentDocs();
    }

  } catch (err) {
    console.error('Audit action insert error:', err);
  }
}