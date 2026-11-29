/**
 * Big Minds 2.0 — Programme Planner & Admin State Controller
 * Handles administrative authentication, curriculum planning, multi-currency budgeting,
 * and real-time participant management & evaluation analytics from Firebase RTDB.
 */

const STORAGE_KEY = "bigminds_service_project_plan_v1";
window.planData = null;
window.activeParticipants = {};

document.addEventListener("DOMContentLoaded", () => {
  const overlay = document.getElementById("admin-auth-overlay");
  const form = document.getElementById("admin-auth-form");
  const password = document.getElementById("admin-passkey-input");
  const errorMsg = document.getElementById("admin-auth-error");
  let stopParticipants;
  let stopPlanner;
  const showError = message => {
    errorMsg.textContent = message;
    errorMsg.classList.remove("hidden");
  };

  function setAccess({ isAdmin, user }) {
    const wasOpen = Boolean(window.planData);
    overlay.style.display = isAdmin ? "none" : "flex";
    overlay.classList.toggle("hidden", isAdmin);
    for (const region of document.querySelectorAll("header,main,.planner-tabs")) region.inert = !isAdmin;
    if (!isAdmin) {
      stopParticipants?.();
      stopPlanner?.();
      clearTimeout(window.FirebaseSync.pushDebounceTimer);
      window.FirebaseSync.pendingRemoteData = null;
      window.activeParticipants = {};
      window.planData = null;
      if (user) showError("This account does not have coordinator access.");
      if (wasOpen) location.reload();
      return;
    }
    if (wasOpen) return;
    errorMsg.classList.add("hidden");
    password.value = "";
    loadPlanData();
    showLocalSurveyArchive();
    setupCurrencySelector();
    renderAll();
    stopPlanner = window.FirebaseSync.listenForRemotePlannerUpdates();
    stopParticipants = initParticipantSubscriber();
  }

  setupNavigation();
  setupActionButtons();
  setupParticipantDirectory();
  setAccess({ isAdmin: window.FirebaseSync?.isAdmin, user: null });
  window.addEventListener("bigminds:adminChanged", ({ detail }) => setAccess(detail));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const auth = window.FirebaseSync?.auth;
    if (!auth) return showError("Cloud sign-in is unavailable. Check your connection and reload.");
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
      await auth.signInWithEmailAndPassword(document.getElementById("admin-email-input").value.trim(), password.value);
    } catch {
      showError("Sign-in failed. Check your email, password and connection.");
    } finally {
      password.value = "";
      button.disabled = false;
    }
  });
  document.getElementById("btn-admin-lock")?.addEventListener("click", async () => {
    try { await window.FirebaseSync.auth.signOut(); }
    catch { window.FirebaseSync.updateStatusUI("error", "Sign-out failed. Please try again."); }
  });
  window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
});
/* ==========================================================================
   STORAGE & STATE MANAGEMENT
   ========================================================================== */

function loadPlanData() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      window.planData = JSON.parse(saved);
      migrateLegacyDefaults(window.planData);
    } catch (e) {
      console.error("Error parsing saved plan data, reverting to defaults:", e);
      window.planData = JSON.parse(JSON.stringify(INITIAL_PLANNER_DATA));
    }
  } else {
    window.planData = JSON.parse(JSON.stringify(INITIAL_PLANNER_DATA));
    migrateLegacyDefaults(window.planData);
  }
}

function migrateLegacyDefaults(data) {
  if (!data || typeof data !== "object") return;
  if (!data.projectMeta) data.projectMeta = {};
  delete data.projectMeta.adminPasskey;
  if (!data.projectMeta.schoolName || data.projectMeta.schoolName.includes("Crown Prince") || data.projectMeta.schoolName.includes("Golden Age")) {
    data.projectMeta.schoolName = "Partner Institution / Cohort";
  }
  if (!data.budgetMeta) data.budgetMeta = { currency: "NGN" };
}

function savePlanData(triggerSync = true) {
  if (!window.planData) return;
  window.planData.projectMeta.lastUpdated = new Date().toISOString().split("T")[0];
  // Private edits remain in memory until the cloud write succeeds.

  if (triggerSync && window.FirebaseSync) {
    window.FirebaseSync.syncToRemote(window.planData);
  }
}

// Remote update listener called from firebaseSync.js
window.updatePlanDataFromRemote = function(remoteData) {
  if (!remoteData || typeof remoteData !== "object") return;
  const defaults = JSON.parse(JSON.stringify(INITIAL_PLANNER_DATA));
  // RTDB omits empty lists after coordinators remove their final item.
  for (const key of Object.keys(defaults)) if (Array.isArray(defaults[key])) defaults[key] = [];
  window.planData = { ...defaults, ...remoteData };
  migrateLegacyDefaults(window.planData);
  renderAll();
  showSaveIndicator();
};

function showSaveIndicator() {
  const badge = document.getElementById("save-indicator");
  if (badge) {
    badge.classList.add("saved-pulse");
    if (!window.FirebaseSync?.isConnected) badge.textContent = "Offline";
    setTimeout(() => badge.classList.remove("saved-pulse"), 1500);
  }
}

function setupCurrencySelector() {
  if (!window.CurrencyHelper) return;
  const currentCurr = window.planData?.budgetMeta?.currency || window.CurrencyHelper.getPreferredCurrency();

  window.CurrencyHelper.renderSelector("plannerCurrencySelector", {
    className: "px-2 py-1 text-xs font-bold rounded-lg border border-slate-900 bg-white",
    selected: currentCurr,
    onChange: (newCode) => {
      if (!window.planData.budgetMeta) window.planData.budgetMeta = {};
      window.planData.budgetMeta.currency = newCode;
      savePlanData(true);
      renderBudget();
      renderOverviewHeader();
    }
  });
}

function getActiveCurrency() {
  return window.planData?.budgetMeta?.currency || (window.CurrencyHelper ? window.CurrencyHelper.getPreferredCurrency() : "NGN");
}

/* ==========================================================================
   NAVIGATION & EVENT LISTENERS
   ========================================================================== */

function setupNavigation() {
  const tabs = document.querySelectorAll(".planner-tabs .tab-btn");
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      tabs.forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));

      tab.classList.add("active");
      const panelId = tab.getAttribute("data-tab");
      const targetPanel = document.getElementById(panelId);
      if (targetPanel) targetPanel.classList.add("active");

      if (panelId === "tab-handover") {
        renderParticipantAnalyticsCharts();
      }
    });
  });

  document.getElementById("btn-close-modal")?.addEventListener("click", closeModal);
  document.getElementById("planner-modal-overlay")?.addEventListener("click", (e) => {
    if (e.target.id === "planner-modal-overlay") closeModal();
  });
}

