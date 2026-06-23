// Vercel Serverless Function - RSVP Data Collection
// POST /api/rsvp  → saves submission
// GET  /api/rsvp  → returns all submissions (admin)

const DATA_FILE = '/tmp/rsvp-data.json';

function readData() {
  try {
    const fs = require('fs');
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    }
  } catch (e) {
    console.error('Read error:', e);
  }
  return [];
}

function writeData(data) {
  try {
    const fs = require('fs');
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('Write error:', e);
  }
}

module.exports = async (req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // Handle preflight
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // GET - return all submissions (for admin viewing)
  if (req.method === 'GET') {
    const data = readData();
    return res.status(200).json({
      count: data.length,
      attending: data.filter(d => d.status === 'yes').length,
      totalAdults: data.filter(d => d.status === 'yes').reduce((sum, d) => sum + (d.adults || 0), 0),
      totalChildren: data.filter(d => d.status === 'yes').reduce((sum, d) => sum + (d.children || 0), 0),
      totalGuests: data.filter(d => d.status === 'yes').reduce((sum, d) => sum + (d.adults || 0) + (d.children || 0), 0),
      submissions: data
    });
  }

  // POST - new RSVP submission
  if (req.method === 'POST') {
    const { name, status, adults, children, notes, timestamp } = req.body || {};

    // Validation
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ error: 'שם הוא שדה חובה' });
    }

    if (!status || !['yes', 'no'].includes(status)) {
      return res.status(400).json({ error: 'נא לבחור סטטוס הגעה' });
    }

    const parsedAdults = status === 'yes' ? Math.min(Math.max(parseInt(adults) || 1, 1), 20) : 0;
    const parsedChildren = status === 'yes' ? Math.min(Math.max(parseInt(children) || 0, 0), 20) : 0;

    const submission = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: name.trim(),
      status: status,
      adults: parsedAdults,
      children: parsedChildren,
      guests: parsedAdults + parsedChildren, // keep for backward compat
      notes: (notes || '').trim(),
      timestamp: timestamp || new Date().toISOString(),
      ip: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown'
    };

    const data = readData();
    data.push(submission);
    writeData(data);

    console.log(`RSVP received: ${submission.name} - ${submission.status} (${parsedAdults} adults, ${parsedChildren} children)`);

    return res.status(201).json({
      success: true,
      message: 'RSVP received',
      id: submission.id
    });
  }

  // Method not allowed
  return res.status(405).json({ error: 'Method not allowed' });
};
