// Vercel endpoint: POST /api/zadarma-actions   (header: Authorization: Bearer <staff Supabase access token>)
//   { action:"call",   lead_id | phone }   Zadarma CallBack: first rings YOUR extension (browser widget AND the Zadarma mobile app), then dials the client
//   { action:"record", pbx_call_id }       renews the recording link of a call (links expire)
const sb = require('./_sb');
const Z = require('./_zd');
const CC = () => String(process.env.WA_DEFAULT_CC || '39').replace(/\D/g, '');
const REC_SECONDS = 5184000;   // longest life Zadarma allows (60 days)

function toNumber(raw) {
  const s = String(raw || '').trim(); let d = s.replace(/\D/g, '');
  if (s.startsWith('00')) d = d.slice(2);
  else if (!s.startsWith('+') && CC() && d.length <= 11 && !d.startsWith(CC())) d = CC() + d;
  return d;
}
async function myExt(uid) {
  const p = await sb.select('profiles', 'select=zadarma_sip&id=eq.' + uid + '&limit=1');
  return String((p.ok && p.data && p.data[0] && p.data[0].zadarma_sip) || process.env.ZADARMA_SIP || '').trim();
}
// "123456-100" -> "100" (the extension number the PBX uses in CallBack)
const extOf = (sip) => String(sip).split('-').pop();

async function recordLink(cid) {
  const r = await Z.zd('/v1/pbx/record/request/', { pbx_call_id: cid, lifetime: REC_SECONDS });
  if (!r.ok) return { ok: false, error: r.error };
  const url = r.j.link || (Array.isArray(r.j.links) && r.j.links[0]) || '';
  if (!url) return { ok: false, error: 'no recording yet' };
  const until = r.j.lifetime_till ? new Date(String(r.j.lifetime_till).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(r.j.lifetime_till)) ? '' : 'Z')) : new Date(Date.now() + REC_SECONDS * 1000);
  await sb.rpc('zd_record', { p_cid: cid, p_url: url, p_until: isNaN(until) ? new Date(Date.now() + 3600e3).toISOString() : until.toISOString() });
  return { ok: true, url };
}

module.exports = async (req, res) => {
  Z.cors(res, req);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const u = await sb.userFrom(req);
  if (!u) return res.status(401).json({ ok: false, error: 'Login check failed: ' + (sb.why.last || 'please log in again') });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } } b = b || {};

  if (b.action === 'call') {
    let phone = b.phone || '';
    if (b.lead_id) { const l = await sb.select('leads', 'select=data&id=eq.' + encodeURIComponent(b.lead_id) + '&limit=1'); phone = l.ok && l.data && l.data[0] ? (l.data[0].data || {}).phone : ''; }
    const to = toNumber(phone); if (to.length < 7) return res.status(200).json({ ok: false, error: 'This client has no valid phone number.' });
    const sip = await myExt(u.id); if (!sip) return res.status(200).json({ ok: false, error: 'No Zadarma extension is set for you. Ask the admin.' });
    const r = await Z.zd('/v1/request/callback/', { from: extOf(sip), to, sip: extOf(sip) });
    return res.status(200).json(r.ok ? { ok: true } : { ok: false, error: 'Zadarma: ' + r.error });
  }
  if (b.action === 'record') {
    if (!b.pbx_call_id) return res.status(400).json({ ok: false, error: 'pbx_call_id missing' });
    return res.status(200).json(await recordLink(String(b.pbx_call_id)));
  }
  return res.status(400).json({ ok: false, error: 'unknown action' });
};
module.exports.recordLink = recordLink;
