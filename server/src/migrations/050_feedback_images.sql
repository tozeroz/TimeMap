CREATE TABLE IF NOT EXISTS feedback_media (
  feedback_id uuid NOT NULL REFERENCES user_feedback(id) ON DELETE CASCADE,
  media_id uuid NOT NULL,
  scope text NOT NULL DEFAULT 'private' CHECK (scope = 'private'),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 2),
  PRIMARY KEY (feedback_id, media_id),
  UNIQUE (feedback_id, position),
  FOREIGN KEY (media_id, scope) REFERENCES media(id, scope)
);
CREATE INDEX IF NOT EXISTS feedback_media_media_idx ON feedback_media(media_id);

-- Extend private access without changing existing chat/submission permissions.
CREATE OR REPLACE FUNCTION can_read_media(p_user uuid, p_media uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM media md WHERE md.id = p_media AND (
      md.scope = 'public' OR (md.scope = 'private' AND (
        EXISTS (SELECT 1 FROM message_media mm
                WHERE mm.media_id = md.id AND can_read_message(p_user, mm.message_id))
        OR (p_user IS NOT NULL AND EXISTS (
          SELECT 1 FROM activity_submission_revisions r
          JOIN activity_submissions s ON s.id = r.submission_id
          WHERE r.cover_image_id = md.id AND (s.submitter_id = p_user
            OR EXISTS (SELECT 1 FROM users u WHERE u.id = p_user AND u.role = 'admin'))
        ))
        OR (p_user IS NOT NULL AND EXISTS (
          SELECT 1 FROM feedback_media fm JOIN user_feedback f ON f.id = fm.feedback_id
          WHERE fm.media_id = md.id AND (f.user_id = p_user
            OR EXISTS (SELECT 1 FROM users u WHERE u.id = p_user AND u.role = 'admin'))
        ))
      ))
    )
  )
$$;
