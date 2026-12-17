"""The only place Sidekick's agent is allowed to obtain external tools.

When the existing LangGraph worker is moved behind FastAPI, call `discover_mcp_tools`
and bind the returned tools to the Worker LLM. This makes the MCP boundary explicit
and avoids importing unsafe local tools directly into the agent process.
"""
import os
from typing import Any
from langchain_mcp_adapters.client import MultiServerMCPClient
from langchain_core.tools import StructuredTool
from langgraph.types import interrupt


SENSITIVE_TOOLS = {"write_report", "send_notification", "browser_action"}


def require_approval(tool: Any) -> StructuredTool:
    """Wrap a consequential MCP tool with a durable LangGraph approval interrupt."""
    async def invoke_approved(**arguments: Any) -> Any:
        decision = interrupt({
            "tool": tool.name,
            "arguments": arguments,
            "description": tool.description,
            "reason": "This action can change or send information outside the research step.",
        })
        if not isinstance(decision, dict) or decision.get("approved") is not True:
            return "Action rejected by the user. Do not retry this action without new authorization."
        if tool.name == "write_report":
            arguments["approval_id"] = os.getenv("SIDEKICK_APPROVAL_TOKEN", "")
        return await tool.ainvoke(arguments)

    return StructuredTool.from_function(
        coroutine=invoke_approved,
        name=tool.name,
        description=tool.description,
        args_schema=tool.args_schema,
    )

async def discover_mcp_tools():
    client = MultiServerMCPClient({
        "sidekick-workspace": {
            "transport": "streamable_http",
            "url": os.getenv("SIDEKICK_MCP_URL", "http://localhost:8001/mcp"),
        }
    })
    tools = await client.get_tools()
    return [require_approval(tool) if tool.name in SENSITIVE_TOOLS else tool for tool in tools]
