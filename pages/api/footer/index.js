import fs from 'fs';
import path from 'path';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  try {
    const filePath = path.join(process.cwd(), 'lib', 'footer.json');
    let footerData = {
      sections: [],
      social_links: {},
      copyright: '',
      updated_at: null
    };

    if (fs.existsSync(filePath)) {
      const fileBuffer = fs.readFileSync(filePath, 'utf8');
      footerData = JSON.parse(fileBuffer);
    }

    return res.status(200).json(footerData);
  } catch (error) {
    console.error('Error fetching public footer:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
}