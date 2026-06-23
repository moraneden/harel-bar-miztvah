/**
 * RSVP Backend Server - Persistent JSON storage for Bar Mitzvah RSVPs
 * Runs on OCI host alongside OpenClaw.
 * 
 * Usage: node rsvp-server.js [port]
 * Default port: 3456
 * 
 * Data stored in: rsvp-data.json (same directory)
 * 
 * Endpoints:
 *   POST /api/rsvp        → Submit RSVP
 *   GET  /api/rsvp        → View all submissions (admin)
 *   GET  /api/rsvp/export → Download as JSON file
 *   GET  /api/health      → Health check
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = parseInt(process.argv[2]) || 3456;
const DATA_FILE = path.join(__dirname, 'rsvp-data.json');
const CORS_ORIGIN = '*'; // Allow all origins (or restrict to harelbarmitzvah.party)

// Initialize data file
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, '[]');
}

function readData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    console.error('Read error:', e);
    return [];
  }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  setCors(res);

  // Preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    return res.end();
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // Health check
  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { status: 'ok', uptime: process.uptime() });
  }

  // RSVP endpoints
  if (pathname === '/api/rsvp' || pathname === '/api/rsvp/export') {

    // GET - return all submissions
    if (req.method === 'GET') {
      const data = readData();
      const summary = {
        count: data.length,
        attending: data.filter(d => d.status === 'yes').length,
        notAttending: data.filter(d => d.status === 'no').length,
        totalAdults: data.filter(d => d.status === 'yes').reduce((sum, d) => sum + (d.adults || 0), 0),
        totalChildren: data.filter(d => d.status === 'yes').reduce((sum, d) => sum + (d.children || 0), 0),
        totalGuests: data.filter(d => d.status === 'yes').reduce((sum, d) => sum + (d.adults || 0) + (d.children || 0), 0),
        lastUpdated: new Date().toISOString()
      };

      if (pathname === '/api/rsvp/export') {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="rsvp-data.json"'
        });
        return res.end(JSON.stringify({ summary, submissions: data }, null, 2));
      }

      return sendJson(res, 200, { ...summary, submissions: data });
    }

    // POST - new submission
    if (req.method === 'POST') {
      try {
        const body = await parseBody(req);
        const { name, status, adults, children, notes, timestamp } = body;

        // Validation
        if (!name || typeof name !== 'string' || name.trim().length === 0) {
          return sendJson(res, 400, { error: 'שם הוא שדה חובה' });
        }
        if (!status || !['yes', 'no'].includes(status)) {
          return sendJson(res, 400, { error: 'נא לבחור סטטוס הגעה' });
        }

        const parsedAdults = status === 'yes' ? Math.min(Math.max(parseInt(adults) || 1, 1), 20) : 0;
        const parsedChildren = status === 'yes' ? Math.min(Math.max(parseInt(children) || 0, 0), 20) : 0;

        const submission = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
          name: name.trim(),
          status: status,
          adults: parsedAdults,
          children: parsedChildren,
          guests: parsedAdults + parsedChildren, // backward compat
          notes: (notes || '').trim(),
          timestamp: timestamp || new Date().toISOString(),
          ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown'
        };

        const data = readData();

        // Dedup: if same name submitted before, update instead of duplicate
        const existingIdx = data.findIndex(d => d.name.toLowerCase() === submission.name.toLowerCase());
        if (existingIdx >= 0) {
          submission.id = data[existingIdx].id; // keep original ID
          data[existingIdx] = submission;
          console.log(`RSVP updated: ${submission.name} - ${submission.status} (${parsedAdults} adults, ${parsedChildren} children)`);
        } else {
          data.push(submission);
          console.log(`RSVP received: ${submission.name} - ${submission.status} (${parsedAdults} adults, ${parsedChildren} children)`);
        }

        writeData(data);

        return sendJson(res, 201, {
          success: true,
          message: 'RSVP received',
          id: submission.id,
          updated: existingIdx >= 0
        });
      } catch (e) {
        console.error('POST error:', e);
        return sendJson(res, 500, { error: 'שגיאת שרת פנימית' });
      }
    }

    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  // 404
  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`✓ RSVP Server running on port ${PORT}`);
  console.log(`  Data file: ${DATA_FILE}`);
  console.log(`  Endpoints:`);
  console.log(`    POST /api/rsvp        - Submit RSVP`);
  console.log(`    GET  /api/rsvp        - View all submissions`);
  console.log(`    GET  /api/rsvp/export - Download JSON`);
  console.log(`    GET  /api/health      - Health check`);
});
