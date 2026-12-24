import os
import json
from flask import Flask, jsonify, request, send_from_directory
import psycopg2
from dotenv import load_dotenv

# Initialize Flask app
app = Flask(__name__)

# Loads GEMINI_API_KEY from api/.env for local runs (on Vercel, set it as an environment variable)
load_dotenv(os.path.join(app.root_path, '.env'))

# Routes
@app.route('/')
def index():
    return send_from_directory(os.path.join(app.root_path, 'static'), 'calendar.html')

@app.route('/events/all')
def getAllEvents():
    return db_query("SELECT * FROM events")


@app.route('/events/<int:event_id>', methods=['DELETE'])
def delete_event(event_id):
    sql = f'delete from events where id = {event_id}'
    deleteCount = db_exec(sql)
    if deleteCount == 1:
        return jsonify({"message": "Event deleted successfully!"}), 200
    else:
        return jsonify({"message": f'{deleteCount} event deleted!'}), 404

@app.route('/events/add/<dateKey>', methods=['POST'])
def add_event(dateKey):
    eventItem = request.get_json()
    sql = 'INSERT INTO events (title, user_id, date, start_time, end_time) VALUES (%s, %s, %s, %s, %s)'
    affected = db_exec(sql, (eventItem['text'], 1, dateKey, eventItem['startTime'], eventItem['endTime']))
    if affected == 1:
        return jsonify({ "message": "1 Event added successfully!" }), 200
    else:
        return jsonify({ "message": f'{affected} event added!' }), 404

@app.route('/events/update', methods=['POST'])
def update_event():
    eventItem = request.get_json()
    sql = """
        UPDATE events
        SET title = %s, start_time = %s, end_time = %s
        WHERE id = %s
        """
    affected = db_exec(sql, (eventItem['text'], eventItem['startTime'], eventItem['endTime'], eventItem['id']))
    if affected == 1:
        return jsonify({ "message": "1 Event updated successfully!" }), 200
    else:
        return jsonify({ "message": f'{affected} event updated!' }), 404


@app.route('/tasks/all')
def getAllTasks():
    sql = "SELECT * FROM tasks"
    tasks = db_query(sql)
    print("Fetched tasks:", tasks)  
    return tasks

@app.route('/tasks/<int:task_id>', methods=['DELETE'])
def delete_task(task_id):
    sql = f'delete from tasks where id = {task_id}'
    deleteCount = db_exec(sql)
    if deleteCount == 1:
        return jsonify({"message": "Task deleted successfully!"}), 200
    else:
        return jsonify({"message": f'{deleteCount} task deleted!'}), 404

@app.route('/tasks/add/<dateKey>', methods=['POST'])
def add_task(dateKey):
    taskItem = request.get_json()
    sql = 'INSERT INTO tasks (title, user_id, date, done, "order") VALUES (%s, %s, %s, %s, %s)'
    affected = db_exec(sql, (taskItem['text'], 1, dateKey, taskItem['done'], taskItem['order']))
    if affected == 1:
        return jsonify({ "message": "1 task added successfully!" }), 200
    else:
        return jsonify({ "message": f'{affected} task added!' }), 404

@app.route('/tasks/update', methods=['POST'])
def update_task():
    taskItem = request.get_json()
    sql = 'UPDATE tasks SET title = %s, done = %s, "order" = %s WHERE id = %s'
 
    affected = db_exec(sql, (taskItem['text'], taskItem['done'], taskItem['order'], taskItem['id']))
    if affected == 1:
        return jsonify({ "message": "1 task updated successfully!" }), 200
    else:
        return jsonify({ "message": f'{affected} task updated!' }), 404


# Database connection details
# Read from api/.env locally, or from Vercel environment variables
DB_CONFIG = {
    'dbname': os.environ.get('PGDATABASE'),
    'user': os.environ.get('PGUSER'),
    'password': os.environ.get('PGPASSWORD'),
    'host': os.environ.get('PGHOST'),
    'port': os.environ.get('PGPORT', '5432'),
}

def db_exec(sql, values=None):
    try:
        connection = psycopg2.connect(**DB_CONFIG)
        cursor = connection.cursor()
        cursor.execute(sql, values)
        connection.commit()
        return cursor.rowcount
    
    except psycopg2.Error as e:
        print(f"Error connecting to the database: {e}")
    finally:
        if cursor:
            cursor.close()
        if connection:
            connection.close()

def db_query(sql):
    try:
        connection = psycopg2.connect(**DB_CONFIG)
        cursor = connection.cursor()
        cursor.execute(sql)
        resultList = cursor.fetchall()
        return jsonify(resultList)
    
    except psycopg2.Error as e:
        print(f"Error connecting to the database: {e}")
    finally:
        if cursor:
            cursor.close()
        if connection:
            connection.close()


# ---------------------------------------------------------------------------
# Mood tracking & Emotions Wrapped
# ---------------------------------------------------------------------------