function setupActionButtons() {
  document.getElementById("btn-export-json")?.addEventListener("click", () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(window.planData, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `Big_Minds_Programme_Plan.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  });

  const fileInput = document.getElementById("import-file-input");
  document.getElementById("btn-import-trigger")?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target.result);
        if (imported && imported.targetClass && imported.mentorshipAreas) {
          migrateLegacyDefaults(imported);
          window.planData = imported;
          savePlanData(true);
          renderAll();
          alert("Project Plan imported successfully!");
        } else {
          alert("Invalid project plan file format.");
        }
      } catch (err) {
        alert("Error reading JSON file.");
      }
    };
    reader.readAsText(file);
  });

  document.getElementById("btn-print-plan")?.addEventListener("click", () => window.print());
  document.getElementById("btn-edit-status")?.addEventListener("click", editProjectStatusModal);
  document.getElementById("btn-edit-target-class")?.addEventListener("click", editTargetClassModal);
  document.getElementById("btn-add-area")?.addEventListener("click", () => editAreaModal(null));
  document.getElementById("btn-add-visit")?.addEventListener("click", () => editVisitModal(null));
  document.getElementById("btn-add-workshop")?.addEventListener("click", () => editWorkshopModal(null));
  document.getElementById("btn-add-expense")?.addEventListener("click", () => editExpenseModal(null));
  document.getElementById("btn-edit-assessment")?.addEventListener("click", editAssessmentModal);
  document.getElementById("btn-edit-handover")?.addEventListener("click", editHandoverModal);
  document.getElementById("btn-refresh-participants")?.addEventListener("click", () => {
    if (window.FirebaseSync && typeof window.FirebaseSync.fetchParticipantsOnce === "function") {
      window.FirebaseSync.fetchParticipantsOnce().then(participants => {
        window.activeParticipants = participants || {};
        renderParticipantsTable(window.activeParticipants);
        renderParticipantAnalyticsCharts();
      }).catch(() => window.FirebaseSync.updateStatusUI("error", "Participant records unavailable"));
    }
  });

  document.getElementById("btn-export-participants-csv")?.addEventListener("click", exportParticipantsCSV);

  document.getElementById("btn-cloud-sync")?.addEventListener("click", () => {
    if (window.FirebaseSync?.isInitialized && window.FirebaseSync.db) {
      savePlanData(true);
      alert("Cloud synchronization triggered.");
    } else {
      alert("Cloud saving is unavailable. Export a copy of the plan to keep your edits.");
    }
  });
}

/* ==========================================================================
   RENDERERS
   ========================================================================== */

function renderAll() {
  if (!window.planData) return;
  renderOverviewHeader();
  renderTargetClass();
  renderMentorshipAreas();
  renderVisits();
  renderTeamRoles();
  renderWorkshops();
  renderBudget();
  renderAssessment();
  renderHandover();
}

function renderOverviewHeader() {
  const m = window.planData.projectMeta;
  const currency = getActiveCurrency();
  const formatMoney = (amt) => window.CurrencyHelper ? window.CurrencyHelper.format(amt, currency) : `${currency} ${Number(amt).toFixed(2)}`;

  document.getElementById("project-status-label").textContent = m.status;
  document.getElementById("stat-school-name").textContent = m.schoolName;
  document.getElementById("headerSchoolName").textContent = m.schoolName;
  document.getElementById("stat-target-class").textContent = window.planData.targetClass.targetGrade;
  const expectedStudents = window.planData.targetClass.expectedStudents;
  document.getElementById("stat-student-count").textContent = expectedStudents > 0 ? `Est. ~${expectedStudents} Students` : "Student count to be confirmed";

  const totalVisits = window.planData.visitSchedule.length;
  const confirmedVisits = window.planData.visitSchedule.filter(v => v.status === "Confirmed" || v.status === "Completed").length;
  document.getElementById("stat-visits-count").textContent = `${totalVisits} Visits`;
  document.getElementById("stat-visits-confirmed").textContent = `${confirmedVisits} Confirmed`;

  const grandTotal = window.planData.budgetItems.reduce((sum, item) => sum + ((Number(item.quantity) || 0) * (Number(item.unitCost || item.unitCostGHS) || 0)), 0);
  const confirmedTotal = window.planData.budgetItems
    .filter(item => item.status === "Confirmed" || item.status === "Purchased")
    .reduce((sum, item) => sum + ((Number(item.quantity) || 0) * (Number(item.unitCost || item.unitCostGHS) || 0)), 0);

  document.getElementById("stat-budget-total").textContent = formatMoney(grandTotal);
  document.getElementById("stat-budget-confirmed").textContent = `${formatMoney(confirmedTotal)} Confirmed`;

  const unassigned = window.planData.teamRoles.filter(r => !r.assignedTo || r.assignedTo.trim() === "").length;
  document.getElementById("stat-unassigned-roles").textContent = `${unassigned} Roles`;
}

function renderTargetClass() {
  const tc = window.planData.targetClass;
  const container = document.getElementById("target-class-display");
  if (!container) return;
  container.innerHTML = `
    <div class="detail-row"><strong>Target Cohort:</strong> <span>${escapeHtml(tc.targetGrade)}</span></div>
    <div class="detail-row"><strong>Cohort Identifier:</strong> <span>${escapeHtml(tc.classIdentifier || "General")}</span></div>
    <div class="detail-row"><strong>Expected Students:</strong> <span>${tc.expectedStudents > 0 ? `~${Number(tc.expectedStudents)} students` : "To be confirmed"}</span></div>
    <div class="detail-row"><strong>Confirmed Students:</strong> <span>${tc.confirmedStudents > 0 ? tc.confirmedStudents : "Pending Consultation"}</span></div>
    <div class="detail-row"><strong>Approval Status:</strong> <span class="badge badge-info">${escapeHtml(tc.approvalStatus)}</span></div>
    <div class="detail-row margin-top-sm"><strong>Needs-Assessment Notes:</strong><p class="text-sm text-muted">${escapeHtml(tc.needsAssessmentNotes)}</p></div>
  `;
}

function renderMentorshipAreas() {
  const container = document.getElementById("mentorship-areas-list");
  if (!container) return;
  container.innerHTML = "";

  window.planData.mentorshipAreas.forEach(area => {
    const card = document.createElement("div");
    card.className = "neo-card area-card";
    const statusClass = area.status === "Confirmed" ? "badge-success" : (area.status === "Reviewed" ? "badge-info" : "badge-warning");

    card.innerHTML = `
      <div class="card-header-flex">
        <h4>${escapeHtml(area.name)}</h4>
        <span class="badge ${statusClass}">${escapeHtml(area.status)}</span>
      </div>
      <p class="text-sm margin-bottom-sm"><strong>Utility:</strong> ${escapeHtml(area.utility)}</p>
      <div class="area-details-grid text-sm">
        <div><strong>Key Concepts:</strong> ${escapeHtml(area.concepts)}</div>
        <div><strong>Hands-On Task:</strong> ${escapeHtml(area.handsOnActivity)}</div>
        <div><strong>Learning Outcome:</strong> ${escapeHtml(area.learningOutcome)}</div>
        <div><strong>Linked Digital Node:</strong> ${escapeHtml(area.linkedPathwayNodeId || "N/A")}</div>
        <div><strong>Lead Facilitator:</strong> ${escapeHtml(area.sessionLead || "Unassigned")}</div>
        <div><strong>Required Materials:</strong> ${escapeHtml(area.requiredMaterials || "Standard materials")}</div>
      </div>
      <div class="card-actions margin-top-sm">
        <button class="btn btn-sm btn-outline" type="button" data-plan-action="editAreaModal">✏️ Edit Area</button>
        <button class="btn btn-sm btn-danger-outline" type="button" data-plan-action="deleteArea">🗑️ Remove</button>
      </div>
    `;
    bindPlanActions(card, area.id);
    container.appendChild(card);
  });
}

function renderVisits() {
  const container = document.getElementById("visits-container");
  if (!container) return;
  container.innerHTML = "";

  const total = window.planData.visitSchedule.length;
  const proposed = window.planData.visitSchedule.filter(v => v.status === "Draft" || v.status === "Proposed").length;
  const confirmed = window.planData.visitSchedule.filter(v => v.status === "Confirmed").length;
  const completed = window.planData.visitSchedule.filter(v => v.status === "Completed").length;

  document.getElementById("badge-total-visits").textContent = `${total} Total Visits`;
  document.getElementById("badge-proposed-visits").textContent = `${proposed} Proposed`;
  document.getElementById("badge-confirmed-visits").textContent = `${confirmed} Confirmed`;
  document.getElementById("badge-completed-visits").textContent = `${completed} Completed`;

  window.planData.visitSchedule.forEach(visit => {
    const card = document.createElement("div");
    card.className = "neo-card visit-card";
    const statusClass = visit.status === "Confirmed" ? "badge-success" : (visit.status === "Completed" ? "badge-primary" : "badge-warning");

    card.innerHTML = `
      <div class="card-header-flex">
        <div>
          <span class="visit-number-badge">Visit #${escapeHtml(visit.visitNumber)}</span>
          <h4 class="inline-title">${escapeHtml(visit.title)}</h4>
        </div>
        <span class="badge ${statusClass}">${escapeHtml(visit.status)}</span>
      </div>
      <div class="visit-meta-grid text-sm margin-top-sm">
        <div><strong>Date:</strong> ${escapeHtml(visit.proposedDate || "Unscheduled")}</div>
        <div><strong>Time:</strong> ${escapeHtml(visit.startTime ? `${escapeHtml(visit.startTime)} - ${escapeHtml(visit.endTime)}` : "TBC")}</div>
        <div><strong>Location:</strong> ${escapeHtml(visit.location || "To be confirmed")}</div>
        <div><strong>Lead Facilitator:</strong> ${escapeHtml(visit.leadFacilitator || "Unassigned")}</div>
      </div>
      <div class="visit-body margin-top-sm text-sm">
        <p><strong>Main Objective:</strong> ${escapeHtml(visit.mainObjective)}</p>
        <p><strong>Agenda / Activities:</strong></p>
        <pre class="formatted-pre">${escapeHtml(visit.activitiesAgenda)}</pre>
        <p><strong>Materials Needed:</strong> ${escapeHtml(visit.requiredMaterials || "None listed")}</p>
      </div>
      <div class="card-actions margin-top-sm">
        <button class="btn btn-sm btn-outline" type="button" data-plan-action="editVisitModal">✏️ Edit Visit</button>
        <button class="btn btn-sm btn-danger-outline" type="button" data-plan-action="deleteVisit">🗑️ Remove</button>
      </div>
    `;
    bindPlanActions(card, visit.id);
    container.appendChild(card);
  });
}

function renderTeamRoles() {
  const container = document.getElementById("team-members-grid");
  const alertBox = document.getElementById("unassigned-roles-alert");
  if (!container) return;
  container.innerHTML = "";

  const unassignedRoles = window.planData.teamRoles.filter(r => !r.assignedTo || r.assignedTo.trim() === "");
  if (alertBox) {
    if (unassignedRoles.length > 0) {
      alertBox.style.display = "block";
      alertBox.innerHTML = `⚠️ <strong>Attention:</strong> There are currently ${unassignedRoles.length} unassigned role(s).`;
    } else {
      alertBox.style.display = "none";
    }
  }

  window.planData.teamRoles.forEach(role => {
    const card = document.createElement("div");
    card.className = "team-role-card neo-card";
    const isAssigned = role.assignedTo && role.assignedTo.trim() !== "";

    card.innerHTML = `
      <div class="role-title">${escapeHtml(role.title)}</div>
      <div class="role-assignee ${isAssigned ? 'assigned' : 'unassigned'}">
        ${isAssigned ? `👤 ${escapeHtml(role.assignedTo)}` : '⚠️ Unassigned'}
      </div>
      <button class="btn btn-xs btn-outline margin-top-xs" type="button" data-plan-action="assignRoleModal">Assign / Edit</button>
    `;
    bindPlanActions(card, role.id);
    container.appendChild(card);
  });
}

function renderWorkshops() {
  const container = document.getElementById("workshops-container");
  if (!container) return;
  container.innerHTML = "";

  window.planData.workshops.forEach(ws => {
    const card = document.createElement("div");
    card.className = "neo-card workshop-card";

    const area = window.planData.mentorshipAreas.find(a => a.id === ws.areaId);
    const areaName = area ? area.name : "General Mentorship";

    card.innerHTML = `
      <div class="card-header-flex">
        <h4>${escapeHtml(ws.title)}</h4>
        <span class="badge badge-secondary">${escapeHtml(areaName)}</span>
      </div>
      <div class="workshop-details-grid text-sm margin-top-sm">
        <div><strong>Learning Objective:</strong> ${escapeHtml(ws.objective)}</div>
        <div><strong>Introduction Example:</strong> ${escapeHtml(ws.introduction)}</div>
        <div><strong>Practical Activity:</strong> ${escapeHtml(ws.practicalActivity)}</div>
        <div><strong>Materials Needed:</strong> ${escapeHtml(ws.materials)}</div>
        <div><strong>Facilitation Approach:</strong> ${escapeHtml(ws.facilitationApproach)}</div>
        <div><strong>Expected Outcome:</strong> ${escapeHtml(ws.expectedOutcome)}</div>
        <div><strong>Reflection Question:</strong> <em>"${escapeHtml(ws.reflectionQuestion)}"</em></div>
      </div>
      <div class="card-actions margin-top-sm">
        <button class="btn btn-sm btn-outline" type="button" data-plan-action="editWorkshopModal">✏️ Edit Lesson Plan</button>
        <button class="btn btn-sm btn-danger-outline" type="button" data-plan-action="deleteWorkshop">🗑️ Remove</button>
      </div>
    `;
    bindPlanActions(card, ws.id);
    container.appendChild(card);
  });
}

function renderBudget() {
  const tbody = document.getElementById("budget-table-body");
  if (!tbody) return;
  tbody.innerHTML = "";

  const currency = getActiveCurrency();
  const formatMoney = (amt) => window.CurrencyHelper ? window.CurrencyHelper.format(amt, currency) : `${currency} ${Number(amt).toFixed(2)}`;

  let grandTotal = 0;
  let confirmedTotal = 0;
  let essentialTotal = 0;

  window.planData.budgetItems.forEach(item => {
    const unit = Number(item.unitCost !== undefined ? item.unitCost : item.unitCostGHS) || 0;
    const qty = Number(item.quantity) || 0;
    const lineTotal = qty * unit;
    grandTotal += lineTotal;

    if (item.status === "Confirmed" || item.status === "Purchased") confirmedTotal += lineTotal;
    if (item.essential) essentialTotal += lineTotal;

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${escapeHtml(item.description)}</strong><br><small class="text-muted">${escapeHtml(item.notes || "")}</small></td>
      <td>${escapeHtml(item.category)}</td>
      <td>${qty}</td>
      <td>${escapeHtml(formatMoney(unit))}</td>
      <td><strong>${escapeHtml(formatMoney(lineTotal))}</strong></td>
      <td>${item.essential ? '<span class="badge badge-primary">Essential</span>' : '<span class="badge badge-neutral">Optional</span>'}</td>
      <td><span class="badge ${item.status === 'Confirmed' || item.status === 'Purchased' ? 'badge-success' : 'badge-warning'}">${escapeHtml(item.status)}</span></td>
      <td>
        <button class="btn btn-xs btn-outline" type="button" data-plan-action="editExpenseModal">Edit</button>
        <button class="btn btn-xs btn-danger-outline" type="button" data-plan-action="deleteExpense">Delete</button>
      </td>
    `;
    bindPlanActions(tr, item.id);
    tbody.appendChild(tr);
  });

  document.getElementById("budget-grand-total").textContent = formatMoney(grandTotal);
  document.getElementById("budget-confirmed-total").textContent = formatMoney(confirmedTotal);
  document.getElementById("budget-essential-total").textContent = formatMoney(essentialTotal);
  document.getElementById("budget-footer-total").textContent = formatMoney(grandTotal);
}

