const userForm = document.getElementById("userForm");
const userRows = document.getElementById("userRows");
const userToast = document.getElementById("userToast");
const editingUserId = document.getElementById("editingUserId");
const userPassword = document.getElementById("userPassword");
const saveUserButton = document.getElementById("saveUserButton");
const cancelUserEdit = document.getElementById("cancelUserEdit");
let users = [];
let toastTimer;
let userPage = 1;
let userPageSize = 25;

document.querySelectorAll(".inventory-avatar, .inventory-top-avatar").forEach((avatar) => {
  avatar.textContent = avatar.textContent.trim().slice(0, 1).toUpperCase();
});

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = String(value ?? "");
  return element.innerHTML;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}

function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  userToast.textContent = message;
  userToast.classList.toggle("error", isError);
  userToast.hidden = false;
  toastTimer = window.setTimeout(() => { userToast.hidden = true; }, 4000);
}

function resetUserForm() {
  userForm.reset();
  editingUserId.value = "";
  userPassword.required = true;
  document.getElementById("userFormTitle").textContent = "Create user";
  saveUserButton.textContent = "Create user";
  cancelUserEdit.hidden = true;
}

function filteredUsers() {
  const search = document.getElementById("userSearch").value.trim().toLowerCase();
  const role = document.getElementById("userRoleFilter").value;
  const status = document.getElementById("userStatusFilter").value;
  const [sortField, sortDirection] = document.getElementById("userSort").value.split(":");
  return users.filter((user) =>
    (!search || [user.username, user.name, user.email].some((value) =>
      String(value || "").toLowerCase().includes(search))) &&
    (!role || user.role === role) &&
    (!status || user.account_status === status)
  ).sort((left, right) => {
    const comparison = String(left[sortField] || "").localeCompare(String(right[sortField] || ""), undefined, {
      numeric: true,
      sensitivity: "base",
    });
    return sortDirection === "DESC" ? -comparison : comparison;
  });
}

function renderUsers() {
  const visibleUsers = filteredUsers();
  const pageCount = Math.max(1, Math.ceil(visibleUsers.length / userPageSize));
  userPage = Math.min(userPage, pageCount);
  const start = (userPage - 1) * userPageSize;
  const pageUsers = visibleUsers.slice(start, start + userPageSize);
  document.getElementById("userCount").textContent = String(users.length);
  document.getElementById("userResults").textContent =
    `Showing ${visibleUsers.length ? start + 1 : 0}–${Math.min(start + userPageSize, visibleUsers.length)} of ${visibleUsers.length} matching accounts`;
  document.getElementById("userPageInfo").textContent = `Page ${userPage} of ${pageCount}`;
  document.getElementById("userPageNumber").value = String(userPage);
  document.getElementById("userPageNumber").max = String(pageCount);
  document.getElementById("userPrevious").disabled = userPage <= 1;
  document.getElementById("userNext").disabled = userPage >= pageCount;
  userRows.innerHTML = pageUsers.map((user) => {
    const statusClass = user.account_status === "active" ? "" : " inactive";
    return `<tr>
      <td>${escapeHtml(user.username)}</td>
      <td>${escapeHtml(user.name || "—")}</td>
      <td>${escapeHtml(user.email || "—")}</td>
      <td>${escapeHtml(user.role)}</td>
      <td><span class="inventory-badge${statusClass}">${escapeHtml(user.account_status)}</span></td>
      <td><div class="inventory-row-actions"><button type="button" class="inventory-edit" data-edit-user="${user.user_id}">Edit</button></div></td>
    </tr>`;
  }).join("") || '<tr><td class="inventory-table-message" colspan="6">No user accounts found.</td></tr>';
}

async function loadUsers() {
  const { users: loadedUsers } = await apiRequest("/api/admin/users");
  users = loadedUsers;
  userPage = 1;
  renderUsers();
}

["userSearch", "userRoleFilter", "userStatusFilter", "userSort"].forEach((id) => {
  document.getElementById(id).addEventListener(id === "userSearch" ? "input" : "change", () => {
    userPage = 1;
    renderUsers();
  });
});
document.getElementById("userPageSize").addEventListener("change", (event) => {
  userPageSize = Number(event.target.value) || 25;
  userPage = 1;
  renderUsers();
});
document.getElementById("clearUserFilters").addEventListener("click", () => {
  document.getElementById("userSearch").value = "";
  document.getElementById("userRoleFilter").value = "";
  document.getElementById("userStatusFilter").value = "";
  document.getElementById("userSort").value = "username:ASC";
  userPage = 1;
  renderUsers();
});
document.getElementById("userPrevious").addEventListener("click", () => {
  userPage = Math.max(1, userPage - 1);
  renderUsers();
});
document.getElementById("userNext").addEventListener("click", () => {
  userPage += 1;
  renderUsers();
});
document.getElementById("userGoPage").addEventListener("click", () => {
  userPage = Math.max(1, Number(document.getElementById("userPageNumber").value) || 1);
  renderUsers();
});

userRows.addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit-user]");
  if (!button) return;
  const user = users.find((item) => item.user_id === Number(button.dataset.editUser));
  if (!user) return;

  editingUserId.value = user.user_id;
  document.getElementById("userUsername").value = user.username;
  document.getElementById("userName").value = user.name || "";
  document.getElementById("userEmail").value = user.email || "";
  document.getElementById("userRole").value = user.role;
  document.getElementById("userStatus").value = user.account_status;
  userPassword.value = "";
  userPassword.required = false;
  document.getElementById("userFormTitle").textContent = "Edit user";
  saveUserButton.textContent = "Save changes";
  cancelUserEdit.hidden = false;
  userForm.scrollIntoView({ behavior: "smooth", block: "start" });
});

cancelUserEdit.addEventListener("click", resetUserForm);

userForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const userId = editingUserId.value;
  const body = {
    username: document.getElementById("userUsername").value.trim(),
    name: document.getElementById("userName").value.trim(),
    email: document.getElementById("userEmail").value.trim(),
    role: document.getElementById("userRole").value,
    account_status: document.getElementById("userStatus").value,
    password: userPassword.value,
  };

  try {
    const result = await apiRequest(userId ? `/api/admin/users/${userId}` : "/api/admin/users", {
      method: userId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    resetUserForm();
    try {
      await loadUsers();
      showToast(result.message || "User saved successfully.");
    } catch (error) {
      showToast(`User saved, but the list could not be refreshed: ${error.message}`, true);
    }
  } catch (error) {
    showToast(error.message, true);
  }
});

loadUsers().catch((error) => {
  userRows.innerHTML = `<tr><td class="inventory-table-message" colspan="6">${escapeHtml(error.message)}</td></tr>`;
  document.getElementById("userResults").textContent = "User accounts could not be loaded.";
  showToast(error.message, true);
});
