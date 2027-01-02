-- Permisos del panel según el área de cada integrante.
alter table public.profiles add column if not exists area text
  check (area in ('direccion','acopio','alianzas','comunicaciones','tejedora'));

update public.profiles p set area = m.area
from auth.users u
join (values ('puntaditas.de.amor.cpp@gmail.com','direccion'),
             ('angallardo2025@gmail.com','acopio'),
             ('mjferreiram04@gmail.com','comunicaciones')) m(email, area) on m.email = u.email
where p.id = u.id;

create or replace function public.can_access(modulo text, escribir boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role in ('admin','editor') and (
      p.role = 'admin'
      or (modulo = 'campaigns' and not escribir)
      or (p.area = 'acopio' and modulo in ('inventory','quality','deliveries'))
      or (p.area = 'acopio' and modulo in ('volunteers','team') and (modulo = 'volunteers' or not escribir))
      or (p.area = 'alianzas' and (modulo = 'alliances' or (modulo = 'deliveries' and not escribir)))
      or (p.area = 'comunicaciones' and modulo = 'social')
      or (p.area = 'tejedora' and modulo = 'inventory' and not escribir)
      or (modulo = 'inventory' and not escribir)
    )
  );
$$;

drop policy if exists "Team manages inventory" on public.inventory_items;
create policy "ver_por_area" on public.inventory_items for select to authenticated using (public.can_access('inventory', false));
create policy "crear_por_area" on public.inventory_items for insert to authenticated with check (public.can_access('inventory', true));
create policy "editar_por_area" on public.inventory_items for update to authenticated using (public.can_access('inventory', true)) with check (public.can_access('inventory', true));
create policy "borrar_solo_direccion" on public.inventory_items for delete to authenticated using (public.is_admin());

drop policy if exists "Team manages expenses" on public.expenses;
create policy "ver_por_area" on public.expenses for select to authenticated using (public.can_access('expenses', false));
create policy "crear_por_area" on public.expenses for insert to authenticated with check (public.can_access('expenses', true));
create policy "editar_por_area" on public.expenses for update to authenticated using (public.can_access('expenses', true)) with check (public.can_access('expenses', true));
create policy "borrar_solo_direccion" on public.expenses for delete to authenticated using (public.is_admin());

drop policy if exists "Team manages quality reviews" on public.quality_reviews;
create policy "ver_por_area" on public.quality_reviews for select to authenticated using (public.can_access('quality', false));
create policy "crear_por_area" on public.quality_reviews for insert to authenticated with check (public.can_access('quality', true));
create policy "editar_por_area" on public.quality_reviews for update to authenticated using (public.can_access('quality', true)) with check (public.can_access('quality', true));
create policy "borrar_solo_direccion" on public.quality_reviews for delete to authenticated using (public.is_admin());

drop policy if exists "Team manages deliveries" on public.deliveries;
create policy "ver_por_area" on public.deliveries for select to authenticated using (public.can_access('deliveries', false));
create policy "crear_por_area" on public.deliveries for insert to authenticated with check (public.can_access('deliveries', true));
create policy "editar_por_area" on public.deliveries for update to authenticated using (public.can_access('deliveries', true)) with check (public.can_access('deliveries', true));
create policy "borrar_solo_direccion" on public.deliveries for delete to authenticated using (public.is_admin());

drop policy if exists "Team manages volunteer applications" on public.volunteer_applications;
create policy "ver_por_area" on public.volunteer_applications for select to authenticated using (public.can_access('volunteers', false));
create policy "crear_por_area" on public.volunteer_applications for insert to authenticated with check (public.can_access('volunteers', true));
create policy "editar_por_area" on public.volunteer_applications for update to authenticated using (public.can_access('volunteers', true)) with check (public.can_access('volunteers', true));
create policy "borrar_solo_direccion" on public.volunteer_applications for delete to authenticated using (public.is_admin());

drop policy if exists "equipo" on public.alliances;
create policy "ver_por_area" on public.alliances for select to authenticated using (public.can_access('alliances', false));
create policy "crear_por_area" on public.alliances for insert to authenticated with check (public.can_access('alliances', true));
create policy "editar_por_area" on public.alliances for update to authenticated using (public.can_access('alliances', true)) with check (public.can_access('alliances', true));
create policy "borrar_solo_direccion" on public.alliances for delete to authenticated using (public.is_admin());

drop policy if exists "Team manages social posts" on public.social_posts;
create policy "ver_por_area" on public.social_posts for select to authenticated using (public.can_access('social', false));
create policy "crear_por_area" on public.social_posts for insert to authenticated with check (public.can_access('social', true));
create policy "editar_por_area" on public.social_posts for update to authenticated using (public.can_access('social', true)) with check (public.can_access('social', true));
create policy "borrar_solo_direccion" on public.social_posts for delete to authenticated using (public.is_admin());

drop policy if exists "Team manages team members" on public.team_members;
create policy "ver_por_area" on public.team_members for select to authenticated using (public.can_access('team', false));
create policy "crear_por_area" on public.team_members for insert to authenticated with check (public.can_access('team', true));
create policy "editar_por_area" on public.team_members for update to authenticated using (public.can_access('team', true)) with check (public.can_access('team', true));
create policy "borrar_solo_direccion" on public.team_members for delete to authenticated using (public.is_admin());

drop policy if exists "Team manages campaigns" on public.campaigns;
create policy "ver_por_area" on public.campaigns for select to authenticated using (public.can_access('campaigns', false));
create policy "crear_por_area" on public.campaigns for insert to authenticated with check (public.can_access('campaigns', true));
create policy "editar_por_area" on public.campaigns for update to authenticated using (public.can_access('campaigns', true)) with check (public.can_access('campaigns', true));
create policy "borrar_solo_direccion" on public.campaigns for delete to authenticated using (public.is_admin());

-- Aportes: el dinero solo lo ve dirección; acopio registra materiales.
drop policy if exists "Team manages donations" on public.donations;
create policy "direccion" on public.donations for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "acopio_ve_materiales" on public.donations for select to authenticated
  using (donation_type = 'materials' and public.can_access('inventory', true));
create policy "acopio_crea_materiales" on public.donations for insert to authenticated
  with check (donation_type = 'materials' and public.can_access('inventory', true));

-- Difusión: en qué canales se compartió cada publicación.
alter table public.social_posts add column if not exists shared_channels text;

-- Materiales entregados a voluntarias y lo que devuelven.
create table if not exists public.volunteer_materials (
  id uuid primary key default gen_random_uuid(),
  volunteer_name text not null,
  material text not null,
  quantity integer not null check (quantity > 0),
  delivered_on date not null default current_date,
  pieces_returned integer not null default 0 check (pieces_returned >= 0),
  returned_on date,
  created_at timestamptz not null default now()
);
alter table public.volunteer_materials enable row level security;
revoke all on public.volunteer_materials from anon, authenticated;
grant select, insert, update, delete on public.volunteer_materials to authenticated;
-- 'quality' solo lo tienen acopio y dirección.
create policy "ver_por_area" on public.volunteer_materials for select to authenticated using (public.can_access('quality', false));
create policy "crear_por_area" on public.volunteer_materials for insert to authenticated with check (public.can_access('quality', true));
create policy "editar_por_area" on public.volunteer_materials for update to authenticated using (public.can_access('quality', true)) with check (public.can_access('quality', true));
create policy "borrar_solo_direccion" on public.volunteer_materials for delete to authenticated using (public.is_admin());