function renderAssessment() {
  const a = window.planData.assessment;
  const container = document.getElementById("assessment-metrics-container");
  if (!container || !a) return;
  container.innerHTML = `
    <div class="metric-row"><span>Baseline Participating Students:</span> <strong>${escapeHtml(a.baselineStudents)}</strong></div>
    <div class="metric-row"><span>Final Participating Students:</span> <strong>${escapeHtml(a.finalStudents)}</strong></div>
    <div class="metric-row"><span>Attendance Across Visits:</span> <strong>${escapeHtml(a.attendanceRatePercent)}%</strong></div>
    <div class="metric-row"><span>Mentorship Sessions Delivered:</span> <strong>${escapeHtml(a.sessionsDelivered)}</strong></div>
    <div class="metric-row"><span>Mentors / Facilitators Active:</span> <strong>${escapeHtml(a.mentorsParticipated)}</strong></div>
    <div class="metric-row"><span>Pre-Programme Skill Awareness:</span> <strong>${escapeHtml(a.preSkillAwarenessPercent)}%</strong></div>
    <div class="metric-row"><span>Post-Programme Skill Awareness:</span> <strong>${escapeHtml(a.postSkillAwarenessPercent)}%</strong></div>
    <div class="metric-row"><span>Student Satisfaction Rating:</span> <strong>${escapeHtml(a.studentSatisfactionScore)}</strong></div>
  `;
}

