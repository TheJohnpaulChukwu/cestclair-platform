/** V14 stores a validated document as one ordered draft. The receipt owns identity. */
export const documentResultsMigration = `
create table ledger.import_drafts(
 owner text, slot uuid, evidence jsonb not null,
 primary key(owner,slot),
 foreign key(owner,slot) references ledger.import_jobs(owner,slot),
 check(jsonb_typeof(evidence->'rows')='array' and jsonb_array_length(evidence->'rows') between 1 and 1000)
);
alter table ledger.import_drafts enable row level security;
create policy read_own on ledger.import_drafts for select to ledger_writer using(owner=current_user);
create policy insert_ready on ledger.import_drafts for insert to ledger_writer
 with check(owner=current_user and exists(select 1 from ledger.import_jobs j
 where j.owner=current_user and j.slot=import_drafts.slot and j.status='ready'));
grant select,insert on ledger.import_drafts to ledger_writer;
alter table ledger.import_jobs add column failure_code text check(failure_code in
 ('unreadable','unsupported','encrypted','limit','timeout','unavailable','no_rows'));
grant update(failure_code) on ledger.import_jobs to ledger_writer;

-- V13 marked both validated results and validated error frames as published.
insert into ledger.import_drafts
 select owner,slot,convert_from(reply,'UTF8')::jsonb - array['job','source','attempt','type','version']
 from ledger.import_jobs where status='published' and convert_from(reply,'UTF8')::jsonb->>'type'='result';
update ledger.import_jobs set status='failed',failure_code=convert_from(reply,'UTF8')::jsonb->>'code'
 where status='published' and convert_from(reply,'UTF8')::jsonb->>'type'='error';
update ledger.import_jobs set reply=null where status in ('published','failed','quarantined','cancelled');

create function ledger.clear_terminal_reply() returns trigger language plpgsql as $$
begin
 if new.status in ('published','quarantined') and old.status<>'ready' then
   raise exception 'invalid transition';
 end if;
 if new.status in ('published','failed','quarantined','cancelled') then new.reply=null; end if;
 return new;
end $$;
create trigger clear_reply before update of status on ledger.import_jobs
 for each row execute function ledger.clear_terminal_reply();
drop policy terminal_guard on ledger.import_jobs;
create policy terminal_guard on ledger.import_jobs as restrictive for update to ledger_writer
 using(status in ('queued','leased','ready'))
 with check(status in ('cancelled','failed','quarantined') or
 (status='published' and exists(select 1 from ledger.import_drafts d where d.owner=current_user and d.slot=import_jobs.slot)));
`;
