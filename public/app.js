'use strict';
(() => {
const $ = s => document.querySelector(s), app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (+n || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const fmt = d => d ? new Date(String(d).length <= 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
const today = () => new Date().toISOString().slice(0, 10);
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2600) };
$('#yr').textContent = new Date().getFullYear();
let ME = null, CFG = {};
const TYPES = ['Auto accident', 'Commercial truck', 'Rideshare', 'Motorcycle', 'Pedestrian / bicycle', 'Slip & fall / premises', 'Dog bite', 'Workplace — third party', 'Wrongful death', 'Other'];
const COUNTIES = ['Pima', 'Maricopa', 'Pinal', 'Cochise', 'Santa Cruz', 'Yuma', 'Mohave', 'Yavapai', 'Coconino', 'Other'];
const STATUS = { available: ['Available', ''], assigned: ['Assigned', 'o'], retained: ['Client signed', 'g'], returned: ['Returned', 'n'], settled: ['Settled — invoiced', 'o'], paid: ['Paid', 'g'], closed: ['Closed, no recovery', 'n'], withdrawn: ['Withdrawn', 'n'] };
const pill = s => `<span class="pill ${STATUS[s]?.[1] || ''}">${esc(STATUS[s]?.[0] || s)}</span>`;

async function api(path, body, method) {
  const r = await fetch('/api' + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pilx' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Request failed'); e.status = r.status; throw e }
  return j;
}
const formData = f => { const o = {}; for (const el of f.elements) { if (!el.name) continue; o[el.name] = el.type === 'checkbox' ? el.checked : el.value } return o };
function bindForm(sel, fn) { const f = $(sel); if (!f) return; f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('button[type=submit],button:not([type])'); const er = f.querySelector('.err'); if (er) er.textContent = ''; if (b) b.disabled = true; try { await fn(formData(f), f) } catch (x) { if (er) er.textContent = x.message; else toast(x.message) } finally { if (b) b.disabled = false } } }
function modal(html) { $('#modal').innerHTML = html; $('#ov').classList.add('on'); const i = $('#modal input'); i && i.focus() }
const closeModal = () => $('#ov').classList.remove('on');
$('#ov').onclick = e => { if (e.target.id === 'ov' || e.target.closest('[data-close]')) closeModal() };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal() });

const agreementText = () => `MASTER LEAD REFERRAL FEE AGREEMENT (version ${CFG.agreement_version})

Between ${CFG.company} ("Company") and the Arizona-licensed attorney and law firm signing below ("Firm").

1. ELIGIBILITY. Firm confirms each signing attorney is an active member in good standing of the State Bar of Arizona. Leads are offered only for matters the Firm may handle under Arizona law.

2. LEADS. Company posts summaries of personal-injury matters it learns of first. Contact details are released to one firm only, after that firm claims the lead. Company posts a lead only after the injured person has consented to have their information shared with an attorney.

3. REFERRAL FEE. For every lead Firm claims, Firm will pay Company ${CFG.fee_pct}% of the GROSS settlement, judgment or award recovered on the matter, whether paid in one or more payments. No fee is owed if there is no recovery or if Firm returns the lead before the client signs with Firm.

4. WHEN PAYABLE. Firm will report the gross recovery within 10 days of reaching it and pay the invoice within 30 days of Firm receiving the settlement funds. Company may review settlement statements for claimed leads on request.

5. CLIENT DISCLOSURE. Firm will tell each client in writing about this referral arrangement and obtain any client consent required by the Arizona Rules of Professional Conduct before or when the client signs.

6. INDEPENDENT JUDGMENT. Company does not direct Firm's legal advice, case strategy, settlement decisions or choice of medical providers. Nothing here requires Firm or its client to use any medical provider. The client chooses their own care.

7. CONFIDENTIALITY. Firm will use lead information only to contact and represent the person and will protect it as confidential. Firm will not resell or share leads.

8. RETURNS. If the person does not sign with Firm, or Firm finds a conflict, Firm will return the lead through the platform promptly.

9. TERM. Either party may end this agreement with written notice. Fees for leads already claimed survive termination.

10. LAW. Arizona law governs. Venue is Pima County, Arizona.

By typing their name, the signing attorney agrees to these terms electronically for themselves and the Firm.`;

/* ---------------- nav ---------------- */
function nav() {
  const h = location.hash.slice(1) || 'home';
  const L = !ME ? [['home', 'How it works'], ['login', 'Sign in'], ['signup', 'Join as attorney', 'cta']]
    : ME.role === 'admin' ? [['admin', 'Dashboard'], ['admin-leads', 'Leads'], ['admin-attorneys', 'Attorneys'], ['admin-sources', 'Lead sources'], ['admin-money', 'Invoices & payouts'], ['account', 'Settings']]
    : [['board', 'Lead board'], ['cases', 'My cases'], ['account', 'Account']];
  $('#nav').innerHTML = L.map(([k, l, c]) => `<a href="#${k}" class="${c || ''} ${h === k || h.startsWith(k + '-') && k !== 'admin' ? 'on' : ''}">${l}</a>`).join('') + (ME ? `<button id="logout">Sign out</button>` : '');
  const lo = $('#logout'); if (lo) lo.onclick = async () => { await api('/logout', {}); ME = null; location.hash = 'home'; route() };
}

