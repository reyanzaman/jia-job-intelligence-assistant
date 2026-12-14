"""Publish Jia to a Hugging Face Space (Docker), which builds and hosts it at https://<user>-<space>.hf.space.

One-time:  .venv\\Scripts\\pip install huggingface_hub
           .venv\\Scripts\\hf auth login              (paste a token with write access; you do this, not a script)
Deploy:    .venv\\Scripts\\python scripts\\deploy-hf.py <hf-username>/<space-name>

Only files tracked by git are uploaded, so .env and local caches never leave the laptop.
Secrets (LLM_API_KEY, JSEARCH_KEY, DEMO_PASSCODE, optional LLM_API_KEY_BACKUP) are set in the Space's settings page.
"""
import subprocess
import sys
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parent.parent
# The Space's own README: Hugging Face reads its settings from this header. Never shown on GitHub.
CARD = """---
title: JIA Job Intelligence Assistant
emoji: 💼
colorFrom: indigo
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
short_description: An AI agent that takes students from CV to job offer
---

JIA (Job Intelligence Assistant): an AI agent that takes students from CV to job offer, end to end.
Built for the XMUM AI Agent Innovation Competition 2026. The demo is locked with a passcode.
"""
NEEDED = ("Dockerfile", ".dockerignore", "requirements.txt", "unlockd/", "demo/", "web/", "data/unlockd.db")


def main(space: str) -> None:
    tracked = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\n")
    files = [f for f in tracked if f and f.startswith(NEEDED)]
    api = HfApi()
    api.create_repo(space, repo_type="space", space_sdk="docker", exist_ok=True)
    api.upload_folder(repo_id=space, repo_type="space", folder_path=ROOT, allow_patterns=files,
                      delete_patterns=["unlockd/**", "web/**", "demo/**"], commit_message="Deploy Jia")  # drop files deleted locally
    api.upload_file(repo_id=space, repo_type="space", path_or_fileobj=CARD.encode(), path_in_repo="README.md",
                    commit_message="Space settings")
    user, name = space.split("/")
    print(f"Uploaded {len(files)} files. The Space builds in about 5-10 minutes:")
    print(f"  Build logs: https://huggingface.co/spaces/{space}")
    print(f"  Judges' link: https://{user.lower()}-{name.lower().replace('_', '-')}.hf.space")


if __name__ == "__main__":
    if len(sys.argv) != 2 or "/" not in sys.argv[1]:
        sys.exit(__doc__)
    main(sys.argv[1])
