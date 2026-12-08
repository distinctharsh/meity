import pool from '@/lib/db';

export async function getRecentDocs() {
  try {

    const [rows] = await pool.query(`
      SELECT *
      FROM (
          -- Reports
          SELECT
              rf.id,
              rf.original_name AS title,
              rf.file_url,
              n.name AS nav_name,
              n.link AS nav_link,
              rf.publish_date AS document_date,
              'report' AS source_type
          FROM report_files rf
          INNER JOIN reports r
              ON r.id = rf.report_id
          LEFT JOIN navigation_items n
              ON n.id = r.nav_item_id
          WHERE r.is_active = 1
            AND rf.is_active = 1
            AND rf.publish_date IS NOT NULL
            AND rf.file_url IS NOT NULL

          UNION ALL

          -- RTI
          SELECT
              ri.id,
              ri.title,
              ri.file_url,
              NULL AS nav_name,
              NULL AS nav_link,
              COALESCE(ri.updated_at, ri.created_at) AS document_date,
              'rti' AS source_type
          FROM rti_items ri
          WHERE ri.is_active = 1
            AND ri.file_url IS NOT NULL
      ) AS recent_docs

      ORDER BY document_date DESC
      LIMIT 4;
    `);

    return rows || [];
  } catch (error) {
    throw error;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({
      message: 'Method not allowed'
    });
  }

  try {
    const rows = await getRecentDocs();
    return res.status(200).json(rows);
  } catch (error) {
    console.error('Error fetching recent reports:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
}