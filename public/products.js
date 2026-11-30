const rows = document.getElementById("productRows");
const searchInput = document.getElementById("productSearch");
const categoryFilter = document.getElementById("categoryFilter");
const statusFilter = document.getElementById("statusFilter");
const productModal = document.getElementById("productModal");
const productForm = document.getElementById("productForm");
const productToast = document.getElementById("productToast");
const imageInput = document.getElementById("productImage");
const imagePreview = document.getElementById("productImagePreview");
const imagePrompt = document.getElementById("productImagePrompt");
const imageHint = document.getElementById("productImageHint");
let products = [];
let categories = [];
let toastTimer;
let imagePreviewUrl;
let productPage = 1;
let productPageSize = 25;

const escapeHtml = (value) => {
  const element = document.createElement("div");
  element.textContent = String(value ?? "");
  return element.innerHTML;
};

const money = (value) => new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
}).format(Number(value || 0));

async function apiRequest(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}

function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  productToast.textContent = message;
  productToast.classList.toggle("error", isError);
  productToast.hidden = false;
  toastTimer = window.setTimeout(() => {
    productToast.hidden = true;
  }, 3500);
}

function filteredProducts() {
  const query = searchInput.value.trim().toLowerCase();
  const categoryId = categoryFilter.value;
  const status = statusFilter.value;
  const [sortField, sortDirection] = document.getElementById("productSort").value.split(":");
  return products.filter((product) => {
    const matchesQuery = !query || [
      product.product_name,
      product.sku,
      product.barcode,
      product.brand,
      product.category_name,
    ].some((value) => String(value || "").toLowerCase().includes(query));
    const matchesCategory = categoryId === "all" || String(product.category_id) === categoryId;
    const matchesStatus = status === "all" || String(Boolean(product.is_active)) === String(status === "active");
    return matchesQuery && matchesCategory && matchesStatus;
  }).sort((left, right) => {
    const a = left[sortField];
    const b = right[sortField];
    const comparison = typeof a === "number" || typeof b === "number"
      ? Number(a || 0) - Number(b || 0)
      : String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" });
    return sortDirection === "DESC" ? -comparison : comparison;
  });
}

