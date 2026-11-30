ALTER TABLE posts ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_title_valid;
ALTER TABLE posts ADD CONSTRAINT posts_title_valid CHECK (
  title IS NULL OR (length(btrim(title)) BETWEEN 1 AND 40 AND title !~ E'[\r\n]')
);
COMMENT ON COLUMN posts.title IS 'Optional user-written title, up to 40 characters; historical posts retain NULL.';
