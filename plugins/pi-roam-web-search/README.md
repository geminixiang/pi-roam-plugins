# Web Search

Ask a Roam agent to look something up online. This tool sends the search query to CLIProxyAPI and returns a summary and source links. It does not change the session's chat model or attach its transcript. Web results are untrusted data.

On the Pi server, the plugin reads `cliproxyapi.json` (`baseUrl`, `apiKey`) and `cliproxyapi-websearch.json` (`searchModel`) from the Pi coding agent directory (`PI_CODING_AGENT_DIR`, otherwise `~/.pi/agent`). Both files must be configured; the plugin does not write to them. The model must support native `web_search` through the proxy's Responses endpoint. Do not use a plaintext HTTP endpoint across an untrusted network.

The search tool can be switched off under Agent tools. This is a standalone Roam tool inspired by [pi-cliproxyapi-websearch](https://github.com/hkfires/pi-cliproxyapi-websearch), not a dependency on that coding-agent extension.
