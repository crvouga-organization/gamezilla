-- Run with psql -X -v ON_ERROR_STOP=1 -f open-reports.sql on a read-only connection.
-- Only moderation staff should receive this output.
SELECT subject_id,
       count(*) OVER (PARTITION BY subject_id) AS open_reports,
       id AS report_id, reason, target_kind, target_id, created_at
FROM friends_reports
WHERE decision IS NULL AND review_key IS NOT NULL AND deleted_at IS NULL
ORDER BY open_reports DESC, subject_id, created_at, id;