function renderHandover() {
  const container = document.getElementById("handover-checklist-container");
  if (!container) return;
  container.innerHTML = "";

  window.planData.handoverChecklist.forEach(item => {
    const div = document.createElement("div");
    div.className = "checklist-item neo-card";
    div.innerHTML = `
      <label class="checkbox-label">
        <input type="checkbox" ${item.completed ? "checked" : ""} data-plan-action="toggleHandoverTask">
        <span class="${item.completed ? 'completed-task' : ''}"><strong>${escapeHtml(item.task)}</strong></span>
      </label>
      <div class="text-xs text-muted margin-top-xs">${escapeHtml(item.notes || "")}</div>
    `;
    bindPlanActions(div, item.id);
    container.appendChild(div);
  });
}

/* ==========================================================================
   LIVE PARTICIPANTS & EVALUATION ANALYTICS (TAB 5)
   ========================================================================== */

function initParticipantSubscriber() {
  if (!window.FirebaseSync || typeof window.FirebaseSync.subscribeToParticipants !== "function") return;

  return window.FirebaseSync.subscribeToParticipants((participants) => {
    window.activeParticipants = participants || {};
    renderParticipantsTable(window.activeParticipants);
    renderParticipantAnalyticsCharts();
  }, () => window.FirebaseSync.updateStatusUI("error", "Participant records unavailable"));
}

function setupParticipantDirectory() {
  const table = document.getElementById("admin-participants-table-body")?.closest(".table-responsive");
  if (!table) return;
  const label = document.createElement("label");
  label.textContent = "Search by participant ID or name";
  label.className = "form-group";
  const search = document.createElement("input");
  search.type = "search";
  search.id = "participant-search";
  search.className = "form-control";
  search.addEventListener("input", () => renderParticipantsTable(window.activeParticipants));
  label.append(search);
  const details = document.createElement("details");
  details.className = "margin-bottom-md";
  const title = document.createElement("summary");
  title.textContent = "Learning activity by mentorship area";
  const summary = document.createElement("div");
  summary.id = "participant-activity-summary";
  details.append(title, summary);
  table.before(details, label);
}

const standardStageIds = ["discover", "watch", "learn", "practise", "reflect", "explore-further"];

// Earlier versions kept a device-local survey archive, including offline submissions.
function showLocalSurveyArchive() {
  const anchor = document.getElementById("participant-activity-summary")?.parentElement;
  if (!anchor || !window.FirebaseSync.isAdmin) return;
  let archive;
  try { archive = JSON.parse(localStorage.getItem("bigminds_survey_responses_v1") || "[]"); }
  catch { return; }
  if (!Array.isArray(archive) || !archive.length) return;
  const details = document.createElement("details");
  const title = document.createElement("summary");
  title.textContent = "Historical survey submissions on this device";
  const list = document.createElement("ul");
  for (const record of archive) {
    if (!record || typeof record !== "object") continue;
    const row = document.createElement("li");
    row.textContent = [record.participantId, record.type, record.timestamp, record.score + "/5", record.qualitative].filter(Boolean).join(" · ");
    list.append(row);
  }
  details.append(title, list);
  anchor.after(details);
}

function showLearningActivity(records) {
  const summary = document.getElementById("participant-activity-summary");
  if (!summary) return;
  const areas = new Map();
  for (const [, participant] of records) {
    for (const [slug, progress] of Object.entries(participant.moduleProgress || {})) {
      if (!progress || typeof progress !== "object") continue;
      const area = areas.get(slug) || { learners: 0, modules: 0, challenges: 0, attempts: 0, correct: 0, quizzes: 0, resources: new Map() };
      area.learners++;
      const stages = listValues(progress.completedStages);
      if (standardStageIds.every(stage => stages.includes(stage))) area.modules++;
      for (const [id, resource] of Object.entries(progress.resources || {})) {
        if (!resource || !resource.openedAt) continue;
        area.resources.set(id, (area.resources.get(id) || 0) + 1);
        if (resource.type === 'challenge' && resource.completed) area.challenges++;
        if (resource.type === 'quiz' && resource.attempts > 0) {
          area.quizzes++;
          area.attempts += Number(resource.attempts) || 0;
          if (resource.correct === true) area.correct++;
        }
      }
      areas.set(slug, area);
    }
  }
  summary.replaceChildren();
  if (!areas.size) { summary.textContent = "No learning activity recorded yet."; return; }
  const list = document.createElement("ul");
  for (const [slug, stats] of areas) {
    const row = document.createElement("li");
    row.className = "margin-top-sm";
    const title = document.createElement("strong");
    title.textContent = slug;
    const description = document.createElement("p");
    const top = [...stats.resources].sort((a, b) => b[1] - a[1])[0];
    description.textContent = [
      stats.learners + " learner records", stats.modules + " completed modules",
      stats.challenges + " completed challenges", stats.attempts + " quiz attempts",
      stats.correct + "/" + stats.quizzes + " latest quiz answers correct",
      top ? "Most opened resource " + top[0] + " (" + top[1] + " learners)" : ""
    ].filter(Boolean).join(" · ");
    row.append(title, description);
    list.append(row);
  }
  summary.append(list);
}

function renderParticipantsTable(participantsObj) {
  const tbody = document.getElementById("admin-participants-table-body");
  if (!tbody) return;

  const list = Object.entries(participantsObj || {});
  showLearningActivity(list);

  // Update KPIs
  const total = list.length;
  const quizzes = list.filter(([, p]) => p.quiz && p.quiz.completedAt).length;
  const preSurveys = list.filter(([, p]) => p.preSurvey && p.preSurvey.completedAt).length;
  const postSurveys = list.filter(([, p]) => p.postSurvey && p.postSurvey.completedAt).length;

  document.getElementById("kpi-total-participants").textContent = total;
  document.getElementById("kpi-total-quizzes").textContent = quizzes;
  document.getElementById("kpi-total-presurveys").textContent = preSurveys;
  document.getElementById("kpi-total-postsurveys").textContent = postSurveys;

  if (total === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" class="text-center text-muted py-6">
          No participant records submitted yet. As students explore on the public platform, their records will appear here in real time.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = "";
  list.sort(([, a], [, b]) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));

  const query = (document.getElementById("participant-search")?.value || "").toLowerCase().trim();
  const matches = list.filter(([, p]) => [p.participantId, p.displayName, p.studentName].some(value => String(value || "").toLowerCase().includes(query)));
  if (!matches.length) tbody.innerHTML = '<tr><td colspan="9">No matching participant records.</td></tr>';
  matches.forEach(([recordKey, p]) => {
    const tr = document.createElement("tr");
    const name = p.displayName || p.studentName || "Explorer";
    const cur = p.selectedCurrency || "NGN";
    const quizDone = p.quiz ? `✓ Done (${escapeHtml(listValues(p.quiz.preferredAreas).join(", "))})` : `<span class="text-muted">Not taken</span>`;
    const preScore = p.preSurvey ? `Avg ${escapeHtml(p.preSurvey.score ?? 0)}/5` : `<span class="text-muted">Pending</span>`;
    const postScore = p.postSurvey ? `Avg ${escapeHtml(p.postSurvey.score ?? 0)}/5` : `<span class="text-muted">Pending</span>`;
    const explored = listValues(p.pathwayProgress?.exploredNodes).length;
    const dateStr = p.createdAt ? new Date(p.createdAt).toLocaleDateString() : "Recent";

    tr.innerHTML = `
      <td><span class="font-mono text-xs">${escapeHtml(p.participantId)}</span>${p.recordSource === "historical" ? '<br><small>Historical</small>' : ""}</td>
      <td><strong>${escapeHtml(name)}</strong></td>
      <td><span class="badge badge-info">${escapeHtml(cur)}</span></td>
      <td><span class="text-xs">${quizDone}</span></td>
      <td><span class="text-xs">${preScore}</span></td>
      <td><span class="text-xs">${postScore}</span></td>
      <td><span class="text-xs font-bold">${explored} nodes</span></td>
      <td><span class="text-xs text-muted">${dateStr}</span></td>
      <td>
        <button class="btn btn-xs btn-outline" type="button" data-inspect-participant>Inspect</button>
      </td>
    `;
    tr.querySelector('[data-inspect-participant]').addEventListener('click', () => window.inspectParticipantModal(recordKey));
    tbody.appendChild(tr);
  });
}

