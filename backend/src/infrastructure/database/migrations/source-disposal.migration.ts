/** V15 makes source withdrawal irreversible without touching acknowledged drafts. */
export const sourceDisposalMigration = `
create table ledger.source_disposals(
 owner text, slot uuid, primary key(owner,slot),
 foreign key(owner,slot) references ledger.import_jobs(owner,slot)
);
alter table ledger.source_disposals enable row level security;
create policy bound on ledger.source_disposals to ledger_writer
 using(owner=current_user) with check(owner=current_user);
grant select,insert on ledger.source_disposals to ledger_writer;`;
