const STORAGE_KEY = "job-application-tracker::applications";
const STATUS_OPTIONS = ["Applied", "Interview", "Offer", "Rejected", "Withdrawn"];

const elements = {
  form: document.querySelector("#application-form"),
  formHeading: document.querySelector("#form-heading"),
  submitButton: document.querySelector("#submit-button"),
  cancelEditButton: document.querySelector("#cancel-edit-button"),
  list: document.querySelector("#application-list"),
  emptyState: document.querySelector("#empty-state"),
  resultsCount: document.querySelector("#results-count"),
  statusFilter: document.querySelector("#status-filter"),
  searchInput: document.querySelector("#search-input"),
  template: document.querySelector("#application-card-template"),
  storageBanner: document.querySelector("#storage-banner"),
  storageStatus: document.querySelector("#storage-status"),
  storageDetail: document.querySelector("#storage-detail"),
  id: document.querySelector("#application-id"),
  company: document.querySelector("#company"),
  role: document.querySelector("#role"),
  status: document.querySelector("#status"),
  dateApplied: document.querySelector("#dateApplied"),
  notes: document.querySelector("#notes"),
};

let applications = [];
let filters = {
  search: "",
  status: "All",
};
let storageState = {
  mode: "browser",
  detail: "",
  status: "Checking for local file storage...",
};

initialize();

async function initialize() {
  hydrateStatusFilter();
  resetFormState();
  attachEventListeners();
  render();
  await loadInitialApplications();
  render();
}

function attachEventListeners() {
  elements.form.addEventListener("submit", handleSubmit);
  elements.form.addEventListener("reset", handleReset);
  elements.cancelEditButton.addEventListener("click", resetFormState);

  elements.searchInput.addEventListener("input", (event) => {
    filters.search = event.target.value.trim().toLowerCase();
    render();
  });

  elements.statusFilter.addEventListener("change", (event) => {
    filters.status = event.target.value;
    render();
  });

  elements.list.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    const card = event.target.closest(".application-card");
    const id = card?.dataset.id;

    if (!button || !id) {
      return;
    }

    if (button.classList.contains("action-edit")) {
      populateForm(id);
      return;
    }

    if (button.classList.contains("action-delete")) {
      void handleDelete(id);
    }
  });
}

async function loadInitialApplications() {
  const browserApplications = loadLocalBackup();
  const serverPayload = await readApplicationsFromServer();

  if (!serverPayload) {
    applications = browserApplications;
    storageState = {
      mode: "browser",
      status: "Using browser storage only.",
      detail: "Start the app with node server.js to save to data/applications.json.",
    };
    return;
  }

  const fileApplications = normalizeApplicationList(serverPayload.applications);
  const mergedApplications = mergeApplications(fileApplications, browserApplications);

  applications = mergedApplications;
  persistLocalBackup();

  storageState = {
    mode: "file",
    status: "Saving to a local JSON file.",
    detail: `File: ${serverPayload.storagePath || "data/applications.json"}`,
  };

  if (!haveSameApplications(fileApplications, mergedApplications)) {
    try {
      await saveApplicationsToServer(mergedApplications);
      storageState.status = browserApplications.length
        ? "Moved your existing browser-saved applications into the local file."
        : "Saving to a local JSON file.";
    } catch (error) {
      console.error("Failed to migrate applications to the local file.", error);
      storageState = {
        mode: "error",
        status: "Could not write to the local file. Keeping a browser backup.",
        detail: "Check that node server.js is still running.",
      };
    }
  }
}

async function handleSubmit(event) {
  event.preventDefault();

  const formData = new FormData(elements.form);
  const existingId = elements.id.value;
  const timestamp = new Date().toISOString();

  const entry = {
    id: existingId || createId(),
    company: normalizeText(formData.get("company")),
    role: normalizeText(formData.get("role")),
    status: normalizeStatus(formData.get("status")),
    dateApplied: normalizeDate(formData.get("dateApplied")),
    notes: normalizeText(formData.get("notes")),
    createdAt: existingId
      ? getApplicationById(existingId)?.createdAt || timestamp
      : timestamp,
    updatedAt: timestamp,
  };

  if (existingId) {
    applications = applications.map((application) =>
      application.id === existingId ? entry : application,
    );
  } else {
    applications = [entry, ...applications];
  }

  await persistApplications();
  resetFormState();
  render();
}

