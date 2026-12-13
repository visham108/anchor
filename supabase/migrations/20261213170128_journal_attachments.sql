-- Files on notes: PDFs and documents beside the pictures.
--
-- The same private bucket and the same folder-per-account policies as
-- 20261213085755_journal_photos; only the types it takes grow. The size
-- limit stays at 25 MB a file. The app checks the same list before a file is
-- attached (src/lib/attachments.ts), so a refusal is shown, not queued.

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'text/rtf',
  'text/plain'
]
where id = 'journal-photos';
