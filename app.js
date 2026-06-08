const DB_NAME = "coaching-management-db";
const DB_VERSION = 2;
const MONTH_FORMATTER = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" });
const CURRENCY = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

let db;
let students = [];
let payments = [];
let notices = [];
let assignments = [];
let settings = { coachingName: "My Coaching Center", teacherPin: "1234", darkMode: false };
let loggedInStudentId = "";
let teacherLoggedIn = false;
let activeRole = "student";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const storeNames = {
  students: "students",
  payments: "payments",
  notices: "notices",
  assignments: "assignments",
  settings: "settings",
};

document.addEventListener("DOMContentLoaded", async () => {
  db = await openDatabase();
  await loadAllData();
  seedMonthSelectors();
  bindEvents();
  applyTheme();
  updateRoleUI();
  renderAll();
});

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      Object.values(storeNames).forEach((storeName) => {
        if (!database.objectStoreNames.contains(storeName)) {
          database.createObjectStore(storeName, { keyPath: storeName === storeNames.settings ? "key" : "id" });
        }
      });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transaction(storeName, mode = "readonly") {
  return db.transaction(storeName, mode).objectStore(storeName);
}

function getAll(storeName) {
  return new Promise((resolve, reject) => {
    const request = transaction(storeName).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function put(storeName, value) {
  return new Promise((resolve, reject) => {
    const request = transaction(storeName, "readwrite").put(value);
    request.onsuccess = () => resolve(value);
    request.onerror = () => reject(request.error);
  });
}

function remove(storeName, key) {
  return new Promise((resolve, reject) => {
    const request = transaction(storeName, "readwrite").delete(key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function loadAllData() {
  students = (await getAll(storeNames.students)).sort((a, b) => a.name.localeCompare(b.name));
  payments = (await getAll(storeNames.payments)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  notices = (await getAll(storeNames.notices)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  assignments = (await getAll(storeNames.assignments)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const savedSettings = await getAll(storeNames.settings);
  settings = savedSettings.reduce((acc, row) => ({ ...acc, [row.key]: row.value }), settings);
  settings.darkMode = settings.darkMode === true || settings.darkMode === "true";
  $("#coachingName").value = settings.coachingName || "";
  $("#teacherPinSetting").value = settings.teacherPin || "1234";
}

function bindEvents() {
  $$(".nav-tab").forEach((button) => button.addEventListener("click", () => switchTab(button.dataset.tab)));
  $("#studentPortalTab").addEventListener("click", () => switchRole("student"));
  $("#teacherPortalTab").addEventListener("click", () => switchRole("teacher"));
  $("#darkModeToggle").addEventListener("click", toggleDarkMode);

  $("#openStudentForm").addEventListener("click", () => openStudentDialog());
  $("#closeStudentDialog").addEventListener("click", closeStudentDialog);
  $("#cancelStudent").addEventListener("click", closeStudentDialog);
  $("#studentForm").addEventListener("submit", saveStudent);
  $("#feeForm").addEventListener("submit", collectFee);
  $("#studentLoginForm").addEventListener("submit", studentLogin);
  $("#teacherLoginForm").addEventListener("submit", teacherLogin);
  $("#noticeForm").addEventListener("submit", saveNotice);
  $("#assignmentForm").addEventListener("submit", saveAssignment);
  $("#feeStudent").addEventListener("change", prefillFeeAmount);
  $("#studentSearch").addEventListener("input", renderStudents);
  $("#classFilter").addEventListener("change", renderStudents);
  $("#dashboardMonth").addEventListener("change", renderAll);
  $("#feeMonth").addEventListener("change", renderPayments);
  $("#exportData").addEventListener("click", exportData);
  $("#importData").addEventListener("change", importData);
  $("#saveSettings").addEventListener("click", saveSettings);
}

function seedMonthSelectors() {
  const months = [];
  const now = new Date();
  for (let offset = -6; offset <= 6; offset += 1) {
    const date = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    months.push({ value: monthKey(date), label: MONTH_FORMATTER.format(date) });
  }
  ["#dashboardMonth", "#feeMonth"].forEach((selector) => {
    const select = $(selector);
    select.innerHTML = months.map((month) => `<option value="${month.value}">${month.label}</option>`).join("");
    select.value = monthKey(now);
  });
  $("#feeDate").value = new Date().toISOString().slice(0, 10);
}

function switchRole(role) {
  activeRole = role;
  updateRoleUI();
  switchTab(role === "student" ? "login" : teacherLoggedIn ? "dashboard" : "teacherLogin");
}

function updateRoleUI() {
  document.body.dataset.role = activeRole;
  document.body.classList.toggle("teacher-locked", !teacherLoggedIn);
  $("#studentPortalTab").classList.toggle("active", activeRole === "student");
  $("#teacherPortalTab").classList.toggle("active", activeRole === "teacher");
}

function switchTab(tab) {
  if (["dashboard", "students", "fees", "teacherContent", "backup"].includes(tab) && !teacherLoggedIn) {
    tab = "teacherLogin";
  }
  $$(".nav-tab").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
  $$(".tab-panel").forEach((panel) => panel.classList.toggle("active", panel.id === `${tab}Panel`));
  $("#sectionTitle").textContent = {
    login: "Student Login",
    studentNotices: "Student Notices",
    studentAssignments: "Student Assignments",
    teacherLogin: "Teacher Login",
    teacherContent: "Notices & Assignments",
  }[tab] || tab.charAt(0).toUpperCase() + tab.slice(1);
}

function renderAll() {
  renderDashboard();
  renderStudents();
  renderFeeForm();
  renderPayments();
  renderContentLists();
  renderStudentPortal();
}

function renderDashboard() {
  const selectedMonth = $("#dashboardMonth").value;
  const monthPayments = payments.filter((payment) => payment.month === selectedMonth);
  const collected = monthPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const dueRows = getDues(selectedMonth);
  const pending = dueRows.reduce((sum, row) => sum + row.due, 0);
  const totalExpected = collected + pending;
  const collectionPercent = totalExpected ? Math.round((collected / totalExpected) * 100) : 0;

  $("#studentCount").textContent = students.length;
  $("#monthCollected").textContent = formatCurrency(collected);
  $("#monthPending").textContent = formatCurrency(pending);
  $("#receiptCount").textContent = payments.length;
  $("#collectionDonut").style.background = `conic-gradient(var(--primary) ${collectionPercent * 3.6}deg, var(--line) 0deg)`;
  $("#collectionPercent").textContent = `${collectionPercent}%`;
  $("#collectedBar").style.width = `${collectionPercent}%`;
  $("#pendingBar").style.width = `${100 - collectionPercent}%`;
  $("#barCollectedText").textContent = formatCurrency(collected);
  $("#barPendingText").textContent = formatCurrency(pending);

  $("#dueTable").innerHTML = dueRows.length
    ? dueRows.map((row) => `
      <tr>
        <td>${escapeHtml(row.student.name)}</td>
        <td>${escapeHtml(row.student.className)}</td>
        <td>${formatCurrency(row.due)}</td>
        <td><button class="ghost-action" type="button" data-remind="${row.student.id}">Remind</button></td>
      </tr>
    `).join("")
    : `<tr><td colspan="4" class="empty">No pending fees for this month.</td></tr>`;

  $("#recentReceipts").innerHTML = payments.slice(0, 5).length
    ? payments.slice(0, 5).map((payment) => {
      const student = findStudent(payment.studentId);
      return `<article class="receipt-item"><strong>${escapeHtml(student?.name || "Deleted student")} - ${formatCurrency(payment.amount)}</strong><span>${escapeHtml(payment.receiptNo)} for ${formatMonth(payment.month)}</span></article>`;
    }).join("")
    : `<p class="empty">No receipts yet.</p>`;

  $$("[data-remind]").forEach((button) => button.addEventListener("click", () => openReminder(button.dataset.remind, selectedMonth)));
}

function renderStudents() {
  const search = $("#studentSearch").value.trim().toLowerCase();
  const classFilter = $("#classFilter").value;
  const classes = [...new Set(students.map((student) => student.className).filter(Boolean))].sort();
  $("#classFilter").innerHTML = `<option value="">All classes</option>${classes.map((className) => `<option value="${escapeAttr(className)}">${escapeHtml(className)}</option>`).join("")}`;
  $("#classFilter").value = classFilter;

  const filtered = students.filter((student) => {
    const haystack = `${student.name} ${student.phone} ${student.className}`.toLowerCase();
    return (!search || haystack.includes(search)) && (!classFilter || student.className === classFilter);
  });

  $("#studentGrid").innerHTML = filtered.length
    ? filtered.map((student) => `
      <article class="student-card">
        <header><div><h3>${escapeHtml(student.name)}</h3><p>${escapeHtml(student.phone)}</p></div><span class="tag">${escapeHtml(student.className)}</span></header>
        <p>Monthly fee: <strong>${formatCurrency(student.monthlyFees)}</strong></p>
        <p>Login PIN: <strong>${escapeHtml(student.loginPin || defaultPin(student.phone))}</strong></p>
        ${student.guardianName ? `<p>Guardian: ${escapeHtml(student.guardianName)}</p>` : ""}
        ${student.notes ? `<p>${escapeHtml(student.notes)}</p>` : ""}
        <div class="card-actions">
          <button class="secondary-action" type="button" data-edit="${student.id}">Edit</button>
          <button class="ghost-action" type="button" data-student-remind="${student.id}">Remind</button>
          <button class="danger-action" type="button" data-delete="${student.id}">Delete</button>
        </div>
      </article>
    `).join("")
    : `<p class="empty">No students found.</p>`;

  $$("[data-edit]").forEach((button) => button.addEventListener("click", () => openStudentDialog(button.dataset.edit)));
  $$("[data-student-remind]").forEach((button) => button.addEventListener("click", () => openReminder(button.dataset.studentRemind, $("#dashboardMonth").value)));
  $$("[data-delete]").forEach((button) => button.addEventListener("click", () => deleteStudent(button.dataset.delete)));
}

function renderFeeForm() {
  $("#feeStudent").innerHTML = students.length
    ? students.map((student) => `<option value="${student.id}">${escapeHtml(student.name)} - ${escapeHtml(student.className)}</option>`).join("")
    : `<option value="">Add a student first</option>`;
  prefillFeeAmount();
}

function renderPayments() {
  const selectedMonth = $("#feeMonth").value;
  const monthPayments = payments.filter((payment) => payment.month === selectedMonth);
  $("#paymentTable").innerHTML = monthPayments.length
    ? monthPayments.map((payment) => {
      const student = findStudent(payment.studentId);
      return `
        <tr>
          <td>${escapeHtml(student?.name || "Deleted student")}</td>
          <td>${formatMonth(payment.month)}</td>
          <td>${formatCurrency(payment.amount)}</td>
          <td>${escapeHtml(payment.date)}</td>
          <td>${escapeHtml(payment.receiptNo)}</td>
          <td class="row-actions"><button class="ghost-action" type="button" data-receipt="${payment.id}">WhatsApp</button><button class="danger-action" type="button" data-delete-payment="${payment.id}">Delete</button></td>
        </tr>
      `;
    }).join("")
    : `<tr><td colspan="6" class="empty">No fee collections for ${formatMonth(selectedMonth)}.</td></tr>`;

  $$("[data-receipt]").forEach((button) => button.addEventListener("click", () => openReceipt(button.dataset.receipt)));
  $$("[data-delete-payment]").forEach((button) => button.addEventListener("click", () => deletePayment(button.dataset.deletePayment)));
}

function renderContentLists() {
  const student = findStudent(loggedInStudentId);
  const visibleNotices = filterForStudent(notices, student);
  const visibleAssignments = filterForStudent(assignments, student);
  $("#studentNoticeList").innerHTML = renderNoticeCards(visibleNotices, false);
  $("#teacherNoticeList").innerHTML = renderNoticeCards(notices, true);
  $("#studentAssignmentList").innerHTML = renderAssignmentCards(visibleAssignments, false);
  $("#teacherAssignmentList").innerHTML = renderAssignmentCards(assignments, true);

  $$("[data-delete-notice]").forEach((button) => button.addEventListener("click", () => deleteNotice(button.dataset.deleteNotice)));
  $$("[data-delete-assignment]").forEach((button) => button.addEventListener("click", () => deleteAssignment(button.dataset.deleteAssignment)));
}

function renderNoticeCards(items, canEdit) {
  return items.length ? items.map((notice) => `
    <article class="content-card notice-card">
      <span class="tag">${escapeHtml(notice.className || "All classes")}</span>
      <h3>${escapeHtml(notice.title)}</h3>
      <p>${escapeHtml(notice.body)}</p>
      <small>${formatDateTime(notice.createdAt)}</small>
      ${canEdit ? `<div class="card-actions"><button class="danger-action" type="button" data-delete-notice="${notice.id}">Delete</button></div>` : ""}
    </article>
  `).join("") : `<p class="empty">No notices available.</p>`;
}

function renderAssignmentCards(items, canEdit) {
  return items.length ? items.map((assignment) => `
    <article class="content-card assignment-card">
      <span class="tag">${escapeHtml(assignment.className || "All classes")}</span>
      <h3>${escapeHtml(assignment.title)}</h3>
      ${assignment.body ? `<p>${escapeHtml(assignment.body)}</p>` : ""}
      <small>${assignment.dueDate ? `Due: ${escapeHtml(assignment.dueDate)}` : "No due date"} - ${formatDateTime(assignment.createdAt)}</small>
      ${assignment.fileData ? `<a class="secondary-action file-link" href="${assignment.fileData}" download="${escapeAttr(assignment.fileName || "assignment")}">Download ${escapeHtml(assignment.fileName || "file")}</a>` : ""}
      ${canEdit ? `<div class="card-actions"><button class="danger-action" type="button" data-delete-assignment="${assignment.id}">Delete</button></div>` : ""}
    </article>
  `).join("") : `<p class="empty">No assignments available.</p>`;
}

function filterForStudent(items, student) {
  if (!student) return [];
  return items.filter((item) => !item.className || item.className.toLowerCase() === "all" || item.className.toLowerCase() === student.className.toLowerCase());
}

function openStudentDialog(studentId = "") {
  const student = studentId ? findStudent(studentId) : null;
  $("#studentFormTitle").textContent = student ? "Edit Student" : "Add Student";
  $("#studentId").value = student?.id || "";
  $("#studentName").value = student?.name || "";
  $("#studentPhone").value = student?.phone || "";
  $("#studentClass").value = student?.className || "";
  $("#studentFees").value = student?.monthlyFees || "";
  $("#studentPin").value = student?.loginPin || "";
  $("#guardianName").value = student?.guardianName || "";
  $("#studentNotes").value = student?.notes || "";
  $("#studentDialog").showModal();
  $("#studentName").focus();
}

function closeStudentDialog() {
  $("#studentDialog").close();
}

async function saveStudent(event) {
  event.preventDefault();
  if (!teacherLoggedIn) return showToast("Teacher login required.");
  const id = $("#studentId").value || crypto.randomUUID();
  const student = {
    id,
    name: $("#studentName").value.trim(),
    phone: $("#studentPhone").value.trim(),
    className: $("#studentClass").value.trim(),
    monthlyFees: Number($("#studentFees").value || 0),
    loginPin: $("#studentPin").value.trim() || defaultPin($("#studentPhone").value),
    guardianName: $("#guardianName").value.trim(),
    notes: $("#studentNotes").value.trim(),
    updatedAt: new Date().toISOString(),
    createdAt: findStudent(id)?.createdAt || new Date().toISOString(),
  };
  await put(storeNames.students, student);
  closeStudentDialog();
  await loadAllData();
  renderAll();
  showToast("Student saved.");
}

function studentLogin(event) {
  event.preventDefault();
  const phone = normalizePhone($("#loginPhone").value);
  const pin = $("#loginPin").value.trim();
  const student = students.find((row) => normalizePhone(row.phone) === phone && (row.loginPin || defaultPin(row.phone)) === pin);
  if (!student) {
    loggedInStudentId = "";
    renderStudentPortal("Login failed. Check phone number and PIN.");
    renderContentLists();
    return;
  }
  loggedInStudentId = student.id;
  renderAll();
  showToast(`Welcome, ${student.name}.`);
}

function teacherLogin(event) {
  event.preventDefault();
  if ($("#teacherPin").value.trim() !== String(settings.teacherPin || "1234")) {
    showToast("Teacher PIN is incorrect.");
    return;
  }
  teacherLoggedIn = true;
  activeRole = "teacher";
  $("#teacherPin").value = "";
  updateRoleUI();
  switchTab("dashboard");
  showToast("Teacher dashboard unlocked.");
}

async function collectFee(event) {
  event.preventDefault();
  if (!teacherLoggedIn) return showToast("Teacher login required.");
  const studentId = $("#feeStudent").value;
  const student = findStudent(studentId);
  if (!student) return showToast("Add a student before collecting fees.");
  const payment = {
    id: crypto.randomUUID(),
    studentId,
    month: $("#feeMonth").value,
    amount: Number($("#feeAmount").value || 0),
    date: $("#feeDate").value,
    mode: $("#feeMode").value,
    notes: $("#feeNotes").value.trim(),
    receiptNo: createReceiptNo(),
    createdAt: new Date().toISOString(),
  };
  await put(storeNames.payments, payment);
  $("#feeNotes").value = "";
  await loadAllData();
  renderAll();
  showToast("Fee collected and receipt created.");
  openReceipt(payment.id);
}

async function saveNotice(event) {
  event.preventDefault();
  if (!teacherLoggedIn) return showToast("Teacher login required.");
  const notice = {
    id: $("#noticeId").value || crypto.randomUUID(),
    title: $("#noticeTitle").value.trim(),
    body: $("#noticeBody").value.trim(),
    className: $("#noticeClass").value.trim() || "All",
    createdAt: new Date().toISOString(),
  };
  await put(storeNames.notices, notice);
  $("#noticeForm").reset();
  await loadAllData();
  renderContentLists();
  showToast("Notice published.");
}

async function saveAssignment(event) {
  event.preventDefault();
  if (!teacherLoggedIn) return showToast("Teacher login required.");
  const file = $("#assignmentFile").files?.[0];
  const assignment = {
    id: $("#assignmentId").value || crypto.randomUUID(),
    title: $("#assignmentTitle").value.trim(),
    className: $("#assignmentClass").value.trim() || "All",
    dueDate: $("#assignmentDueDate").value,
    body: $("#assignmentBody").value.trim(),
    fileName: file?.name || "",
    fileType: file?.type || "",
    fileData: file ? await readFileAsDataUrl(file) : "",
    createdAt: new Date().toISOString(),
  };
  await put(storeNames.assignments, assignment);
  $("#assignmentForm").reset();
  await loadAllData();
  renderContentLists();
  showToast("Assignment saved.");
}

async function deleteNotice(noticeId) {
  if (!confirm("Delete this notice?")) return;
  await remove(storeNames.notices, noticeId);
  await loadAllData();
  renderContentLists();
  showToast("Notice deleted.");
}

async function deleteAssignment(assignmentId) {
  if (!confirm("Delete this assignment?")) return;
  await remove(storeNames.assignments, assignmentId);
  await loadAllData();
  renderContentLists();
  showToast("Assignment deleted.");
}

function prefillFeeAmount() {
  const student = findStudent($("#feeStudent").value);
  $("#feeAmount").value = student?.monthlyFees || "";
}

async function deleteStudent(studentId) {
  if (!confirm("Delete this student? Existing payment records will stay for reference.")) return;
  await remove(storeNames.students, studentId);
  await loadAllData();
  renderAll();
  showToast("Student deleted.");
}

async function deletePayment(paymentId) {
  if (!confirm("Delete this fee receipt?")) return;
  await remove(storeNames.payments, paymentId);
  await loadAllData();
  renderAll();
  showToast("Receipt deleted.");
}

async function saveSettings() {
  settings.coachingName = $("#coachingName").value.trim() || "My Coaching Center";
  settings.teacherPin = $("#teacherPinSetting").value.trim() || "1234";
  await put(storeNames.settings, { key: "coachingName", value: settings.coachingName });
  await put(storeNames.settings, { key: "teacherPin", value: settings.teacherPin });
  showToast("Settings saved.");
}

function getDues(month) {
  return students.map((student) => {
    const paid = payments
      .filter((payment) => payment.studentId === student.id && payment.month === month)
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    return { student, due: Math.max(Number(student.monthlyFees || 0) - paid, 0) };
  }).filter((row) => row.due > 0);
}

function openReminder(studentId, month) {
  const student = findStudent(studentId);
  if (!student) return;
  const due = getDues(month).find((row) => row.student.id === studentId)?.due || student.monthlyFees;
  const message = `Hello ${student.name}, this is a reminder that ${formatCurrency(due)} fee is pending for ${formatMonth(month)} at ${settings.coachingName}. Please pay at your earliest convenience.`;
  openWhatsApp(student.phone, message);
}

function openReceipt(paymentId) {
  const payment = payments.find((row) => row.id === paymentId);
  const student = payment ? findStudent(payment.studentId) : null;
  if (!payment || !student) return showToast("Receipt student record was not found.");
  const message = `Receipt ${payment.receiptNo}\n${settings.coachingName}\nStudent: ${student.name}\nClass: ${student.className}\nMonth: ${formatMonth(payment.month)}\nAmount received: ${formatCurrency(payment.amount)}\nDate: ${payment.date}\nMode: ${payment.mode}\nThank you.`;
  openWhatsApp(student.phone, message);
}

function openWhatsApp(phone, message) {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) return showToast("Student phone number is missing.");
  window.open(`https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`, "_blank", "noopener");
}

function renderStudentPortal(message = "") {
  const container = $("#studentPortal");
  if (!loggedInStudentId) {
    container.innerHTML = `<p class="empty">${escapeHtml(message || "Student details will appear here after login.")}</p>`;
    return;
  }
  const student = findStudent(loggedInStudentId);
  if (!student) {
    loggedInStudentId = "";
    container.innerHTML = `<p class="empty">Student record was not found.</p>`;
    return;
  }
  const currentMonth = $("#dashboardMonth").value || monthKey(new Date());
  const studentPayments = payments.filter((payment) => payment.studentId === student.id);
  const paidThisMonth = studentPayments
    .filter((payment) => payment.month === currentMonth)
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const pendingThisMonth = Math.max(Number(student.monthlyFees || 0) - paidThisMonth, 0);
  const visibleNotices = filterForStudent(notices, student).slice(0, 3);
  const visibleAssignments = filterForStudent(assignments, student).slice(0, 3);

  container.innerHTML = `
    <div class="portal-cover">
      <div><span class="tag">Read only</span><h3>${escapeHtml(student.name)}</h3><p>${escapeHtml(student.className)}</p></div>
      <strong>${pendingThisMonth ? "Payment pending" : "Paid"}</strong>
    </div>
    <div class="portal-row">
      <div><span>Phone</span><strong>${escapeHtml(student.phone)}</strong></div>
      <div><span>Monthly fee</span><strong>${formatCurrency(student.monthlyFees)}</strong></div>
    </div>
    <div class="portal-grid">
      <div class="portal-stat"><span>Paid this month</span><strong>${formatCurrency(paidThisMonth)}</strong></div>
      <div class="portal-stat"><span>Pending</span><strong>${formatCurrency(pendingThisMonth)}</strong></div>
      <div class="portal-stat"><span>Total receipts</span><strong>${studentPayments.length}</strong></div>
    </div>
    <h3>Recent Notices</h3>
    <div class="mini-list">${visibleNotices.length ? visibleNotices.map((notice) => `<p><strong>${escapeHtml(notice.title)}</strong><span>${escapeHtml(notice.className)}</span></p>`).join("") : `<p class="empty">No notices yet.</p>`}</div>
    <h3>Assignments</h3>
    <div class="mini-list">${visibleAssignments.length ? visibleAssignments.map((assignment) => `<p><strong>${escapeHtml(assignment.title)}</strong><span>${assignment.dueDate ? `Due ${escapeHtml(assignment.dueDate)}` : "No due date"}</span></p>`).join("") : `<p class="empty">No assignments yet.</p>`}</div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Month</th><th>Amount</th><th>Date</th><th>Mode</th><th>Receipt</th></tr></thead>
        <tbody>${studentPayments.length ? studentPayments.map((payment) => `<tr><td>${formatMonth(payment.month)}</td><td>${formatCurrency(payment.amount)}</td><td>${escapeHtml(payment.date)}</td><td>${escapeHtml(payment.mode)}</td><td>${escapeHtml(payment.receiptNo)}</td></tr>`).join("") : `<tr><td colspan="5" class="empty">No receipts found.</td></tr>`}</tbody>
      </table>
    </div>
  `;
}

function exportData() {
  const payload = { exportedAt: new Date().toISOString(), students, payments, notices, assignments, settings };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `coaching-manager-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function importData(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const payload = JSON.parse(await file.text());
  if (!Array.isArray(payload.students) || !Array.isArray(payload.payments)) return showToast("This backup file is not valid.");
  for (const student of payload.students) await put(storeNames.students, student);
  for (const payment of payload.payments) await put(storeNames.payments, payment);
  for (const notice of payload.notices || []) await put(storeNames.notices, notice);
  for (const assignment of payload.assignments || []) await put(storeNames.assignments, assignment);
  if (payload.settings) {
    for (const [key, value] of Object.entries(payload.settings)) await put(storeNames.settings, { key, value });
  }
  await loadAllData();
  renderAll();
  showToast("Backup imported.");
  event.target.value = "";
}

function toggleDarkMode() {
  settings.darkMode = !settings.darkMode;
  applyTheme();
  put(storeNames.settings, { key: "darkMode", value: settings.darkMode });
}

function applyTheme() {
  document.body.classList.toggle("dark-mode", Boolean(settings.darkMode));
  $("#darkModeToggle").textContent = settings.darkMode ? "Light mode" : "Dark mode";
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function findStudent(studentId) {
  return students.find((student) => student.id === studentId);
}

function normalizePhone(phone = "") {
  return String(phone).replace(/\D/g, "");
}

function defaultPin(phone = "") {
  const normalized = normalizePhone(phone);
  return normalized.slice(-4) || "0000";
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonth(value) {
  const [year, month] = value.split("-").map(Number);
  return MONTH_FORMATTER.format(new Date(year, month - 1, 1));
}

function formatCurrency(value) {
  return `Rs ${Number(value || 0).toLocaleString("en-IN")}`;
}

function formatDateTime(value) {
  return new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function createReceiptNo() {
  return `RCPT-${new Date().getFullYear()}-${String(payments.length + 1).padStart(4, "0")}`;
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2400);
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value = "") {
  return escapeHtml(value).replaceAll("`", "&#096;");
}
