const http = require("http");
const fs = require("fs/promises");
const path = require("path");

const PORT = process.env.PORT || 8000;
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const DATA_FILE = path.join(DATA_DIR, "applications.json");

const STATIC_FILES = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/styles.css", "styles.css"],
  ["/app.js", "app.js"],
  ["/README.md", "README.md"],
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

    if (url.pathname === "/api/applications") {
      await handleApplicationsApi(request, response);
      return;
    }

    await serveStaticFile(url.pathname, response);
  } catch (error) {
    console.error(error);
    sendJson(response, 500, { error: "Internal server error." });
  }
});

server.listen(PORT, () => {
  console.log(`Job Application Tracker running at http://localhost:${PORT}`);
});

async function handleApplicationsApi(request, response) {
  await ensureDataFile();

  if (request.method === "GET") {
    const applications = await readApplicationsFromDisk();
    sendJson(response, 200, {
      applications,
      storagePath: path.relative(ROOT_DIR, DATA_FILE),
    });
    return;
  }

  if (request.method === "PUT") {
    const payload = await readJsonBody(request);

    if (!payload || !Array.isArray(payload.applications)) {
      sendJson(response, 400, {
        error: "Request body must include an applications array.",
      });
      return;
    }

    await writeApplicationsToDisk(payload.applications);
    sendJson(response, 200, {
      ok: true,
      storagePath: path.relative(ROOT_DIR, DATA_FILE),
    });
    return;
  }

  response.writeHead(405, {
    Allow: "GET, PUT",
  });
  response.end();
}

async function serveStaticFile(urlPath, response) {
  const fileName = STATIC_FILES.get(urlPath);

  if (!fileName) {
    response.writeHead(404, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    response.end("Not found");
    return;
  }

  const filePath = path.join(ROOT_DIR, fileName);
  const extension = path.extname(filePath);
  const contentType = MIME_TYPES[extension] || "application/octet-stream";
  const file = await fs.readFile(filePath);

  response.writeHead(200, {
    "Content-Type": contentType,
  });
  response.end(file);
}

async function ensureDataFile() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  try {
    await fs.access(DATA_FILE);
  } catch {
    await writeApplicationsToDisk([]);
  }
}

async function readApplicationsFromDisk() {
  const raw = await fs.readFile(DATA_FILE, "utf8");
  const parsed = JSON.parse(raw);

  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (Array.isArray(parsed.applications)) {
    return parsed.applications;
  }

  return [];
}

async function writeApplicationsToDisk(applications) {
  const payload = {
    updatedAt: new Date().toISOString(),
    applications,
  };

  await fs.writeFile(DATA_FILE, JSON.stringify(payload, null, 2), "utf8");
}

async function readJsonBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return null;
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}
