-- Removes Upload Comments again. It DELETES the typed and imported comments saved since, so make a backup first,
-- and put back a version of the app from before this feature before running it.
begin;
drop function nexus.show_comment(uuid, boolean);
drop function nexus.import_comments(uuid, text, text, jsonb, boolean);
drop function nexus.save_typed_comments(uuid, text, int);
drop function nexus.feedback_batch(uuid);
drop table nexus.feedback_comments;
drop table nexus.feedback_campaigns;
drop table nexus.feedback_typed_comments;
delete from nexus.schema_migrations where name = '20261229000003_feedback_comments.sql';
commit;
