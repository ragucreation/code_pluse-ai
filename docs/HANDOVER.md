# CodePulse review and handover

## Workflow

1. Select Personal or create a project. Choose an authorized ZIP without nested archives or executable packages.
2. Run the review. Compare checked and eligible file counts. Open scan details for time, versions, rules, limitations and exclusions. Investigate any failed tool before relying on its results.
3. Filter by severity, category, file, message or rule. Inspect the highlighted lines. Confirm or dismiss findings during human review.
4. Use Explain rule for general advice. Only approve source review if the displayed lines and scanner message are appropriate for external sharing.
5. Export before refreshing. Check the report for private material. Exit codes represent completed invocations. Timeouts may lack an exit code. Some tools return nonzero codes for findings.

## Architecture

```mermaid
flowchart LR
  UI[React client] --> API[Loopback FastAPI]
  API --> ZIP[Validate ZIP in memory]
  ZIP --> Tools[Fixed local scanners]
  Tools --> Results[Normalize findings and restrict previews]
  Results --> UI
  Results --> DB[(SQLite summaries)]
  UI -->|User action| Chat[Chat endpoint]
  Chat --> Gemini
```

Projects store names. Summaries contain counts, timestamps, generic failures, project IDs and local archive digests. Each workspace retains 100 summaries. Browser memory holds detailed results and chats. Temporary scanner files use generated names and are removed after processing. Check cleanup following abnormal termination.

## Verification

GET /api/status reports configuration. GET /api/tools checks scanner availability. GET and POST /api/projects manage workspaces. GET /api/history returns summaries. POST /api/review accepts ZIP bytes and streams progress when requested. Use project_id for a named workspace. POST /api/chat accepts alternating user and model messages. HTTP logs do not capture all streamed failures. Consult the report for scanner errors.

Run the tests with the configured environment.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -t .
```

Before wider deployment, verify access roles, rule and format approval, data retention, authorized AI usage, workload limits and browser support. Evaluate false alarms, missed issues and AI accuracy against human-reviewed examples. Record exceptions and sign-off separately.
