INSERT INTO chat_channels(kind,first_id) VALUES
('PROJECT','demo-forge'),('PROJECT','demo-chakra'),('TASK','demo-filter')
ON CONFLICT DO NOTHING;

WITH samples(target,author,req,message,minutes) AS (VALUES
('demo-forge','demo-mentor','seed-1','Can we test the assignee filter today?',20),
('demo-forge','demo-dev','seed-2','Yes, I will check it on both the board and the list.',17),
('demo-filter','demo-dev','seed-3','Should clearing the assignee keep the other filters?',12),
('demo-filter','demo-mentor','seed-4','Yes, keep the selected priority and status.',10),
('demo-chakra','demo-dev','seed-5','The session warning is waiting on the expiry timer.',5))
INSERT INTO chat_messages(channel_id,author_id,request_id,body,sent_at)
SELECT c.channel_id,author,req,message,now()-minutes*interval '1 minute'
FROM samples JOIN chat_channels c ON c.first_id=target AND c.kind=CASE WHEN target='demo-filter' THEN 'TASK' ELSE 'PROJECT' END
WHERE NOT EXISTS(SELECT FROM chat_messages m WHERE m.channel_id=c.channel_id AND m.author_id=author AND m.request_id=req)
ORDER BY minutes DESC;
