-- Entregas: todo el equipo las ve; solo dirección las registra o modifica.
drop policy "ver_por_area" on public.deliveries;
drop policy "crear_por_area" on public.deliveries;
drop policy "editar_por_area" on public.deliveries;
create policy "ver_por_area" on public.deliveries for select to authenticated using (public.is_team_member());
create policy "crear_por_area" on public.deliveries for insert to authenticated with check (public.is_admin());
create policy "editar_por_area" on public.deliveries for update to authenticated using (public.is_admin()) with check (public.is_admin());
