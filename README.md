# HireTrust: resume parsing and job matching
HCI and Computer Graphics lab project (SZABIST BSCS 3-C).

## Run
    python -m venv venv
    venv\Scripts\activate        (Windows)   or   source venv/bin/activate
    pip install -r requirements.txt
    python app.py
Open http://127.0.0.1:5000

## Structure
- app.py: Flask server, SQLite database (skillmatch.db is created on first run), JSON API
- nlp.py: PDF/DOCX text extraction, resume parsing, TF-IDF and cosine similarity matching
- templates/index.html, static/css/style.css, static/js/app.js: interface and Canvas charts

## Scoring
Match score = 70% weighted skill coverage (mandatory 1.0, optional 0.5) + 30% TF-IDF cosine similarity.

## Notes
pypdf is used instead of PyPDF2 because PyPDF2 is no longer maintained. Scanned (image-only) PDFs are not supported.

## Deploy on Vercel
The public/static folder is a copy of static/ so Vercel can serve the CSS and JavaScript. If you change a file in static/, copy it into public/static/ again.
On Vercel the database is stored in /tmp, so posted jobs and saved candidates reset to the sample data after a while. Use it for demos only.
