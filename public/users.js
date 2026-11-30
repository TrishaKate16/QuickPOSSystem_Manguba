const userForm = document.getElementById("userForm");
const userRows = document.getElementById("userRows");
const userToast = document.getElementById("userToast");
const editingUserId = document.getElementById("editingUserId");
const userPassword = document.getElementById("userPassword");
const saveUserButton = document.getElementById("saveUserButton");
const cancelUserEdit = document.getElementById("cancelUserEdit");
let users = [];
let toastTimer;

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

async function loadUsers() {
  const { users: loadedUsers } = await apiRequest("/api/admin/users");
  users = loadedUsers;
  document.getElementById("userCount").textContent = users.length;
  document.getElementById("userResults").textContent =
    `Showing ${users.length} user account${users.length === 1 ? "" : "s"}`;
  userRows.innerHTML = users.map((user) => {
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
