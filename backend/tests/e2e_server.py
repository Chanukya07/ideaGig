"""Runs the real API for the browser end-to-end tests, with only the LLM call faked.

Used by frontend/playwright.config.ts. Not a pytest module (no test_ prefix).

The fake is deterministic:
- a generate prompt returns the three ideas in fixtures/valid_ideas.json;
- a regenerate prompt returns the first fixture idea, retitled for the mode;
- if a skill named "FailTwice" is in the prompt, both attempts return
  malformed JSON, so the API answers 502 and the UI's error path can be tested.
"""

import json
import os
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
FIXTURES = Path(__file__).resolve().parent / "fixtures"
PORT = int(os.environ.get("E2E_API_PORT", "8010"))

# A fresh database per run, unless the caller chose one.
os.environ.setdefault(
    "DATABASE_URL", f"sqlite:///{tempfile.mkdtemp(prefix='ideagig-e2e-')}/e2e.db"
)
os.environ.setdefault("GROQ_API_KEY", "e2e-fake-key")
os.environ.setdefault("FRONTEND_ORIGIN", "http://localhost:3010")
sys.path.insert(0, str(BACKEND_DIR))

import uvicorn  # noqa: E402

from app import llm  # noqa: E402
from app.main import app  # noqa: E402
from app.ratelimit import limiter  # noqa: E402

IDEAS = (FIXTURES / "valid_ideas.json").read_text()
BASE_IDEA = json.loads((FIXTURES / "valid_idea.json").read_text())["idea"]
MALFORMED = (FIXTURES / "malformed_ideas.txt").read_text()

REGENERATED = {
    # Markers are the mode instructions in app/prompts.py (MODE_INSTRUCTIONS).
    "Make this project HARDER": ("Commit Coach with a Fine-Tuned Reviewer", "hard", 30),
    "Make this project EASIER": ("Commit Message Linter", "easy", 6),
    "SWAP THE STACK": ("Commit Message Coach in Go", "easy", 12),
}


def fake_chat(messages: list[dict[str, str]]) -> str:
    prompt = messages[1]["content"]
    if '"FailTwice"' in prompt:
        return MALFORMED
    if '{"ideas": [idea, idea, idea]}' in prompt:
        return IDEAS
    for marker, (title, difficulty, hours) in REGENERATED.items():
        if marker in prompt:
            idea = {**BASE_IDEA, "title": title, "difficulty": difficulty, "estimated_hours": hours}
            return json.dumps({"idea": idea})
    raise AssertionError("e2e fake LLM got a prompt it does not recognise")


llm._chat = fake_chat
# Every browser test calls from 127.0.0.1, so the per-IP limits would trip
# across tests. The limits themselves are covered by backend/tests/test_routes.py.
limiter.enabled = False

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
