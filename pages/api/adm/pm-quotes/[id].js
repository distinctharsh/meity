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
  const { id } = req.query;
  if (!id || isNaN(id)) return res.status(400).json({ message: 'Invalid PM Quote ID' });

  if (req.method === 'GET') {
    try {
      const [rows] = await pool.query(
        `SELECT
          id,
          quote_text,
          author,
          image_url,
          event_url,
          DATE_FORMAT(quote_date, '%Y-%m-%d') AS quote_date,
          updated_at
        FROM pm_quotes
        WHERE id = ?`,
        [id]
      );
      if (!rows.length) return res.status(404).json({ message: 'PM Quote not found' });
      res.status(200).json(rows[0]);
    } catch (error) {
      console.error('Error fetching PM quote by ID:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'POST') {
    const { action } = req.body;

    if (action !== 'update') {
      return res.status(400).json({
        message: 'Invalid action'
      });
    }
    try {
      const { quote_text, author, image_url, event_url, quote_date } = req.body;
      if (!quote_text || quote_text.toString().trim() === '') {
        return res.status(400).json({ message: 'quote_text is required' });
      }
      const finalDate = normalizeDate(quote_date);
      const [result] = await pool.query(
        'UPDATE pm_quotes SET quote_text = ?, author = ?, image_url = ?, event_url = ?, quote_date = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [quote_text, author || 'Prime Minister', image_url || null, event_url || null, finalDate, id]
      );
      if (result.affectedRows === 0) return res.status(404).json({ message: 'PM Quote not found' });

      const { userId, username } = getLoggedInUser(req);
      await logAuditAction(
        req,
        userId,
        username,
        'PM_QUOTES',
        'UPDATE',
        id,
        `Updated PM Quote ID ${id}`
      );

      res.status(200).json({ message: 'PM Quote updated successfully' });
    } catch (error) {
      console.error('Error updating PM quote:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'DELETE') {
    return res.status(405).json({ message: 'Delete is disabled for PM Quote' });
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}