import pool from '../../../lib/db';
import jwt from 'jsonwebtoken';
import { logAuditAction } from './logger'; 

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

async function handler(req, res) {
  try {
    const { method } = req;

    switch (method) {
      case 'GET':
        return await handleGet(req, res);
      case 'POST':
        return await handlePost(req, res);
      default:
        res.setHeader('Allow', ['GET', 'POST']);
        return res.status(405).json({ message: 'Method not allowed' });
    }
  } catch (error) {
    console.error('What\'s New API error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
}

async function handleGet(req, res) {
  try {
    const [rows] = await pool.query(`
      SELECT * FROM whats_new 
      ORDER BY display_order ASC, created_at DESC
    `);
    
    return res.status(200).json(rows);
  } catch (error) {
    console.error('Error fetching what\'s new items:', error);
    return res.status(500).json({ message: 'Failed to fetch what\'s new items' });
  }
}

async function handlePost(req, res) {
  try {
    const {
      id,
      action,
      title,
      type = 'link',
      file_url,
      external_url,
      is_active = 1,
      is_key_document,
      display_order
    } = req.body;

    // DELETE
    if (action === 'delete') {
      if (!id) {
        return res.status(400).json({ message: 'Item ID is required' });
      }

      const [result] = await pool.query(
        `UPDATE whats_new SET is_active = 0, is_key_document = is_key_document, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [id]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "What's New item not found" });
      }

      const { userId, username } = getLoggedInUser(req);
      await logAuditAction(
        req, userId, username, 'WHATS_NEW', 'UPDATE',
        id, `Deactivated What's New item ID ${id}`
      );

      return res.status(200).json({
        message: "What's New item deactivated successfully"
      });
    }

    // UPDATE
    if (id) {
      const updates = [];
      const values = [];

      if (title !== undefined) {
        updates.push('title = ?');
        values.push(title);
      }
      if (type !== undefined) {
        updates.push('type = ?');
        values.push(type);
      }
      if (file_url !== undefined) {
        updates.push('file_url = ?');
        values.push(file_url);
      }
      if (external_url !== undefined) {
        updates.push('external_url = ?');
        values.push(external_url);
      }
      if (is_active !== undefined) {
        updates.push('is_active = ?');
        values.push(is_active);
      }
      if (is_key_document !== undefined) {
        updates.push('is_key_document = ?');
        values.push(is_key_document);
      }

      if (display_order !== undefined) {
        updates.push('display_order = ?');
        values.push(Number(display_order));
      }

      if (updates.length === 0) {
        return res.status(400).json({ message: 'No fields to update' });
      }

      values.push(id);

      const [result] = await pool.query(`
        UPDATE whats_new
         SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?
         `, values);

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "What's New item not found" });
      }

      const { userId, username } = getLoggedInUser(req);
      await logAuditAction(
        req, 
        userId, 
        username, 
        'WHATS_NEW', 
        'UPDATE',
        id, 
        `Updated What's New item ID ${id}`
      );

      return res.status(200).json({
        message: "What's New item updated successfully"
      });
    }

    // CREATE
    if (!title) {
      return res.status(400).json({ message: 'Title is required' });
    }

    if (type === 'pdf' && !file_url) {
      return res.status(400).json({
        message: 'File URL is required for PDF type'
      });
    }

    if (type === 'link' && !external_url) {
      return res.status(400).json({
        message: 'External URL is required for link type'
      });
    }

    const newDisplayOrder =
      display_order !== undefined
        ? Number(display_order)
        : 0;

    const [result] = await pool.query(
      `INSERT INTO whats_new
       (title, type, file_url, external_url, display_order, is_active, is_key_document)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [title, type, file_url || null, external_url || null,
       newDisplayOrder, is_active, is_key_document]
    );

    const { userId, username } = getLoggedInUser(req);
    await logAuditAction(
      req, 
      userId, 
      username, 
      'WHATS_NEW', 
      'CREATE',
      result.insertId,
      `Created What's New item: "${title}" (ID: ${result.insertId})`
    );

    return res.status(201).json({
      message: "What's New item created successfully",
      id: result.insertId
    });
  } catch (error) {
    console.error("What's New POST error:", error);
    return res.status(500).json({
      message: "Failed to process what's new item"
    });
  }
}

export default handler;