window.inspectParticipantModal = function(partId) {
  const p = window.activeParticipants[partId];
  if (!p) {
    alert("Participant record not found.");
    return;
  }

  const name = p.displayName || p.studentName || "Explorer";
  const cur = p.selectedCurrency || "NGN";

  const preAnswers = p.preSurvey?.answers ? Object.entries(p.preSurvey.answers).map(([k, v]) => `<li>${escapeHtml(k)}: <strong>${escapeHtml(v)}/5</strong></li>`).join("") : "<li>No pre-survey submitted</li>";
  const postAnswers = p.postSurvey?.answers ? Object.entries(p.postSurvey.answers).map(([k, v]) => `<li>${escapeHtml(k)}: <strong>${escapeHtml(v)}/5</strong></li>`).join("") : "<li>No post-survey submitted</li>";

  const html = `
    <div class="space-y-4 text-xs">
      <div class="bg-slate-50 p-3 rounded-xl border border-slate-300">
        <p><strong>Participant ID:</strong> <span class="font-mono">${escapeHtml(p.participantId)}</span></p>
        <p><strong>Display Name:</strong> ${escapeHtml(name)}</p>
        <p><strong>Currency:</strong> ${escapeHtml(cur)}</p>
        <p><strong>Created:</strong> ${escapeHtml(p.createdAt || "N/A")}</p>
        <p><strong>Last activity:</strong> ${escapeHtml(p.updatedAt || "No activity date")}</p>
        ${p.authUid ? `<p><strong>Firebase Auth UID:</strong> <span class="font-mono text-muted">${escapeHtml(p.authUid)}</span></p>` : ""}
      </div>

      <div class="grid-2col gap-3">
        <div class="p-3 bg-white rounded-xl border border-slate-300">
          <strong class="text-indigo-900 block mb-1">📝 Pre-Survey Feedback:</strong>
          <ul class="space-y-1 mb-2">${preAnswers}</ul>
          ${p.preSurvey?.qualitative ? `<p class="text-muted"><em>"${escapeHtml(p.preSurvey.qualitative)}"</em></p>` : ""}
        </div>
        <div class="p-3 bg-white rounded-xl border border-slate-300">
          <strong class="text-emerald-900 block mb-1">🌟 Post-Survey Feedback:</strong>
          <ul class="space-y-1 mb-2">${postAnswers}</ul>
          ${p.postSurvey?.qualitative ? `<p class="text-muted"><em>"${escapeHtml(p.postSurvey.qualitative)}"</em></p>` : ""}
        </div>
      </div>

      <div class="p-3 bg-white rounded-xl border border-slate-300">
        <strong class="block mb-1">✨ Curiosity Quiz Submission:</strong>
        ${p.quiz ? `
          <p><strong>Preferred Mentorship Areas:</strong> ${escapeHtml(listValues(p.quiz.preferredAreas).join(", "))}</p>
          <p class="text-muted">Completed at: ${escapeHtml(p.quiz.completedAt)}</p>
        ` : `<p class="text-muted">Quiz not taken yet.</p>`}
      </div>

      <div class="p-3 bg-white rounded-xl border border-slate-300">
        <strong class="block mb-1">🧭 Explored Pathway Nodes:</strong>
        <p>${escapeHtml(listValues(p.pathwayProgress?.exploredNodes).join(", ")) || "No nodes marked as explored yet."}</p>
      </div>

      <div class="p-3 bg-white rounded-xl border border-slate-300">
        <strong class="block mb-1">📚 Mentorship Module Progress:</strong>
        ${p.moduleProgress && Object.keys(p.moduleProgress).length ? `
          <ul class="space-y-1">
            ${Object.entries(p.moduleProgress).filter(([, mp]) => mp && typeof mp === "object").map(([slug, mp]) => `
              <li>
                <strong>${escapeHtml(slug)}:</strong> ${listValues(mp.completedStages).length}/6 stages
                <ul>${Object.entries(mp.resources || {}).filter(([, result]) => result && typeof result === "object").map(([itemId, result]) =>
                  `<li>${escapeHtml(itemId)} · ${result.completed === true ? "Completed" : "Opened"}
                    ${result.attempts ? " · " + escapeHtml(result.attempts) + " quiz attempts · latest answer " + (result.correct === true ? "correct" : "incorrect") : ""}
                    ${result.response ? "<p>" + escapeHtml(result.response) + "</p>" : ""}
                  </li>`).join("")}</ul>
                ${mp.reflectionNote ? `<br><span class="text-muted"><em>"${escapeHtml(mp.reflectionNote)}"</em></span>` : ""}
              </li>
            `).join("")}
          </ul>
        ` : `<p class="text-muted">No module stages recorded yet.</p>`}
      </div>
    </div>
  `;

  openModal(`Participant Profile: ${name}`, html);
};

