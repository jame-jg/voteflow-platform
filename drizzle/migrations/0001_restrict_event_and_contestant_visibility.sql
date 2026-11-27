drop policy if exists "Events viewable by everyone" on public.events;
drop policy if exists "Approved events are public, owners and admins see all" on public.events;

drop policy if exists "Contestants viewable by everyone" on public.contestants;
drop policy if exists "Contestants visible when their event is visible" on public.contestants;

create policy "Approved events are public, owners and admins see all"
on public.events
for select
to public
using (
  status = 'active'
  or auth.uid() = organizer_id
  or has_role(auth.uid(), 'admin'::app_role)
);

create policy "Contestants visible when their event is visible"
on public.contestants
for select
to public
using (
  exists (
    select 1
    from public.events e
    where e.id = contestants.event_id
      and (
        e.status = 'active'
        or auth.uid() = e.organizer_id
        or has_role(auth.uid(), 'admin'::app_role)
      )
  )
);