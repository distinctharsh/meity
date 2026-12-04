import pool from '@/lib/db';
import jwt from 'jsonwebtoken';
import { logAuditAction } from '../logger';

const JWT_SECRET = process.env.JWT_SECRET;

function getLoggedInUser(req) {
  const token = req.cookies?.cms_token;
  if (!token || !JWT_SECRET) return { userId: null, username: 'System Admin' };
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return { userId: decoded.sub || null, username: decoded.username || 'Admin' };
  } catch (e) {
    return { userId: null, username: 'System Admin' };
  }
}

export default async function handler(req, res) {
  const { id } = req.query;
  // More robust ID validation
  if (!id || id === null || id === undefined || id === '' || isNaN(Number(id))) {
    console.error('Invalid report ID received:', id);
    return res.status(400).json({ message: 'Invalid report ID' });
  }

  if (req.method === 'GET') {
    try {
      // Detect nav_item_id and nav_link presence
      const [colsItem] = await pool.query('SHOW COLUMNS FROM reports LIKE ?', ['nav_item_id']);
      const [colsLink] = await pool.query('SHOW COLUMNS FROM reports LIKE ?', ['nav_link']);
      const hasNavItem = Array.isArray(colsItem) && colsItem.length > 0;
      const hasNavLink = Array.isArray(colsLink) && colsLink.length > 0;
      const selectCols = ['id', 'title', 'type', 'year', 'size', 'file_url', 'DATE_FORMAT(publish_date, \'%Y-%m-%d\') AS publish_date'];
      if (hasNavLink) selectCols.push('nav_link');
      if (hasNavItem) selectCols.push('nav_item_id');
      // include is_archived when present (for backward compatibility)
      const [colsArchived] = await pool.query('SHOW COLUMNS FROM reports LIKE ?', ['is_archived']);
      const hasArchived = Array.isArray(colsArchived) && colsArchived.length > 0;
      if (hasArchived) selectCols.push('is_archived');
      selectCols.push('item_count', 'display_order', 'is_active', 'created_at', 'updated_at');
      const select = `SELECT ${selectCols.join(', ')} FROM reports WHERE id = ?`;
      const [rows] = await pool.query(select, [id]);
      if (!rows.length) return res.status(404).json({ message: 'Not found' });
      return res.status(200).json(rows[0]);
    } catch (e) {
      console.error('Get report error', e);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'POST' && req.body.action !== 'delete') {
    try {
      const body = req.body || {};
      const { title, type, year, size, file_url, nav_item_id, nav_link, item_count, display_order, is_active, is_archived, status, publish_date } = body;
      const fields = [];
      const values = [];
      if (typeof title !== 'undefined') { fields.push('title = ?'); values.push(title); }
      if (typeof type !== 'undefined') { fields.push('type = ?'); values.push(type); }
      if (typeof year !== 'undefined') { fields.push('year = ?'); values.push(year); }
      if (typeof size !== 'undefined') { fields.push('size = ?'); values.push(size); }
      if (typeof file_url !== 'undefined') { fields.push('file_url = ?'); values.push(file_url || null); }
      // Check columns
      const [cols2] = await pool.query('SHOW COLUMNS FROM reports LIKE ?', ['nav_item_id']);
      const [cols3] = await pool.query('SHOW COLUMNS FROM reports LIKE ?', ['nav_link']);
      const [colsArchived2] = await pool.query('SHOW COLUMNS FROM reports LIKE ?', ['is_archived']);
      const hasNavItem2 = Array.isArray(cols2) && cols2.length > 0;
      const hasNavLink2 = Array.isArray(cols3) && cols3.length > 0;
      const hasArchived = Array.isArray(colsArchived2) && colsArchived2.length > 0;
      if (typeof nav_item_id !== 'undefined' && hasNavItem2) { fields.push('nav_item_id = ?'); values.push(nav_item_id || null); }
      if (typeof nav_link !== 'undefined' && hasNavLink2) { fields.push('nav_link = ?'); values.push(nav_link || null); }
      if (typeof item_count !== 'undefined') { fields.push('item_count = ?'); values.push(item_count); }
      if (typeof display_order !== 'undefined') { fields.push('display_order = ?'); values.push(display_order); }
      if (typeof publish_date !== 'undefined') { fields.push('publish_date = ?'); values.push(publish_date || null); }

      if (typeof status !== 'undefined' || typeof is_active !== 'undefined' || typeof is_archived !== 'undefined') {
        let statusValue = 1; // Default Active
        if (typeof status !== 'undefined' && status !== null && status !== '') {
          statusValue = Number(status);
        }
        else if (is_archived === true || is_archived === 'true') {
          statusValue = 2;
        }
        else if (typeof is_active === 'number') {
          statusValue = is_active;
        } else if (is_active === false || is_active === 'false') {
          statusValue = 0;
        } else if (is_active === true || is_active === 'true') {
          statusValue = 1;
        }
        fields.push('is_active = ?');
        values.push(statusValue);
      }
      
      if (typeof is_archived !== 'undefined' && hasArchived) { fields.push('is_archived = ?'); values.push(!!is_archived); }
      if (!fields.length) return res.status(400).json({ message: 'No valid fields to update' });
      const sql = `UPDATE reports SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
      values.push(id);
      const [result] = await pool.query(sql, values);
      if (result.affectedRows === 0) return res.status(404).json({ message: 'Not found' });

      const { userId, username } = getLoggedInUser(req);
      await logAuditAction(
        req,
        userId,
        username,
        'REPORTS',
        'UPDATE',
        id,
        `Updated Report ID ${id}`
      );

      return res.status(200).json({ message: 'Updated' });
    } catch (e) {
      console.error('Update report error', e);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'POST' && req.body.action === 'delete') {
    try {
      const [result] = await pool.query(
        'UPDATE reports SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [id]
      );
      if (result.affectedRows === 0) return res.status(404).json({ message: 'Not found' });

      const { userId, username } = getLoggedInUser(req);
      await logAuditAction(
        req,
        userId,
        username,
        'REPORTS',
        'DELETE',
        id,
        `Soft Deleted Report with ID ${id}`
      );

      return res.status(200).json({ message: 'Deleted' });
    } catch (e) {
      console.error('Delete report error', e);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else {
    return res.status(405).json({ message: 'Method not allowed' });
  }
}