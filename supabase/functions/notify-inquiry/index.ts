// Verschickt eine E-Mail, sobald eine Kaufanfrage gespeichert wurde.
// Die Website ruft die Funktion mit der ID der Anfrage auf. Die Funktion liest die Anfrage selbst
// (mit Service-Rolle) und versendet die Mail über Resend. Doppelte Mails verhindert notified_at.
//
// Benötigte Secrets (werden nicht im Code gespeichert, siehe README):
//   RESEND_API_KEY  – API-Schlüssel aus dem eigenen Resend-Konto
//   NOTIFY_FROM     – Absender, z. B. "Website <anfragen@ihre-domain.de>" (Domain in Resend verifiziert)
//   NOTIFY_TO       – Empfänger, z. B. die Adresse des Künstlers

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const eur = (n: number | null) =>
  n == null ? 'auf Anfrage' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  try {
    const { id } = await req.json();
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad id' }, 400);

    const apiKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('NOTIFY_FROM');
    const to = Deno.env.get('NOTIFY_TO');
    if (!apiKey || !from || !to) return json({ error: 'mail secrets missing' }, 500);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: row, error } = await admin.from('work_inquiries').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!row) return json({ error: 'not found' }, 404);
    if (row.notified_at) return json({ ok: true, already: true });

    const text = [
      `Neue Kaufanfrage über die Website`,
      ``,
      `Werk: ${row.work_title}`,
      ``,
      `Name: ${row.name}`,
      `E-Mail: ${row.email}`,
      `Telefon: ${row.phone || '–'}`,
      `Anschrift:`,
      `${row.address}`,
      ``,
      `Nachricht:`,
      `${row.message || '–'}`,
      ``,
      `Eingegangen: ${row.created_at}`,
    ].join('\n');

    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: row.email,
        subject: `Kaufanfrage: ${row.work_title}`,
        text,
      }),
    });
    if (!r.ok) return json({ error: 'mail failed', status: r.status }, 502);

    await admin.from('work_inquiries').update({ notified_at: new Date().toISOString() }).eq('id', id);
    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
