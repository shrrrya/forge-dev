# IMG Forge

## Goal
Build a task tracker for IMG with project-based permissions,
real-time chat, GitHub reviews, and mentor facing MCP tools.

## Services
- Identity: Python
- Tracker: Go
- Chat: Java
- AI and MCP: TypeScript
- Gateway: TypeScript
- Frontend: React and TypeScript

## Communication
- Browser to gateway: REST
- Browser to Chat: WebSockets
- Internal synchronous calls: gRPC
- Events: RabbitMQ
- Database: PostgreSQL, separately owned by each data service

## First working milestone
- Create a member in Identity
- Create a task in Tracker referencing that member
- Show the member's cached name
- Update the cached name through a member.updated event
- Keep serving the cached task when Identity is stopped

## Wireframes
Figma link to prototype- https://www.figma.com/make/yErNS8jQBDqrAsaBnkfQPy/IMG-Forge-wireframes?t=ZycgVqygPDDA3Laz-1

