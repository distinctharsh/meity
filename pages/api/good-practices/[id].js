
import db from "@/lib/db";

export default async function handler(req, res) {
  const { id } = req.query;

  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  try {
    const [rows] = await db.query(
      `SELECT 
        p.*,
        c.name AS category,
        s.name AS state
       FROM ncgg_practices p
       LEFT JOIN ncgg_categories c ON p.category_id = c.id
       LEFT JOIN ncgg_states s ON p.state_id = s.id
       WHERE p.id = ? AND p.is_active = 1
       LIMIT 1`,
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({ message: "Practice not found" });
    }

    const practice = rows[0];

    const [gallery] = await db.query(
      `SELECT image, caption
       FROM ncgg_gallery
       WHERE practice_id = ? AND is_active = 1
       ORDER BY display_order ASC`,
      [practice.id]
    );

    return res.status(200).json({
      id: practice.id,
      title: practice.title,
      slug: practice.slug,
      category: practice.category,
      state: practice.state,
      year: practice.year,
      level: practice.level,
      beneficiaries: practice.beneficiaries,
      image: practice.image,
      description: practice.description,

      gallery: gallery.map(item => item.image),
      galleryCaptions: gallery.map(item => item.caption),

      impact: {
        numeracy: practice.numeracy,
        literacy: practice.literacy,
        cases: practice.cases,
        statesCovered: practice.states_covered,
        assessment: practice.assessment,
        baseline: practice.baseline,
        source: practice.source,
        chartDescription: practice.chart_description
      },

      contact: {
        name: practice.officer_name,
        designation: practice.officer_designation,
        department: practice.department,
        email: practice.email,
        phone: practice.phone
      },

      reportUrl: practice.report_url,

      similarPracticeIds: practice.similar_practice_ids
    });

  } catch (error) {
    console.error("Practice detail API error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
}
