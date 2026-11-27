// Faster Personal Injury Care — Attorney Lead Exchange
// Node + Express + Postgres. Roles: admin (the company) and attorney.
'use strict';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) { console.error('DATABASE_URL is required'); process.exit(1); }
const dbHost = (() => { try { return new URL(DATABASE_URL).hostname } catch { return '' } })();
// Render internal hostnames have no dots and don't need TLS; external/managed hosts do.
const pool = new Pool({ connectionString: DATABASE_URL, ssl: /^(localhost|127\.0\.0\.1)$/.test(dbHost) || !dbHost.includes('.') || process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false } });
const q = (text, params) => pool.query(text, params);
const PROD = process.env.NODE_ENV === 'production';
const COMPANY = process.env.COMPANY_NAME || 'Faster Personal Injury Care';

/* ---------------- schema ---------------- */
let migrated;
function migrate() { return migrated || (migrated = migrateNow()); }
async function migrateNow() {
  const c = await pool.connect();
  await c.query('SELECT pg_advisory_lock(424242)');
  try { await c.query(`
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'attorney', name TEXT NOT NULL, firm TEXT, bar_number TEXT, phone TEXT,
    status TEXT NOT NULL DEFAULT 'pending', agreement_version TEXT, agreement_sig TEXT, agreement_ip TEXT, agreement_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires TIMESTAMPTZ NOT NULL);
  CREATE TABLE IF NOT EXISTS sources (
    id SERIAL PRIMARY KEY, name TEXT NOT NULL, contact TEXT, email TEXT, phone TEXT, notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS leads (
    id SERIAL PRIMARY KEY, ref TEXT UNIQUE NOT NULL,
    headline TEXT NOT NULL, accident_type TEXT, incident_date DATE, county TEXT, city TEXT,
    injuries TEXT, treatment TEXT, liability TEXT, insurance TEXT, police_report BOOLEAN DEFAULT false, summary TEXT,
    client_name TEXT, client_phone TEXT, client_email TEXT, client_language TEXT, private_notes TEXT,
    consent_at TIMESTAMPTZ, consent_method TEXT,
    source_id INT REFERENCES sources(id),
    status TEXT NOT NULL DEFAULT 'available',
    assigned_to INT REFERENCES users(id), assigned_at TIMESTAMPTZ, claim_sig TEXT, claim_ip TEXT,
    retained_at TIMESTAMPTZ, returned_reason TEXT,
    settlement_amount NUMERIC(14,2), settled_at DATE, fee_pct NUMERIC(6,3), fee_amount NUMERIC(14,2),
    source_pct NUMERIC(6,3), source_amount NUMERIC(14,2), invoice_no TEXT, invoiced_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ, paid_note TEXT, source_paid_at TIMESTAMPTZ,
    care_requested_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS events (
    id SERIAL PRIMARY KEY, lead_id INT REFERENCES leads(id) ON DELETE CASCADE, user_id INT REFERENCES users(id) ON DELETE SET NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now(), text TEXT NOT NULL);
  ALTER TABLE leads ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS lead_passes (user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE, at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(user_id, lead_id));
  CREATE INDEX IF NOT EXISTS leads_status ON leads(status);
  CREATE INDEX IF NOT EXISTS leads_assigned ON leads(assigned_to);
  INSERT INTO settings(key,value) VALUES ('fee_pct','5'),('source_pct','2.5'),('agreement_version','2026-11-27') ON CONFLICT DO NOTHING;`); } finally { await c.query('SELECT pg_advisory_unlock(424242)'); c.release(); }
}
async function settings() { const r = await q('SELECT key,value FROM settings'); return Object.fromEntries(r.rows.map(x => [x.key, x.value])); }

