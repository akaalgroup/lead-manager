// Vercel endpoint: POST/GET /api/zadarma-token   (header: Authorization: Bearer <staff Supabase access token>)
// Returns { ok:true, key, sip } for the Zadarma WebRTC widget. The key lives 72 hours, the secret never leaves the server.
// Which login belongs to the staff member: profiles.zadarma_sip (e.g. "123456-100"); if empty, Vercel variable ZADARMA_SIP is used as a shared login.
const sb = require('./_sb');
const Z = require('./_zd');

module.exports = async (req, res) => {
  Z.cors(res, req);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const u = await sb.userFrom(req);
  if (!u) return res.status(401).json({ ok: false, error: 'Login check failed: ' + (sb.why.last || 'please log in again') });

  const p = await sb.select('profiles', 'select=zadarma_sip&id=eq.' + u.id + '&limit=1');
  if (!p.ok) return res.status(500).json({ ok: false, error: 'Run zadarma_setup.sql first (profiles.zadarma_sip is missing).' });
  const sip = String((p.data && p.data[0] && p.data[0].zadarma_sip) || process.env.ZADARMA_SIP || '').trim();
  if (!sip) return res.status(200).json({ ok: false, nosip: true, error: 'No Zadarma extension is set for you. Ask the admin to set it (profiles.zadarma_sip).' });

  const r = await Z.zd('/v1/webrtc/get_key/', { sip });
  if (!r.ok || !r.j.key) return res.status(502).json({ ok: false, error: 'Zadarma: ' + (r.error || 'no key') });
  return res.status(200).json({ ok: true, key: r.j.key, sip });
};
