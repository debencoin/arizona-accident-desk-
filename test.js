// End-to-end API test: node test.js (needs DATABASE_URL to an empty test database)
process.env.ADMIN_SETUP_TOKEN = process.env.ADMIN_SETUP_TOKEN || 'test-token-123';
const assert = require('assert');
const { app, pool, migrate } = require('./server');
(async () => {
  await migrate();
  await pool.query('TRUNCATE lead_passes, events, leads, sessions, sources, users RESTART IDENTITY CASCADE');
  const srv = app.listen(0); const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const jar = {};
  const call = async (who, path, body, method) => {
    const r = await fetch(base + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pilx', Cookie: jar[who] || '' }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  let r = await call('x', '/setup', { token: 'wrong', email: 'a@b.com', password: '0123456789' }); assert.equal(r.status, 403);
  r = await call('admin', '/setup', { token: 'test-token-123', email: 'Covaughn@fasterptcare.com', password: 'adminpass123', name: 'Covaughn' }); assert.equal(r.status, 200);
  r = await call('x', '/setup', { token: 'test-token-123', email: 'z@b.com', password: '0123456789' }); assert.equal(r.status, 409);
  // CSRF header required
  const raw = await fetch(base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); assert.equal(raw.status, 403);
  r = await call('admin', '/admin/sources', { name: 'Clinic Partner LLC' }); assert.equal(r.status, 200);
  r = await call('admin', '/admin/leads', { headline: 'Rear-ended', client_name: 'Maria L', client_phone: '520-555-1234', source_id: 1 }); assert.equal(r.status, 400); // no consent
  r = await call('admin', '/admin/leads', { headline: 'Rear-ended at light', accident_type: 'Auto accident', county: 'Pima', client_name: 'Maria L', client_phone: '520-555-1234', source_id: 1, consent: true }); assert.equal(r.status, 200);
  const leadId = r.body.id;
  for (const [who, name, email] of [['a1', 'Ann Lawyer', 'ann@firm.com'], ['a2', 'Bob Counsel', 'bob@firm2.com']]) {
    r = await call(who, '/signup', { name, firm: name + ' PLLC', bar_number: '012345', phone: '5205550000', email, password: 'lawyerpass1', agree: true, az_licensed: true, signature: name }); assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  r = await call('a1', '/leads'); assert.equal(r.status, 403); // pending
  r = await call('a1', '/admin/attorneys'); assert.equal(r.status, 403);
  r = await call('admin', '/admin/attorneys'); assert.equal(r.body.length, 2);
  for (const a of r.body) assert.equal((await call('admin', '/admin/attorneys/' + a.id, { status: 'approved' })).status, 200);
  r = await call('a1', '/leads'); assert.equal(r.body.length, 1); assert.equal(r.body[0].client_name, undefined); assert.equal(r.body[0].client_phone, undefined);
  r = await call('a1', '/leads/' + leadId); assert.equal(r.body.client_phone, undefined);
  r = await call('a1', `/leads/${leadId}/pass`, {}); assert.equal(r.status, 200);
  r = await call('a1', '/leads'); assert.equal(r.body[0].passed, true);
  r = await call('a2', '/leads'); assert.equal(r.body[0].passed, false);
  r = await call('a1', '/passes/reset', {}); r = await call('a1', '/leads'); assert.equal(r.body[0].passed, false);
  r = await call('a1', `/leads/${leadId}/claim`, { agree: true, no_conflict: true, signature: 'wrong name' }); assert.equal(r.status, 400);
  const [c1, c2] = await Promise.all([call('a1', `/leads/${leadId}/claim`, { agree: true, no_conflict: true, signature: 'Ann Lawyer' }), call('a2', `/leads/${leadId}/claim`, { agree: true, no_conflict: true, signature: 'Bob Counsel' })]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);
  const winner = c1.status === 200 ? 'a1' : 'a2', loser = winner === 'a1' ? 'a2' : 'a1';
  r = await call(winner, '/leads/' + leadId); assert.equal(r.body.client_phone, '520-555-1234');
  r = await call(loser, '/leads/' + leadId); assert.equal(r.status, 410); assert.equal(r.body.client_phone, undefined);
  r = await call(loser, `/cases/${leadId}/settle`, { amount: 1000, date: '2026-12-01' }); assert.equal(r.status, 404);
  r = await call(winner, `/cases/${leadId}/status`, { action: 'retained' }); assert.equal(r.status, 200);
  r = await call(winner, `/cases/${leadId}/settle`, { amount: 90000, date: '2026-12-01' }); assert.equal(r.status, 200); assert.equal(r.body.fee_amount, 4500);
  r = await call('admin', '/admin/leads'); const L = r.body[0]; assert.equal(+L.fee_amount, 4500); assert.equal(+L.source_amount, 112.5);
  r = await call('admin', `/admin/leads/${leadId}/action`, { action: 'source_paid' }); assert.equal(r.status, 400); // fee not paid yet
  r = await call('admin', `/admin/leads/${leadId}/action`, { action: 'paid', note: 'check 1001' }); assert.equal(r.status, 200);
  r = await call('admin', '/admin/summary'); assert.equal(+r.body.money.collected, 4500); assert.equal(+r.body.money.source_owed, 112.5);
  r = await call('admin', `/admin/leads/${leadId}/action`, { action: 'source_paid' }); assert.equal(r.status, 200);
  r = await call('admin', '/admin/demo', {}); assert.equal(r.body.added, 15);
  r = await call(winner, '/leads'); assert.equal(r.body.filter(l => l.is_demo).length, 15); assert.equal(r.body[0].client_phone, undefined);
  r = await call('admin', '/admin/demo', { remove: true }); assert.equal(r.body.removed, 15);
  console.log('All tests passed'); srv.close(); await pool.end();
})().catch(e => { console.error(e); process.exit(1) });