/* ---------------- auth helpers ---------------- */
function hashPw(pw) { const salt = crypto.randomBytes(16); const h = crypto.scryptSync(pw, salt, 64); return salt.toString('hex') + ':' + h.toString('hex'); }
function checkPw(pw, stored) { const [s, h] = String(stored).split(':'); if (!s || !h) return false; const c = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64); return crypto.timingSafeEqual(c, Buffer.from(h, 'hex')); }
function cookies(req) { return Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=').map(decodeURIComponent)).filter(a => a[0])); }
async function newSession(res, userId) {
  const id = crypto.randomBytes(32).toString('hex');
  await q("INSERT INTO sessions(id,user_id,expires) VALUES ($1,$2, now() + interval '14 days')", [id, userId]);
  res.setHeader('Set-Cookie', `sid=${id}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${14 * 86400}${PROD ? '; Secure' : ''}`);
}
const limiter = new Map();
function rateLimit(key, max = 10, windowMs = 15 * 60e3) { const now = Date.now(); const e = limiter.get(key) || { n: 0, t: now }; if (now - e.t > windowMs) { e.n = 0; e.t = now } e.n++; limiter.set(key, e); return e.n <= max; }
const ip = req => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const money = n => Math.round(Number(n) * 100) / 100;
const str = (v, max = 4000) => v == null ? null : String(v).trim().slice(0, max) || null;
async function log(leadId, userId, text) { await q('INSERT INTO events(lead_id,user_id,text) VALUES ($1,$2,$3)', [leadId, userId, text]); }

/* ---------------- app ---------------- */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'none'");
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(express.json({ limit: '200kb' }));
app.get('/healthz', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', maxAge: '5m' }));

// CSRF defense: every API write must carry X-Requested-With (browsers can't set it cross-site without CORS) and same-origin cookies are SameSite=Lax.
app.use('/api', (req, res, next) => { if (req.method !== 'GET' && req.get('X-Requested-With') !== 'pilx') return res.status(403).json({ error: 'Bad request origin' }); next(); });
app.use('/api', async (req, res, next) => {
  try {
    const sid = cookies(req).sid;
    if (sid) { const r = await q('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires>now()', [sid]); req.user = r.rows[0] || null; req.sid = sid; }
    next();
  } catch (e) { next(e); }
});
const need = role => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Please sign in' });
  if (role === 'admin' && req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  if (role === 'attorney' && req.user.role !== 'attorney') return res.status(403).json({ error: 'Attorneys only' });
  if (req.user.role === 'attorney' && req.user.status !== 'approved' && role !== 'any') return res.status(403).json({ error: 'Your account is waiting for approval' });
  next();
};
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const pubUser = u => u && ({ id: u.id, email: u.email, role: u.role, name: u.name, firm: u.firm, bar_number: u.bar_number, phone: u.phone, status: u.status, agreement_at: u.agreement_at, agreement_version: u.agreement_version });

/* ---- account ---- */
app.get('/api/me', wrap(async (req, res) => { const s = await settings(); const hasAdmin = (await q("SELECT 1 FROM users WHERE role='admin' LIMIT 1")).rowCount > 0; res.json({ user: pubUser(req.user), fee_pct: +s.fee_pct, source_pct: +s.source_pct, agreement_version: s.agreement_version, company: COMPANY, needsSetup: !hasAdmin }); }));

app.post('/api/setup', wrap(async (req, res) => {
  const token = process.env.ADMIN_SETUP_TOKEN;
  if (!token || !req.body.token || !crypto.timingSafeEqual(Buffer.from(String(req.body.token).padEnd(64).slice(0, 64)), Buffer.from(token.padEnd(64).slice(0, 64)))) return res.status(403).json({ error: 'Invalid setup link' });
  if ((await q("SELECT 1 FROM users WHERE role='admin'")).rowCount) return res.status(409).json({ error: 'Admin already set up — sign in instead' });
  const { email, password, name, phone } = req.body;
  if (!email || !password || String(password).length < 10) return res.status(400).json({ error: 'Email and a password of at least 10 characters are required' });
  const r = await q("INSERT INTO users(email,pass_hash,role,name,phone,status) VALUES (lower($1),$2,'admin',$3,$4,'approved') RETURNING *", [str(email, 200), hashPw(String(password)), str(name, 200) || 'Admin', str(phone, 40)]);
  await newSession(res, r.rows[0].id); res.json({ user: pubUser(r.rows[0]) });
}));

app.post('/api/signup', wrap(async (req, res) => {
  if (!rateLimit('signup:' + ip(req), 5, 60 * 60e3)) return res.status(429).json({ error: 'Too many attempts, try later' });
  const b = req.body, s = await settings();
  for (const k of ['name', 'firm', 'bar_number', 'email', 'phone', 'password', 'signature']) if (!str(b[k])) return res.status(400).json({ error: 'Please fill in every field' });
  if (String(b.password).length < 10) return res.status(400).json({ error: 'Password must be at least 10 characters' });
  if (!b.agree || !b.az_licensed) return res.status(400).json({ error: 'You must confirm your Arizona license and accept the agreement' });
  if (str(b.signature).toLowerCase() !== str(b.name).toLowerCase()) return res.status(400).json({ error: 'Type your full name exactly as your signature' });
  try {
    const r = await q(`INSERT INTO users(email,pass_hash,name,firm,bar_number,phone,agreement_version,agreement_sig,agreement_ip,agreement_at)
      VALUES (lower($1),$2,$3,$4,$5,$6,$7,$8,$9,now()) RETURNING *`, [str(b.email, 200), hashPw(String(b.password)), str(b.name, 200), str(b.firm, 200), str(b.bar_number, 40), str(b.phone, 40), s.agreement_version, str(b.signature, 200), ip(req)]);
    await newSession(res, r.rows[0].id); res.json({ user: pubUser(r.rows[0]) });
  } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'That email already has an account' }); throw e; }
}));

