## Prerequisite
```bash
pip install -r requirements.txt
```

## Setup
Copy `api/.env.sample` to `api/.env` and fill in your database settings and Gemini key.
On Vercel, add the same variables under Settings → Environment Variables.

## Quick start
```bash
python api/index.py
````

## Mood tracking & Emotions Wrapped
Each day the calendar asks **"How do I feel today?"**. Pick an emoji and that day is colored with its emotion (saved in the `moods` table, which is created automatically).
When a new month starts, an **Emotions Wrapped** popup sums up last month with Gemini. You can also open it anytime with the ✨ button.

Set `GEMINI_API_KEY` in `api/.env` (get one at https://aistudio.google.com/apikey).
`GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`. Without a key, Wrapped shows a simple built-in summary instead.
