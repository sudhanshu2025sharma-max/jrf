# NETForge 200+ — UGC NET Paper 1 & Paper 2 (LIS) Mock Platform

Personalized UGC NET preparation platform built with **React**, **ReactBits** (`reactbits.dev`), **Vite**, **Tailwind CSS**, **Vercel Serverless Functions**, and **Turso (libSQL Cloud SQLite)**.

## Key Features
- **Complete PYQ Database (SQLite + Turso)**:
  - **Paper 1**: 147 NTA shift PDFs (2021–2026) parsed with Data Interpretation tables, Reading Comprehension passages, Assertion–Reason, Statement I/II, Match List-I/II, and embedded diagrams/worksheets.
  - **Paper 2 (Library & Information Science - Code 59)**: 72 INSIGNIA solved paper volumes (Volumes 1–8) OCR'd and parsed with questions, options `(1)–(4)`, official answers, explanations, and reference links.
- **Exact NTA Exam Pattern Renderer**: Preserves Data Interpretation tables, two-column Match List tables, Statement I/II cards, Assertion–Reason cards, and Multi-Statement A–E layouts.
- **Score 200+ Intelligence**:
  - Live **Projected Score out of 300** (`Paper 1 / 100 + Paper 2 / 200`) and gap to 200+.
  - **Highest-ROI Weak Units** ranked by potential marks gainable across all 20 official NTA syllabus units.
  - **25-Min Weak-Topic Sprints** designed for busy working professionals.
- **Offline Paper Packs (PWA + IndexedDB + Portable JSON)**:
  - Save any paper set directly into IndexedDB for offline NTA mocks on commute or travel.
  - Export/download any paper set as a `.json` file and load it into any device.
  - Attempts recorded offline automatically sync to Turso when back online.
- **Paper 1 Answer Key Importer**:
  - Step-by-step UI wizard (`Key Importer` tab) and CLI script (`npm run keys:import`) to attach official NTA keys to Paper 1 shifts.

## Local Development (Single Command!)
1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the app + local SQLite API together on `http://localhost:5173`:
   ```bash
   npm run dev
   ```
   *(Vite automatically serves `/api/*` from `./db/ugc_net.db`, or Turso if `TURSO_DATABASE_URL` is set.)*

## Adding More Maths Topic PDFs
Drop any new Maths PDFs into the `Maths/` folder and run:
```bash
npm run ingest:maths
```

## Deploying to Vercel via Git + Turso
1. Create a free [Turso](https://turso.tech) database and grab your `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
2. Push the ingested SQLite database (`db/ugc_net.db`) to Turso using either:
   - Direct push script:
     ```bash
     TURSO_DATABASE_URL="libsql://..." TURSO_AUTH_TOKEN="..." npm run db:push-turso
     ```
   - Or export a `.sql` file (`db/ugc_net.sql`) to upload via Turso CLI:
     ```bash
     npm run db:export-sql
     turso db shell <your-db-name> < db/ugc_net.sql
     ```
3. Push this repository to GitHub/GitLab/Bitbucket and import it into Vercel.
4. In **Vercel Project Settings -> Environment Variables**, add:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
5. Deploy! Every `/api/*` endpoint automatically connects to Turso cloud SQLite.

## Importing Paper 1 Answer Keys
Via UI: Open the **Key Importer** tab, pick a Paper 1 shift, and paste answers (`1:3, 2:1, ...`).
Via CLI:
```bash
npm run keys:import path/to/paper1_keys.json
```