app.post('/api/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  if (!rateLimit('login:' + ip(req) + ':' + email, 8)) return res.status(429).json({ error: 'Too many attempts — wait 15 minutes' });
  const r = await q('SELECT * FROM users WHERE email=$1', [email]);
  const u = r.rows[0];
  if (!u || !checkPw(String(req.body.password || ''), u.pass_hash)) return res.status(401).json({ error: 'Wrong email or password' });
  if (u.status === 'suspended') return res.status(403).json({ error: 'This account is suspended' });
  await newSession(res, u.id); res.json({ user: pubUser(u) });
}));
app.post('/api/logout', wrap(async (req, res) => { if (req.sid) await q('DELETE FROM sessions WHERE id=$1', [req.sid]); res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0'); res.json({ ok: true }); }));
app.post('/api/password', need('any'), wrap(async (req, res) => {
  if (!checkPw(String(req.body.current || ''), req.user.pass_hash)) return res.status(400).json({ error: 'Current password is wrong' });
  if (String(req.body.next || '').length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters' });
  await q('UPDATE users SET pass_hash=$1 WHERE id=$2', [hashPw(String(req.body.next)), req.user.id]);
  await q('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [req.user.id, req.sid]); res.json({ ok: true });
}));

/* ---- attorney ---- */
const PUBLIC_COLS = 'id,ref,is_demo,headline,accident_type,incident_date,county,city,injuries,treatment,liability,insurance,police_report,summary,status,created_at';
const CASE_COLS = PUBLIC_COLS + ',client_name,client_phone,client_email,client_language,assigned_at,retained_at,settlement_amount,settled_at,fee_pct,fee_amount,invoice_no,invoiced_at,paid_at,care_requested_at,returned_reason';

app.get('/api/leads', need('attorney'), wrap(async (req, res) => {
  const r = await q(`SELECT ${PUBLIC_COLS}, EXISTS(SELECT 1 FROM lead_passes p WHERE p.lead_id=leads.id AND p.user_id=$1) passed
    FROM leads WHERE status='available' ORDER BY created_at DESC LIMIT 200`, [req.user.id]);
  res.json(r.rows);
}));
app.get('/api/leads/:id', need('attorney'), wrap(async (req, res) => {
  const r = await q(`SELECT ${CASE_COLS}, assigned_to FROM leads WHERE id=$1`, [+req.params.id]);
  const l = r.rows[0];
  if (!l) return res.status(404).json({ error: 'Lead not found' });
  if (l.assigned_to === req.user.id) { delete l.assigned_to; const ev = await q('SELECT at,text FROM events WHERE lead_id=$1 ORDER BY at DESC LIMIT 50', [l.id]); return res.json({ ...l, mine: true, events: ev.rows }); }
  if (l.status !== 'available') return res.status(410).json({ error: 'This lead has already been claimed' });
  const pub = {}; for (const k of PUBLIC_COLS.split(',')) pub[k] = l[k];
  res.json(pub);
}));
app.post('/api/leads/:id/pass', need('attorney'), wrap(async (req, res) => {
  if (req.body.undo) await q('DELETE FROM lead_passes WHERE user_id=$1 AND lead_id=$2', [req.user.id, +req.params.id]);
  else await q('INSERT INTO lead_passes(user_id,lead_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user.id, +req.params.id]);
  res.json({ ok: true });
}));
app.post('/api/passes/reset', need('attorney'), wrap(async (req, res) => { await q('DELETE FROM lead_passes WHERE user_id=$1', [req.user.id]); res.json({ ok: true }); }));
app.post('/api/leads/:id/claim', need('attorney'), wrap(async (req, res) => {
  const sig = str(req.body.signature, 200);
  if (!req.body.agree || !sig || sig.toLowerCase() !== String(req.user.name).toLowerCase()) return res.status(400).json({ error: 'Type your full name exactly as on your account to sign' });
  if (!req.body.no_conflict) return res.status(400).json({ error: 'Please confirm you ran a conflict check' });
  const s = await settings();
  const r = await q(`UPDATE leads SET status='assigned', assigned_to=$1, assigned_at=now(), claim_sig=$2, claim_ip=$3, fee_pct=$4, source_pct=$5
     WHERE id=$6 AND status='available' RETURNING id,ref`, [req.user.id, sig, ip(req), s.fee_pct, s.source_pct, +req.params.id]);
  if (!r.rowCount) return res.status(409).json({ error: 'Sorry — another firm claimed this lead first' });
  await log(r.rows[0].id, req.user.id, `Claimed by ${req.user.name} (${req.user.firm}); referral fee of ${s.fee_pct}% of gross settlement accepted by e-signature`);
  res.json({ ok: true, id: r.rows[0].id });
}));
app.get('/api/cases', need('attorney'), wrap(async (req, res) => {
  const r = await q(`SELECT ${CASE_COLS} FROM leads WHERE assigned_to=$1 ORDER BY assigned_at DESC`, [req.user.id]);
  res.json(r.rows);
}));
async function myCase(req, res) { const r = await q('SELECT * FROM leads WHERE id=$1 AND assigned_to=$2', [+req.params.id, req.user.id]); if (!r.rowCount) { res.status(404).json({ error: 'Case not found' }); return null } return r.rows[0]; }
app.post('/api/cases/:id/status', need('attorney'), wrap(async (req, res) => {
  const l = await myCase(req, res); if (!l) return;
  const { action } = req.body;
  if (action === 'retained' && l.status === 'assigned') { await q("UPDATE leads SET status='retained', retained_at=now() WHERE id=$1", [l.id]); await log(l.id, req.user.id, 'Client signed with the firm (retained)'); }
  else if (action === 'return' && l.status === 'assigned') {
    const reason = str(req.body.reason, 500) || 'No reason given';
    await q("UPDATE leads SET status='returned', returned_reason=$2 WHERE id=$1", [l.id, reason]); await log(l.id, req.user.id, 'Returned by firm: ' + reason);
  }
  else if (action === 'care') { await q('UPDATE leads SET care_requested_at=now() WHERE id=$1', [l.id]); await log(l.id, req.user.id, 'Firm asked the network to coordinate treatment for the client'); }
  else if (action === 'lost' && ['assigned', 'retained'].includes(l.status)) { await q("UPDATE leads SET status='closed' WHERE id=$1", [l.id]); await log(l.id, req.user.id, 'Case closed with no recovery: ' + (str(req.body.reason, 500) || '')); }
  else return res.status(400).json({ error: 'That change is not allowed in the current status' });
  res.json({ ok: true });
}));
app.post('/api/cases/:id/settle', need('attorney'), wrap(async (req, res) => {
  const l = await myCase(req, res); if (!l) return;
  if (!['assigned', 'retained'].includes(l.status)) return res.status(400).json({ error: 'This case is already settled or closed' });
  const amt = money(req.body.amount), date = str(req.body.date, 10);
  if (!(amt > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return res.status(400).json({ error: 'Enter the gross settlement amount and date' });
  const fee = money(amt * Number(l.fee_pct) / 100), src = money(fee * Number(l.source_pct) / 100);
  const inv = 'FPIC-' + new Date().getFullYear() + '-' + String(l.id).padStart(5, '0');
  await q(`UPDATE leads SET status='settled', settlement_amount=$2, settled_at=$3, fee_amount=$4, source_amount=$5, invoice_no=$6, invoiced_at=now() WHERE id=$1`, [l.id, amt, date, fee, l.source_id ? src : 0, inv]);
  await log(l.id, req.user.id, `Settlement reported: $${amt.toFixed(2)} gross. Invoice ${inv} issued for $${fee.toFixed(2)} (${+l.fee_pct}%)`);
  res.json({ ok: true, invoice_no: inv, fee_amount: fee });
}));

/* ---- admin ---- */
app.get('/api/admin/summary', need('admin'), wrap(async (req, res) => {
  const c = await q('SELECT status, count(*)::int n FROM leads GROUP BY status');
  const m = await q(`SELECT coalesce(sum(fee_amount),0) billed, coalesce(sum(fee_amount) FILTER (WHERE paid_at IS NOT NULL),0) collected,
    coalesce(sum(source_amount) FILTER (WHERE paid_at IS NOT NULL AND source_paid_at IS NULL),0) source_owed,
    coalesce(sum(settlement_amount),0) settlements FROM leads`);
  const p = await q("SELECT count(*)::int n FROM users WHERE role='attorney' AND status='pending'");
  res.json({ counts: Object.fromEntries(c.rows.map(r => [r.status, r.n])), money: m.rows[0], pendingAttorneys: p.rows[0].n });
}));
app.get('/api/admin/leads', need('admin'), wrap(async (req, res) => {
  const r = await q(`SELECT l.*, u.name attorney_name, u.firm attorney_firm, s.name source_name FROM leads l LEFT JOIN users u ON u.id=l.assigned_to LEFT JOIN sources s ON s.id=l.source_id ORDER BY l.created_at DESC LIMIT 1000`);
  res.json(r.rows);
}));
app.get('/api/admin/leads/:id/events', need('admin'), wrap(async (req, res) => { const r = await q('SELECT e.at,e.text,u.name FROM events e LEFT JOIN users u ON u.id=e.user_id WHERE lead_id=$1 ORDER BY at DESC', [+req.params.id]); res.json(r.rows); }));
const LEAD_FIELDS = ['headline', 'accident_type', 'incident_date', 'county', 'city', 'injuries', 'treatment', 'liability', 'insurance', 'police_report', 'summary', 'client_name', 'client_phone', 'client_email', 'client_language', 'private_notes', 'consent_method', 'source_id'];
function leadVals(b) { return LEAD_FIELDS.map(k => k === 'police_report' ? !!b[k] : k === 'source_id' ? (b[k] ? +b[k] : null) : k === 'incident_date' ? (str(b[k], 10) || null) : str(b[k])); }
app.post('/api/admin/leads', need('admin'), wrap(async (req, res) => {
  const b = req.body;
  if (!str(b.headline) || !str(b.client_name) || !str(b.client_phone)) return res.status(400).json({ error: 'Headline, client name and phone are required' });
  if (!b.consent) return res.status(400).json({ error: 'You need the client\'s consent to share their information with an attorney before posting a lead' });
  const ref = 'L' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const cols = LEAD_FIELDS.join(','), ph = LEAD_FIELDS.map((_, i) => '$' + (i + 1)).join(',');
  const r = await q(`INSERT INTO leads(${cols},ref,consent_at) VALUES (${ph},$${LEAD_FIELDS.length + 1},now()) RETURNING id`, [...leadVals(b), ref]);
  await log(r.rows[0].id, req.user.id, 'Lead posted to the board'); res.json({ ok: true, id: r.rows[0].id });
}));
app.put('/api/admin/leads/:id', need('admin'), wrap(async (req, res) => {
  const set = LEAD_FIELDS.map((k, i) => `${k}=$${i + 1}`).join(',');
  await q(`UPDATE leads SET ${set} WHERE id=$${LEAD_FIELDS.length + 1}`, [...leadVals(req.body), +req.params.id]);
  await log(+req.params.id, req.user.id, 'Lead details edited'); res.json({ ok: true });
}));
app.post('/api/admin/leads/:id/action', need('admin'), wrap(async (req, res) => {
  const id = +req.params.id, a = req.body.action, note = str(req.body.note, 500);
  const L = (await q('SELECT * FROM leads WHERE id=$1', [id])).rows[0]; if (!L) return res.status(404).json({ error: 'Not found' });
  if (a === 'repost' && ['returned', 'closed'].includes(L.status)) { await q("UPDATE leads SET status='available', assigned_to=NULL, assigned_at=NULL, claim_sig=NULL, returned_reason=NULL WHERE id=$1", [id]); await log(id, req.user.id, 'Re-posted to the board'); }
  else if (a === 'withdraw' && ['available', 'returned'].includes(L.status)) { await q("UPDATE leads SET status='withdrawn' WHERE id=$1", [id]); await log(id, req.user.id, 'Withdrawn from the board' + (note ? ': ' + note : '')); }
  else if (a === 'paid' && L.status === 'settled') { await q("UPDATE leads SET status='paid', paid_at=now(), paid_note=$2 WHERE id=$1", [id, note]); await log(id, req.user.id, 'Referral fee payment received' + (note ? ': ' + note : '')); }
  else if (a === 'source_paid' && L.paid_at && !L.source_paid_at) { await q('UPDATE leads SET source_paid_at=now() WHERE id=$1', [id]); await log(id, req.user.id, 'Lead source paid its share'); }
  else return res.status(400).json({ error: 'That action is not allowed in the current status' });
  res.json({ ok: true });
}));
async function seedDemo() {
  const D = require('./demo');
  const ids = [];
  for (const [i, d] of D.entries()) {
    const [headline, type, county, city, injuries, treatment, liability, insurance, police, daysAgo, name, lang] = d;
    const date = new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10);
    const ref = 'S' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const summary = `SAMPLE CASE — fictional patient for demonstration. ${headline}. Reported injuries: ${injuries.toLowerCase()}. ${treatment ? 'Treatment so far: ' + treatment.toLowerCase() + '.' : ''}`;
    const r = await q(`INSERT INTO leads(ref,is_demo,headline,accident_type,incident_date,county,city,injuries,treatment,liability,insurance,police_report,summary,client_name,client_phone,client_email,client_language,consent_at,consent_method)
      VALUES ($1,true,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,now(),'Sample data') RETURNING id`,
      [ref, headline, type, date, county, city, injuries, treatment, liability, insurance, police, summary, name + ' (sample)', '520-555-01' + String(10 + i).padStart(2, '0'), name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com', lang]);
    ids.push(r.rows[0].id);
  }
  return ids.length;
}
app.post('/api/admin/demo', need('admin'), wrap(async (req, res) => {
  if (req.body.remove) { const r = await q('DELETE FROM leads WHERE is_demo=true'); return res.json({ ok: true, removed: r.rowCount }); }
  res.json({ ok: true, added: await seedDemo() });
}));
app.get('/api/admin/attorneys', need('admin'), wrap(async (req, res) => {
  const r = await q(`SELECT u.id,u.email,u.name,u.firm,u.bar_number,u.phone,u.status,u.agreement_at,u.agreement_sig,u.agreement_version,u.created_at,
    count(l.id)::int cases, coalesce(sum(l.fee_amount),0) billed FROM users u LEFT JOIN leads l ON l.assigned_to=u.id WHERE u.role='attorney' GROUP BY u.id ORDER BY u.created_at DESC`);
  res.json(r.rows);
}));
app.post('/api/admin/attorneys/:id', need('admin'), wrap(async (req, res) => {
  const st = req.body.status; if (!['approved', 'suspended', 'pending'].includes(st)) return res.status(400).json({ error: 'Bad status' });
  await q("UPDATE users SET status=$1 WHERE id=$2 AND role='attorney'", [st, +req.params.id]);
  if (st === 'suspended') await q('DELETE FROM sessions WHERE user_id=$1', [+req.params.id]);
  res.json({ ok: true });
}));
app.get('/api/admin/sources', need('admin'), wrap(async (req, res) => {
  const r = await q(`SELECT s.*, count(l.id)::int leads, coalesce(sum(l.source_amount) FILTER (WHERE l.source_paid_at IS NOT NULL),0) paid,
    coalesce(sum(l.source_amount) FILTER (WHERE l.paid_at IS NOT NULL AND l.source_paid_at IS NULL),0) owed FROM sources s LEFT JOIN leads l ON l.source_id=s.id GROUP BY s.id ORDER BY s.name`);
  res.json(r.rows);
}));
app.post('/api/admin/sources', need('admin'), wrap(async (req, res) => {
  const b = req.body; if (!str(b.name)) return res.status(400).json({ error: 'Name required' });
  if (b.id) await q('UPDATE sources SET name=$1,contact=$2,email=$3,phone=$4,notes=$5 WHERE id=$6', [str(b.name, 200), str(b.contact, 200), str(b.email, 200), str(b.phone, 40), str(b.notes), +b.id]);
  else await q('INSERT INTO sources(name,contact,email,phone,notes) VALUES ($1,$2,$3,$4,$5)', [str(b.name, 200), str(b.contact, 200), str(b.email, 200), str(b.phone, 40), str(b.notes)]);
  res.json({ ok: true });
}));
app.post('/api/admin/settings', need('admin'), wrap(async (req, res) => {
  const f = Number(req.body.fee_pct), s = Number(req.body.source_pct);
  if (!(f >= 0 && f <= 50) || !(s >= 0 && s <= 100)) return res.status(400).json({ error: 'Check the percentages' });
  await q("UPDATE settings SET value=$1 WHERE key='fee_pct'", [String(f)]); await q("UPDATE settings SET value=$1 WHERE key='source_pct'", [String(s)]);
  res.json({ ok: true });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong' }); });

migrate().then(async () => {
  if (process.env.SEED_DEMO !== 'off' && require.main === module) {
    const done = await q("SELECT 1 FROM settings WHERE key='demo_seeded'");
    if (!done.rowCount) { const n = await seedDemo(); await q("INSERT INTO settings(key,value) VALUES ('demo_seeded',$1)", [new Date().toISOString()]); console.log('Seeded ' + n + ' sample leads'); }
  }
  setInterval(() => q('DELETE FROM sessions WHERE expires<now()').catch(() => {}), 3600e3).unref();
  if (require.main === module) app.listen(PORT, () => console.log('PI lead exchange on :' + PORT));
}).catch(e => { console.error('Migration failed', e); process.exit(1); });
module.exports = { app, pool, migrate };