function renderProducts() {
  const visibleProducts = filteredProducts();
  const pageCount = Math.max(1, Math.ceil(visibleProducts.length / productPageSize));
  productPage = Math.min(productPage, pageCount);
  const start = (productPage - 1) * productPageSize;
  const pageProducts = visibleProducts.slice(start, start + productPageSize);
  document.getElementById("totalProducts").textContent = String(products.length);
  document.getElementById("activeProducts").textContent =
    String(products.filter((product) => product.is_active).length);
  document.getElementById("outOfStockProducts").textContent =
    String(products.filter((product) => product.is_active && Number(product.stock_quantity) <= 0).length);
  document.getElementById("categoryCount").textContent = String(categories.length);
  document.getElementById("productCount").textContent = String(visibleProducts.length);
  document.getElementById("productPageInfo").textContent = `Page ${productPage} of ${pageCount}`;
  document.getElementById("productPageNumber").value = String(productPage);
  document.getElementById("productPageNumber").max = String(pageCount);
  document.getElementById("productPrevious").disabled = productPage <= 1;
  document.getElementById("productNext").disabled = productPage >= pageCount;

  if (!visibleProducts.length) {
    rows.innerHTML = '<tr><td class="inventory-table-message" colspan="8">No products match your filters.</td></tr>';
    document.getElementById("productResults").textContent = "";
    return;
  }

  rows.innerHTML = pageProducts.map((product) => {
    const image = product.image_url
      ? `<img src="${escapeHtml(product.image_url)}" alt="" loading="lazy"><span class="inventory-image-placeholder" hidden></span>`
      : `<span class="inventory-image-placeholder">${escapeHtml(product.product_name.trim().charAt(0).toUpperCase())}</span>`;
    const statusClass = product.is_active ? "" : " inactive";
    return `<tr>
      <td><div class="inventory-product-cell">${image}<span class="inventory-product-name"><strong>${escapeHtml(product.product_name)}</strong><span>${escapeHtml(product.brand || "No brand")}</span></span></div></td>
      <td>${escapeHtml(product.sku || "—")}<br><small>${escapeHtml(product.barcode || "No barcode")}</small></td>
      <td>${escapeHtml(product.category_name || "—")}</td>
      <td>${money(product.price)}</td>
      <td><span class="inventory-quantity">${escapeHtml(product.stock_quantity)} ${escapeHtml(product.unit)}</span></td>
      <td>${escapeHtml(product.expiry_date || "—")}</td>
      <td><span class="inventory-badge${statusClass}">${product.is_active ? "Active" : "Inactive"}</span></td>
      <td><div class="inventory-row-actions">
        <button type="button" class="inventory-edit" data-edit-product="${product.product_id}">Edit</button>
        <button type="button" class="delete-product" data-delete-product="${product.product_id}">${product.is_active ? "Archive" : "Delete"}</button>
      </div></td>
    </tr>`;
  }).join("");
  document.getElementById("productResults").textContent =
    `Showing ${visibleProducts.length ? start + 1 : 0}–${Math.min(start + productPageSize, visibleProducts.length)} of ${visibleProducts.length} matching products`;

  rows.querySelectorAll("img").forEach((imageElement) => {
    imageElement.addEventListener("error", () => {
      const placeholder = imageElement.nextElementSibling;
      if (placeholder) {
        placeholder.textContent = imageElement.alt.trim().charAt(0).toUpperCase() || "P";
        placeholder.hidden = false;
      }
      imageElement.remove();
    }, { once: true });
  });
}

function populateCategories(selectedId = "") {
  const options = categories.map((category) =>
    `<option value="${category.category_id}">${escapeHtml(category.category_name)}</option>`
  ).join("");
  categoryFilter.innerHTML = '<option value="all">All categories</option>' + options;
  document.getElementById("productCategory").innerHTML =
    '<option value="">Select a category</option>' + options;
  if (selectedId) document.getElementById("productCategory").value = String(selectedId);
}

async function loadProducts() {
  rows.innerHTML = '<tr><td class="inventory-table-message" colspan="8">Loading products…</td></tr>';
  try {
    const data = await apiRequest("/api/pos/products?include_out_of_stock=1&include_inactive=1");
    products = data.products || [];
    categories = data.categories || [];
    populateCategories(categoryFilter.value === "all" ? "" : categoryFilter.value);
    productPage = 1;
    renderProducts();
    return true;
  } catch (error) {
    rows.innerHTML = `<tr><td class="inventory-table-message" colspan="8">${escapeHtml(error.message)}</td></tr>`;
    showToast(error.message, true);
    return false;
  }
}

function clearImagePreview() {
  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  imagePreviewUrl = null;
  imagePreview.removeAttribute("src");
  imagePreview.hidden = true;
  imagePrompt.hidden = false;
  imageHint.hidden = true;
  imageInput.value = "";
}

function setImagePreview(source) {
  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  imagePreviewUrl = source.startsWith("blob:") ? source : null;
  imagePreview.src = source;
  imagePreview.hidden = false;
  imagePrompt.hidden = true;
  imageHint.hidden = false;
}

