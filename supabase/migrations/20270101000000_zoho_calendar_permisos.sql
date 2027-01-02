-- Permisos mínimos para que la Edge Function zoho-calendar (service_role) pueda operar.
grant select on public.profiles to service_role;
grant select on public.tasks to service_role;
grant update (zoho_uid) on public.tasks to service_role;
grant select, insert, update on public.zoho_auth to service_role;

-- Caché del token de acceso (Zoho limita cuántos se pueden pedir).
alter table public.zoho_auth
  add column if not exists access_token text,
  add column if not exists token_expires_at timestamptz;
