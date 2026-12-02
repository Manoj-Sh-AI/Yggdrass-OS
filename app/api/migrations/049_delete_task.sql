-- Delete a task completely (Manoj, 2026-12-02). The application role stays least-privilege:
-- it cannot delete timer sessions, history, outcomes or bindings itself, only through this
-- one function, which removes the task and everything that exists only for it. Subtasks
-- stay, without a parent. Expand only: a new function, nothing dropped.
CREATE FUNCTION app.delete_task(target uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.tasks WHERE id = target AND template_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A routine day is skipped, not deleted.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE app.tasks SET parent_id = NULL WHERE parent_id = target;
  DELETE FROM app.task_dependencies WHERE task_id = target OR depends_on = target;
  DELETE FROM app.execution_sessions WHERE task_id = target;
  DELETE FROM app.execution_blocks WHERE task_id = target;
  DELETE FROM app.reminder_requests WHERE task_id = target;
  DELETE FROM app.task_note_links WHERE task_id = target;
  DELETE FROM app.event_task_links WHERE task_id = target;
  DELETE FROM app.task_history WHERE task_id = target;
  UPDATE app.background_runs SET task_id = NULL WHERE task_id = target;
  DELETE FROM app.workflow_bindings WHERE entity_type = 'task' AND entity_id = target;
  DELETE FROM app.item_outcomes WHERE item_kind = 'task' AND item_id = target;
  UPDATE app.call_schedules SET state = 'cancelled'
    WHERE state = 'pending' AND source_type = 'task' AND source_id = target;
  DELETE FROM app.tasks WHERE id = target;
  RETURN FOUND;
END $$;