# Must match the EMOTIONS list in static/mood.js
EMOTIONS = {'happy', 'calm', 'okay', 'sad', 'anxious', 'angry', 'tired'}
moods_table_ready = False

def ensure_moods_table():
    """Creates the moods table the first time it is needed. Existing tables are not touched."""
    global moods_table_ready
    if not moods_table_ready:
        db_exec("""
            CREATE TABLE IF NOT EXISTS moods (
                user_id INTEGER NOT NULL,
                date DATE NOT NULL,
                emotion TEXT NOT NULL,
                PRIMARY KEY (user_id, date)
            )
        """)
        moods_table_ready = True

@app.route('/moods/all')
def get_all_moods():
    ensure_moods_table()
    return db_query("SELECT to_char(date, 'YYYY-MM-DD'), emotion FROM moods WHERE user_id = 1")

@app.route('/moods/set', methods=['POST'])
def set_mood():
    ensure_moods_table()
    moodItem = request.get_json(silent=True) or {}
    if moodItem.get('emotion') not in EMOTIONS:
        return jsonify({"message": "Unknown emotion"}), 400
    sql = """
        INSERT INTO moods (user_id, date, emotion) VALUES (%s, %s, %s)
        ON CONFLICT (user_id, date) DO UPDATE SET emotion = EXCLUDED.emotion
        """
    affected = db_exec(sql, (1, moodItem.get('date'), moodItem['emotion']))
    if affected == 1:
        return jsonify({"message": "Mood saved!"}), 200
    else:
        return jsonify({"message": "Mood not saved"}), 500

def fallback_wrapped(month, counts, total):
    """Used when Gemini is unavailable so the popup still says something kind."""
    top = max(counts, key=counts.get)
    return {
        "summary": f"Across {total} day{'s' if total != 1 else ''} in {month}, "
                   f"'{top}' was your most common feeling.",
        "encouragement": "Whatever this month held, you made it through. Here's to the month ahead!",
        "source": "fallback",
    }

@app.route('/emotionsWrapped', methods=['POST'])
def emotions_wrapped():
    body = request.get_json(silent=True) or {}
    month = str(body.get('month', 'last month'))[:40]
    moods = body.get('moods', {})
    if not isinstance(moods, dict):
        return jsonify({"error": "moods must be an object of date -> emotion"}), 400

    # Keep only known emotions, at most one month's worth of days.
    entries = sorted((str(d)[:10], e) for d, e in moods.items() if e in EMOTIONS)[:31]
    if not entries:
        return jsonify({"error": "no moods logged for this month"}), 400

    counts = {}
    for _, e in entries:
        counts[e] = counts.get(e, 0) + 1

    api_key = os.environ.get('GEMINI_API_KEY')
    if not api_key:
        return jsonify(fallback_wrapped(month, counts, len(entries)))

    log = "\n".join(f"{d}: {e}" for d, e in entries)
    tally = ", ".join(f"{e} x{n}" for e, n in sorted(counts.items(), key=lambda kv: -kv[1]))
    prompt = (
        "You are a warm, supportive friend writing a short end-of-month reflection for someone "
        f"about how they felt during {month}.\n\n"
        f"How they felt each day they noted it:\n{log}\n"
        f"Totals: {tally}. Most recent feeling: {entries[-1][1]}.\n\n"
        "Reply with JSON containing exactly two keys:\n"
        '"summary": ONE short sentence (max 25 words) describing how their month went emotionally, '
        "based on the feelings above, mentioning any notable pattern or shift.\n"
        '"encouragement": ONE or two short sentences of encouragement for the month ahead that respond '
        "to THESE specific feelings: if the month was mostly hard (sad, anxious, angry, tired), validate "
        "that and offer gentle hope; if it was mostly good (happy, calm), celebrate it and help them carry "
        "it forward; if it was mixed, acknowledge both.\n\n"
        "Rules:\n"
        "- Speak directly to the person as 'you'. It should fit anyone, so make no assumptions about who they are.\n"
        "- Talk only about their feelings and their life. Never mention an app, calendar, tracking, logging, "
        "check-ins, data, entries, or building or creating anything.\n"
        "- Avoid generic cliches such as 'be gentle with yourself'; make it feel personal to these feelings.\n"
        "- No medical advice, no emojis."
    )

    try:
        from google import genai

        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash-lite'),
            contents=prompt,
            config={"response_mime_type": "application/json", "temperature": 1.0},
        )
        data = json.loads(response.text)
        return jsonify({
            "summary": str(data["summary"]),
            "encouragement": str(data["encouragement"]),
            "source": "gemini",
        })
    except Exception as e:
        app.logger.warning("Gemini call failed, using fallback: %s", e)
        return jsonify(fallback_wrapped(month, counts, len(entries)))


if __name__ == "__main__":
    app.run(debug=True)