DO $$
DECLARE policy_name text;
BEGIN
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='daily_plans' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.daily_plans', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='daily_plan_blocks' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.daily_plan_blocks', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='workspace_kits' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.workspace_kits', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='workspace_kit_installations' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.workspace_kit_installations', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='synced_blocks' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.synced_blocks', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='sharing_exposure_previews' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.sharing_exposure_previews', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='handover_packs' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.handover_packs', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='knowledge_freshness_reviews' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.knowledge_freshness_reviews', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='scenario_plans' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.scenario_plans', policy_name);
  END LOOP;
  FOR policy_name IN SELECT policyname FROM pg_policies WHERE schemaname='tantu' AND tablename='attention_budgets' LOOP
    EXECUTE format('DROP POLICY %I ON tantu.attention_budgets', policy_name);
  END LOOP;
END $$;

ALTER TABLE tantu.daily_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_plans_read ON tantu.daily_plans FOR SELECT USING (workspace_id=tantu.tenant() AND user_id=tantu.actor() AND tantu.member_role(workspace_id) IS NOT NULL);
CREATE POLICY daily_plans_write ON tantu.daily_plans FOR ALL USING (workspace_id=tantu.tenant() AND user_id=tantu.actor() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND user_id=tantu.actor() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

ALTER TABLE tantu.daily_plan_blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_plan_blocks_read ON tantu.daily_plan_blocks FOR SELECT USING (EXISTS(SELECT 1 FROM tantu.daily_plans p WHERE p.id=daily_plan_blocks.plan_id));
CREATE POLICY daily_plan_blocks_write ON tantu.daily_plan_blocks FOR ALL USING (EXISTS(SELECT 1 FROM tantu.daily_plans p WHERE p.id=daily_plan_blocks.plan_id AND p.user_id=tantu.actor() AND tantu.member_role(p.workspace_id) IN ('owner','admin','member'))) WITH CHECK (EXISTS(SELECT 1 FROM tantu.daily_plans p WHERE p.id=daily_plan_blocks.plan_id AND p.user_id=tantu.actor() AND tantu.member_role(p.workspace_id) IN ('owner','admin','member')));

ALTER TABLE tantu.workspace_kits FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_kits_read ON tantu.workspace_kits FOR SELECT USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IS NOT NULL);
CREATE POLICY workspace_kits_write ON tantu.workspace_kits FOR ALL USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND author_id=tantu.actor() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

ALTER TABLE tantu.workspace_kit_installations FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_kit_installations_read ON tantu.workspace_kit_installations FOR SELECT USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IS NOT NULL);
CREATE POLICY workspace_kit_installations_write ON tantu.workspace_kit_installations FOR ALL USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND installed_by=tantu.actor() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

DELETE FROM tantu.synced_blocks a USING tantu.synced_blocks b WHERE a.workspace_id=b.workspace_id AND a.canonical_entity_id=b.canonical_entity_id AND a.entity_type=b.entity_type AND a.ctid<b.ctid;
ALTER TABLE tantu.synced_blocks ADD UNIQUE (workspace_id, canonical_entity_id, entity_type);
ALTER TABLE tantu.synced_blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY synced_blocks_read ON tantu.synced_blocks FOR SELECT USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IS NOT NULL);
CREATE POLICY synced_blocks_write ON tantu.synced_blocks FOR ALL USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

