// Copia las actividades del panel al calendario del grupo contacto en Zoho.
// Valida la sesión dentro de la función: solo admin y editor.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CAL = 'https://calendar.zoho.com/api/v1/calendars/6991bcb0542f47a19f758c344ffa29fa/events';
const TOKEN = 'https://accounts.zoho.com/oauth/v2/token';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const oauth = async (params: Record<string, string>) => (await fetch(TOKEN, { method: 'POST', body: new URLSearchParams(params) })).json();

// Zoho permite solo 10 tokens de acceso cada 10 minutos: se guarda y reutiliza el vigente.
async function accessToken(auth: Record<string, string>) {
  if (auth.access_token && Date.parse(auth.token_expires_at) > Date.now() + 60000) return { access_token: auth.access_token, error: '' };
  const r = await oauth({ grant_type: 'refresh_token', client_id: auth.client_id, client_secret: auth.client_secret, refresh_token: auth.refresh_token });
  if (r.access_token) {
    const token_expires_at = new Date(Date.now() + Number(r.expires_in ?? 3600) * 1000).toISOString();
    const { error } = await db.from('zoho_auth').update({ access_token: r.access_token, token_expires_at }).eq('id', 1);
    if (error) console.error('No se pudo guardar el token de acceso:', error.message);
  }
  return { access_token: String(r.access_token ?? ''), error: String(r.error ?? '') };
}

