-- =====================================================================================
-- Roost: Supabase schema. Paste this whole file into SQL Editor and run it once.
-- Safe to re-run.
--
-- What the server stores: handles, PUBLIC keys, passphrase-encrypted private keys, and
-- ciphertext. It never sees a message, a photo, a voice note or an unwrapped private key.
--
-- Rules enforced here (not just in the app):
--   1. First contact: a stranger may send exactly ONE message. The chat opens for both
--      people only after the other person replies. (messages_gate trigger)
--   2. Blocking: a blocked sender cannot deliver anything.
--   3. Knock limit: one account can start at most 20 new conversations per day.
--   4. Retention: messages older than 180 days are invisible at once (RLS) and deleted
--      daily (pg_cron).
--   5. Buzz (a vibration nudge) works only in a chat that is already open for both people,
--      at most one every 30 seconds and 20 per hour per person. It cannot be used to knock.
-- =====================================================================================

-- ---------- tables ----------

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique
              check (username ~ '^[a-z0-9]+(-[a-z0-9]+){1,4}$' and char_length(username) <= 40),
  public_key  jsonb not null check (jsonb_typeof(public_key) = 'object'),
  wrapped_key jsonb not null check (jsonb_typeof(wrapped_key) = 'object'),
  created_at  timestamptz not null default now()
);

create table if not exists public.contacts (
  owner      uuid not null references auth.users (id) on delete cascade,
  peer       uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner, peer),
  check (owner <> peer)
);

create table if not exists public.blocks (
  blocker    uuid not null references auth.users (id) on delete cascade,
  blocked    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

-- One row per pair of people. Written only by the trigger below, never by clients.
create table if not exists public.conversations (
  user_lo       uuid not null references auth.users (id) on delete cascade,
  user_hi       uuid not null references auth.users (id) on delete cascade,
  first_sender  uuid not null references auth.users (id) on delete cascade,
  opened_at     timestamptz,                      -- set when the other person first replies
  created_at    timestamptz not null default now(),
  last_activity timestamptz not null default now(),
  primary key (user_lo, user_hi),
  check (user_lo < user_hi)
);
create index if not exists conversations_first_sender_idx on public.conversations (first_sender, created_at desc);

create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  sender     uuid not null references auth.users (id) on delete cascade,
  recipient  uuid not null references auth.users (id) on delete cascade,
  iv         text not null check (char_length(iv) <= 64),
  ct         text not null check (char_length(ct) <= 900000),   -- ~650 KB; photos and 45 s voice fit
  kind       text not null default 'msg' check (kind in ('msg', 'buzz')),
  created_at timestamptz not null default now(),
  check (sender <> recipient)
);
alter table public.messages add column if not exists kind text not null default 'msg' check (kind in ('msg', 'buzz'));
create index if not exists messages_recipient_idx on public.messages (recipient, created_at desc);
create index if not exists messages_sender_idx    on public.messages (sender, created_at desc);
create index if not exists messages_pair_idx      on public.messages (sender, recipient, created_at desc);

-- ---------- row level security ----------

alter table public.profiles      enable row level security;
alter table public.contacts      enable row level security;
alter table public.blocks        enable row level security;
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;

drop policy if exists profiles_select_own on public.profiles;
drop policy if exists profiles_insert_own on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_insert_own on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists contacts_select_own on public.contacts;
drop policy if exists contacts_insert_own on public.contacts;
drop policy if exists contacts_delete_own on public.contacts;
create policy contacts_select_own on public.contacts for select to authenticated using (owner = (select auth.uid()));
create policy contacts_insert_own on public.contacts for insert to authenticated with check (owner = (select auth.uid()));
create policy contacts_delete_own on public.contacts for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists blocks_select_own on public.blocks;
drop policy if exists blocks_insert_own on public.blocks;
drop policy if exists blocks_delete_own on public.blocks;
create policy blocks_select_own on public.blocks for select to authenticated using (blocker = (select auth.uid()));
create policy blocks_insert_own on public.blocks for insert to authenticated with check (blocker = (select auth.uid()));
create policy blocks_delete_own on public.blocks for delete to authenticated using (blocker = (select auth.uid()));

drop policy if exists conversations_select_member on public.conversations;
create policy conversations_select_member on public.conversations for select to authenticated
  using ((select auth.uid()) in (user_lo, user_hi));

drop policy if exists messages_select_member on public.messages;
drop policy if exists messages_insert_sender on public.messages;
drop policy if exists messages_delete_member on public.messages;
create policy messages_select_member on public.messages for select to authenticated
  using ((select auth.uid()) in (sender, recipient) and created_at > now() - interval '180 days');
create policy messages_insert_sender on public.messages for insert to authenticated
  with check (sender = (select auth.uid()));
create policy messages_delete_member on public.messages for delete to authenticated
  using ((select auth.uid()) in (sender, recipient));

revoke all on public.profiles, public.contacts, public.blocks, public.conversations, public.messages from anon, authenticated;
grant select, insert, update on public.profiles      to authenticated;
grant select, insert, delete on public.contacts      to authenticated;
grant select, insert, delete on public.blocks        to authenticated;
grant select                 on public.conversations to authenticated;
grant select, insert, delete on public.messages      to authenticated;

