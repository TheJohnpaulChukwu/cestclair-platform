/** V16 retains the initial intent for replay while the queue reads the active slots. */
export const batchActionsMigration = `
alter table ledger.import_batches add column original_manifest jsonb,
 add column cancelled boolean not null default false,
 add column changes integer not null default 0;
grant update(original_manifest,manifest,reserved,cancelled,changes) on ledger.import_batches to ledger_writer;
create table ledger.batch_actions(
 owner text, operation uuid, batch uuid not null, intent jsonb not null,
 primary key(owner,operation),
 foreign key(owner,operation) references ledger.operations(owner,operation),
 foreign key(owner,batch) references ledger.import_batches(owner,id)
);
alter table ledger.batch_actions enable row level security;
create policy bound on ledger.batch_actions to ledger_writer using(owner=current_user) with check(owner=current_user);
grant select,insert on ledger.batch_actions to ledger_writer;
`;
