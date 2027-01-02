-- Acopio también registra entregas (además de dirección).
drop policy "crear_por_area" on public.deliveries;
drop policy "editar_por_area" on public.deliveries;
create policy "crear_por_area" on public.deliveries for insert to authenticated with check (public.can_access('deliveries', true));
create policy "editar_por_area" on public.deliveries for update to authenticated using (public.can_access('deliveries', true)) with check (public.can_access('deliveries', true));
