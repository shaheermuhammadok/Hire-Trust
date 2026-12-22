"""HireTrust: Flask server, SQLite storage and JSON API."""
import io
import json
import os
import sqlite3
from flask import Flask, g, jsonify, render_template, request
import nlp

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024  # 5 MB uploads
# Vercel only allows writing to /tmp, so the database lives there when deployed
DB = "/tmp/skillmatch.db" if os.environ.get("VERCEL") else os.path.join(os.path.dirname(os.path.abspath(__file__)), "skillmatch.db")

SEED_JOBS = [
    ("Frontend developer", "Build accessible responsive web pages with HTML, CSS and JavaScript. Work in a team and use Git.",
     ["html", "css", "javascript"], ["bootstrap", "react", "git", "accessibility"]),
    ("Python developer", "Develop Flask APIs in Python with SQL databases and simple NLP features.",
     ["python", "flask", "sql"], ["git", "nlp", "postgresql"]),
]
SEED_PEOPLE = [
    ("Ayesha (sample)", "ayesha@example.com", ["html", "css", "javascript", "react", "git", "accessibility"], "Frontend intern building responsive web pages"),
    ("Bilal (sample)", "bilal@example.com", ["python", "flask", "sql", "git", "nlp"], "Developed Flask APIs and SQL databases"),
    ("Hina (sample)", "hina@example.com", ["html", "css", "figma", "wireframing", "usability testing"], "UI design and usability studies"),
    ("Usman (sample)", "usman@example.com", ["java", "c++", "sql", "teamwork"], "Student projects in Java and C++"),
]


def connect():
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    return c


def db():
    if "db" not in g:
        g.db = connect()
    return g.db


@app.teardown_appcontext
def close_db(_):
    d = g.pop("db", None)
    if d:
        d.close()


def init_db():
    c = connect()
    c.executescript("""
    CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, title TEXT, description TEXT, mandatory TEXT, optional TEXT);
    CREATE TABLE IF NOT EXISTS candidates(id INTEGER PRIMARY KEY, name TEXT, email TEXT, phone TEXT, skills TEXT, education TEXT, experience TEXT);""")
    if not c.execute("SELECT 1 FROM jobs").fetchone():
        for t, d, m, o in SEED_JOBS:
            c.execute("INSERT INTO jobs(title,description,mandatory,optional) VALUES(?,?,?,?)", (t, d, json.dumps(m), json.dumps(o)))
        for n, e, s, x in SEED_PEOPLE:
            c.execute("INSERT INTO candidates(name,email,phone,skills,education,experience) VALUES(?,?,?,?,?,?)", (n, e, "", json.dumps(s), "", x))
    c.commit()
    c.close()


def job_dict(r):
    return {"id": r["id"], "title": r["title"], "description": r["description"],
            "mandatory": json.loads(r["mandatory"]), "optional": json.loads(r["optional"])}


def cand_dict(r):
    return {"id": r["id"], "name": r["name"], "skills": json.loads(r["skills"]),
            "education": r["education"] or "", "experience": r["experience"] or ""}


def get_job(job_id):
    r = db().execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
    return job_dict(r) if r else None


@app.errorhandler(413)
def too_big(_):
    return jsonify(error="That file is larger than 5 MB."), 413


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/jobs")
def jobs():
    return jsonify([job_dict(r) for r in db().execute("SELECT * FROM jobs ORDER BY id")])


@app.post("/api/jobs")
def add_job():
    d = request.get_json(force=True)
    title = str(d.get("title", "")).strip()
    must = nlp.norm_skills(d.get("mandatory", []))
    opt = [s for s in nlp.norm_skills(d.get("optional", [])) if s not in must]
    if not title or len(must) + len(opt) < 3:
        return jsonify(error="Add a title and at least three skills."), 400
    cur = db().execute("INSERT INTO jobs(title,description,mandatory,optional) VALUES(?,?,?,?)",
                       (title, str(d.get("description", "")), json.dumps(must), json.dumps(opt)))
    db().commit()
    return jsonify(get_job(cur.lastrowid)), 201


@app.post("/api/parse")
def parse():
    f = request.files.get("file")
    if not f or not f.filename:
        return jsonify(error="Choose a resume file first."), 400
    try:
        text = nlp.extract_text(io.BytesIO(f.read()), f.filename)
    except ValueError as e:
        return jsonify(error=str(e)), 400
    except Exception:
        app.logger.exception("Resume parsing failed")
        return jsonify(error="That file could not be read. Use a PDF with selectable text or a DOCX file."), 400
    if not text.strip():
        return jsonify(error="No text found. Scanned PDFs are not supported."), 400
    return jsonify(nlp.parse_resume(text))


@app.post("/api/apply")
def apply():
    d = request.get_json(force=True)
    name, email = str(d.get("name", "")).strip(), str(d.get("email", "")).strip()
    skills = nlp.norm_skills(d.get("skills", []))
    job = get_job(d.get("job_id"))
    if not name or not skills:
        return jsonify(error="Enter at least a name and one skill."), 400
    if not job:
        return jsonify(error="Choose a job."), 400
    col, val = ("email", email) if email else ("name", name)
    row = db().execute(f"SELECT id FROM candidates WHERE {col}=?", (val,)).fetchone()
    vals = (name, email, str(d.get("phone", "")), json.dumps(skills), str(d.get("education", "")), str(d.get("experience", "")))
    if row:
        db().execute("UPDATE candidates SET name=?,email=?,phone=?,skills=?,education=?,experience=? WHERE id=?", vals + (row["id"],))
        cid = row["id"]
    else:
        cid = db().execute("INSERT INTO candidates(name,email,phone,skills,education,experience) VALUES(?,?,?,?,?,?)", vals).lastrowid
    db().commit()
    cand = cand_dict(db().execute("SELECT * FROM candidates WHERE id=?", (cid,)).fetchone())
    return jsonify(candidate=cand, match=nlp.match(job, [cand])[0])


@app.get("/api/jobs/<int:job_id>/ranking")
def ranking(job_id):
    job = get_job(job_id)
    if not job:
        return jsonify(error="Job not found."), 404
    cands = [cand_dict(r) for r in db().execute("SELECT * FROM candidates")]
    out = [{"id": c["id"], "name": c["name"], "skills": c["skills"], "score": m["score"]}
           for c, m in zip(cands, nlp.match(job, cands))]
    return jsonify(sorted(out, key=lambda x: -x["score"]))


init_db()
if __name__ == "__main__":
    app.run(debug=True)
