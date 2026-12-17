# Sidekick AI

Sidekick AI is a multi-agent research assistant: a **Worker** plans the task and uses tools, while an **Evaluator** independently checks the result against the user's success criteria. Unlike a basic chatbot that replies in one turn, Sidekick can search, gather evidence, retry after feedback, and pause for approval before taking actions such as writing a report.

## Project at a glance

- **Next.js + TypeScript** render the task form, live activity, results, and approval controls.
- **FastAPI + SSE** validate requests, run the agent workflow, and stream progress to the browser.
- **LangGraph** coordinates the Worker, tool calls, Evaluator, bounded retries, and approval checkpoints.
- **Gemini** powers both Worker and Evaluator roles; structured Pydantic output makes the evaluation usable by the graph.
- **MCP** exposes web search, public-page reading, and workspace file tools through a separate server.

Together, the Worker and Evaluator form the multi-agent loop: the Worker does the work; the Evaluator reviews it and either approves the result or sends the Worker feedback to try again.

## How it works

```mermaid
sequenceDiagram
    actor User
    participant UI as Next.js UI
    participant API as FastAPI
    participant Graph as LangGraph
    participant Model as Gemini Worker
    participant MCP as Sidekick MCP server
    participant Eval as Gemini Evaluator

    User->>UI: Submit task and success criteria
    UI->>API: POST /runs
    API-->>UI: run_id
    UI->>API: GET /runs/{run_id}/events (SSE)
    API->>MCP: Discover available tools
    API->>Graph: Start checkpointed run
    loop Up to configured graph step limit
        Graph->>Model: Task, criteria, and conversation state
        Model-->>Graph: Answer or MCP tool request
        opt Tool requested
            Graph->>MCP: Invoke selected tool
            MCP-->>Graph: Tool result
        end
        Graph->>Eval: Candidate answer and criteria
        Eval-->>Graph: Verdict and feedback
    end
    opt Consequential tool requested
        Graph-->>API: Interrupt with tool and arguments
        API-->>UI: approval_required event
        User->>UI: Approve or reject
        UI->>API: POST /runs/{run_id}/approval
        API->>Graph: Resume checkpoint with decision
        Graph->>MCP: Execute only if approved
    end
    API-->>UI: Progress, tool, evaluation, and completion events
```

### Run lifecycle

1. The user enters a task and success criteria in the Next.js interface.
2. The frontend sends them to FastAPI, which validates the input, creates a run ID, and starts the graph.
3. FastAPI discovers tools from the Sidekick MCP server and binds them to the Worker.
4. LangGraph routes between the Worker, MCP tools, and Evaluator. The graph has an eight-step recursion limit.
5. FastAPI streams typed events to the browser using SSE, including tool requests/results and evaluation updates.
6. Consequential tools are wrapped with a LangGraph interrupt. The UI displays the requested tool, its arguments, and the reason, then sends the user's decision to the API.
7. The API resumes the checkpointed graph. On approval, the tool executes; on rejection, the tool returns a denial result. The Worker can then continue and the Evaluator decides whether the task meets its criteria.

## MCP tools

The MCP server is implemented in `backend/mcp_server.py` and exposes:

| Tool | Purpose | Guardrail |
| --- | --- | --- |
| `search_web` | Search public web results through Serper | Query length is limited; requires `SERPER_API_KEY` |
| `fetch_public_page` | Fetch a public HTTP(S) page for research | Rejects local/private network addresses; returned page content is untrusted |
| `read_workspace_file` | Read a `.md` or `.txt` file from `sandbox/` | Restricts access to direct children of the workspace |
| `write_report` | Save a report in `sandbox/` | Requires graph approval and the server-side approval token |

Consequential tools are wrapped in `backend/agent_service.py`. The approval token is injected by the backend after approval; it is not supplied by the model or browser.

## Repository structure

```text
SIdekickAI/
├── backend/
│   ├── agent_service.py   # MCP client discovery and approval wrappers
│   ├── main.py            # FastAPI run, SSE, approval, and cancellation endpoints
│   ├── mcp_server.py      # MCP tools and workspace/web guardrails
│   └── schemas.py         # API request and event schemas
├── frontend/
│   ├── app/page.tsx       # Mission interface, live events, and approval UI
│   ├── app/globals.css    # Visual theme and responsive styles
│   └── package.json       # Frontend dependencies and scripts
├── sandbox/               # Safe workspace for reports and example files
├── sidekick.py             # LangGraph Worker/Evaluator graph
├── sidekick_tools.py       # Tools used by the original Gradio prototype
├── app.py                  # Original Gradio entry point
├── requirements.txt        # Python dependencies (MCP SDK pinned to v1)
└── .env.example            # Environment-variable template; no secrets
```

