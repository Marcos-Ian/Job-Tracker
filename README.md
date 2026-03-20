# Job Application Tracker

A simple local app for tracking job applications.

## What it includes

- Company
- Role
- Status
- Date applied
- Notes
- Search and status filter
- Local file save to `data/applications.json`

## Run it

Start the local server:

```powershell
node server.js
```

Then open `http://localhost:8000`.

## Existing saved applications

If you already used the older browser-only version, the app will bring those
saved applications into `data/applications.json` the first time it connects to
the local server.
