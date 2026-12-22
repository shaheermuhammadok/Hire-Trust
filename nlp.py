"""Resume parsing and job matching (NLP + TF-IDF / cosine similarity)."""
import re
import docx2txt
from pypdf import PdfReader
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# Skill taxonomy: canonical name -> spellings found in resumes
SKILLS = {
    "html": ["html", "html5"], "css": ["css", "css3"],
    "javascript": ["javascript", "js", "es6"], "typescript": ["typescript"],
    "react": ["react", "react.js"], "node.js": ["node.js", "nodejs", "node"],
    "bootstrap": ["bootstrap"], "python": ["python"], "flask": ["flask"],
    "fastapi": ["fastapi"], "django": ["django"], "java": ["java"],
    "c++": ["c++"], "c#": ["c#"], "sql": ["sql", "mysql"], "sqlite": ["sqlite"],
    "postgresql": ["postgresql", "postgres"], "git": ["git", "github"],
    "nlp": ["nlp", "natural language processing", "spacy", "nltk"],
    "machine learning": ["machine learning", "ml"], "figma": ["figma"],
    "wireframing": ["wireframing", "wireframe", "wireframes"],
    "accessibility": ["accessibility", "wcag"],
    "usability testing": ["usability testing", "usability"],
    "excel": ["excel"], "communication": ["communication"],
    "teamwork": ["teamwork", "team work"],
}
ALIAS = {a: k for k, v in SKILLS.items() for a in v}
PATTERNS = {
    k: [re.compile(r"(?<![\w+#.])" + re.escape(a) + r"(?![\w+#])", re.I) for a in v]
    for k, v in SKILLS.items()
}
HEADING = re.compile(
    r"^(education|experience|work experience|professional experience|projects|"
    r"skills|technical skills|certifications)\s*:?$", re.I)


def extract_text(stream, filename):
    name = filename.lower()
    if name.endswith(".pdf"):
        return "\n".join(p.extract_text() or "" for p in PdfReader(stream).pages)
    if name.endswith(".docx"):
        return docx2txt.process(stream)
    raise ValueError("Upload a PDF or DOCX file.")


def find_skills(text):
    return [k for k, ps in PATTERNS.items() if any(p.search(text) for p in ps)]


def norm_skills(items):
    """Lower-case, map aliases (js -> javascript) and remove duplicates."""
    out = (ALIAS.get(s.strip().lower(), s.strip().lower()) for s in items if s.strip())
    return list(dict.fromkeys(out))


def _section(lines, wanted):
    out, on = [], False
    for line in lines:
        if HEADING.match(line):
            on = bool(re.match(wanted, line, re.I))
        elif on:
            out.append(line)
    return "\n".join(out)


def parse_resume(text):
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    email = re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", text)
    phone = re.search(r"\+?\d[\d\s-]{8,}\d", text)
    name = next((l for l in lines if "@" not in l and not re.search(r"\d", l)
                 and len(l.split()) <= 5), "")
    return {
        "name": name, "email": email.group(0) if email else "",
        "phone": phone.group(0) if phone else "", "skills": find_skills(text),
        "education": _section(lines, r"education"),
        "experience": _section(lines, r"(work |professional )?experience|projects"),
    }


def match(job, candidates):
    """Score = 70% weighted skill coverage + 30% TF-IDF cosine similarity."""
    docs = [" ".join([job["description"]] + job["mandatory"] + job["optional"])]
    docs += [" ".join(c["skills"]) + " " + c["education"] + " " + c["experience"]
             for c in candidates]
    try:
        sims = cosine_similarity(
            *(lambda m: (m[0], m[1:]))(TfidfVectorizer(stop_words="english").fit_transform(docs)))[0]
    except ValueError:  # empty vocabulary
        sims = [0.0] * len(candidates)
    weighted = [(s, 1.0) for s in job["mandatory"]] + [(s, 0.5) for s in job["optional"]]
    total = sum(w for _, w in weighted) or 1
    results = []
    for c, sim in zip(candidates, sims):
        have = [s for s, _ in weighted if s in c["skills"]]
        miss = [s for s, _ in weighted if s not in c["skills"]]
        cov = sum(w for s, w in weighted if s in c["skills"]) / total
        must = [s for s in miss if s in job["mandatory"]]
        advice = ("Add or learn these required skills: " + ", ".join(must) + "."
                  if must else "You cover every required skill for this job.")
        results.append({
            "score": round(100 * (0.7 * cov + 0.3 * float(sim))),
            "skill": round(100 * cov), "similarity": round(100 * float(sim)),
            "matched": have, "missing": miss, "advice": advice})
    return results
