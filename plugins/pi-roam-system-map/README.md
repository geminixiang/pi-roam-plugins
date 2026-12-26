# System Map

Create a System Map in Pi Roam with **+ New**, or ask the agent to draw one. Start with a generic API and database, or paste your own JSON. The agent can inspect a project on request; the map does not scan it automatically. Open **⋯** for paths, editing and export. Select a service for details, drag the canvas, zoom using the wheel or buttons and double-click to fit. Export SVG saves the diagram. Editors can replace the JSON. A revision conflict preserves the local draft instead of overwriting newer changes.

```json
{
	"title": "Web service",
	"nodes": [
		{ "id": "web", "name": "Web" },
		{ "id": "db", "name": "Database", "status": "healthy", "values": [31, 28, 35], "unit": "ms" }
	],
	"edges": [{ "from": "web", "to": "db" }],
	"paths": [{ "name": "Query", "via": ["web", "db"] }]
}
```

The map is a shared snapshot. Agent tools `make`, `read`, `change` and `write` use native workspace permissions. `change` accepts a revision, updates (`node`, optional `status`, `detail`, `value`, `note`) and optional `focus`. A new sample keeps the latest 120 readings. Status: unknown, healthy, busy, warning or offline. No automatic discovery, polling or credentials. Anyone who can read the diagram can see notes and values; do not put secrets in it.

Up to 64 nodes, 128 directed edges and 32 named paths in 128 KiB. Inspired by [rcarmo’s System Map](https://rcarmo.github.io/pi-roam-plugins/plugins/systemmap/); independently implemented.
