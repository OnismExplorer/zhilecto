-- Viewers of a shared bank (share link) may read its member list: images in shared questions
-- are resolved by looking up which member uploaded them (src/features/banks/service.ts).
DROP POLICY bank_members_read ON bank_members;
CREATE POLICY bank_members_read ON bank_members FOR SELECT USING (
  user_id = app.current_user_id() OR app.bank_role(bank_id) IS NOT NULL OR app.bank_shared(bank_id)
);
