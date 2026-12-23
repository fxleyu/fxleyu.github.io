-- Only when rolling back to an older admin worker. Stop writes first and
-- export the private D1 database outside the repository. The old worker
-- expects the ISBN on each copy. Do not run this as a forward migration.
DROP TRIGGER IF EXISTS protect_book_edition;
DROP TRIGGER IF EXISTS unique_medium_0;
DROP TRIGGER IF EXISTS unique_medium_1;
DROP TRIGGER IF EXISTS book_edition_0;
DROP TRIGGER IF EXISTS book_edition_1;

UPDATE books
SET payload=json_set(json_remove(payload,'$.editionId'),'$.isbn',
    (SELECT isbn FROM editions WHERE id=json_extract(books.payload,'$.editionId')))
WHERE EXISTS (SELECT 1 FROM editions WHERE id=json_extract(books.payload,'$.editionId'));

-- Keep the edition dictionary as a recovery copy. Each ISBN should now be
-- inline, with no remaining references. Abort rollback if this count is nonzero.
SELECT count(*) AS unresolved FROM books WHERE json_extract(payload,'$.editionId') IS NOT NULL;