function handleReset() {
  window.setTimeout(() => {
    if (!elements.id.value) {
      elements.status.value = "Applied";
    }
  }, 0);
}

async function handleDelete(id) {
  const application = getApplicationById(id);
  if (!application) {
    return;
  }

  const confirmed = window.confirm(`Delete ${application.company} - ${application.role}?`);
  if (!confirmed) {
    return;
  }

  applications = applications.filter((entry) => entry.id !== id);
  await persistApplications();

  if (elements.id.value === id) {
    resetFormState();
  }

  render();
}

function populateForm(id) {
  const application = getApplicationById(id);
  if (!application) {
    return;
  }

  elements.id.value = application.id;
  elements.company.value = application.company;
  elements.role.value = application.role;
  elements.status.value = application.status;
  elements.dateApplied.value = application.dateApplied;
  elements.notes.value = application.notes;

  elements.formHeading.textContent = "Edit application";
  elements.submitButton.textContent = "Update";
  elements.cancelEditButton.classList.remove("hidden");
  elements.company.focus();
}

function resetFormState() {
  elements.form.reset();
  elements.id.value = "";
  elements.status.value = "Applied";
  elements.formHeading.textContent = "Add application";
  elements.submitButton.textContent = "Save";
  elements.cancelEditButton.classList.add("hidden");
}

function render() {
  const visibleApplications = getVisibleApplications();

  elements.resultsCount.textContent =
    visibleApplications.length === 1
      ? "1 application"
      : `${visibleApplications.length} applications`;

  elements.list.innerHTML = "";
  elements.emptyState.classList.toggle("hidden", visibleApplications.length > 0);
  updateStorageBanner();

  if (visibleApplications.length === 0) {
    return;
  }

  const fragment = document.createDocumentFragment();

  for (const application of visibleApplications) {
    const card = elements.template.content.firstElementChild.cloneNode(true);
    card.dataset.id = application.id;

    card.querySelector(".application-card__company").textContent = application.company;
    card.querySelector(".application-card__role").textContent = application.role;

    const statusPill = card.querySelector(".status-pill");
    statusPill.textContent = application.status;
    statusPill.dataset.status = application.status.toLowerCase();

    card.querySelector(".application-card__meta").textContent = buildMetaText(application);

    const notesNode = card.querySelector(".application-card__notes");
    if (application.notes) {
      notesNode.textContent = application.notes;
      notesNode.classList.remove("hidden");
    }

    fragment.appendChild(card);
  }

  elements.list.appendChild(fragment);
}

function updateStorageBanner() {
  elements.storageBanner.dataset.mode = storageState.mode;
  elements.storageStatus.textContent = storageState.status;
  elements.storageDetail.textContent = storageState.detail;
}

function buildMetaText(application) {
  const parts = [];

  if (application.dateApplied) {
    parts.push(`Applied ${formatDate(application.dateApplied)}`);
  }

  parts.push(`Updated ${formatRelativeDate(application.updatedAt)}`);

  return parts.join(" | ");
}

function getVisibleApplications() {
  return applications
    .filter((application) => {
      const searchPool = [
        application.company,
        application.role,
        application.notes,
        application.status,
      ]
        .join(" ")
        .toLowerCase();

      const matchesSearch = !filters.search || searchPool.includes(filters.search);
      const matchesStatus =
        filters.status === "All" || application.status === filters.status;

      return matchesSearch && matchesStatus;
    })
    .sort((left, right) => compareDates(right.updatedAt, left.updatedAt));
}

function hydrateStatusFilter() {
  elements.statusFilter.innerHTML = ["All", ...STATUS_OPTIONS]
    .map((status) => `<option value="${status}">${status}</option>`)
    .join("");
}