/* ---------------- public ---------------- */
function vHome() {
  return `<section class="hero"><div><div class="sub">For Arizona personal injury attorneys</div><h1>Injury cases that reach us first. Pick the ones you want.</h1>
  <p>We hear from people hurt in auto, truck and premises accidents first. Every lead is screened and consented before it reaches the board. Claim a case, sign with the client, and pay ${CFG.fee_pct}% of the gross settlement only when it resolves.</p>
  <div class="row"><a class="btn pri" href="#signup">Request attorney access</a><a class="btn" href="#login">Sign in</a></div></div>
  <div class="mock" aria-hidden="true"><div class="lc"><b>Rear-ended at a red light — neck & back</b><span>Auto accident · Pima County · police report · at-fault driver insured</span></div><div class="lc"><b>Commercial box truck merged into lane</b><span>Commercial truck · Maricopa County · in treatment</span></div><div class="lc"><b>Rideshare passenger, T-boned in intersection</b><span>Rideshare · Pima County · ER visit same day</span></div></div></section>
  <h2 style="margin-top:34px">How it works</h2>
  <div class="steps"><div class="step"><i>1</i><h3>We get the call first</h3><p>Injured people reach us through our referral partners. We screen the facts and get consent to share them with an attorney.</p></div>
  <div class="step"><i>2</i><h3>You read and claim</h3><p>Leads stay anonymous until claimed. Read the accident, injuries, treatment and insurance picture, then claim one with an e-signature.</p></div>
  <div class="step"><i>3</i><h3>Contact the client</h3><p>The client's name and number are released to your firm only. If they don't sign or you find a conflict, return the lead and owe nothing.</p></div>
  <div class="step"><i>4</i><h3>Pay when it settles</h3><p>Report the gross settlement and we invoice ${CFG.fee_pct}%. No recovery, no fee. Your client chooses their own medical care.</p></div></div>
  <div class="note">Open to attorneys licensed in Arizona. Accounts are reviewed before the lead board unlocks.</div>`;
}
function vLogin() {
  return `<div class="narrow card"><h2>Sign in</h2><form id="lf" class="form"><div class="full"><label>Email</label><input name="email" type="email" autocomplete="username" required></div>
  <div class="full"><label>Password</label><input name="password" type="password" autocomplete="current-password" required></div>
  <div class="full"><button class="pri" type="submit" style="width:100%">Sign in</button><p class="err"></p></div></form>
  <p class="muted">New here? <a href="#signup">Request attorney access</a></p></div>`;
}
function vSignup() {
  return `<div class="card" style="max-width:820px;margin:0 auto"><h2>Request attorney access</h2><p>Arizona-licensed attorneys only. We verify your bar number before the lead board unlocks.</p>
  <form id="sf" class="form"><div><label>Full name</label><input name="name" required autocomplete="name"></div><div><label>Law firm</label><input name="firm" required autocomplete="organization"></div>
  <div><label>State Bar of Arizona #</label><input name="bar_number" required></div><div><label>Phone</label><input name="phone" type="tel" required autocomplete="tel"></div>
  <div><label>Email</label><input name="email" type="email" required autocomplete="email"></div><div><label>Password (10+ characters)</label><input name="password" type="password" minlength="10" required autocomplete="new-password"></div>
  <div class="full"><label>Referral fee agreement</label><div class="legal">${esc(agreementText())}</div></div>
  <label class="chk full"><input type="checkbox" name="az_licensed"> I am an active member of the State Bar of Arizona.</label>
  <label class="chk full"><input type="checkbox" name="agree"> I have read and agree to the referral fee agreement for myself and my firm.</label>
  <div class="full"><label>Sign by typing your full name</label><input name="signature" required autocomplete="off"></div>
  <div class="full"><button class="pri" type="submit">Sign agreement & create account</button><p class="err"></p></div></form></div>`;
}
function vSetup() {
  return `<div class="narrow card"><h2>Set up the admin account</h2><p>One time only. This becomes the company's owner login.</p><form id="setf" class="form">
  <div class="full"><label>Your name</label><input name="name" required value="Covaughn DeBoskie"></div><div class="full"><label>Email</label><input name="email" type="email" required value="Covaughn@fasterptcare.com"></div>
  <div class="full"><label>Phone</label><input name="phone" value="520-523-7779"></div><div class="full"><label>Choose a password (10+ characters)</label><input name="password" type="password" minlength="10" required autocomplete="new-password"></div>
  <div class="full"><button class="pri" type="submit">Create admin account</button><p class="err"></p></div></form></div>`;
}

