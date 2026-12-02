#!/usr/bin/env bash
# Aggregate-only production snapshot, explicitly authorized by the user.
# No per-account records, IDs, contacts, timestamps or feedback text are exported.
set -euo pipefail
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d campus -Atq <<'SQL'
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '20s';
SET LOCAL TIME ZONE 'Asia/Shanghai';
WITH config AS (
  SELECT timestamptz '2026-11-26 00:00:00+08' AS start_at, current_timestamp AS end_at
), core_events AS (
  SELECT author_id AS user_id, created_at AS at, 'post' AS kind FROM posts
  UNION ALL SELECT author_id, created_at, 'comment' FROM comments
  UNION ALL SELECT user_id, created_at, 'like' FROM likes
  UNION ALL SELECT user_id, created_at, 'favorite' FROM favorites
  UNION ALL SELECT user_id, created_at, 'comment_like' FROM comment_likes
  UNION ALL SELECT sender_id, created_at, 'message' FROM messages
  UNION ALL SELECT user_id, created_at, 'feedback' FROM user_feedback
  UNION ALL SELECT user_id, created_at, 'project_review' FROM training_project_reviews
  UNION ALL SELECT user_id, created_at, 'project_like' FROM training_project_likes
  UNION ALL SELECT submitter_id, created_at, 'activity_submission' FROM activity_submissions
  UNION ALL SELECT user_id, created_at, 'activity_favorite' FROM activity_favorites
), period_events AS (
  SELECT e.* FROM core_events e, config c WHERE e.at >= c.start_at AND e.at <= c.end_at
), numbered AS (
  SELECT u.*,
    (coalesce(u.display_name,'') ~* '(test|demo|测试|演示|压测|本地)'
      OR coalesce(u.handle,'') ~* '^(test|demo|fixture|qa)[_-]'
      OR coalesce(u.phone_e164,'') ~ '(199000000|188000000|155000000)') AS suspect_test
  FROM users u WHERE role <> 'admin'
), account_rows AS (
  SELECT u.suspect_test,
    (SELECT count(*) FROM sessions s,config c WHERE s.user_id=u.id AND s.created_at BETWEEN c.start_at AND c.end_at) AS login_sessions,
    (SELECT count(*) FROM period_events e WHERE e.user_id=u.id) AS core_actions,
    (SELECT count(*) FROM post_events p,config c WHERE p.subject='u:' || u.id::text
      AND p.day >= (c.start_at AT TIME ZONE 'Asia/Shanghai')::date
      AND p.day <= (c.end_at AT TIME ZONE 'Asia/Shanghai')::date AND p.opened) AS opened_post_day_pairs
  FROM numbered u
)
SELECT jsonb_pretty(jsonb_build_object(
  'captured_at',current_timestamp,'timezone','Asia/Shanghai','period_start',(SELECT start_at FROM config),
  'method','Aggregate only; read-only repeatable-read snapshot; account counts are not verified unique people',
  'counts',jsonb_build_object(
    'all_accounts',(SELECT count(*) FROM users),
    'admin_accounts',(SELECT count(*) FROM users WHERE role='admin'),
    'registered_student_accounts',(SELECT count(*) FROM numbered),
    'student_accounts_registered_since_launch',(SELECT count(*) FROM numbered,config WHERE created_at>=start_at),
    'suspected_test_accounts',(SELECT count(*) FROM account_rows WHERE suspect_test),
    'accounts_with_login',(SELECT count(*) FROM account_rows WHERE login_sessions>0),
    'accounts_with_core_action',(SELECT count(*) FROM account_rows WHERE core_actions>0),
    'non_suspect_accounts_with_core_action',(SELECT count(*) FROM account_rows WHERE NOT suspect_test AND core_actions>0),
    'accounts_with_opened_posts',(SELECT count(*) FROM account_rows WHERE opened_post_day_pairs>0),
    'accounts_with_core_action_or_open',(SELECT count(*) FROM account_rows WHERE core_actions>0 OR opened_post_day_pairs>0),
    'non_suspect_accounts_with_core_action_or_open',(SELECT count(*) FROM account_rows WHERE NOT suspect_test AND (core_actions>0 OR opened_post_day_pairs>0)),
    'feedback_count',(SELECT count(*) FROM user_feedback,config WHERE created_at BETWEEN start_at AND end_at),
    'feedback_authors',(SELECT count(DISTINCT user_id) FROM user_feedback,config WHERE created_at BETWEEN start_at AND end_at)),
  'actions',(SELECT coalesce(jsonb_object_agg(kind,n),'{}'::jsonb) FROM
    (SELECT kind,count(*) AS n FROM period_events GROUP BY kind) x),
  'student_actions',(SELECT coalesce(jsonb_object_agg(kind,n),'{}'::jsonb) FROM
    (SELECT kind,count(*) AS n FROM period_events e JOIN numbered u ON u.id=e.user_id GROUP BY kind) x),
  'migrations',(SELECT jsonb_build_object('count',count(*),'latest_applied_at',max(applied_at)) FROM schema_migrations),
  'app_release',(SELECT coalesce(jsonb_agg(jsonb_build_object('version',latest_version,'apk_url',apk_url,'updated_at',updated_at)),'[]'::jsonb) FROM app_release WHERE active)
));
COMMIT;
SQL
