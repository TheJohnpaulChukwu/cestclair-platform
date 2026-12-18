/** Append-only v10. The job row doubles as the immutable receipt for one slot. */
export const intakeMigration = `
alter table ledger.operations drop constraint operations_route_check;
alter table ledger.operations add constraint operations_route_check
 check(route in ('transaction','plan','cancel','legacy-overlap','batch','document'));

create table ledger.import_batches(
 owner text, id uuid default gen_random_uuid(), operation uuid not null,
 reserved integer not null check(reserved > 0), manifest jsonb not null,
 created bigint not null, expires bigint not null check(expires=created+604800000),
 primary key(owner,id), unique(owner,operation),
 foreign key(owner,operation) references ledger.operations(owner,operation)
);
create index import_expiry on ledger.import_batches(owner,expires);
create table ledger.import_jobs(
 owner text, batch uuid not null, slot uuid, job uuid not null default gen_random_uuid(),
 storage_key text not null check(storage_key ~ '^[a-f0-9]{32}$'),
 fingerprint text not null check(length(fingerprint)=64),
 bytes integer not null check(bytes>0), received bigint not null,
 version integer not null default 1 check(version=1),
 status text not null default 'queued' check(status='queued'),
 primary key(owner,slot), unique(job), unique(owner,storage_key),
 foreign key(owner,batch) references ledger.import_batches(owner,id),
 foreign key(owner,slot) references ledger.operations(owner,operation)
);
alter table ledger.import_batches enable row level security;
alter table ledger.import_jobs enable row level security;
create policy bound on ledger.import_batches to ledger_writer using(owner=current_user) with check(owner=current_user);
create policy bound on ledger.import_jobs to ledger_writer using(owner=current_user) with check(owner=current_user);
grant select,insert on ledger.import_batches,ledger.import_jobs to ledger_writer;`;