function renderParticipantAnalyticsCharts() {
  const pieCanvas = document.getElementById("surveyPieChart");
  const barCanvas = document.getElementById("surveyBarChart");
  if (!pieCanvas || !barCanvas) return;

  const participants = Object.values(window.activeParticipants || {});

  const areas = [
    { key: "q_tech", label: "Programming & Web", match: ["Programming & Web", "Programming and Web"] },
    { key: "q_design", label: "Graphic Design", match: ["Graphic Design"] },
    { key: "q_finance", label: "Financial Literacy", match: ["Financial Literacy"] },
    { key: "q_speaking", label: "Public Speaking", match: ["Public Speaking"] },
    { key: "q_enterprise", label: "Entrepreneurship", match: ["Entrepreneurship"] }
  ];

  // Interest breakdown
  const interestCounts = areas.map(a => {
    return participants.reduce((count, p) => {
      const quizAreas = listValues(p.quiz?.preferredAreas);
      const surveyInterests = listValues(p.preSurvey?.interests);
      const matched = a.match.some(m => quizAreas.includes(m) || surveyInterests.includes(m));
      return count + (matched ? 1 : 0);
    }, 0);
  });

  // Pre vs Post averages
  const preScores = areas.map(a => {
    const valid = participants.filter(p => p.preSurvey?.answers && p.preSurvey.answers[a.key] !== undefined);
    if (!valid.length) return 0;
    const sum = valid.reduce((acc, p) => acc + (Number(p.preSurvey.answers[a.key]) || 0), 0);
    return Number((sum / valid.length).toFixed(1));
  });

  const postScores = areas.map(a => {
    const valid = participants.filter(p => p.postSurvey?.answers && p.postSurvey.answers[a.key] !== undefined);
    if (!valid.length) return 0;
    const sum = valid.reduce((acc, p) => acc + (Number(p.postSurvey.answers[a.key]) || 0), 0);
    return Number((sum / valid.length).toFixed(1));
  });

  if (typeof Chart !== "undefined") {
    // Doughnut chart
    if (window.adminPieChart) window.adminPieChart.destroy();
    window.adminPieChart = new Chart(pieCanvas, {
      type: "doughnut",
      data: {
        labels: areas.map(a => a.label),
        datasets: [{
          data: interestCounts,
          backgroundColor: ["#6366F1", "#EC4899", "#10B981", "#F59E0B", "#8B5CF6"],
          borderColor: "#1E1B4B",
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } }
      }
    });

    // Bar chart
    if (window.adminBarChart) window.adminBarChart.destroy();
    window.adminBarChart = new Chart(barCanvas, {
      type: "bar",
      data: {
        labels: areas.map(a => a.label),
        datasets: [
          {
            label: "Pre-Programme Baseline",
            data: preScores,
            backgroundColor: "#CBD5E1",
            borderColor: "#1E1B4B",
            borderWidth: 2
          },
          {
            label: "Post-Programme Growth",
            data: postScores,
            backgroundColor: "#10B981",
            borderColor: "#1E1B4B",
            borderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { min: 0, max: 5, ticks: { stepSize: 1 } }
        },
        plugins: { legend: { position: "bottom" } }
      }
    });
  }
}

function exportParticipantsCSV() {
  const participants = Object.values(window.activeParticipants || {});
  if (!participants.length) {
    alert("No participants to export.");
    return;
  }

  const rows = [
    ["Participant ID", "Display Name", "Currency", "Registered At", "Quiz Status", "Preferred Areas", "Pre-Survey Score", "Post-Survey Score", "Explored Nodes Count"]
  ];

  participants.forEach(p => {
    rows.push([
      p.participantId || "",
      p.displayName || p.studentName || "",
      p.selectedCurrency || "NGN",
      p.createdAt || "",
      p.quiz ? "Completed" : "Not Taken",
      listValues(p.quiz?.preferredAreas).join("; "),
      p.preSurvey?.score !== undefined ? p.preSurvey.score : "",
      p.postSurvey?.score !== undefined ? p.postSurvey.score : "",
      listValues(p.pathwayProgress?.exploredNodes).length
    ]);
  });

  const csvCell = value => {
    const raw = String(value ?? "");
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const csvContent = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.setAttribute("href", "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent));
  link.setAttribute("download", `Big_Minds_Participants_${new Date().toISOString().split("T")[0]}.csv`);
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/* ==========================================================================
   MODALS AND EXPOSED WINDOW ACTIONS
   ========================================================================== */

function openModal(title, contentHtml) {
  const modal = document.getElementById("planner-modal-overlay");
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = contentHtml;
  if (modal) {
    modal.classList.remove("hidden");
    modal.style.display = "flex";
  }
}

function closeModal() {
  const modal = document.getElementById("planner-modal-overlay");
  if (modal) {
    modal.classList.add("hidden");
    modal.style.display = "none";
  }

  if (window.FirebaseSync && typeof window.FirebaseSync.applyPendingUpdate === "function") {
    window.FirebaseSync.applyPendingUpdate();
  }
}

window.editProjectStatusModal = function() {
  const m = window.planData.projectMeta;
  const html = `
    <form id="form-edit-status">
      <div class="form-group">
        <label>Programme Status</label>
        <select id="edit-status-val" class="form-control">
          <option value="Draft — Awaiting Partner Confirmation" ${m.status.includes("Draft") ? "selected" : ""}>Draft — Awaiting Partner Confirmation</option>
          <option value="Under Review by Partner Management" ${m.status.includes("Review") ? "selected" : ""}>Under Review by Partner Management</option>
          <option value="Confirmed & Scheduled" ${m.status.includes("Confirmed") ? "selected" : ""}>Confirmed & Scheduled</option>
          <option value="In Delivery" ${m.status.includes("Delivery") ? "selected" : ""}>In Delivery</option>
          <option value="Completed & Handed Over" ${m.status.includes("Completed") ? "selected" : ""}>Completed & Handed Over</option>
        </select>
      </div>
      <div class="form-group">
        <label>Partner School / Institution / Cohort Name</label>
        <input type="text" id="edit-school-name" class="form-control" value="${escapeHtml(m.schoolName)}">
      </div>
      <div class="form-group">
        <label>Programme Location</label>
        <input type="text" id="edit-location" class="form-control" value="${escapeHtml(m.location || "")}">
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Save Changes</button>
      </div>
    </form>
  `;
  openModal("Edit Programme Status & Partner Info", html);

  document.getElementById("form-edit-status").addEventListener("submit", (e) => {
    e.preventDefault();
    window.planData.projectMeta.status = document.getElementById("edit-status-val").value;
    window.planData.projectMeta.schoolName = document.getElementById("edit-school-name").value;
    window.planData.projectMeta.location = document.getElementById("edit-location").value;
    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.editTargetClassModal = function() {
  const tc = window.planData.targetClass;
  const html = `
    <form id="form-edit-target-class">
      <div class="form-group">
        <label>Target Cohort Grade</label>
        <input type="text" id="tc-grade" class="form-control" value="${escapeHtml(tc.targetGrade)}" placeholder="e.g. Senior Secondary (SS3)">
      </div>
      <div class="form-group">
        <label>Cohort Identifier</label>
        <input type="text" id="tc-identifier" class="form-control" value="${escapeHtml(tc.classIdentifier)}">
      </div>
      <div class="form-group">
        <label>Expected Student Count</label>
        <input type="number" id="tc-expected" class="form-control" min="1" max="500" value="${escapeHtml(tc.expectedStudents)}">
      </div>
      <div class="form-group">
        <label>Confirmed Student Count</label>
        <input type="number" id="tc-confirmed" class="form-control" min="0" max="500" value="${escapeHtml(tc.confirmedStudents)}">
      </div>
      <div class="form-group">
        <label>Approval Status</label>
        <input type="text" id="tc-approval" class="form-control" value="${escapeHtml(tc.approvalStatus)}">
      </div>
      <div class="form-group">
        <label>Needs Assessment Notes</label>
        <textarea id="tc-notes" class="form-control" rows="3">${escapeHtml(tc.needsAssessmentNotes)}</textarea>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Save Details</button>
      </div>
    </form>
  `;
  openModal("Configure Target Cohort", html);

  document.getElementById("form-edit-target-class").addEventListener("submit", (e) => {
    e.preventDefault();
    tc.targetGrade = document.getElementById("tc-grade").value;
    tc.classIdentifier = document.getElementById("tc-identifier").value;
    tc.expectedStudents = parseInt(document.getElementById("tc-expected").value) || 0;
    tc.confirmedStudents = parseInt(document.getElementById("tc-confirmed").value) || 0;
    tc.approvalStatus = document.getElementById("tc-approval").value;
    tc.needsAssessmentNotes = document.getElementById("tc-notes").value;
    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.editAreaModal = function(areaId) {
  const isEdit = !!areaId;
  const area = isEdit ? window.planData.mentorshipAreas.find(a => a.id === areaId) : {
    id: "area-" + Date.now(),
    name: "",
    utility: "",
    concepts: "",
    handsOnActivity: "",
    learningOutcome: "",
    linkedPathwayNodeId: "web-foundations",
    sessionLead: "",
    requiredMaterials: "",
    status: "Proposed"
  };

  const html = `
    <form id="form-edit-area">
      <div class="form-group">
        <label>Area Name</label>
        <input type="text" id="area-name" class="form-control" required value="${escapeHtml(area.name)}">
      </div>
      <div class="form-group">
        <label>Utility to Students</label>
        <textarea id="area-utility" class="form-control" rows="2" required>${escapeHtml(area.utility)}</textarea>
      </div>
      <div class="form-group">
        <label>Key Concepts</label>
        <input type="text" id="area-concepts" class="form-control" value="${escapeHtml(area.concepts)}">
      </div>
      <div class="form-group">
        <label>Hands-On Activity</label>
        <input type="text" id="area-activity" class="form-control" value="${escapeHtml(area.handsOnActivity)}">
      </div>
      <div class="form-group">
        <label>Intended Learning Outcome</label>
        <input type="text" id="area-outcome" class="form-control" value="${escapeHtml(area.learningOutcome)}">
      </div>
      <div class="form-group">
        <label>Linked Node ID</label>
        <input type="text" id="area-node" class="form-control" value="${escapeHtml(area.linkedPathwayNodeId)}">
      </div>
      <div class="form-group">
        <label>Lead Facilitator</label>
        <input type="text" id="area-lead" class="form-control" value="${escapeHtml(area.sessionLead)}">
      </div>
      <div class="form-group">
        <label>Required Materials</label>
        <input type="text" id="area-materials" class="form-control" value="${escapeHtml(area.requiredMaterials)}">
      </div>
      <div class="form-group">
        <label>Status</label>
        <select id="area-status" class="form-control">
          <option value="Proposed" ${area.status === 'Proposed' ? 'selected' : ''}>Proposed</option>
          <option value="Reviewed" ${area.status === 'Reviewed' ? 'selected' : ''}>Reviewed</option>
          <option value="Confirmed" ${area.status === 'Confirmed' ? 'selected' : ''}>Confirmed</option>
        </select>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Area'}</button>
      </div>
    </form>
  `;
  openModal(isEdit ? "Edit Mentorship Area" : "Add Mentorship Area", html);

  document.getElementById("form-edit-area").addEventListener("submit", (e) => {
    e.preventDefault();
    area.name = document.getElementById("area-name").value;
    area.utility = document.getElementById("area-utility").value;
    area.concepts = document.getElementById("area-concepts").value;
    area.handsOnActivity = document.getElementById("area-activity").value;
    area.learningOutcome = document.getElementById("area-outcome").value;
    area.linkedPathwayNodeId = document.getElementById("area-node").value;
    area.sessionLead = document.getElementById("area-lead").value;
    area.requiredMaterials = document.getElementById("area-materials").value;
    area.status = document.getElementById("area-status").value;

    if (!isEdit) window.planData.mentorshipAreas.push(area);
    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.deleteArea = function(areaId) {
  if (confirm("Delete this mentorship area?")) {
    window.planData.mentorshipAreas = window.planData.mentorshipAreas.filter(a => a.id !== areaId);
    savePlanData(true);
    renderAll();
  }
};

window.editVisitModal = function(visitId) {
  const isEdit = !!visitId;
  const visit = isEdit ? window.planData.visitSchedule.find(v => v.id === visitId) : {
    id: "visit-" + Date.now(),
    visitNumber: window.planData.visitSchedule.length + 1,
    title: "",
    proposedDate: "",
    startTime: "",
    endTime: "",
    location: "To be confirmed",
    mainObjective: "",
    activitiesAgenda: "",
    leadFacilitator: "",
    requiredMaterials: "",
    status: "Draft"
  };

  const html = `
    <form id="form-edit-visit">
      <div class="form-group">
        <label>Visit Number</label>
        <input type="number" id="visit-num" class="form-control" value="${escapeHtml(visit.visitNumber)}">
      </div>
      <div class="form-group">
        <label>Visit Title</label>
        <input type="text" id="visit-title" class="form-control" required value="${escapeHtml(visit.title)}">
      </div>
      <div class="form-group">
        <label>Proposed Date</label>
        <input type="date" id="visit-date" class="form-control" value="${escapeHtml(visit.proposedDate)}">
      </div>
      <div class="form-group">
        <label>Start & End Time</label>
        <div class="grid-2col">
          <input type="time" id="visit-start" class="form-control" value="${escapeHtml(visit.startTime)}">
          <input type="time" id="visit-end" class="form-control" value="${escapeHtml(visit.endTime)}">
        </div>
      </div>
      <div class="form-group">
        <label>Location</label>
        <input type="text" id="visit-loc" class="form-control" value="${escapeHtml(visit.location)}">
      </div>
      <div class="form-group">
        <label>Main Objective</label>
        <input type="text" id="visit-obj" class="form-control" value="${escapeHtml(visit.mainObjective)}">
      </div>
      <div class="form-group">
        <label>Activities / Agenda</label>
        <textarea id="visit-agenda" class="form-control" rows="4">${escapeHtml(visit.activitiesAgenda)}</textarea>
      </div>
      <div class="form-group">
        <label>Lead Facilitator</label>
        <input type="text" id="visit-lead" class="form-control" value="${escapeHtml(visit.leadFacilitator)}">
      </div>
      <div class="form-group">
        <label>Required Materials</label>
        <input type="text" id="visit-mat" class="form-control" value="${escapeHtml(visit.requiredMaterials)}">
      </div>
      <div class="form-group">
        <label>Status</label>
        <select id="visit-status" class="form-control">
          <option value="Draft" ${visit.status === 'Draft' ? 'selected' : ''}>Draft</option>
          <option value="Proposed" ${visit.status === 'Proposed' ? 'selected' : ''}>Proposed</option>
          <option value="Confirmed" ${visit.status === 'Confirmed' ? 'selected' : ''}>Confirmed</option>
          <option value="Completed" ${visit.status === 'Completed' ? 'selected' : ''}>Completed</option>
        </select>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Visit' : 'Add Visit'}</button>
      </div>
    </form>
  `;
  openModal(isEdit ? "Edit Visit Schedule" : "Add New Visit", html);

  document.getElementById("form-edit-visit").addEventListener("submit", (e) => {
    e.preventDefault();
    visit.visitNumber = parseInt(document.getElementById("visit-num").value) || 1;
    visit.title = document.getElementById("visit-title").value;
    visit.proposedDate = document.getElementById("visit-date").value;
    visit.startTime = document.getElementById("visit-start").value;
    visit.endTime = document.getElementById("visit-end").value;
    visit.location = document.getElementById("visit-loc").value;
    visit.mainObjective = document.getElementById("visit-obj").value;
    visit.activitiesAgenda = document.getElementById("visit-agenda").value;
    visit.leadFacilitator = document.getElementById("visit-lead").value;
    visit.requiredMaterials = document.getElementById("visit-mat").value;
    visit.status = document.getElementById("visit-status").value;

    if (!isEdit) window.planData.visitSchedule.push(visit);
    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.deleteVisit = function(visitId) {
  if (confirm("Delete this visit?")) {
    window.planData.visitSchedule = window.planData.visitSchedule.filter(v => v.id !== visitId);
    savePlanData(true);
    renderAll();
  }
};

window.assignRoleModal = function(roleId) {
  const role = window.planData.teamRoles.find(r => r.id === roleId);
  const html = `
    <form id="form-assign-role">
      <div class="form-group">
        <label>Role Title</label>
        <input type="text" class="form-control" value="${escapeHtml(role.title)}" disabled>
      </div>
      <div class="form-group">
        <label>Assigned Team Member Name</label>
        <input type="text" id="role-assignee-name" class="form-control" value="${escapeHtml(role.assignedTo)}">
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Save Assignment</button>
      </div>
    </form>
  `;
  openModal("Assign Team Role", html);

  document.getElementById("form-assign-role").addEventListener("submit", (e) => {
    e.preventDefault();
    role.assignedTo = document.getElementById("role-assignee-name").value.trim();
    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.editWorkshopModal = function(wsId) {
  const isEdit = !!wsId;
  const ws = isEdit ? window.planData.workshops.find(w => w.id === wsId) : {
    id: "ws-" + Date.now(),
    areaId: window.planData.mentorshipAreas[0]?.id || "",
    title: "",
    objective: "",
    introduction: "",
    practicalActivity: "",
    materials: "",
    facilitationApproach: "",
    expectedOutcome: "",
    reflectionQuestion: ""
  };

  const areaOptions = window.planData.mentorshipAreas.map(a => `<option value="${escapeHtml(a.id)}" ${ws.areaId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join("");

  const html = `
    <form id="form-edit-workshop">
      <div class="form-group">
        <label>Mentorship Area</label>
        <select id="ws-area" class="form-control">${areaOptions}</select>
      </div>
      <div class="form-group">
        <label>Lesson Plan Title</label>
        <input type="text" id="ws-title" class="form-control" required value="${escapeHtml(ws.title)}">
      </div>
      <div class="form-group">
        <label>Objective</label>
        <input type="text" id="ws-obj" class="form-control" value="${escapeHtml(ws.objective)}">
      </div>
      <div class="form-group">
        <label>Introduction</label>
        <textarea id="ws-intro" class="form-control" rows="2">${escapeHtml(ws.introduction)}</textarea>
      </div>
      <div class="form-group">
        <label>Practical Activity</label>
        <textarea id="ws-task" class="form-control" rows="2">${escapeHtml(ws.practicalActivity)}</textarea>
      </div>
      <div class="form-group">
        <label>Materials</label>
        <input type="text" id="ws-mat" class="form-control" value="${escapeHtml(ws.materials)}">
      </div>
      <div class="form-group">
        <label>Facilitation Approach</label>
        <input type="text" id="ws-approach" class="form-control" value="${escapeHtml(ws.facilitationApproach)}">
      </div>
      <div class="form-group">
        <label>Expected Outcome</label>
        <input type="text" id="ws-outcome" class="form-control" value="${escapeHtml(ws.expectedOutcome)}">
      </div>
      <div class="form-group">
        <label>Reflection Question</label>
        <input type="text" id="ws-reflect" class="form-control" value="${escapeHtml(ws.reflectionQuestion)}">
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Plan' : 'Add Plan'}</button>
      </div>
    </form>
  `;
  openModal(isEdit ? "Edit Lesson Plan" : "Add Lesson Plan", html);

  document.getElementById("form-edit-workshop").addEventListener("submit", (e) => {
    e.preventDefault();
    ws.areaId = document.getElementById("ws-area").value;
    ws.title = document.getElementById("ws-title").value;
    ws.objective = document.getElementById("ws-obj").value;
    ws.introduction = document.getElementById("ws-intro").value;
    ws.practicalActivity = document.getElementById("ws-task").value;
    ws.materials = document.getElementById("ws-mat").value;
    ws.facilitationApproach = document.getElementById("ws-approach").value;
    ws.expectedOutcome = document.getElementById("ws-outcome").value;
    ws.reflectionQuestion = document.getElementById("ws-reflect").value;

    if (!isEdit) window.planData.workshops.push(ws);
    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.deleteWorkshop = function(wsId) {
  if (confirm("Delete this lesson plan?")) {
    window.planData.workshops = window.planData.workshops.filter(w => w.id !== wsId);
    savePlanData(true);
    renderAll();
  }
};

window.editExpenseModal = function(itemId) {
  const isEdit = !!itemId;
  const item = isEdit ? window.planData.budgetItems.find(b => b.id === itemId) : {
    id: "bg-" + Date.now(),
    description: "",
    category: "Stationery",
    quantity: 1,
    unitCost: 0,
    essential: true,
    status: "Estimated",
    notes: ""
  };

  const curr = getActiveCurrency();
  const unitVal = item.unitCost !== undefined ? item.unitCost : (item.unitCostGHS || 0);

  const html = `
    <form id="form-edit-expense">
      <div class="form-group">
        <label>Description</label>
        <input type="text" id="bg-desc" class="form-control" required value="${escapeHtml(item.description)}">
      </div>
      <div class="form-group">
        <label>Category</label>
        <select id="bg-cat" class="form-control">
          <option value="Transportation" ${item.category === 'Transportation' ? 'selected' : ''}>Transportation</option>
          <option value="Printing" ${item.category === 'Printing' ? 'selected' : ''}>Printing</option>
          <option value="Stationery" ${item.category === 'Stationery' ? 'selected' : ''}>Stationery</option>
          <option value="Data & Internet" ${item.category === 'Data & Internet' ? 'selected' : ''}>Data & Internet</option>
          <option value="Refreshments" ${item.category === 'Refreshments' ? 'selected' : ''}>Refreshments</option>
          <option value="Other" ${item.category === 'Other' ? 'selected' : ''}>Other</option>
        </select>
      </div>
      <div class="grid-2col">
        <div class="form-group">
          <label>Quantity</label>
          <input type="number" id="bg-qty" class="form-control" min="1" required value="${escapeHtml(item.quantity)}">
        </div>
        <div class="form-group">
          <label>Unit Cost (${escapeHtml(curr)})</label>
          <input type="number" id="bg-unit" class="form-control" min="0" step="0.5" required value="${escapeHtml(unitVal)}">
        </div>
      </div>
      <div class="form-group">
        <label>Priority</label>
        <select id="bg-essential" class="form-control">
          <option value="true" ${item.essential ? 'selected' : ''}>Essential Core Need</option>
          <option value="false" ${!item.essential ? 'selected' : ''}>Optional</option>
        </select>
      </div>
      <div class="form-group">
        <label>Status</label>
        <select id="bg-status" class="form-control">
          <option value="Estimated" ${item.status === 'Estimated' ? 'selected' : ''}>Estimated</option>
          <option value="Confirmed" ${item.status === 'Confirmed' ? 'selected' : ''}>Confirmed Quote</option>
          <option value="Purchased" ${item.status === 'Purchased' ? 'selected' : ''}>Purchased</option>
        </select>
      </div>
      <div class="form-group">
        <label>Notes</label>
        <input type="text" id="bg-notes" class="form-control" value="${escapeHtml(item.notes || '')}">
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Item' : 'Add Item'}</button>
      </div>
    </form>
  `;
  openModal(isEdit ? "Edit Expense Item" : "Add Expense Item", html);

  document.getElementById("form-edit-expense").addEventListener("submit", (e) => {
    e.preventDefault();
    item.description = document.getElementById("bg-desc").value;
    item.category = document.getElementById("bg-cat").value;
    item.quantity = Math.max(1, parseInt(document.getElementById("bg-qty").value) || 1);
    item.unitCost = Math.max(0, parseFloat(document.getElementById("bg-unit").value) || 0);
    item.unitCostGHS = item.unitCost;
    item.essential = document.getElementById("bg-essential").value === "true";
    item.status = document.getElementById("bg-status").value;
    item.notes = document.getElementById("bg-notes").value;

    if (!isEdit) window.planData.budgetItems.push(item);
    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.deleteExpense = function(itemId) {
  if (confirm("Delete expense item?")) {
    window.planData.budgetItems = window.planData.budgetItems.filter(b => b.id !== itemId);
    savePlanData(true);
    renderAll();
  }
};

window.toggleHandoverTask = function(taskId, isChecked) {
  const task = window.planData.handoverChecklist.find(t => t.id === taskId);
  if (task) {
    task.completed = isChecked;
    savePlanData(true);
    renderHandover();
  }
};

window.editAssessmentModal = function() {
  const a = window.planData.assessment;
  const html = `
    <form id="form-edit-assessment">
      <div class="form-group">
        <label>Baseline Participating Students</label>
        <input type="number" id="ass-base" class="form-control" value="${escapeHtml(a.baselineStudents)}">
      </div>
      <div class="form-group">
        <label>Final Participating Students</label>
        <input type="number" id="ass-final" class="form-control" value="${escapeHtml(a.finalStudents)}">
      </div>
      <div class="form-group">
        <label>Attendance Rate (%)</label>
        <input type="number" id="ass-att" class="form-control" min="0" max="100" value="${escapeHtml(a.attendanceRatePercent)}">
      </div>
      <div class="form-group">
        <label>Pre-Programme Skill Awareness (%)</label>
        <input type="number" id="ass-pre" class="form-control" min="0" max="100" value="${escapeHtml(a.preSkillAwarenessPercent)}">
      </div>
      <div class="form-group">
        <label>Post-Programme Skill Awareness (%)</label>
        <input type="number" id="ass-post" class="form-control" min="0" max="100" value="${escapeHtml(a.postSkillAwarenessPercent)}">
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Save Metrics</button>
      </div>
    </form>
  `;
  openModal("Update Aggregate Assessment Metrics", html);

  document.getElementById("form-edit-assessment").addEventListener("submit", (e) => {
    e.preventDefault();
    a.baselineStudents = parseInt(document.getElementById("ass-base").value) || 0;
    a.finalStudents = parseInt(document.getElementById("ass-final").value) || 0;
    a.attendanceRatePercent = parseInt(document.getElementById("ass-att").value) || 0;
    a.preSkillAwarenessPercent = parseInt(document.getElementById("ass-pre").value) || 0;
    a.postSkillAwarenessPercent = parseInt(document.getElementById("ass-post").value) || 0;

    savePlanData(true);
    renderAll();
    closeModal();
  });
};

window.editHandoverModal = function() {
  const s = window.planData.sustainability;
  const html = `
    <form id="form-edit-handover">
      <div class="form-group">
        <label>Target Handover Date</label>
        <input type="date" id="sus-date" class="form-control" value="${escapeHtml(s.targetHandoverDate)}">
      </div>
      <div class="form-group">
        <label>Partner Liaison Name</label>
        <input type="text" id="sus-teacher" class="form-control" value="${escapeHtml(s.partnerTeacherLiaison || s.cpaTeacherLiaison || '')}">
      </div>
      <div class="form-group">
        <label>Sustainability Recommendations</label>
        <textarea id="sus-recs" class="form-control" rows="3">${escapeHtml(s.recommendations)}</textarea>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Save Handover Details</button>
      </div>
    </form>
  `;
  openModal("Edit Handover & Sustainability", html);

  document.getElementById("form-edit-handover").addEventListener("submit", (e) => {
    e.preventDefault();
    s.targetHandoverDate = document.getElementById("sus-date").value;
    s.partnerTeacherLiaison = document.getElementById("sus-teacher").value;
    s.recommendations = document.getElementById("sus-recs").value;

    savePlanData(true);
    renderAll();
    closeModal();
  });
};

function bindPlanActions(container, id) {
  container.querySelectorAll("[data-plan-action]").forEach(control => {
    const isCheck = control.type === "checkbox";
    control.addEventListener(isCheck ? "change" : "click", () => {
      window[control.dataset.planAction](id, isCheck ? control.checked : undefined);
    });
  });
}

function listValues(value) {
  return Array.isArray(value) ? value.filter(v => typeof v === 'string' || typeof v === 'number') : [];
}

function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
