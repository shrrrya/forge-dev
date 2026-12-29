INSERT INTO members(member_id,display_name) VALUES
('demo-mentor','Aditi Sharma'),('demo-dev','Neel Verma')
ON CONFLICT(member_id) DO NOTHING;

INSERT INTO member_credentials(member_id,email,password_hash,email_verified,platform_roles) VALUES
('123','admin@example.com',:'admin_hash',true,ARRAY['ADMIN']),
('demo-mentor','mentor@example.com',:'mentor_hash',true,'{}'),
('demo-dev','developer@example.com',:'developer_hash',true,'{}')
ON CONFLICT(member_id) DO NOTHING;