The newer full-stack application uses `frontend/` and `backend/`. `app.py` remains as the original Gradio prototype.

## Run locally

You need Python 3.11 or newer, `uv`, Node.js, and credentials for Gemini and Serper. Use three terminals from the project root.

### 1. Configure environment

Copy `.env.example` to `.env` in the project root. Put your actual values in `.env`; leave placeholders or blank values in `.env.example`.

Required for model and search:

```dotenv
GEMINI_API_KEY=your_gemini_key
SERPER_API_KEY=your_serper_key
```

Also configure `SIDEKICK_APPROVAL_TOKEN` with a long random value. Keep it private and do not add it to frontend variables. Use the same project `.env` for the local API and MCP server. The current notification tool is not part of the MCP server flow and `NTFY_TOPIC` is optional for this full-stack application.

### 2. Create the Python environment

Run once from the project root:

```powershell
uv venv
.\.venv\Scripts\Activate.ps1
uv pip install -r requirements.txt
```

If PowerShell blocks activation, run `Set-ExecutionPolicy -Scope Process Bypass` in that terminal, then activate again.

### 3. Start the MCP server — Terminal 1

From the project root, with the virtual environment active:

```powershell
uv run python backend/mcp_server.py
```

By default it listens at `http://127.0.0.1:8001/mcp`. Set `MCP_HOST` or `MCP_PORT` in `.env` to change its bind address or port.

### 4. Start the API — Terminal 2

From the project root:

```powershell
uv run uvicorn backend.main:app --reload --port 8000
```

The API uses `http://localhost:8000`. Its interactive API documentation is at `http://localhost:8000/docs`.

### 5. Start the frontend — Terminal 3

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`. Keep all three terminals running while using the application.

## Configuration reference

| Variable | Used by | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | FastAPI/agent | Authenticates Worker and Evaluator model calls |
| `SERPER_API_KEY` | MCP server | Enables web search |
| `SIDEKICK_APPROVAL_TOKEN` | FastAPI and MCP server | Shared server-side proof for approved report writes |
| `SIDEKICK_MCP_URL` | FastAPI | MCP endpoint; defaults to `http://localhost:8001/mcp` |
| `MCP_HOST` | MCP server | Bind address; defaults to `127.0.0.1` |
| `MCP_PORT` | MCP server | Listen port; defaults to `8001` |
| `FRONTEND_ORIGIN` | FastAPI | CORS origin; defaults to `http://localhost:3000` |
| `NEXT_PUBLIC_SIDEKICK_API_URL` | Frontend | API base URL; defaults to `http://localhost:8000` |

## API endpoints

| Method and path | Description |
| --- | --- |
| `POST /runs` | Validate a task and start an agent run; returns `run_id` |
| `GET /runs/{run_id}/events` | Stream run updates through SSE |
| `POST /runs/{run_id}/approval` | Submit `{ "approved": true }` or `{ "approved": false }` for a pending action |
| `POST /runs/{run_id}/cancel` | Cancel an active graph run |

## Safety and limitations

- The graph has an eight-step recursion limit to bound agent cycles.
- API input has size limits and basic rejection of selected prompt-control phrases. This is only a baseline check.
- Public page retrieval blocks private, loopback, link-local, and reserved IP addresses. Web content must be treated as untrusted input.
- File tools restrict access to `.md` and `.txt` files directly under `sandbox/`.
- Report writes require explicit approval in the UI and a valid server-side token.
- Run state and SSE queues are held in process memory. Restarting the API loses active runs; this prototype is intended for local/demo use, not multi-instance production deployment.
- No authentication is configured. Do not expose this local API or MCP endpoint to the public internet as-is.
- The frontend currently has a preview fallback when the API cannot be reached. A preview is not a real agent run; confirm the API terminal reports the run and the result includes actual model/tool output.
- The original Gradio prototype still includes a Python REPL tool. Use the Next.js/FastAPI/MCP entry points for the guarded full-stack flow.

## Development

Frontend commands are run inside `frontend/`:

```powershell
npm run dev
npm run build
npm start
```

Python dependencies are listed in `requirements.txt`. The MCP SDK is constrained to version 1 because `backend/mcp_server.py` uses the v1 `FastMCP` API.

## License

No license file is currently included. Add a license before redistributing this project.
