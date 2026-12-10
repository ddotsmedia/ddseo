-- Additive: more AI action kinds stored in ai_outputs (content brief, title/meta options, content upgrade, change proposals).
ALTER TABLE ai_outputs DROP CONSTRAINT IF EXISTS ai_outputs_kind_check;
ALTER TABLE ai_outputs ADD CONSTRAINT ai_outputs_kind_check CHECK (kind IN ('long_tail','serp_angles','brief','title_meta','content_upgrade'));