/* ---------------- attorney ---------------- */
let FILT = { county: '', type: '' };
async function vBoard() {
  if (ME.status !== 'approved') return pendingView();
  const L = await api('/leads');
  const list = L.filter(l => (!FILT.county || l.county === FILT.county) && (!FILT.type || l.accident_type === FILT.type));
  return `<div class="row"><h1 style="margin:0">Lead board</h1><span class="sp"></span><span class="pill">${L.length} available</span></div>
  <div class="row" style="margin:14px 0"><select id="fc" style="flex:1 1 180px"><option value="">All counties</option>${COUNTIES.map(c => `<option ${FILT.county === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
  <select id="ft" style="flex:1 1 180px"><option value="">All accident types</option>${TYPES.map(c => `<option ${FILT.type === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
  ${list.length ? `<div class="grid g2">${list.map(leadCard).join('')}</div>` : `<div class="card empty">No leads match right now. New leads post as they come in.</div>`}`;
}
const leadCard = l => `<a class="lead" href="#lead-${l.id}"><div class="meta"><span class="pill">${esc(l.accident_type || 'Injury')}</span>${l.county ? `<span class="pill n">${esc(l.county)} County</span>` : ''}${l.police_report ? '<span class="pill g">Police report</span>' : ''}</div>
  <h3>${esc(l.headline)}</h3><div style="color:var(--mute);font-size:14px">${esc((l.injuries || '').slice(0, 140))}</div>
  <div class="row" style="font-size:13px;color:var(--mute)"><span>Incident ${fmt(l.incident_date)}</span><span class="sp"></span><span>Posted ${fmt(l.created_at)} · ${esc(l.ref)}</span></div></a>`;
const leadFacts = l => `<dl class="dl"><dt>Accident</dt><dd>${esc(l.accident_type)}</dd><dt>Incident date</dt><dd>${fmt(l.incident_date)}</dd><dt>Location</dt><dd>${esc([l.city, l.county && l.county + ' County'].filter(Boolean).join(', ') || '—')}</dd>
  <dt>Injuries</dt><dd>${esc(l.injuries || '—')}</dd><dt>Treatment so far</dt><dd>${esc(l.treatment || '—')}</dd><dt>Liability</dt><dd>${esc(l.liability || '—')}</dd><dt>Insurance</dt><dd>${esc(l.insurance || '—')}</dd><dt>Police report</dt><dd>${l.police_report ? 'Yes' : 'No / unknown'}</dd></dl>
  ${l.summary ? `<h3 style="margin-top:16px">What happened</h3><p style="white-space:pre-wrap">${esc(l.summary)}</p>` : ''}`;
async function vLead(id) {
  if (ME.status !== 'approved') return pendingView();
  let l; try { l = await api('/leads/' + id) } catch (e) { return `<div class="card empty">${esc(e.message)}. <a href="#board">Back to the board</a></div>` }
  if (l.mine) { location.hash = 'case-' + id; return '' }
  return `<a href="#board">← Lead board</a><div class="grid g2" style="margin-top:10px"><div class="card"><div class="meta">${pill(l.status)}<span class="pill n">${esc(l.ref)}</span></div><h1 style="margin-top:10px">${esc(l.headline)}</h1>${leadFacts(l)}</div>
  <div class="card"><h2>Claim this lead</h2><p>Once you claim it, the client's name, phone and email are released to your firm only and the lead leaves the board.</p>
  <div class="note">Fee: <b>${CFG.fee_pct}% of the gross recovery</b>, owed only if the case resolves with money. Return the lead if the client doesn't sign and you owe nothing.</div>
  <form id="cf" class="form"><label class="chk full"><input type="checkbox" name="no_conflict"> I ran a conflict check and can take this matter.</label>
  <label class="chk full"><input type="checkbox" name="agree"> I agree to pay ${CFG.fee_pct}% of the gross recovery under my signed referral fee agreement.</label>
  <div class="full"><label>Sign by typing your full name (${esc(ME.name)})</label><input name="signature" autocomplete="off" required></div>
  <div class="full"><button class="pri" type="submit" style="width:100%">Claim lead & get contact info</button><p class="err"></p></div></form></div></div>`;
}
async function vCases() {
  if (ME.status !== 'approved') return pendingView();
  const C = await api('/cases');
  const owed = C.filter(c => c.status === 'settled').reduce((s, c) => s + (+c.fee_amount || 0), 0);
  return `<h1>My cases</h1><div class="grid g4" style="margin-bottom:16px"><div class="kpi"><b>${C.filter(c => ['assigned', 'retained'].includes(c.status)).length}</b><span>Open</span></div><div class="kpi"><b>${C.filter(c => ['settled', 'paid'].includes(c.status)).length}</b><span>Settled</span></div><div class="kpi"><b>${money(owed)}</b><span>Invoices due</span></div></div>
  <div class="card">${C.length ? `<table class="stack"><thead><tr><th>Client</th><th>Case</th><th>Claimed</th><th>Status</th><th class="n">Invoice</th></tr></thead><tbody>${C.map(c => `<tr class="click" data-go="case-${c.id}"><td><b>${esc(c.client_name)}</b></td><td>${esc(c.headline)}</td><td>${fmt(c.assigned_at)}</td><td>${pill(c.status)}</td><td class="n">${c.fee_amount ? money(c.fee_amount) : '—'}</td></tr>`).join('')}</tbody></table>` : `<p class="empty">No cases yet. <a href="#board">Browse the lead board</a></p>`}</div>`;
}
async function vCase(id) {
  let c; try { c = await api('/leads/' + id) } catch (e) { return `<div class="card empty">${esc(e.message)}</div>` }
  if (!c.mine) { location.hash = 'lead-' + id; return '' }
  const open = ['assigned', 'retained'].includes(c.status);
  return `<a href="#cases">← My cases</a><div class="row" style="margin:10px 0"><h1 style="margin:0">${esc(c.client_name)}</h1>${pill(c.status)}<span class="pill n">${esc(c.ref)}</span></div>
  <div class="grid g2"><div class="card"><h3>Client contact</h3><dl class="dl"><dt>Phone</dt><dd><a href="tel:${esc(String(c.client_phone || '').replace(/[^\d+]/g, ''))}">${esc(c.client_phone)}</a></dd><dt>Email</dt><dd>${c.client_email ? `<a href="mailto:${esc(c.client_email)}">${esc(c.client_email)}</a>` : '—'}</dd><dt>Language</dt><dd>${esc(c.client_language || 'English')}</dd><dt>Claimed</dt><dd>${fmt(c.assigned_at)}</dd>${c.retained_at ? `<dt>Signed with firm</dt><dd>${fmt(c.retained_at)}</dd>` : ''}</dl>
   <div class="note" style="margin-top:14px">Remember to tell the client in writing about this referral arrangement when they sign.</div>
   ${open ? `<div class="row">${c.status === 'assigned' ? `<button class="tl" data-act="retained">Client signed with us</button><button data-act="return">Return lead</button>` : ''}<button data-act="settle" class="pri">Report settlement</button><button data-act="lost" class="danger">Closed, no recovery</button></div>` : ''}
   <div class="row" style="margin-top:10px">${c.care_requested_at ? `<span class="pill g">Care coordination requested ${fmt(c.care_requested_at)}</span>` : `<button class="sm" data-act="care">Ask the network to coordinate treatment (optional)</button>`}</div></div>
  <div class="card"><h3>Case facts</h3>${leadFacts(c)}</div></div>
  ${c.invoice_no ? invoiceHTML(c) : ''}
  <div class="card"><h3>History</h3>${(c.events || []).map(e => `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><span style="color:var(--mute);font-size:13px">${fmt(e.at)}</span> — ${esc(e.text)}</div>`).join('') || '<p class="empty">No history.</p>'}</div>`;
}
const invoiceHTML = c => `<div class="card"><div class="row noprint"><h3 style="margin:0">Invoice</h3><span class="sp"></span><button class="sm" id="printinv">Print / save PDF</button></div>
  <div class="invoice" style="margin-top:12px"><div class="row"><h2 style="margin:0">INVOICE</h2><span class="sp"></span><b>${esc(c.invoice_no)}</b></div>
  <p>${esc(CFG.company)}<br>Covaughn DeBoskie · Covaughn@fasterptcare.com · 520-523-7779</p>
  <p><b>Bill to:</b> ${esc(ME.firm || '')} — ${esc(ME.name || '')}</p>
  <table><tbody><tr><td>Lead ${esc(c.ref)} — ${esc(c.client_name)}<br><small>Gross recovery ${money(c.settlement_amount)} reported ${fmt(c.settled_at)}</small></td><td class="n">${+c.fee_pct}%</td><td class="n"><b>${money(c.fee_amount)}</b></td></tr>
  <tr><td colspan="2"><b>Amount due</b></td><td class="n"><b>${money(c.fee_amount)}</b></td></tr></tbody></table>
  <p>Issued ${fmt(c.invoiced_at)}. Due within 30 days of receipt of settlement funds. Status: ${c.paid_at ? 'PAID ' + fmt(c.paid_at) : 'Open'}.</p><p>Pay by check or ACH to ${esc(CFG.company)}. Reference ${esc(c.invoice_no)}.</p></div></div>`;
function pendingView() {
  return `<div class="narrow card"><h2>Thanks, ${esc(ME.name)} — you're almost in</h2><p>We're verifying your State Bar of Arizona membership. You'll be able to see and claim leads as soon as your account is approved, usually within one business day.</p><p>Questions? Call 520-523-7779.</p></div>`;
}
function vAccount() {
  return `<h1>Account</h1><div class="grid g2"><div class="card"><dl class="dl"><dt>Name</dt><dd>${esc(ME.name)}</dd><dt>Email</dt><dd>${esc(ME.email)}</dd>${ME.role === 'attorney' ? `<dt>Firm</dt><dd>${esc(ME.firm)}</dd><dt>AZ Bar #</dt><dd>${esc(ME.bar_number)}</dd><dt>Status</dt><dd>${esc(ME.status)}</dd><dt>Agreement signed</dt><dd>${fmt(ME.agreement_at)} (v${esc(ME.agreement_version)})</dd>` : ''}</dl></div>
  <div class="card"><h3>Change password</h3><form id="pf" class="form"><div class="full"><label>Current password</label><input type="password" name="current" required autocomplete="current-password"></div><div class="full"><label>New password (10+)</label><input type="password" name="next" minlength="10" required autocomplete="new-password"></div><div class="full"><button type="submit">Update password</button><p class="err"></p></div></form></div></div>
  ${ME.role === 'admin' ? `<div class="card"><h3>Fees</h3><form id="feef" class="form"><div><label>Attorney referral fee (% of gross settlement)</label><input name="fee_pct" type="number" step="0.01" value="${CFG.fee_pct}"></div><div><label>Lead source share (% of your fee)</label><input name="source_pct" type="number" step="0.01" value="${CFG.source_pct}"></div><div class="full"><p class="muted" style="font-size:13px">Changes apply to leads claimed from now on; each claimed lead keeps the rates it was claimed under.</p><button type="submit">Save fees</button><p class="err"></p></div></form></div>` : ''}
  ${ME.role === 'attorney' ? `<div class="card"><h3>Your referral fee agreement</h3><div class="legal">${esc(agreementText())}</div></div>` : ''}`;
}

/* ---------------- admin ---------------- */
async function vAdmin() {
  const s = await api('/admin/summary'), c = s.counts, m = s.money;
  return `<div class="row"><h1 style="margin:0">Company dashboard</h1><span class="sp"></span><button class="pri" data-go="admin-new">+ Post a lead</button></div>
  ${s.pendingAttorneys ? `<div class="note o" style="margin-top:14px"><b>${s.pendingAttorneys}</b> attorney${s.pendingAttorneys > 1 ? 's are' : ' is'} waiting for approval. <a href="#admin-attorneys">Review now</a></div>` : ''}
  <div class="grid g4" style="margin:16px 0"><div class="kpi"><b>${c.available || 0}</b><span>On the board</span></div><div class="kpi"><b>${(c.assigned || 0) + (c.retained || 0)}</b><span>With attorneys</span></div><div class="kpi"><b>${(c.settled || 0) + (c.paid || 0)}</b><span>Settled</span></div><div class="kpi"><b>${money(m.settlements)}</b><span>Gross settlements</span></div>
  <div class="kpi"><b>${money(m.billed)}</b><span>Fees invoiced</span></div><div class="kpi"><b>${money(m.collected)}</b><span>Fees collected</span></div><div class="kpi"><b>${money(m.billed - m.collected)}</b><span>Fees outstanding</span></div><div class="kpi"><b>${money(m.source_owed)}</b><span>Owed to lead sources</span></div></div>
  <div class="note">Fee terms: attorneys pay <b>${CFG.fee_pct}%</b> of gross settlement; lead sources get <b>${CFG.source_pct}%</b> of that fee once you're paid.</div>`;
}
let ALEADS = [];
async function vAdminLeads() {
  ALEADS = await api('/admin/leads');
  return `<div class="row"><h1 style="margin:0">Leads</h1><span class="sp"></span><button class="pri" data-go="admin-new">+ Post a lead</button></div>
  <div class="card scroll" style="margin-top:14px">${ALEADS.length ? `<table class="stack"><thead><tr><th>Ref</th><th>Lead</th><th>Client</th><th>Source</th><th>Status</th><th>Attorney</th><th class="n">Fee</th></tr></thead><tbody>${ALEADS.map(l => `<tr class="click" data-go="admin-lead-${l.id}"><td>${esc(l.ref)}</td><td>${esc(l.headline)}</td><td>${esc(l.client_name)}</td><td>${esc(l.source_name || '—')}</td><td>${pill(l.status)}</td><td>${esc(l.attorney_firm || '—')}</td><td class="n">${l.fee_amount ? money(l.fee_amount) : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No leads yet. Post your first one.</p>'}</div>`;
}
async function leadForm(l = {}) {
  const S = await api('/admin/sources');
  return `<form id="lf2" class="form"><div class="full"><label>Headline attorneys see (no names)</label><input name="headline" required value="${esc(l.headline)}" placeholder="Rear-ended at a red light — neck and back injuries"></div>
  <div><label>Accident type</label><select name="accident_type">${TYPES.map(t => `<option ${l.accident_type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
  <div><label>Incident date</label><input type="date" name="incident_date" value="${esc((l.incident_date || '').slice(0, 10))}"></div>
  <div><label>County</label><select name="county">${COUNTIES.map(t => `<option ${l.county === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
  <div><label>City</label><input name="city" value="${esc(l.city)}"></div>
  <div class="full"><label>Injuries</label><textarea name="injuries">${esc(l.injuries)}</textarea></div>
  <div><label>Treatment so far</label><input name="treatment" value="${esc(l.treatment)}" placeholder="ER same day, starting PT"></div>
  <div><label>Liability</label><input name="liability" value="${esc(l.liability)}" placeholder="Other driver cited"></div>
  <div><label>Insurance</label><input name="insurance" value="${esc(l.insurance)}" placeholder="At-fault driver insured (carrier known)"></div>
  <label class="chk" style="align-self:end"><input type="checkbox" name="police_report" ${l.police_report ? 'checked' : ''}> Police report filed</label>
  <div class="full"><label>What happened (shown to attorneys — leave out names and contact info)</label><textarea name="summary">${esc(l.summary)}</textarea></div>
  <div class="full"><h3 style="margin:10px 0 0">Private — released only to the attorney who claims it</h3></div>
  <div><label>Client name</label><input name="client_name" required value="${esc(l.client_name)}"></div><div><label>Client phone</label><input name="client_phone" type="tel" required value="${esc(l.client_phone)}"></div>
  <div><label>Client email</label><input name="client_email" type="email" value="${esc(l.client_email)}"></div><div><label>Language</label><select name="client_language">${['English', 'Spanish', 'Other'].map(t => `<option ${l.client_language === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
  <div><label>Lead source (gets ${CFG.source_pct}% of your fee)</label><select name="source_id"><option value="">— Our own lead —</option>${S.map(s => `<option value="${s.id}" ${+l.source_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
  <div><label>How consent was given</label><input name="consent_method" value="${esc(l.consent_method)}" placeholder="Signed web form / recorded call / text"></div>
  <div class="full"><label>Private notes (admin only)</label><textarea name="private_notes">${esc(l.private_notes)}</textarea></div>
  ${l.id ? '' : `<label class="chk full"><input type="checkbox" name="consent"> The injured person agreed to have their information shared with an Arizona attorney who may contact them.</label>`}
  <div class="full"><button class="pri" type="submit">${l.id ? 'Save changes' : 'Post to the board'}</button><p class="err"></p></div></form>`;
}
async function vAdminNew() { return `<a href="#admin-leads">← Leads</a><div class="card" style="margin-top:10px"><h2>Post a lead</h2>${await leadForm()}</div>` }
async function vAdminLead(id) {
  if (!ALEADS.length) ALEADS = await api('/admin/leads');
  const l = ALEADS.find(x => x.id === +id); if (!l) return '<div class="card empty">Lead not found</div>';
  const ev = await api(`/admin/leads/${id}/events`);
  const acts = [];
  if (['returned', 'closed'].includes(l.status)) acts.push(['repost', 'Re-post to board', 'tl']);
  if (['available', 'returned'].includes(l.status)) acts.push(['withdraw', 'Withdraw', '']);
  if (l.status === 'settled') acts.push(['paid', 'Mark fee paid', 'pri']);
  if (l.paid_at && !l.source_paid_at && +l.source_amount > 0) acts.push(['source_paid', 'Mark source paid', 'tl']);
  return `<a href="#admin-leads">← Leads</a><div class="row" style="margin:10px 0"><h1 style="margin:0">${esc(l.ref)}</h1>${pill(l.status)}<span class="sp"></span>${acts.map(([a, t, c]) => `<button class="${c}" data-adm="${a}" data-id="${l.id}">${t}</button>`).join('')}</div>
  <div class="grid g2"><div class="card"><h3>Status</h3><dl class="dl"><dt>Attorney</dt><dd>${esc(l.attorney_name ? l.attorney_name + ' — ' + l.attorney_firm : '—')}</dd><dt>Claimed</dt><dd>${fmt(l.assigned_at)}${l.claim_sig ? ' · signed “' + esc(l.claim_sig) + '”' : ''}</dd><dt>Client signed</dt><dd>${fmt(l.retained_at)}</dd>
   <dt>Gross settlement</dt><dd>${l.settlement_amount ? money(l.settlement_amount) + ' (' + fmt(l.settled_at) + ')' : '—'}</dd><dt>Your fee</dt><dd>${l.fee_amount ? money(l.fee_amount) + ' @ ' + (+l.fee_pct) + '% · ' + esc(l.invoice_no) : '—'}</dd>
   <dt>Source share</dt><dd>${l.source_name ? esc(l.source_name) + ': ' + (l.source_amount ? money(l.source_amount) : '—') + (l.source_paid_at ? ' · paid ' + fmt(l.source_paid_at) : '') : 'Own lead'}</dd><dt>Fee paid</dt><dd>${fmt(l.paid_at)} ${esc(l.paid_note || '')}</dd>${l.returned_reason ? `<dt>Returned because</dt><dd>${esc(l.returned_reason)}</dd>` : ''}${l.care_requested_at ? `<dt>Care requested</dt><dd>${fmt(l.care_requested_at)}</dd>` : ''}</dl>
   <h3 style="margin-top:16px">History</h3>${ev.map(e => `<div style="padding:5px 0;border-bottom:1px solid var(--line);font-size:14px"><span style="color:var(--mute)">${fmt(e.at)}</span> ${esc(e.name || '')} — ${esc(e.text)}</div>`).join('')}</div>
  <div class="card"><h3>Edit lead</h3>${await leadForm(l)}</div></div>`;
}
async function vAdminAttorneys() {
  const A = await api('/admin/attorneys');
  return `<h1>Attorneys</h1><div class="note">Verify each bar number on the State Bar of Arizona's member directory before approving.</div><div class="card scroll">${A.length ? `<table class="stack"><thead><tr><th>Attorney</th><th>Firm</th><th>AZ Bar #</th><th>Contact</th><th>Agreement</th><th>Cases</th><th>Status</th><th></th></tr></thead><tbody>${A.map(a => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.firm)}</td><td>${esc(a.bar_number)}</td><td>${esc(a.email)}<br>${esc(a.phone)}</td><td>${fmt(a.agreement_at)}<br><small>“${esc(a.agreement_sig)}”</small></td><td>${a.cases} · ${money(a.billed)}</td><td>${esc(a.status)}</td>
  <td>${a.status !== 'approved' ? `<button class="sm tl" data-att="approved" data-id="${a.id}">Approve</button>` : ''}${a.status !== 'suspended' ? `<button class="sm danger" data-att="suspended" data-id="${a.id}">Suspend</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No attorneys have signed up yet. Share the site link with firms.</p>'}</div>`;
}
let ASRC = [];
async function vAdminSources() {
  ASRC = await api('/admin/sources');
  return `<div class="row"><h1 style="margin:0">Lead sources</h1><span class="sp"></span><button class="pri" data-src="new">+ Add source</button></div><p>Partners that send you leads. Each earns ${CFG.source_pct}% of your fee after the attorney pays you.</p>
  <div class="card scroll">${ASRC.length ? `<table class="stack"><thead><tr><th>Source</th><th>Contact</th><th>Leads</th><th class="n">Owed</th><th class="n">Paid</th><th></th></tr></thead><tbody>${ASRC.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.contact || '')}<br>${esc(s.email || '')} ${esc(s.phone || '')}</td><td>${s.leads}</td><td class="n">${money(s.owed)}</td><td class="n">${money(s.paid)}</td><td><button class="sm" data-src="${s.id}">Edit</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty">No lead sources yet.</p>'}</div>`;
}
async function vAdminMoney() {
  const L = (await api('/admin/leads')).filter(l => l.invoice_no);
  const csv = ['Invoice,Lead,Attorney firm,Gross settlement,Fee %,Fee,Fee paid,Source,Source share,Source paid', ...L.map(l => [l.invoice_no, l.ref, l.attorney_firm, l.settlement_amount, l.fee_pct, l.fee_amount, l.paid_at ? l.paid_at.slice(0, 10) : '', l.source_name || '', l.source_amount, l.source_paid_at ? l.source_paid_at.slice(0, 10) : ''].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  return `<div class="row"><h1 style="margin:0">Invoices & payouts</h1><span class="sp"></span><a class="btn sm" download="invoices.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(csv)}">Download CSV</a></div>
  <div class="card scroll" style="margin-top:14px">${L.length ? `<table class="stack"><thead><tr><th>Invoice</th><th>Firm</th><th class="n">Gross</th><th class="n">Your fee</th><th>Fee status</th><th>Source</th><th class="n">Source share</th><th>Source status</th></tr></thead><tbody>${L.map(l => `<tr class="click" data-go="admin-lead-${l.id}"><td>${esc(l.invoice_no)}</td><td>${esc(l.attorney_firm)}</td><td class="n">${money(l.settlement_amount)}</td><td class="n"><b>${money(l.fee_amount)}</b></td><td>${l.paid_at ? '<span class="pill g">Paid ' + fmt(l.paid_at) + '</span>' : '<span class="pill o">Open</span>'}</td><td>${esc(l.source_name || '—')}</td><td class="n">${money(l.source_amount)}</td><td>${!+l.source_amount ? '—' : l.source_paid_at ? '<span class="pill g">Paid</span>' : l.paid_at ? '<span class="pill o">Owed</span>' : '<span class="pill n">After fee is paid</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Invoices appear when attorneys report settlements.</p>'}</div>`;
}

/* ---------------- router ---------------- */
async function route() {
  const h = location.hash.slice(1) || (ME ? (ME.role === 'admin' ? 'admin' : 'board') : 'home');
  nav();
  const pub = { home: vHome, login: vLogin, signup: vSignup, setup: vSetup };
  try {
    let html;
    if (new URLSearchParams(location.search).get('setup') && !ME) html = vSetup();
    else if (!ME) html = (pub[h] || vHome)();
    else if (ME.role === 'admin') html = h === 'admin-new' ? await vAdminNew() : h.startsWith('admin-lead-') ? await vAdminLead(h.slice(11)) : h === 'admin-leads' ? await vAdminLeads() : h === 'admin-attorneys' ? await vAdminAttorneys() : h === 'admin-sources' ? await vAdminSources() : h === 'admin-money' ? await vAdminMoney() : h === 'account' ? vAccount() : await vAdmin();
    else html = h.startsWith('lead-') ? await vLead(h.slice(5)) : h.startsWith('case-') ? await vCase(h.slice(5)) : h === 'cases' ? await vCases() : h === 'account' ? vAccount() : await vBoard();
    if (html) app.innerHTML = html;
  } catch (e) { if (e.status === 401) { ME = null; location.hash = 'login'; return } app.innerHTML = `<div class="card empty">${esc(e.message)}</div>` }
  bind(); scrollTo(0, 0);
}
function bind() {
  bindForm('#lf', async b => { const r = await api('/login', b); ME = r.user; location.hash = ME.role === 'admin' ? 'admin' : 'board'; route() });
  bindForm('#sf', async b => { const r = await api('/signup', b); ME = r.user; location.hash = 'board'; route() });
  bindForm('#setf', async b => { b.token = new URLSearchParams(location.search).get('setup'); const r = await api('/setup', b); ME = r.user; history.replaceState(null, '', '/#admin'); route() });
  bindForm('#cf', async b => { const id = location.hash.slice(6); await api(`/leads/${id}/claim`, b); toast('Lead claimed — contact info unlocked'); location.hash = 'case-' + id });
  bindForm('#pf', async (b, f) => { await api('/password', b); f.reset(); toast('Password updated') });
  bindForm('#feef', async b => { await api('/admin/settings', b); const m = await api('/me'); Object.assign(CFG, m); toast('Fees saved') });
  bindForm('#lf2', async b => { const h = location.hash.slice(1); if (h.startsWith('admin-lead-')) { await api('/admin/leads/' + h.slice(11), b, 'PUT'); ALEADS = []; toast('Saved'); route() } else { const r = await api('/admin/leads', b); ALEADS = []; toast('Lead posted'); location.hash = 'admin-lead-' + r.id } });
  const fc = $('#fc'), ft = $('#ft'); if (fc) fc.onchange = () => { FILT.county = fc.value; route() }; if (ft) ft.onchange = () => { FILT.type = ft.value; route() };
  const pi = $('#printinv'); if (pi) pi.onclick = () => window.print();
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-go],[data-act],[data-adm],[data-att],[data-src]'); if (!t) return;
  const d = t.dataset;
  if (d.go) { location.hash = d.go; return }
  const id = location.hash.slice(6);
  try {
    if (d.act === 'settle') return modal(`<h2>Report settlement</h2><p>Enter the gross recovery before fees and costs. We'll issue an invoice for ${CFG.fee_pct}%.</p><form id="stf" class="form"><div><label>Gross settlement ($)</label><input name="amount" type="number" step="0.01" min="1" required></div><div><label>Date resolved</label><input name="date" type="date" value="${today()}" required></div><div class="full row"><button type="button" data-close>Cancel</button><button class="pri" type="submit">Submit & get invoice</button></div><p class="err full"></p></form>`), bindForm('#stf', async b => { await api(`/cases/${id}/settle`, b); closeModal(); toast('Invoice issued'); route() });
    if (d.act === 'return' || d.act === 'lost') return modal(`<h2>${d.act === 'return' ? 'Return this lead' : 'Close with no recovery'}</h2><form id="rf" class="form"><div class="full"><label>Reason</label><textarea name="reason" required placeholder="${d.act === 'return' ? 'Client chose another firm / conflict / unreachable' : 'Liability denied, client withdrew…'}"></textarea></div><div class="full row"><button type="button" data-close>Cancel</button><button class="pri" type="submit">Confirm</button></div><p class="err full"></p></form>`), bindForm('#rf', async b => { await api(`/cases/${id}/status`, { action: d.act, reason: b.reason }); closeModal(); toast('Updated'); location.hash = 'cases' });
    if (d.act) { await api(`/cases/${id}/status`, { action: d.act }); toast('Updated'); return route() }
    if (d.adm) { let note = ''; if (d.adm === 'paid' || d.adm === 'withdraw') { const n = await promptModal(d.adm === 'paid' ? 'Payment note (check #, ACH ref)' : 'Reason (optional)'); if (n === null) return; note = n } t.disabled = true; await api(`/admin/leads/${d.id}/action`, { action: d.adm, note }); ALEADS = []; toast('Done'); return route() }
    if (d.att) { await api('/admin/attorneys/' + d.id, { status: d.att }); toast('Attorney ' + d.att); return route() }
    if (d.src) { const s = ASRC.find(x => x.id === +d.src) || {}; modal(`<h2>${s.id ? 'Edit' : 'Add'} lead source</h2><form id="srf" class="form"><input type="hidden" name="id" value="${esc(s.id || '')}"><div class="full"><label>Company name</label><input name="name" required value="${esc(s.name)}"></div><div><label>Contact person</label><input name="contact" value="${esc(s.contact)}"></div><div><label>Phone</label><input name="phone" value="${esc(s.phone)}"></div><div class="full"><label>Email</label><input name="email" type="email" value="${esc(s.email)}"></div><div class="full"><label>Notes</label><textarea name="notes">${esc(s.notes)}</textarea></div><div class="full row"><button type="button" data-close>Cancel</button><button class="pri" type="submit">Save</button></div><p class="err full"></p></form>`); bindForm('#srf', async b => { await api('/admin/sources', b); closeModal(); toast('Saved'); route() }) }
  } catch (x) { t.disabled = false; toast(x.message) }
});
function promptModal(label) {
  return new Promise(res => { modal(`<h2>${esc(label)}</h2><form id="pm" class="form"><div class="full"><input name="v"></div><div class="full row"><button type="button" id="pmc">Cancel</button><button class="pri" type="submit">Continue</button></div></form>`); $('#pmc').onclick = () => { closeModal(); res(null) }; $('#pm').onsubmit = e => { e.preventDefault(); const v = $('#pm').v.value; closeModal(); res(v) } });
}
addEventListener('hashchange', route);
api('/me').then(m => { ME = m.user; CFG = m; if (m.needsSetup && new URLSearchParams(location.search).get('setup')) location.hash = 'setup'; route() }).catch(() => { app.innerHTML = '<div class="card empty">Can\'t reach the server. Refresh in a moment.</div>' });
})();
