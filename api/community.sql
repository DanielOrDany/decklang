-- Tables for the download counter and the feedback. Run once in the SQL editor of Supabase.
-- It can be run again: nothing is deleted and the counter keeps its number.
-- @deck COMMUNITY.R2, COMMUNITY.R7, COMMUNITY.R8, COMMUNITY.R11, COMMUNITY.R14, COMMUNITY.R15, COMMUNITY.R17
begin;

create table if not exists public.downloads (
  product text primary key check (product = 'deck'),
  count bigint not null default 0 check (count >= 0)
);
insert into public.downloads (product) values ('deck') on conflict do nothing;

-- To publish a feedback, change its status to published. To take it down, change it to hidden
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  product text not null check (product in ('deck', 'editor')),
  name text check (char_length(name) between 1 and 60),
  text text not null check (char_length(text) between 10 and 1000),
  status text not null default 'new' check (status in ('new', 'published', 'hidden')),
  created_at timestamptz not null default now()
);
create index if not exists feedback_shown on public.feedback (product, created_at desc) where status = 'published';

-- Prints of addresses, kept for the limit only, and not tied to a feedback
create table if not exists public.feedback_limits (
  print text not null,
  created_at timestamptz not null default now()
);
create index if not exists feedback_limits_print on public.feedback_limits (print, created_at);

create or replace function public.count_download() returns bigint
language sql set search_path = '' as $$
  update public.downloads set count = count + 1 where product = 'deck' returning count
$$;

-- Three in an hour from one address. Answers false when there were three already
create or replace function public.send_feedback(p_product text, p_name text, p_text text, p_print text) returns boolean
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_print, 0));
  if (select count(*) from public.feedback_limits where print = p_print and created_at > now() - interval '1 hour') >= 3 then
    return false;
  end if;
  insert into public.feedback (product, name, text) values (p_product, p_name, p_text);
  insert into public.feedback_limits (print) values (p_print);
  return true;
end
$$;

-- Closed for everybody but the server of the site
alter table public.downloads enable row level security;
alter table public.feedback enable row level security;
alter table public.feedback_limits enable row level security;
revoke all on public.downloads, public.feedback, public.feedback_limits from public, anon, authenticated;
revoke all on function public.count_download(), public.send_feedback(text, text, text, text) from public, anon, authenticated;
grant select, insert, update, delete on public.downloads, public.feedback, public.feedback_limits to service_role;
grant execute on function public.count_download(), public.send_feedback(text, text, text, text) to service_role;

-- Every hour the prints older than an hour are deleted
create extension if not exists pg_cron;
select cron.schedule('feedback-prints', '7 * * * *', $$delete from public.feedback_limits where created_at < now() - interval '1 hour'$$);

commit;
