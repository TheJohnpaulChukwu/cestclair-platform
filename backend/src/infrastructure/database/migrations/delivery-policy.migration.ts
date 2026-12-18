/** Check the database clock only after acquiring the job lock. A blocked
 * completion must never inherit the authority it had before waiting. */
const active = `
declare t bigint; policy delivery.policy%rowtype;
begin
  perform 1 from ledger.import_jobs j where j.job=target and j.attempt=token
    and j.status='leased' for update;
  if not found then return false; end if;
  t := floor(extract(epoch from clock_timestamp())*1000);
  select * into strict policy from delivery.policy;
  if not exists (select 1 from ledger.import_jobs j where j.job=target
    and t<j.lease_until and t<j.deadline) then return false; end if;`;

/** V12 keeps the v11 function signatures and grants. Change the singleton
 * between worker runs so existing leases can drain under their original settings. */
export const deliveryPolicyMigration = `
create table delivery.policy(
  singleton boolean primary key default true check(singleton),
  lease_ms integer not null check(lease_ms between 1000 and 600000),
  heartbeat_ms integer not null check(heartbeat_ms between 100 and lease_ms/2),
  attempt_ms integer not null check(attempt_ms between lease_ms and 3600000),
  retry_ms integer[] not null check(
    cardinality(retry_ms) between 1 and 9 and array_ndims(retry_ms)=1
    and array_lower(retry_ms,1)=1 and array_position(retry_ms,null) is null
    and 0 < all(retry_ms) and 600000 >= all(retry_ms))
);
insert into delivery.policy(lease_ms,heartbeat_ms,attempt_ms,retry_ms)
  values (30000,10000,120000,array[1000,4000]);

-- One initial attempt plus at most nine delays. Preserve existing attempts.
alter table ledger.import_jobs drop constraint import_jobs_tries_check,
  add constraint import_jobs_tries_check check(tries between 0 and 10);

create function delivery.heartbeat_ms() returns integer
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select heartbeat_ms from delivery.policy
$$;

create or replace function delivery.claim() returns table(
  job uuid, source uuid, attempt uuid, storage_key text, format text, deadline bigint)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare candidate record; t bigint; policy delivery.policy%rowtype;
begin
  select * into strict policy from delivery.policy;
  -- Bound the number of discarded jobs and locks per poll.
  for scan in 1..10 loop
    t := floor(extract(epoch from clock_timestamp())*1000);
    select j.job,j.tries,b.expires,b.manifest,j.slot into candidate
      from ledger.import_jobs j join ledger.import_batches b
        on b.owner=j.owner and b.id=j.batch
      where (j.status='queued' and j.available_at<=t)
         or (j.status='leased' and least(j.lease_until,j.deadline)<=t)
      order by j.received,j.job limit 1 for update of j skip locked;
    if not found then return; end if;
    select item->>'format' into format
      from jsonb_array_elements(case when jsonb_typeof(candidate.manifest->'slots')='array'
        then candidate.manifest->'slots' else '[]'::jsonb end) item
      where item->>'key'=candidate.slot::text;
    -- Text is staging-only in wire v1. Never fabricate a supported format.
    if candidate.tries>cardinality(policy.retry_ms) or candidate.expires<=t or format is null
       or format not in ('png','jpeg','pdf') then
      update ledger.import_jobs j set status='failed' where j.job=candidate.job;
      continue;
    end if;
    update ledger.import_jobs j set status='leased',tries=j.tries+1,
      attempt=gen_random_uuid(), deadline=least(candidate.expires,t+policy.attempt_ms),
      lease_until=least(candidate.expires,t+policy.lease_ms)
      where j.job=candidate.job
      returning j.job,j.slot,j.attempt,j.storage_key,j.deadline
        into job,source,attempt,storage_key,deadline;
    return next;
    return;
  end loop;
end $$;

create or replace function delivery.renew(target uuid,token uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
${active}
  update ledger.import_jobs set lease_until=least(deadline,t+policy.lease_ms) where job=target;
  return true;
end $$;

-- A null payload requests a bounded transient retry. Terminal errors are frames.
create or replace function delivery.finish(target uuid,token uuid,payload bytea) returns boolean
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
${active}
  update ledger.import_jobs set reply=payload,
    status=case when payload is not null then 'ready'
                when tries<=cardinality(policy.retry_ms) then 'queued' else 'failed' end,
    available_at=t+coalesce(policy.retry_ms[tries],0)
    where job=target;
  return true;
end $$;
revoke all on function delivery.heartbeat_ms() from public;`;
