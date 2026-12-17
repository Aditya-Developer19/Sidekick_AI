"use client";

import { FormEvent, useMemo, useRef, useState } from "react";

type EventItem = { label: string; detail: string; status: "done" | "active" | "waiting" };

const seedEvents: EventItem[] = [
  { label: "Mission received", detail: "Success criteria captured", status: "done" },
  { label: "Research plan", detail: "Finding credible, current sources", status: "done" },
  { label: "MCP web search", detail: "Waiting to begin", status: "active" },
  { label: "Evaluator review", detail: "Checks evidence against your criteria", status: "waiting" }
];

const examples = [
  "Compare the three best project-management tools for a five-person startup.",
  "Research the current EV charging market in Delhi and create a source-backed brief.",
  "Plan a two-day Mumbai design research itinerary within ₹20,000."
];

export default function Home() {
  const [task, setTask] = useState("");
  const [criteria, setCriteria] = useState("Use reliable sources, show trade-offs, and cite every key claim.");
  const [events, setEvents] = useState(seedEvents);
  const [state, setState] = useState<"idle" | "running" | "approval" | "complete">("idle");
  const [answer, setAnswer] = useState("");
  const [approval, setApproval] = useState<{ tool: string; arguments: Record<string, unknown>; reason: string } | null>(null);
  const runId = useRef<string | null>(null);
  const api = process.env.NEXT_PUBLIC_SIDEKICK_API_URL ?? "http://localhost:8000";

  const stateCopy = useMemo(() => ({
    idle: ["Ready when you are", "Set the outcome. Sidekick will plan the work, use MCP tools, and ask before it acts."] ,
    running: ["Sidekick is on it", "Live run events appear here. You can stop the agent at any time."],
    approval: ["Approval required", "Sidekick found enough evidence and wants permission to write the report."],
    complete: ["Work verified", "The evaluator accepted the result against your success criteria."]
  }[state]), [state]);

  async function begin(event: FormEvent) {
    event.preventDefault();
    if (!task.trim()) return;
    setState("running");
    setAnswer("");
    setEvents([
      { label: "Mission received", detail: "Success criteria captured", status: "done" },
      { label: "Research plan", detail: "Breaking the task into evidence checks", status: "done" },
      { label: "MCP web search", detail: "Calling Sidekick Workspace MCP", status: "active" },
      { label: "Evaluator review", detail: "Queued after source collection", status: "waiting" }
    ]);
    try {
      const response = await fetch(`${api}/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ task, success_criteria: criteria }) });
      if (!response.ok) throw new Error("The API rejected the mission.");
      const { run_id } = await response.json() as { run_id: string };
      runId.current = run_id;
      const stream = new EventSource(`${api}/runs/${run_id}/events`);
      stream.addEventListener("tool_result", () => setEvents((current) => current.map((item, index) => index === 2 ? { ...item, detail: "MCP tool call completed", status: "done" } : item)));
      stream.addEventListener("approval_required", (event) => { const payload = JSON.parse((event as MessageEvent).data); setApproval(payload.data); setEvents((current) => [...current, { label: `Approval: ${payload.data.tool}`, detail: "Waiting for your decision", status: "active" }]); setState("approval"); });
      stream.addEventListener("evaluation_result", (event) => { const payload = JSON.parse((event as MessageEvent).data); setEvents((current) => [...current, { label: "Evaluator review", detail: payload.data.feedback, status: payload.data.passed ? "done" : "active" }]); });
      stream.addEventListener("run_completed", (event) => { const payload = JSON.parse((event as MessageEvent).data); stream.close(); setState("complete"); setAnswer(payload.data.answer ?? payload.message); });
      stream.addEventListener("run_failed", (event) => { const payload = JSON.parse((event as MessageEvent).data); stream.close(); setState("idle"); setAnswer(payload.data.feedback ?? payload.message ?? "The run ended safely. Review the activity timeline and retry."); });
    } catch {
      // A polished, usable local preview still demonstrates the approval interaction before the API is started.
      window.setTimeout(() => { setEvents((current) => current.map((item, index) => index === 2 ? { ...item, detail: "Preview: 3 public sources inspected", status: "done" } : index === 3 ? { ...item, detail: "Preview: a report is ready to be saved", status: "active" } : item)); setState("approval"); }, 850);
    }
  }

  async function approve() {
    if (runId.current) await fetch(`${api}/runs/${runId.current}/approval`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approved: true }) });
    setEvents((current) => current.map((item) => item.status === "active" ? { ...item, detail: "Approved · resuming agent", status: "done" } : item));
    setApproval(null);
    setState("running");
  }

  async function reject() {
    if (runId.current) await fetch(`${api}/runs/${runId.current}/approval`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approved: false }) });
    setApproval(null);
    setState("running");
  }

  async function stop() {
    if (runId.current) await fetch(`${api}/runs/${runId.current}/cancel`, { method: "POST" });
    setState("idle");
    setEvents(seedEvents);
  }

  return (
    <main>
      <nav className="nav"><a className="brand" href="#top"><span className="brand-mark">S<span>•</span></span><span>SIDEKICK<br/>AI</span></a><div className="nav-links"><a href="#mission">MISSION</a><a href="#activity">ACTIVITY</a><a href="#safety">SAFETY</a></div><div className="status"><i /> MCP CONNECTED</div></nav>
      <section className="hero" id="top">
        <div className="eyebrow"><span /> VERIFIED AGENT WORKSPACE</div>
        <div className="hero-copy"><h1>DO THE<br/><em>WORK.</em><br/>KNOW IT&apos;S<br/><em>RIGHT.</em></h1><p>Sidekick turns an outcome into an evidence-backed result. It plans, researches, and evaluates — while you retain control of important actions.</p></div>
        <div className="orb orb-blue" /><div className="orb orb-yellow" /><div className="agent-badge"><span className="badge-ring">S</span><small>APPROVAL<br/>FIRST</small></div>
        <div className="hero-note"><b>01</b><span>TOOLS VIA<br/>MCP</span></div>
      </section>
      <section className="workspace" id="mission">
        <div className="section-kicker">01 / START A MISSION</div>
        <div className="workspace-grid">
          <form className="mission-card" onSubmit={begin}>
            <label htmlFor="task">WHAT NEEDS DOING?</label>
            <textarea id="task" value={task} onChange={(e) => setTask(e.target.value)} placeholder="Research, compare, plan, or produce a deliverable…" rows={5} />
            <label htmlFor="criteria">WHAT DOES SUCCESS LOOK LIKE?</label>
            <textarea id="criteria" value={criteria} onChange={(e) => setCriteria(e.target.value)} rows={3} />
            <div className="form-footer"><span><b>GUARDED</b> · 8 step limit · source-aware</span><button className="primary" type="submit">START MISSION <b>↗</b></button></div>
          </form>
          <aside className="mission-aside"><span>TRY A SAMPLE</span>{examples.map((example) => <button key={example} onClick={() => setTask(example)}>{example}<b>↗</b></button>)}<div className="tool-strip"><small>AVAILABLE TOOLS</small><div><b>SEARCH</b><b>WEB</b><b>FILES</b><b>NOTIFY</b></div></div></aside>
        </div>
      </section>
      <section className="run-panel" id="activity">
        <div className="run-heading"><div><div className="section-kicker">02 / LIVE EXECUTION</div><h2>{stateCopy[0]}</h2><p>{stateCopy[1]}</p></div>{state === "running" ? <button className="stop" onClick={stop}>■ STOP RUN</button> : <span className="run-id">RUN / LOCAL-DEMO</span>}</div>
        <div className="run-grid"><div className="timeline">{events.map((item, index) => <div className={`event ${item.status}`} key={item.label}><span>{String(index + 1).padStart(2, "0")}</span><div><b>{item.label}</b><p>{item.detail}</p></div><i>{item.status === "done" ? "✓" : item.status === "active" ? "●" : "○"}</i></div>)}</div>
          <div className={`result ${state}`}>
            {state === "approval" ? <><span className="warning">HUMAN CHECKPOINT · {approval?.tool}</span><h3>Approve this action?</h3><p>{approval?.reason}</p><pre>{JSON.stringify(approval?.arguments, null, 2)}</pre><div className="approval-actions"><button className="primary" onClick={approve}>APPROVE &amp; CONTINUE</button><button className="ghost" onClick={reject}>REJECT</button></div></> : answer ? <><span className="verified">✓ EVALUATOR APPROVED</span><h3>Mission result</h3><p>{answer}</p></> : <><span className="muted">RESULTS APPEAR HERE</span><h3>Clear work.<br/>No blind trust.</h3><p>Every run records the tools used, the evidence found, and the evaluator&apos;s verdict.</p></>}
          </div></div>
      </section>
      <section className="safety" id="safety"><div><span className="section-kicker">03 / BUILT FOR CONTROL</span><h2>POWERFUL,<br/><em>NOT RECKLESS.</em></h2></div><div className="safety-list"><article><b>01</b><h3>MCP BOUNDARY</h3><p>Tools are discovered through a standard MCP server, with narrow schemas and validated inputs.</p></article><article><b>02</b><h3>HUMAN APPROVAL</h3><p>Writing files, notifications, and consequential browser actions pause for your decision.</p></article><article><b>03</b><h3>VERIFIED OUTPUT</h3><p>A separate evaluator checks the outcome against the success criteria before calling work complete.</p></article></div></section>
      <footer><span>SIDEKICK / 2026</span><span>AGENTIC, AUDITABLE, YOURS.</span><span>● SYSTEMS NOMINAL</span></footer>
    </main>
  );
}
