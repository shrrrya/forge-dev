INSERT INTO projects(project_id,project_key,project_display_name,description,lead_member_id) VALUES
('demo-forge','FRG','Forge','Task tracking and collaboration','demo-mentor'),
('demo-chakra','CHK','Chakra','Authentication and account management','demo-mentor')
ON CONFLICT(project_id) DO NOTHING;

INSERT INTO project_memberships(project_id,member_id,member_role)
SELECT p.project_id,m.id,m.role FROM projects p CROSS JOIN
(VALUES ('demo-mentor','MENTOR'),('demo-dev','DEVELOPER'),('123','MENTOR')) m(id,role)
WHERE p.project_id IN ('demo-forge','demo-chakra')
ON CONFLICT DO NOTHING;

-- Skip existing tasks before the numbering trigger runs.
WITH samples(id,project,title,criteria,state,priority,days,ord) AS (VALUES
('demo-filter','demo-forge','Filter tasks by assignee','Clearing the filter restores all tasks.','IN_PROGRESS','HIGH',1,1),
('demo-comments','demo-forge','Show unread comment counts','Opening a thread clears its unread count.','TODO','MEDIUM',3,2),
('demo-search','demo-forge','Support keyboard search','Pressing slash focuses the search field.','BACKLOG','LOW',7,3),
('demo-session','demo-chakra','Warn before session expiry','Show a warning five minutes before expiry.','BLOCKED','URGENT',-1,4),
('demo-login','demo-chakra','Improve login errors','Invalid credentials show a generic message.','DONE','MEDIUM',0,5)
), added AS (
INSERT INTO tasks(task_id,project_id,task_title,acceptance_criteria,status,priority,due_date,created_by_member_id,assignee_member_id,reviewer_member_id,task_type)
SELECT id,project,title,criteria,state,priority,current_date+days,'demo-mentor',
CASE WHEN state <> 'BACKLOG' THEN 'demo-dev' END,'demo-mentor','FEATURE'
FROM samples WHERE NOT EXISTS(SELECT FROM tasks WHERE task_id=samples.id) ORDER BY ord
RETURNING task_id,project_id,task_number,created_by_member_id)
INSERT INTO activity_events(task_id,actor_member_id,event_type,visibility,correlation_id,payload)
SELECT task_id,created_by_member_id,'task.created','public','seed-'||task_id,
jsonb_build_object('task_key',project_key||'-'||task_number)
FROM added JOIN projects USING(project_id);