ALTER TABLE tantu.sharing_exposure_previews FORCE ROW LEVEL SECURITY;
CREATE POLICY sharing_exposure_previews_read ON tantu.sharing_exposure_previews FOR SELECT USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IS NOT NULL);
CREATE POLICY sharing_exposure_previews_write ON tantu.sharing_exposure_previews FOR ALL USING (workspace_id=tantu.tenant() AND evaluated_by=tantu.actor() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND evaluated_by=tantu.actor() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

ALTER TABLE tantu.handover_packs FORCE ROW LEVEL SECURITY;
CREATE POLICY handover_packs_read ON tantu.handover_packs FOR SELECT USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IS NOT NULL AND (from_user_id=tantu.actor() OR lower(to_user_email)=lower((SELECT email FROM tantu.users WHERE id=tantu.actor())) OR tantu.member_role(workspace_id) IN ('owner','admin')));
CREATE POLICY handover_packs_insert ON tantu.handover_packs FOR INSERT WITH CHECK (workspace_id=tantu.tenant() AND from_user_id=tantu.actor() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));
CREATE POLICY handover_packs_modify ON tantu.handover_packs FOR UPDATE USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member') AND (from_user_id=tantu.actor() OR lower(to_user_email)=lower((SELECT email FROM tantu.users WHERE id=tantu.actor())) OR tantu.member_role(workspace_id) IN ('owner','admin'))) WITH CHECK (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));
CREATE POLICY handover_packs_delete ON tantu.handover_packs FOR DELETE USING (workspace_id=tantu.tenant() AND (from_user_id=tantu.actor() OR tantu.member_role(workspace_id) IN ('owner','admin')));

ALTER TABLE tantu.knowledge_freshness_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY knowledge_freshness_reviews_read ON tantu.knowledge_freshness_reviews FOR SELECT USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IS NOT NULL);
CREATE POLICY knowledge_freshness_reviews_write ON tantu.knowledge_freshness_reviews FOR ALL USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

ALTER TABLE tantu.scenario_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY scenario_plans_read ON tantu.scenario_plans FOR SELECT USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IS NOT NULL);
CREATE POLICY scenario_plans_write ON tantu.scenario_plans FOR ALL USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

ALTER TABLE tantu.attention_budgets FORCE ROW LEVEL SECURITY;
CREATE POLICY attention_budgets_scope ON tantu.attention_budgets FOR ALL USING (workspace_id=tantu.tenant() AND user_id=tantu.actor() AND tantu.member_role(workspace_id) IS NOT NULL) WITH CHECK (workspace_id=tantu.tenant() AND user_id=tantu.actor() AND tantu.member_role(workspace_id) IS NOT NULL);

ALTER TABLE tantu.automation_runs DROP CONSTRAINT automation_runs_rule_id_fkey;
ALTER TABLE tantu.automation_runs ADD CONSTRAINT automation_runs_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES tantu.automation_rules(id) ON DELETE CASCADE;
DROP POLICY run_read ON tantu.automation_runs;
CREATE POLICY run_read ON tantu.automation_runs FOR SELECT USING (workspace_id=tantu.tenant() AND EXISTS(SELECT 1 FROM tantu.automation_rules r WHERE r.id=automation_runs.rule_id));
DROP POLICY run_insert ON tantu.automation_runs;
CREATE POLICY run_insert ON tantu.automation_runs FOR INSERT WITH CHECK (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

DROP POLICY search_write ON tantu.search_projections;
CREATE POLICY search_write ON tantu.search_projections FOR ALL USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member')) WITH CHECK (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin','member'));

