-- Keep existing projects on their web experience; mini-program assets are independent of covers/gallery.
ALTER TABLE training_projects
  ADD COLUMN IF NOT EXISTS experience_type text NOT NULL DEFAULT 'web' CHECK (experience_type IN ('web', 'mini_program')),
  ADD COLUMN IF NOT EXISTS mini_program_name text CHECK (char_length(mini_program_name) BETWEEN 1 AND 80),
  ADD COLUMN IF NOT EXISTS mini_program_code text CHECK (char_length(mini_program_code) BETWEEN 1 AND 2048),
  ADD COLUMN IF NOT EXISTS mini_program_image_id uuid REFERENCES media(id) ON DELETE SET NULL;