function loadLocalBackup() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    return normalizeApplicationList(JSON.parse(raw));
  } catch (error) {
    console.warn("Failed to load saved browser applications.", error);
    return [];
  }
}

function normalizeApplicationList(entries) {
  if (!Array.isArray(entries)) {
    return [];
  }

  return entries
    .map(normalizeStoredEntry)
    .filter((entry) => entry.company && entry.role);
}

function normalizeStoredEntry(entry) {
  const fallbackDate = new Date().toISOString();

  return {
    id: entry.id || createId(),
    company: normalizeText(entry.company),
    role: normalizeText(entry.role),
    status: normalizeStatus(entry.status),
    dateApplied: normalizeDate(entry.dateApplied),
    notes: normalizeText(entry.notes),
    createdAt: entry.createdAt || entry.updatedAt || fallbackDate,
    updatedAt: entry.updatedAt || entry.createdAt || fallbackDate,
  };
}

async function persistApplications() {
  persistLocalBackup();

  if (storageState.mode === "browser") {
    storageState.status = "Saved in this browser.";
    storageState.detail = "Start node server.js to save to data/applications.json.";
    return;
  }

  try {
    const response = await saveApplicationsToServer(applications);
    storageState.mode = "file";
    storageState.status = "Saved to the local JSON file.";
    storageState.detail = `File: ${response.storagePath || "data/applications.json"}`;
  } catch (error) {
    console.error("Failed to save applications to the local file.", error);
    storageState.mode = "error";
    storageState.status = "Could not update the local file. Kept a browser backup.";
    storageState.detail = "Check that node server.js is still running.";
  }
}

function persistLocalBackup() {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(applications));
}

async function readApplicationsFromServer() {
  try {
    const response = await fetch("/api/applications", {
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    return response.json();
  } catch (error) {
    return null;
  }
}

async function saveApplicationsToServer(entries) {
  const response = await fetch("/api/applications", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ applications: entries }),
  });

  if (!response.ok) {
    throw new Error(`Server save failed with status ${response.status}.`);
  }

  return response.json();
}

function mergeApplications(primary, secondary) {
  const merged = new Map();

  for (const entry of [...primary, ...secondary]) {
    const current = merged.get(entry.id);

    if (!current || getDateValue(entry.updatedAt) >= getDateValue(current.updatedAt)) {
      merged.set(entry.id, entry);
    }
  }

  return Array.from(merged.values()).sort((left, right) =>
    compareDates(right.updatedAt, left.updatedAt),
  );
}

function haveSameApplications(left, right) {
  return serializeApplications(left) === serializeApplications(right);
}

function serializeApplications(entries) {
  return JSON.stringify(
    [...entries]
      .map(normalizeStoredEntry)
      .sort((left, right) => left.id.localeCompare(right.id)),
  );
}

function getApplicationById(id) {
  return applications.find((application) => application.id === id);
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").trim())
    ? String(value).trim()
    : "";
}

function normalizeStatus(value) {
  if (value === "Phone Screen") {
    return "Interview";
  }

  if (value === "Wishlist") {
    return "Applied";
  }

  return STATUS_OPTIONS.includes(value) ? value : "Applied";
}

function compareDates(left, right) {
  return getDateValue(left) - getDateValue(right);
}

function getDateValue(value) {
  return new Date(value).getTime() || 0;
}

function createId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }

  return `app-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function formatDate(value) {
  const date = new Date(`${value}T00:00:00`);

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatRelativeDate(value) {
  const delta = new Date(value).getTime() - Date.now();
  const formatter = new Intl.RelativeTimeFormat(undefined, {
    numeric: "auto",
  });
  const days = Math.round(delta / (1000 * 60 * 60 * 24));
  const hours = Math.round(delta / (1000 * 60 * 60));

  if (Math.abs(days) >= 1) {
    return formatter.format(days, "day");
  }

  return formatter.format(hours || 0, "hour");
}