// Hora local de Chile (con horario de verano) a UTC.
function toUtc(date: string, time: string) {
  const wanted = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  const local = (ms: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map((x) => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  };
  let ms = wanted;
  for (let i = 0; i < 2; i++) ms += wanted - local(ms);
  return ms;
}
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');

function eventData(t: Record<string, string>) {
  const day = t.due_date.replace(/-/g, '');
  let when;
  if (t.start_time) {
    const start = toUtc(t.due_date, t.start_time);
    const end = t.end_time ? toUtc(t.due_date, t.end_time) : start + 3600000;
    when = { dateandtime: { timezone: 'America/Santiago', start: stamp(start), end: stamp(end) }, isallday: false };
  } else when = { dateandtime: { timezone: 'America/Santiago', start: day, end: day }, isallday: true };
  const type = t.role === 'General' ? 'Tarea' : t.role;
  return { title: (t.role === 'Disponibilidad' && t.assignee ? `${t.title}: ${t.assignee}` : t.title).slice(0, 200), description: [type, t.assignee, t.status].filter(Boolean).join(', '), ...when };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user) return reply({ error: 'Sesión no válida' }, 401);
    const { data: profile, error: profileError } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (profileError) throw new Error('No se pudo leer el perfil: ' + profileError.message);
    if (!['admin', 'editor'].includes(profile?.role)) return reply({ error: 'Sin permiso' }, 403);

    const body = await req.json();
    const { data: auth, error: authError } = await db.from('zoho_auth').select('*').eq('id', 1).maybeSingle();
    if (authError) throw new Error('No se pudo leer la autorización: ' + authError.message);

    if (body.action === 'status') return reply({ connected: !!auth, calendar: 'contacto', timezone: 'America/Santiago', message: auth ? 'Zoho autorizado' : 'Falta autorizar Zoho Calendar en la configuración segura de Supabase.' });
    if (body.action === 'connect') {
      if (profile!.role !== 'admin') return reply({ error: 'Solo la administradora puede conectar Zoho' }, 403);
      const client_id = String(body.client_id ?? '').trim(), client_secret = String(body.client_secret ?? '').trim();
      const r = await oauth({ grant_type: 'authorization_code', client_id, client_secret, code: String(body.code ?? '').trim() });
      if (!r.refresh_token) return reply({ error: 'Zoho rechazó los datos: ' + (r.error ?? 'sin respuesta') });
      // Antes de guardar, comprueba que la cuenta autorizada vea el calendario del grupo.
      const today = stamp(Date.now()).slice(0, 8);
      const test = await fetch(`${CAL}?${new URLSearchParams({ range: JSON.stringify({ start: today, end: today }) })}`, { headers: { Authorization: `Zoho-oauthtoken ${r.access_token}` } });
      if (!test.ok) return reply({ error: `La cuenta autorizada no pudo leer el calendario «contacto» (${test.status}).` });
      const { error } = await db.from('zoho_auth').upsert({ id: 1, client_id, client_secret, refresh_token: r.refresh_token, access_token: r.access_token, token_expires_at: new Date(Date.now() + Number(r.expires_in ?? 3600) * 1000).toISOString(), updated_at: new Date().toISOString() });
      return reply(error ? { error: error.message } : { connected: true });
    }

    if (body.action === 'list') {
      if (!auth) return reply({ connected: false, message: 'Falta autorizar Zoho Calendar en la configuración segura de Supabase.' });
      const start = String(body.start ?? ''), end = String(body.end ?? '');
      if (!/^\d{8}$/.test(start) || !/^\d{8}$/.test(end)) return reply({ error: 'Rango de fechas inválido; usa AAAAMMDD.' }, 400);
      const startDate = new Date(Date.UTC(Number(start.slice(0,4)), Number(start.slice(4,6))-1, Number(start.slice(6,8))));
      const endDate = new Date(Date.UTC(Number(end.slice(0,4)), Number(end.slice(4,6))-1, Number(end.slice(6,8))));
      const days = (endDate.getTime() - startDate.getTime()) / 86400000;
      if (!Number.isFinite(days) || days < 0 || days > 31) return reply({ error: 'El rango debe ser de 0 a 31 días.' }, 400);
      const tk = await accessToken(auth);
      if (!tk.access_token) return reply({ error: 'Zoho no entregó acceso: ' + (tk.error ?? '') }, 502);
      const params = new URLSearchParams({ range: JSON.stringify({ start, end }), byinstance: 'true', timezone: 'America/Santiago' });
      const res = await fetch(`${CAL}?${params.toString()}`, { headers: { Authorization: `Zoho-oauthtoken ${tk.access_token}`, Accept: 'application/json' } });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return reply({ error: `Zoho no pudo listar eventos (${res.status}): ${out.message ?? out.error?.[0]?.message ?? 'respuesta no válida'}` }, 502);
      // Sin eventos, Zoho puede devolver una entrada solo con un mensaje: se descarta.
      return reply({ connected: true, events: (out.events ?? []).filter((e: Record<string, unknown>) => e.uid) });
    }

    if (body.action === 'create') {
      if (!auth) return reply({ connected: false });
      const title = String(body.title ?? '').trim(), date = String(body.date ?? '');
      const start = String(body.start ?? ''), end = String(body.end ?? '');
      const time = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply({ error: 'Falta el título o la fecha.' });
      if ((start || end) && !(time.test(start) && time.test(end) && end > start)) return reply({ error: 'Horario inválido.' });
      const tk = await accessToken(auth);
      if (!tk.access_token) return reply({ error: 'Zoho no entregó acceso: ' + (tk.error ?? '') });
      const event = eventData({ title, due_date: date, start_time: start, end_time: end, role: body.type === 'Disponibilidad' ? 'Disponibilidad' : 'Actividad', assignee: String(body.who ?? '').trim().slice(0, 100), status: '' });
      const res = await fetch(CAL + '?eventdata=' + encodeURIComponent(JSON.stringify(event)), { method: 'POST', headers: { Authorization: `Zoho-oauthtoken ${tk.access_token}` } });
      const out = await res.json().catch(() => ({}));
      if (!out.events?.[0]?.uid) return reply({ error: `Zoho no guardó el evento (${res.status} ${out.error?.[0]?.message ?? ''})` });
      return reply({ ok: true });
    }

    if (!['sync', 'delete'].includes(body.action)) return reply({ error: 'Acción no válida' }, 400);
    if (!auth) return reply({ connected: false });
    const { data: task } = await db.from('tasks').select('*').eq('id', body.id).maybeSingle();
    if (!task) return reply({ error: 'No existe el registro' }, 404);

    const tk = await accessToken(auth);
    if (!tk.access_token) return reply({ error: 'Zoho no entregó acceso: ' + (tk.error ?? '') });
    const headers: Record<string, string> = { Authorization: `Zoho-oauthtoken ${tk.access_token}` };

    let etag = '';
    if (task.zoho_uid) {
      const res = await fetch(`${CAL}/${task.zoho_uid}`, { headers });
      const found = await res.json().catch(() => ({}));
      etag = String(found.events?.[0]?.etag ?? '');
      // Solo un 404 significa que ya no está en Zoho; otro fallo no debe duplicar ni perder el evento.
      if (!etag && res.status !== 404) return reply({ error: `Zoho no pudo leer el evento (${res.status})` });
    }

    if (body.action === 'delete') {
      if (etag) {
        const res = await fetch(`${CAL}/${task.zoho_uid}`, { method: 'DELETE', headers: { ...headers, etag } });
        if (!res.ok) return reply({ error: `Zoho no pudo borrar el evento (${res.status})` });
      }
      return reply({ ok: true });
    }

    if (!task.due_date) return reply({ ok: true });
    const data: Record<string, unknown> = eventData(task);
    if (etag) data.etag = Number(etag);
    const url = (etag ? `${CAL}/${task.zoho_uid}` : CAL) + '?eventdata=' + encodeURIComponent(JSON.stringify(data));
    const res = await fetch(url, { method: etag ? 'PUT' : 'POST', headers });
    const out = await res.json().catch(() => ({}));
    const uid = out.events?.[0]?.uid;
    if (!uid) return reply({ error: `Zoho no guardó el evento (${res.status} ${out.error?.[0]?.message ?? ''})` });
    const { error: linkError } = await db.from('tasks').update({ zoho_uid: uid }).eq('id', task.id);
    if (linkError) return reply({ error: `El evento se creó en Zoho (${uid}), pero no se pudo vincular con la tarea: ${linkError.message}` });
    return reply({ ok: true });
  } catch (e) {
    return reply({ error: String((e as Error).message ?? e) }, 500);
  }
});
