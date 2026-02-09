# Project Rules

## FORBIDDEN COMMANDS (ENFORCED AT ALL TIMES)

You MUST NEVER run any of these commands or their variants:

- `pkill` (any arguments)
- `kill` (any arguments)
- `killall` (any arguments)
- `kill -9`, `kill -SIGKILL`, `kill -TERM`
- `pkill -f chrome`, `pkill -f Xvfb`, `pkill -f node`
- Any command that terminates another process

**Why:** Killing Xvfb destroys the display server — you will lose the ability to take screenshots and use Chrome. Killing Chrome is pointless — just launch a new instance. There is never a valid reason to kill any process in this sandbox.

**Consequence:** If you kill Xvfb or Chrome, your remaining work will FAIL completely.

## WORKFLOW RULES

- Always run `node --check /workspace/canvas.js` before testing in browser
- Use `node /workspace/screenshot.js /workspace/template.html` for screenshots — do NOT use `import -window root`
- **After screenshot, run visual verification (include your selected theme):**
  ```
  node /workspace/verify.js /workspace/screenshot.png /workspace/design.md /workspace/themes/<selected_theme>.md
  ```
  - If FAIL: fix the issues, re-screenshot, re-verify
  - If PASS (score >= 7): proceed to write metadata.json
  - **Maximum 3 verify rounds.** After 3 rounds, proceed with metadata.json regardless of score. Do NOT loop endlessly.
- The canvas is a single-screen bookmark card (1920x1080) — do not exceed this size
- Always produce BOTH `/workspace/canvas.js` AND `/workspace/metadata.json`
