-- The databases a space has synced. The server cannot read the records an app lists its databases
-- in, so this is how deleting a space finds every database to delete. No
-- reference to `spaces`: a space's row is deleted first, and its databases
-- after, by the code that deleted it.
--
-- A database an app deletes keeps its row and its object until the space is deleted.
CREATE TABLE space_databases (
  space_id TEXT NOT NULL,
  database_id TEXT NOT NULL,
  PRIMARY KEY (space_id, database_id)
) STRICT;