CREATE TABLE tantu.archive_entries(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES tantu.workspaces,
  generation text NOT NULL REFERENCES tantu.archive_manifests(generation) ON DELETE CASCADE,
  record_id uuid NOT NULL,
  target_type text NOT NULL CHECK(target_type IN ('task','page','project','mail','promise')),
  title text NOT NULL,
  snippet text NOT NULL DEFAULT '',
  owner_id uuid NOT NULL REFERENCES tantu.users,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(generation, record_id)
);
CREATE INDEX ON tantu.archive_entries(workspace_id, generation);
ALTER TABLE tantu.archive_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE tantu.archive_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY archive_entries_admin ON tantu.archive_entries FOR ALL USING (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin')) WITH CHECK (workspace_id=tantu.tenant() AND tantu.member_role(workspace_id) IN ('owner','admin'));

CREATE OR REPLACE FUNCTION tantu.can_read_context_source(kind text, source_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,tantu AS $$
  SELECT CASE $1
    WHEN 'task' THEN EXISTS(SELECT 1 FROM tantu.records WHERE id=$2 AND kind='task' AND deleted_at IS NULL)
    WHEN 'page' THEN EXISTS(SELECT 1 FROM tantu.records WHERE id=$2 AND kind='page' AND deleted_at IS NULL)
    WHEN 'project' THEN EXISTS(SELECT 1 FROM tantu.projects WHERE id=$2)
    WHEN 'promise' THEN EXISTS(SELECT 1 FROM tantu.promises WHERE id=$2)
    WHEN 'decision' THEN EXISTS(SELECT 1 FROM tantu.decisions WHERE id=$2)
    WHEN 'event' THEN EXISTS(SELECT 1 FROM tantu.work_blocks WHERE id=$2 AND workspace_id=tantu.tenant()) OR EXISTS(SELECT 1 FROM tantu.meeting_briefs WHERE id=$2 AND workspace_id=tantu.tenant())
    ELSE false END
$$;

ALTER TABLE tantu.project_references DROP CONSTRAINT project_references_workspace_id_record_id_fkey;
DROP POLICY project_reference_read ON tantu.project_references;
CREATE POLICY project_reference_read ON tantu.project_references FOR SELECT USING (
  workspace_id=tantu.tenant() AND tantu.can_project(project_id) AND (
    tantu.can_access(record_id) OR
    (type='decision' AND EXISTS(SELECT 1 FROM tantu.decisions d WHERE d.id=record_id AND d.workspace_id=tantu.tenant()))
  )
);
DROP POLICY project_reference_write ON tantu.project_references;
CREATE POLICY project_reference_write ON tantu.project_references FOR ALL USING (
  workspace_id=tantu.tenant() AND tantu.can_project(project_id,true) AND (
    tantu.can_access(record_id) OR
    (type='decision' AND EXISTS(SELECT 1 FROM tantu.decisions d WHERE d.id=record_id AND d.workspace_id=tantu.tenant()))
  )
) WITH CHECK (
  workspace_id=tantu.tenant() AND tantu.can_project(project_id,true) AND (
    tantu.can_access(record_id) OR
    (type='decision' AND EXISTS(SELECT 1 FROM tantu.decisions d WHERE d.id=record_id AND d.workspace_id=tantu.tenant()))
  )
);

CREATE OR REPLACE FUNCTION tantu.workspace_counts(target_workspace uuid)
RETURNS TABLE(record_count integer, project_count integer, file_bytes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,tantu AS $$
  SELECT
    (SELECT count(*)::int FROM tantu.records WHERE workspace_id=$1 AND deleted_at IS NULL),
    (SELECT count(*)::int FROM tantu.projects WHERE workspace_id=$1),
    (SELECT COALESCE(sum(bytes),0)::bigint FROM tantu.files WHERE workspace_id=$1 AND state<>'deleted')
$$;
REVOKE ALL ON FUNCTION tantu.workspace_counts(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION tantu.record_ai_usage(target_workspace uuid, tokens integer)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,tantu AS $$
DECLARE updated_count integer;
BEGIN
  IF tantu.member_role(target_workspace) NOT IN ('owner','admin','member') THEN
    RETURN false;
  END IF;
  UPDATE tantu.ai_workspace_settings
  SET used_monthly_tokens = used_monthly_tokens + GREATEST($2, 0), updated_at = now()
  WHERE workspace_id = $1 AND is_enabled = true AND used_monthly_tokens + GREATEST($2, 0) <= max_monthly_tokens;
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count > 0;
END $$;
REVOKE ALL ON FUNCTION tantu.record_ai_usage(uuid, integer) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='tantu_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON tantu.archive_entries TO tantu_runtime;
    GRANT EXECUTE ON FUNCTION tantu.workspace_counts(uuid) TO tantu_runtime;
    GRANT EXECUTE ON FUNCTION tantu.record_ai_usage(uuid, integer) TO tantu_runtime;
  END IF;
END $$;
