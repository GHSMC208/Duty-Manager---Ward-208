-- Run once in Supabase SQL Editor. Existing tables are never replaced.
begin;
create table public.w208_members(
 id uuid primary key references auth.users on delete cascade,
 name text not null check(length(trim(name)) between 1 and 100),
 role text not null check(role in ('admin','staff')),
 enabled boolean not null default true
);
create table public.w208_draft(
 id integer primary key check(id=1), revision integer not null default 0, data jsonb
);
insert into public.w208_draft(id) values(1);
create table public.w208_rosters(
 month text primary key, rows jsonb not null, published_at timestamptz default now()
);
create table public.w208_requests(
 id uuid primary key default gen_random_uuid(),
 owner uuid not null default auth.uid() references public.w208_members,
 duty_date date not null, request text not null check(length(trim(request)) between 1 and 400),
 status text default 'Pending' not null check(status in ('Pending','Approved','Declined')),
 created_at timestamptz default now()
);
create function public.w208_access() returns text language sql stable security definer
set search_path='' as $$
 select role from public.w208_members where id=auth.uid() and enabled
$$;
revoke all on function public.w208_access() from public,anon;
grant execute on function public.w208_access() to authenticated;
alter table public.w208_members enable row level security;
alter table public.w208_draft enable row level security;
alter table public.w208_rosters enable row level security;
alter table public.w208_requests enable row level security;
revoke all on public.w208_members,public.w208_draft,public.w208_rosters,public.w208_requests from public,anon,authenticated;
grant select on public.w208_members,public.w208_draft,public.w208_rosters,public.w208_requests to authenticated;
grant insert,update on public.w208_members to authenticated;
grant insert,update,delete on public.w208_rosters to authenticated;
grant update(data,revision) on public.w208_draft to authenticated;
grant insert(duty_date,request),update(status),delete on public.w208_requests to authenticated;
create policy self on public.w208_members for select to authenticated using(id=auth.uid() and enabled);
create policy manage on public.w208_members for all to authenticated using(public.w208_access()='admin') with check(public.w208_access()='admin' and id<>auth.uid());
create policy edit on public.w208_draft for all to authenticated using(public.w208_access()='admin');
create policy view_published on public.w208_rosters for select to authenticated using(public.w208_access() is not null);
create policy publish on public.w208_rosters for all to authenticated using(public.w208_access()='admin');
create policy read_requests on public.w208_requests for select to authenticated using(public.w208_access()='admin' or (owner=auth.uid() and public.w208_access()='staff'));
create policy submit on public.w208_requests for insert to authenticated with check(owner=auth.uid() and public.w208_access()='staff' and status='Pending');
create policy decide on public.w208_requests for update to authenticated using(public.w208_access()='admin' and status='Pending') with check(public.w208_access()='admin' and status in ('Approved','Declined'));
create policy purge_requests on public.w208_requests for delete to authenticated using(public.w208_access()='admin');
create function public.w208_save(expected integer,payload jsonb,period text,snapshot jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
begin
 update public.w208_draft set data=payload,revision=revision+1 where id=1 and revision=expected;
 if not found then raise exception 'Draft changed or access denied. Export unsaved changes before reloading.'; end if;
 if period is not null then
 insert into public.w208_rosters(month,rows) values(period,snapshot)
 on conflict(month) do update set rows=excluded.rows,published_at=now();
 end if;
 return expected+1;
end
$$;
revoke all on function public.w208_save(integer,jsonb,text,jsonb) from public,anon;
grant execute on function public.w208_save(integer,jsonb,text,jsonb) to authenticated;
commit;
-- After creating the first Auth user, separately run with their actual UID
-- insert into public.w208_members(id,name,role) values ('REPLACE-WITH-UID','Ward Supervisor','admin');