-- ---------- first-contact gate, blocks, knock limit ----------

create or replace function public.messages_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lo   uuid := least(new.sender, new.recipient);
  hi   uuid := greatest(new.sender, new.recipient);
  conv public.conversations%rowtype;
begin
  if exists (select 1 from public.blocks b where b.blocker = new.recipient and b.blocked = new.sender) then
    raise exception 'blocked' using errcode = 'P0001';
  end if;

  select * into conv from public.conversations where user_lo = lo and user_hi = hi for update;

  -- A buzz is only a nudge inside an open chat. It never starts a chat or counts as a reply.
  if new.kind = 'buzz' then
    if not found or conv.opened_at is null then
      raise exception 'buzz_locked' using errcode = 'P0001';
    end if;
    if char_length(new.ct) > 4000
       or exists (select 1 from public.messages m
                   where m.sender = new.sender and m.recipient = new.recipient and m.kind = 'buzz'
                     and m.created_at > now() - interval '30 seconds')
       or (select count(*) from public.messages m
            where m.sender = new.sender and m.recipient = new.recipient and m.kind = 'buzz'
              and m.created_at > now() - interval '1 hour') >= 20 then
      raise exception 'buzz_slow' using errcode = 'P0001';
    end if;
    update public.conversations set last_activity = now() where user_lo = lo and user_hi = hi;
    return new;
  end if;

  if not found then
    if (select count(*) from public.conversations c
         where c.first_sender = new.sender and c.created_at > now() - interval '1 day') >= 20 then
      raise exception 'knock_limit' using errcode = 'P0001';
    end if;
    insert into public.conversations (user_lo, user_hi, first_sender) values (lo, hi, new.sender);
  elsif conv.opened_at is null then
    if conv.first_sender = new.sender then
      raise exception 'awaiting_reply' using errcode = 'P0001';
    end if;
    update public.conversations set opened_at = now(), last_activity = now()
     where user_lo = lo and user_hi = hi;
  else
    update public.conversations set last_activity = now() where user_lo = lo and user_hi = hi;
  end if;

  return new;
end
$$;

drop trigger if exists messages_gate_trg on public.messages;
create trigger messages_gate_trg before insert on public.messages
  for each row execute function public.messages_gate();

-- Only the trigger should run this. Nobody needs to call it through the API.
revoke execute on function public.messages_gate() from public, anon, authenticated;

-- ---------- lookups that must not expose other people's rows ----------

-- Exact-handle lookup only. There is deliberately no way to list or search users.
create or replace function public.find_user(p_username text)
returns table (id uuid, username text, public_key jsonb)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.username, p.public_key
    from public.profiles p
   where p.username = lower(btrim(p_username))
     and p.id <> (select auth.uid())
   limit 1;
$$;

-- Handle + public key for people I already have a relationship with.
create or replace function public.get_peers(p_ids uuid[])
returns table (id uuid, username text, public_key jsonb)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.username, p.public_key
    from public.profiles p
   where p.id = any (p_ids)
     and ( exists (select 1 from public.contacts c
                    where c.owner = (select auth.uid()) and c.peer = p.id)
        or exists (select 1 from public.conversations v
                    where (v.user_lo = (select auth.uid()) and v.user_hi = p.id)
                       or (v.user_hi = (select auth.uid()) and v.user_lo = p.id)) );
$$;

-- Latest activity per conversation, without downloading any ciphertext.
create or replace function public.conversation_heads()
returns table (peer uuid, last_id bigint, last_sender uuid, last_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select distinct on (x.peer) x.peer, x.id, x.sender, x.created_at
    from (select m.id, m.sender, m.created_at,
                 case when m.sender = (select auth.uid()) then m.recipient else m.sender end as peer
            from public.messages m) x
   order by x.peer, x.created_at desc, x.id desc;
$$;

-- Delete my account and everything attached to it.
create or replace function public.erase_me()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from auth.users where id = (select auth.uid());
end
$$;

revoke execute on function public.find_user(text), public.get_peers(uuid[]),
                           public.conversation_heads(), public.erase_me()
  from public, anon;
grant execute on function public.find_user(text), public.get_peers(uuid[]),
                          public.conversation_heads(), public.erase_me()
  to authenticated;

-- ---------- retention: keep at most 180 days ----------

create or replace function public.purge_expired()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.messages      where created_at    < now() - interval '180 days';
  delete from public.conversations where last_activity < now() - interval '180 days';
end
$$;
revoke execute on function public.purge_expired() from public, anon, authenticated;

-- ---------- realtime ----------

do $$
begin
  alter publication supabase_realtime add table public.messages;
exception
  when duplicate_object then null;   -- already added
  when undefined_object then raise notice 'supabase_realtime publication not found; enable Realtime for public.messages in the dashboard';
end
$$;

-- ---------- daily purge job (needs pg_cron) ----------

do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('roost-purge-expired', '17 3 * * *', 'select public.purge_expired()');
exception when others then
  raise notice 'pg_cron not available (%). Enable it under Database > Extensions, then re-run this file. Until then expired messages stay hidden by RLS but are not physically deleted.', sqlerrm;
end
$$;
