import pool from '@/lib/db';
import jwt from 'jsonwebtoken';
import { logAuditAction } from '../logger';

const JWT_SECRET = process.env.JWT_SECRET;

function normalizeDate(value) {
  if (!value) {
    const d = new Date();
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0')
    ].join('-');
  }

  const date = String(value).trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return date;
  }

  throw new Error('Invalid quote_date format');
}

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
  if (req.method === 'GET') {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Surrogate-Control', 'no-store');
      const [rows] = await pool.query(`
        SELECT
          id,
          quote_text,
          author,
          image_url,
          event_url,
          DATE_FORMAT(quote_date, '%Y-%m-%d') AS quote_date,
          updated_at
        FROM pm_quotes
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 1
      `);
      res.status(200).json(rows[0] || null);
    } catch (error) {
      console.error('Error fetching PM quote:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'POST') {
    try {
      const { quote_text, author, image_url, event_url, quote_date } = req.body;
      if (!quote_text || quote_text.toString().trim() === '') {
        return res.status(400).json({ message: 'quote_text is required' });
      }
      const finalDate = normalizeDate(quote_date);
      const [rows] = await pool.query('SELECT id FROM pm_quotes ORDER BY updated_at DESC, created_at DESC LIMIT 1');
      
      const { userId, username } = getLoggedInUser(req);

      if (rows.length > 0) {
        const id = rows[0].id;
        await pool.query(
          'UPDATE pm_quotes SET quote_text = ?, author = ?, image_url = ?, event_url = ?, quote_date = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [quote_text, author || 'Prime Minister', image_url || null, event_url || null, finalDate, id]
        );

        await logAuditAction(
          req,
          userId,
          username,
          'PM_QUOTES',
          'UPDATE',
          id,
          `Updated PM Quote with ID ${id}`
        );

        return res.status(200).json({ id, message: 'PM Quote updated' });
      } else {
        const [result] = await pool.query(
          'INSERT INTO pm_quotes (quote_text, author, image_url, event_url, quote_date) VALUES (?, ?, ?, ?, ?)',
          [quote_text, author || 'Prime Minister', image_url || null, event_url || null, finalDate]
        );

        await logAuditAction(
          req,
          userId,
          username,
          'PM_QUOTES',
          'CREATE',
          result.insertId,
          `Created new PM Quote with ID ${result.insertId}`
        );

        return res.status(201).json({ id: result.insertId, message: 'PM Quote created' });
      }
    } catch (error) {
      console.error('Error saving PM quote:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}