function openProductForm(product = null) {
  productForm.reset();
  document.getElementById("productId").value = product?.product_id || "";
  document.getElementById("productModalTitle").textContent = product ? "Edit product" : "Add product";
  document.getElementById("saveProductButton").textContent = product ? "Save changes" : "Add product";
  if (product) {
    document.getElementById("productName").value = product.product_name;
    document.getElementById("productSku").value = product.sku || "";
    document.getElementById("productBarcode").value = product.barcode || "";
    document.getElementById("productBrand").value = product.brand || "";
    document.getElementById("productUnit").value = product.unit || "pcs";
    document.getElementById("productCategory").value = String(product.category_id);
    document.getElementById("productPrice").value = product.price;
    document.getElementById("productStock").value = product.stock_quantity;
    document.getElementById("productExpiry").value = product.expiry_date || "";
    document.getElementById("productStatus").value = String(product.is_active);
    if (product.image_url) setImagePreview(product.image_url);
  }
  productModal.hidden = false;
  document.getElementById("productName").focus();
}

function closeProductForm() {
  productModal.hidden = true;
  productForm.reset();
  clearImagePreview();
}

document.getElementById("openProductForm").addEventListener("click", () => openProductForm());
document.getElementById("closeProductModal").addEventListener("click", closeProductForm);
document.getElementById("cancelProductForm").addEventListener("click", closeProductForm);
productModal.addEventListener("click", (event) => {
  if (event.target === productModal) closeProductForm();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !productModal.hidden) closeProductForm();
});

imageInput.addEventListener("change", () => {
  const file = imageInput.files[0];
  if (file) setImagePreview(URL.createObjectURL(file));
});

searchInput.addEventListener("input", () => { productPage = 1; renderProducts(); });
categoryFilter.addEventListener("change", () => { productPage = 1; renderProducts(); });
statusFilter.addEventListener("change", () => { productPage = 1; renderProducts(); });
document.getElementById("productSort").addEventListener("change", () => { productPage = 1; renderProducts(); });
document.getElementById("productPageSize").addEventListener("change", (event) => {
  productPageSize = Number(event.target.value) || 25;
  productPage = 1;
  renderProducts();
});
document.getElementById("resetFilters").addEventListener("click", () => {
  searchInput.value = "";
  categoryFilter.value = "all";
  statusFilter.value = "all";
  document.getElementById("productSort").value = "product_name:ASC";
  productPage = 1;
  renderProducts();
});
document.getElementById("productPrevious").addEventListener("click", () => {
  productPage = Math.max(1, productPage - 1);
  renderProducts();
});
document.getElementById("productNext").addEventListener("click", () => {
  productPage += 1;
  renderProducts();
});
document.getElementById("productGoPage").addEventListener("click", () => {
  productPage = Math.max(1, Number(document.getElementById("productPageNumber").value) || 1);
  renderProducts();
});

rows.addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-product]");
  const deleteButton = event.target.closest("[data-delete-product]");
  if (editButton) {
    const product = products.find((item) => item.product_id === Number(editButton.dataset.editProduct));
    if (product) openProductForm(product);
    return;
  }
  if (!deleteButton) return;

  const product = products.find((item) => item.product_id === Number(deleteButton.dataset.deleteProduct));
  const action = product?.is_active ? "archive" : "delete";
  if (!window.confirm(`Are you sure you want to ${action} this product?`)) return;
  try {
    const result = await apiRequest(`/api/pos/products/${deleteButton.dataset.deleteProduct}`, { method: "DELETE" });
    if (await loadProducts()) showToast(result.message || "Product updated");
  } catch (error) {
    showToast(error.message, true);
  }
});

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const productId = document.getElementById("productId").value;
  const formData = new FormData(productForm);
  formData.set("is_active", document.getElementById("productStatus").value);
  const submitButton = document.getElementById("saveProductButton");
  submitButton.disabled = true;
  try {
    const result = await apiRequest(
      productId ? `/api/pos/products/${productId}` : "/api/pos/products",
      { method: productId ? "PUT" : "POST", body: formData }
    );
    closeProductForm();
    if (await loadProducts()) showToast(result.message || "Product saved");
  } catch (error) {
    showToast(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelectorAll(".inventory-avatar, .inventory-top-avatar").forEach((avatar) => {
  avatar.textContent = avatar.textContent.trim().slice(0, 1).toUpperCase();
});

loadProducts();
