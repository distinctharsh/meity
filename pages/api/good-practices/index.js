
import db from "@/lib/db";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      message: "Method not allowed",
    });
  }

  try {
    const [practices] = await db.query(`
      SELECT
        p.id,
        p.title,
        p.slug,
        p.description,
        p.year,
        p.level,
        p.beneficiaries,
        p.image,
        p.is_featured,
        p.display_order,
        c.id AS category_id,
        c.name AS category,
        s.id AS state_id,
        s.name AS state,
        p.numeracy,
        p.literacy,
        p.cases,
        p.states_covered AS statesCovered,
        p.assessment,
        p.baseline,
        p.source,
        p.chart_description AS chartDescription,
        p.officer_name AS officerName,
        p.officer_designation AS officerDesignation,
        p.department,
        p.email,
        p.phone,
        p.report_url AS reportUrl,
        p.similar_practice_ids AS similarPracticeIds
      FROM ncgg_practices p
      LEFT JOIN ncgg_categories c
        ON p.category_id = c.id AND c.is_active = 1
      LEFT JOIN ncgg_states s
        ON p.state_id = s.id AND s.is_active = 1
      WHERE p.is_active = 1
      ORDER BY p.display_order ASC, p.id DESC
    `);

    if (practices.length === 0) {
      return res.status(200).json([]);
    }

    const ids = practices.map((item) => item.id);
    const placeholders = ids.map(() => "?").join(",");

    const [gallery] = await db.query(
      `SELECT practice_id, image, caption
       FROM ncgg_gallery
       WHERE is_active = 1
       AND practice_id IN (${placeholders})
       ORDER BY display_order ASC, id ASC`,
      ids
    );

    const galleryMap = {};

    gallery.forEach((item) => {
      if (!galleryMap[item.practice_id]) {
        galleryMap[item.practice_id] = [];
      }

      galleryMap[item.practice_id].push(item);
    });

    const result = practices.map((item) => {
      let similarIds = item.similarPracticeIds || [];

      if (typeof similarIds === "string") {
        try {
          similarIds = JSON.parse(similarIds);
        } catch {
          similarIds = [];
        }
      }

      const images = galleryMap[item.id] || [];

      return {
        ...item,
        year: item.year ? String(item.year) : "",
        state: item.state || "Pan India",
        isFeatured: Boolean(item.is_featured),
        gallery: images.map((img) => img.image),
        galleryCaptions: images.map((img) => img.caption || ""),
        impact: {
          numeracy: item.numeracy,
          literacy: item.literacy,
          cases: item.cases,
          statesCovered: item.statesCovered,
          assessment: item.assessment,
          baseline: item.baseline,
          source: item.source,
          chartDescription: item.chartDescription,
        },
        contact: {
          name: item.officerName,
          designation: item.officerDesignation,
          department: item.department,
          email: item.email,
          phone: item.phone,
        },
        reportUrl: item.reportUrl,
        similarPracticeIds: similarIds,
      };
    });

    return res.status(200).json(result);

  } catch (error) {
    console.error("Good Practices API Error:", error);

    return res.status(500).json({
      message: "Failed to fetch good practices",
    });
  }
}
