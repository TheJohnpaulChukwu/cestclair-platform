/** Check the database clock only after acquiring the job lock. A blocked
 * completion must never inherit the authority it had before waiting. */
const active = `
declare t bigint;
begin
  perform 1 from ledger.import_jobs j where j.job=target and j.attempt=token
    and j.status='leased' for update;
  if not found then return false; end if;
  t := floor(extract(epoch from clock_timestamp())*1000);
  if not exists (select 1 from ledger.import_jobs j where j.job=target
    and t<j.lease_until and t<j.deadline) then return false; end if;`;

/** V11 preserves receipts and keeps worker credentials outside migrations.
 * Provision only USAGE and these three EXECUTE privileges for the manager. */
export const deliveryMigration = `
create schema delivery;
alter table ledger.import_jobs
  drop constraint import_jobs_status_check,
  add constraint job_state check(status in
    ('queued','leased','ready','published','cancelled','failed','quarantined')),
  add column tries integer not null default 0 check(tries between 0 and 3),
  add column available_at bigint not null default 0,
  add column attempt uuid,
  add column lease_until bigint,
  add column deadline bigint,
  add column reply bytea check(octet_length(reply) between 1 and 1048576);
create index pending_delivery on ledger.import_jobs(received,job)
  where status in ('leased','queued');
revoke insert on ledger.import_jobs from ledger_writer;
grant insert(owner,batch,slot,storage_key,fingerprint,bytes,received),
  update(status) on ledger.import_jobs to ledger_writer;
create policy terminal_guard on ledger.import_jobs as restrictive for update to ledger_writer
  using(status in ('queued','leased','ready'))
  with check(status='cancelled' or (reply is not null and status in ('published','failed','quarantined')));

create function delivery.claim() returns table(
  job uuid, source uuid, attempt uuid, storage_key text, format text, deadline bigint)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare candidate record; t bigint;
begin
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
    if candidate.tries>=3 or candidate.expires<=t or format is null
       or format not in ('png','jpeg','pdf') then
      update ledger.import_jobs j set status='failed' where j.job=candidate.job;
      continue;
    end if;
    update ledger.import_jobs j set status='leased',tries=j.tries+1,
      attempt=gen_random_uuid(), deadline=least(candidate.expires,t+120000),
      lease_until=least(candidate.expires,t+30000)
      where j.job=candidate.job
      returning j.job,j.slot,j.attempt,j.storage_key,j.deadline
        into job,source,attempt,storage_key,deadline;
    return next;
    return;
  end loop;
end $$;

create function delivery.renew(target uuid,token uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
${active}
  update ledger.import_jobs set lease_until=least(deadline,t+30000) where job=target;
  return true;
end $$;

-- A null payload requests a bounded transient retry. Terminal errors are frames.
create function delivery.finish(target uuid,token uuid,payload bytea) returns boolean
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
${active}
  update ledger.import_jobs set reply=payload,
    status=case when payload is not null then 'ready'
                when tries<3 then 'queued' else 'failed' end,
    available_at=t+case when tries=1 then 1000 else 4000 end
    where job=target;
  return true;
end $$;
revoke all on all functions in schema delivery from public;`;
