# Run Jia on your own computer

Works on Windows, macOS and Linux. It takes about 10 minutes the first time.

## 1. Install these once

| What | Where | Note |
|---|---|---|
| Python 3.12 | https://www.python.org/downloads/ | On Windows, tick **"Add python.exe to PATH"** in the installer |
| Node.js 22 (LTS) | https://nodejs.org | |
| Tesseract (optional) | Windows: https://github.com/UB-Mannheim/tesseract/wiki · macOS: `brew install tesseract` · Linux: `sudo apt install tesseract-ocr` | Only needed to read CVs from photos. PDF and Word CVs work without it |

## 2. Get the code

Download it from https://github.com/reyanzaman/jia-job-intelligence-assistant (green **Code** button → **Download ZIP**), unzip it, and open a terminal in that folder.
Or, with git: `git clone https://github.com/reyanzaman/jia-job-intelligence-assistant.git`

## 3. Add your keys

Run the start script once (step 4). It creates a file called `.env` and stops.
Open `.env` in any text editor and fill in two lines:

```
LLM_API_KEY=      your OpenAI API key (https://platform.openai.com/api-keys)
JSEARCH_KEY=      your OpenWebNinja key for live job listings (https://www.openwebninja.com):
                  subscribe it to JSearch, and to Real-Time Indeed Data for Indeed listings (both have free tiers)
```

Save the file. Never share it or put it on GitHub.

## 4. Start Jia

**Windows:** double-click **Start Jia.cmd** in the project folder. If ngrok is installed (see "Share it online" in README.md), it also publishes JIA at your fixed public link. Or, in PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

**macOS / Linux**:
```sh
sh scripts/start.sh
```

The first run installs everything and takes a few minutes. Later runs start in seconds.
Then open **http://localhost:3000** in Chrome or Edge. Press **Ctrl+C** in its window to stop.

Try **"Use the sample student"** on the first page: a fictional student, so no real personal data is needed.

## If something goes wrong

- **"python" or "npx" is not recognised:** install Python or Node.js (step 1), then close and reopen the terminal.
- **Jia doesn't answer or finds no jobs:** check the two keys in `.env`, then stop and start again.
- **Start fresh:** delete the `.venv` folder and `web\.next`, then run the start script again.
- **Share it online with a passcode:** see "Share it online" in [README.md](README.md).
