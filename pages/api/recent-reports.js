import pool from '@/lib/db';

export async function getRecentDocs() {
  try {

    const [rows] = await pool.query(`
      SELECT
          result.id,
          result.title,
          result.file_url,
          result.nav_name,
          result.nav_link,
          result.source_type
      FROM
      (
          -- Records from report_files
          SELECT
              r.id,
              rf.original_name AS title,
              rf.file_url,
              n.name AS nav_name,
              rf.file_url AS nav_link,
              rf.publish_date,
              'report' AS source_type
          FROM report_files rf
          INNER JOIN reports r
              ON r.id = rf.report_id
          INNER JOIN navigation_items n
              ON n.id = r.nav_item_id
          WHERE r.is_active = 1
            AND rf.is_active = 1
            AND rf.publish_date >= MAKEDATE(YEAR(CURDATE()) - 1, 1)
            AND rf.publish_date < MAKEDATE(YEAR(CURDATE()) + 1, 1)
            AND r.nav_item_id IS NOT NULL

          UNION ALL

          -- Records from reports
          SELECT
              r.id,
              r.title,
              r.file_url,
              n.name AS nav_name,
              r.file_url AS nav_link,
              r.publish_date,
              'rti' AS source_type
          FROM reports r
          INNER JOIN navigation_items n
              ON n.id = r.nav_item_id
          WHERE r.is_active = 1
            AND r.type = 'pdf'
            AND r.publish_date >= MAKEDATE(YEAR(CURDATE()) - 1, 1)
            AND r.publish_date < MAKEDATE(YEAR(CURDATE()) + 1, 1)
            AND r.nav_item_id IS NOT NULL

          UNION ALL

          -- Records from rti_items
          SELECT
              r.id,
              r.title,
              r.file_url,
              'rti' AS nav_name,
              r.file_url AS nav_link,
              r.updated_at AS publish_date,
              'rti_items' AS source_type
          FROM rti_items r
          WHERE r.is_active = 1
            AND r.file_type = 'PDF'
            AND r.updated_at >= MAKEDATE(YEAR(CURDATE()) - 1, 1)
            AND r.updated_at < MAKEDATE(YEAR(CURDATE()) + 1, 1)

      ) AS result

      ORDER BY result.publish_date DESC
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