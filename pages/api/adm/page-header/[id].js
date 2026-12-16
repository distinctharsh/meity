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
  if (!id || isNaN(id)) return res.status(400).json({ message: 'Invalid id' });

  if (req.method === 'GET') {
    try {
      const [rows] = await pool.query( `SELECT id, page_path, background_url, title, description, overlay_gradient FROM page_headers WHERE id = ?`, [id]);
      if (!rows.length) return res.status(404).json({ message: 'Not found' });
      res.status(200).json(rows[0]);
    } catch (err) {
      console.error('Admin page header get error', err);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'POST' && req.body?.action !== 'delete') {
    try {
      const { page_path, background_url, title, description, overlay_gradient } = req.body;
      const [curRows] = await pool.query('SELECT * FROM page_headers WHERE id = ?', [id]);
      if (!curRows.length) return res.status(404).json({ message: 'Not found' });
      const cur = curRows[0];
      const next = {
        page_path: page_path !== undefined ? String(page_path).trim() : cur.page_path,
        background_url: background_url !== undefined ? String(background_url).trim() : cur.background_url,
        title: title !== undefined ? String(title).trim() : cur.title,
        description: description !== undefined ? String(description).trim() : cur.description,
        overlay_gradient: overlay_gradient !== undefined ? String(overlay_gradient).trim() : cur.overlay_gradient
      };
      const [r] = await pool.query(
        'UPDATE page_headers SET page_path = ?, background_url = ?, title = ?, description = ?, overlay_gradient = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [next.page_path, next.background_url, next.title, next.description, next.overlay_gradient, id]
      );
      if (!r.affectedRows) return res.status(404).json({ message: 'Not found' });

      const { userId, username } = getLoggedInUser(req);
      await logAuditAction(
        req,
        userId,
        username,
        'PAGE_HEADERS',
        'UPDATE',
        id,
        `Updated Page Header ID ${id} ("${next.page_path}")`
      );

      res.status(200).json({ message: 'Updated' });
    } catch (err) {
      console.error('Admin page header update error', err);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'POST' && req.body?.action === 'delete') {
    try {
      const [r] = await pool.query('DELETE FROM page_headers WHERE id = ?', [id]);
      if (!r.affectedRows) return res.status(404).json({ message: 'Not found' });

      const { userId, username } = getLoggedInUser(req);
      await logAuditAction(
        req,
        userId,
        username,
        'PAGE_HEADERS',
        'DELETE',
        id,
        `Deleted Page Header with ID ${id}`
      );

      res.status(200).json({ message: 'Deleted' });
    } catch (err) {
      console.error('Admin page header delete error', err);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}