// Vercel endpoint: /api/zadarma-webhook      <- set this address in Zadarma: Settings -> API and integrations -> "Notifications" (tick ALL events)
//   GET  ?zd_echo=xxxx  -> answers xxxx (Zadarma uses this once to check the address)
//   POST event          -> NOTIFY_START / INTERNAL / ANSWER / END / OUT_START / OUT_END / RECORD, checked with the "Signature" header,
//                          written to call_logs + the client's chat by the SQL function zd_event()
const sb = require('./_sb');
const Z = require('./_zd');
const actions = require('./zadarma-actions');

module.exports = async (req, res) => {
  const q = req.query || {};
  if (q.zd_echo !== undefined) { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.status(200).send(String(q.zd_echo)); }
  if (req.method !== 'POST') return res.status(200).send('ok');

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = Object.fromEntries(new URLSearchParams(b)); } }
  b = b || {};
  const ev = String(b.event || '').toUpperCase();
  if (!ev) return res.status(200).send('ok');

  // only Zadarma (who knows our secret) may write call data
  const got = req.headers['signature'] || req.headers['Signature'];
  if (!process.env.ZADARMA_SECRET || !Z.same(got, Z.webhookSig(b))) { console.error('zadarma webhook: bad signature for', ev); return res.status(403).send('bad signature'); }

  try {
    const r = await sb.rpc('zd_event', { p: b });
    if (!r.ok) console.error('zd_event', r.status, String(r.error).slice(0, 200));
    if (ev === 'NOTIFY_RECORD' && b.pbx_call_id) {
      // if the file is not ready yet this fails quietly: the chat card has a "renew link" button
      const l = await actions.recordLink(String(b.pbx_call_id));
      if (!l.ok) console.error('recording link', String(l.error).slice(0, 120));
    }
  } catch (e) { console.error('zadarma webhook', String(e)); }
  return res.status(200).send('ok');      // always 200 so Zadarma does not retry
};
