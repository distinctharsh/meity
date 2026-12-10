import pool from '@/lib/db';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

export default async function handler(req, res) {
  const { id } = req.query;
  

  function formatFileSize(bytes) {
  const MB = 1024 * 1024;

  if (bytes >= MB) {
    return `${(bytes / MB).toFixed(2)} MB`;
  }

  return `${(bytes / 1024).toFixed(2)} KB`;
}


  // Validate ID
  if (!id || id === null || id === undefined || id === '' || isNaN(Number(id))) {
    console.error('Invalid report ID:', id);
    return res.status(400).json({ message: 'Invalid report ID' });
  }

  if (req.method === 'GET') {
    try {
      // Get all files for this report
      const [rows] = await pool.query(
        'SELECT *, DATE_FORMAT(publish_date, \'%Y-%m-%d\') AS publish_date FROM report_files WHERE report_id = ? ORDER BY created_at DESC',
        [id]
      );
      return res.status(200).json(rows);
    } catch (e) {
      console.error('Get report files error', e);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else if (req.method === 'POST') {
    try {
      const { files } = req.body || {};
      if (!files || !Array.isArray(files) || files.length === 0) {
        return res.status(400).json({ message: 'No files provided' });
      }

      // Insert new files
      const insertPromises = files.map(file => {
        return pool.query(
          'INSERT INTO report_files (report_id, original_name, file_url, file_type, file_size, publish_date) VALUES (?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))',
          [id, file.original_name, file.file_url, file.file_type, formatFileSize(file.file_size), file.publish_date]
        );
      });

      await Promise.all(insertPromises);
      
      // Update item_count in reports table
      const [countResult] = await pool.query('SELECT COUNT(*) as count FROM report_files WHERE report_id = ?', [id]);
      const newCount = countResult[0]?.count || 0;
      await pool.query('UPDATE reports SET item_count = ? WHERE id = ?', [newCount, id]);

      return res.status(201).json({ message: 'Files added successfully' });
    } catch (e) {
      console.error('Add report files error', e);
      return res.status(500).json({ message: 'Internal server error' });
    }
  } else {
    return res.status(405).json({ message: 'Method not allowed' });
  }
}