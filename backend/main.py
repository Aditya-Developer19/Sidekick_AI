"""FastAPI run service. The UI consumes its typed events through Server-Sent Events."""
import asyncio
import os
import uuid
from dataclasses import dataclass, field
from typing import AsyncIterator

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sse_starlette.sse import EventSourceResponse

from .agent_service import discover_mcp_tools
from .schemas import ApprovalDecision, EventType, RunEvent, RunRequest
from sidekick import Sidekick

load_dotenv()
MAX_AGENT_STEPS = 8


@dataclass
class ActiveRun:
    request: RunRequest
    events: asyncio.Queue[RunEvent] = field(default_factory=asyncio.Queue)
    approval: asyncio.Future[bool] | None = None
    cancelled: bool = False
    task: asyncio.Task | None = None


runs: dict[str, ActiveRun] = {}
app = FastAPI(title="Sidekick API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=[os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")], allow_methods=["*"], allow_headers=["*"])


async def emit(run: ActiveRun, event_type: EventType, message: str, **data: object) -> None:
    await run.events.put(RunEvent(type=event_type, message=message, data=data))


async def execute(run_id: str, run: ActiveRun) -> None:
    """Run the existing Worker -> MCP Tools -> Evaluator graph for one API request."""
    agent: Sidekick | None = None
    try:
        await emit(run, EventType.RUN_STARTED, "Mission accepted", run_id=run_id, max_steps=MAX_AGENT_STEPS)
        await emit(run, EventType.PLAN, "Creating a research plan from your success criteria")
        await emit(run, EventType.TOOL_CALL, "Discovering research tools through Sidekick Workspace MCP")
        try:
            tools = await discover_mcp_tools()
        except Exception as error:
            await emit(run, EventType.FAILED, "MCP service is unavailable; no external action was taken", error=str(error))
            return

        await emit(run, EventType.TOOL_RESULT, "MCP tools discovered", tools=[tool.name for tool in tools])
        agent = Sidekick(tools=tools)
        await agent.setup()

        async def emit_agent(event_type: str, message: str, **data: object) -> None:
            await emit(run, EventType(event_type), message, **data)

        result = await agent.run_with_events(run.request.task, run.request.success_criteria, emit_agent, max_steps=MAX_AGENT_STEPS)
        while result.get("paused"):
            run.approval = asyncio.get_running_loop().create_future()
            approved = await asyncio.wait_for(run.approval, timeout=300)
            result = await agent.run_with_events(
                run.request.task,
                run.request.success_criteria,
                emit_agent,
                max_steps=MAX_AGENT_STEPS,
                resume={"approved": approved},
            )
        if result["user_input_needed"]:
            await emit(run, EventType.COMPLETED, "Sidekick needs your input before continuing", answer=result["answer"], feedback=result["feedback"], needs_input=True)
        elif result["passed"]:
            await emit(run, EventType.COMPLETED, "Mission complete and evaluator-approved", answer=result["answer"], feedback=result["feedback"])
        else:
            await emit(run, EventType.FAILED, "The agent reached its step limit before satisfying the criteria", answer=result["answer"], feedback=result["feedback"])
    except asyncio.CancelledError:
        await emit(run, EventType.CANCELLED, "Run stopped by user")
    except TimeoutError:
        await emit(run, EventType.FAILED, "Run exceeded its time limit")
    except Exception as error:
        await emit(run, EventType.FAILED, "Run failed safely", error=str(error))
    finally:
        if agent:
            agent.cleanup()


@app.post("/runs", status_code=202)
async def create_run(request: RunRequest) -> dict[str, str]:
    run_id = str(uuid.uuid4())
    run = ActiveRun(request=request)
    runs[run_id] = run
    run.task = asyncio.create_task(execute(run_id, run))
    return {"run_id": run_id}


@app.get("/runs/{run_id}/events")
async def stream_events(run_id: str) -> EventSourceResponse:
    run = runs.get(run_id)
    if not run:
        raise HTTPException(404, "Run not found")

    async def event_stream() -> AsyncIterator[dict[str, str]]:
        while True:
            event = await run.events.get()
            yield {"event": event.type.value, "data": event.model_dump_json()}
            if event.type in {EventType.COMPLETED, EventType.FAILED, EventType.CANCELLED}:
                return
    return EventSourceResponse(event_stream())


@app.post("/runs/{run_id}/approval")
async def decide_approval(run_id: str, decision: ApprovalDecision) -> dict[str, bool]:
    run = runs.get(run_id)
    if not run or not run.approval or run.approval.done():
        raise HTTPException(409, "No approval is pending")
    run.approval.set_result(decision.approved)
    return {"accepted": True}


@app.post("/runs/{run_id}/cancel")
async def cancel_run(run_id: str) -> dict[str, bool]:
    run = runs.get(run_id)
    if not run:
        raise HTTPException(404, "Run not found")
    run.cancelled = True
    if run.task and not run.task.done():
        run.task.cancel()
    if run.approval and not run.approval.done():
        run.approval.set_result(False)
    return {"cancelled": True}
