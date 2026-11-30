const productGrid = document.getElementById("productGrid");
const productSearch = document.getElementById("productSearch");
const addSearchResultButton = document.getElementById("addSearchResult");
const categoryFilter = document.getElementById("categoryFilter");
const cartItems = document.getElementById("cartItems") || document.getElementById("customerCartItems");
const cartCount = document.getElementById("cartCount");
const customerCartCount = document.getElementById("customerCartCount");
const subtotalAmount = document.getElementById("subtotalAmount");
const totalAmount = document.getElementById("totalAmount") || document.getElementById("customerCartTotal");
const paymentAmount = document.getElementById("paymentAmount");
const changeAmount = document.getElementById("changeAmount");
const checkoutButton = document.getElementById("checkoutButton");
const receiptOverlay = document.getElementById("receiptOverlay");
const receiptContent = document.getElementById("receiptContent");
const customerCartDrawer = document.getElementById("customerCartDrawer");
const customerCartBackdrop = document.getElementById("customerCartBackdrop");
const customerCartToggle = document.getElementById("customerCartToggle");
const clearCustomerCart = document.getElementById("clearCustomerCart");
const customerPurchaseButton = document.getElementById("customerPurchaseButton");
const customerPurchaseStatus = document.getElementById("customerPurchaseStatus");
const purchaseRequestsOverlay = document.getElementById("purchaseRequestsOverlay");
const purchaseRequestsList = document.getElementById("purchaseRequestsList");
const purchaseRequestCount = document.getElementById("purchaseRequestCount");
const isAdmin = document.body.dataset.admin === "true";
const isCashier = document.body.dataset.role === "Cashier";
const isStaff = document.body.dataset.role === "Staff";
const isCustomer = document.body.dataset.role === "Customer";
const canAddProductsToCart = isCashier || isCustomer;
const canManageCart = isCashier;

document.querySelectorAll(".inventory-avatar, .inventory-top-avatar").forEach((avatar) => {
  avatar.textContent = avatar.textContent.trim().slice(0, 1).toUpperCase();
});

document.querySelectorAll(".pos-notice").forEach((notice) => {
  window.setTimeout(() => {
    notice.classList.add("is-dismissing");
    window.setTimeout(() => notice.remove(), 200);
  }, 3000);
});

const cart = new Map();
let searchTimer;
let products = [];
let managerProducts = [];
let managerCategories = [];
let historyOffset = 0;
let activeAdminReportView = "sales";
let editingCustomerCartProductId = null;
let activePurchaseRequestId = null;
let historyPageSize = 25;
let auditOffset = 0;
let auditPageSize = 25;
let activeCartProductId = null;
let receiptHideTimer;

const peso = (value) => new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
}).format(Number(value || 0));

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = String(value);
  return element.innerHTML;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}

function showAdminWorkspace(view) {
  const posWorkspace = document.getElementById("posWorkspace");
  if (!posWorkspace) return;

  const isReport = view === "sales-reports" || view === "cashier-report";
  posWorkspace.hidden = view !== "pos";
  document.getElementById("adminReportWorkspace").hidden = !isReport;
  document.getElementById("adminHistoryWorkspace").hidden = view !== "sales-transactions";
  document.getElementById("adminAuditWorkspace").hidden = view !== "audit-trail";
  document.getElementById("workspaceBreadcrumb").textContent = ({
    pos: "POS",
    "sales-reports": "Sales Reports",
    "cashier-report": "Cashier Report",
    "sales-transactions": "Sales Transactions",
    "audit-trail": "Audit Trail",
  })[view] || "POS";

  document.querySelectorAll(".inventory-nav [data-workspace]").forEach((item) => {
    const active = item.dataset.workspace === view;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}

async function loadProducts() {
  const params = new URLSearchParams({
    search: productSearch?.value || "",
    category_id: categoryFilter?.value || "all",
  });
  if (isAdmin || isCashier || isStaff) params.set("include_out_of_stock", "1");
  if (isAdmin) params.set("include_inactive", "1");
  try {
    const data = await apiRequest(`/api/pos/products?${params}`);
    products = data.products || [];

    const selected = categoryFilter.dataset.selected || "all";
    const categories = data.categories || [];
    categoryFilter.innerHTML = '<option value="all">All Categories</option>' + categories
      .map((category) => `<option value="${category.category_id}">${escapeHtml(category.category_name)}</option>`)
      .join("");
    categoryFilter.value = categories.some((item) => String(item.category_id) === selected) ? selected : "all";

    if (!products.length) {
      productGrid.innerHTML = '<div class="empty-products">No products found</div>';
      return products;
    }
    productGrid.innerHTML = products.map((product) => {
      const initial = product.product_name.trim().charAt(0).toUpperCase();
      const available = product.is_active && product.stock_quantity > 0;
      const minimumQuantity = product.unit === "pcs" && product.stock_quantity >= 1 ? 1 : 0.01;
      const initialQuantity = Math.min(1, product.stock_quantity);
      const addButton = canAddProductsToCart
        ? `<button type="button" class="product-add" data-add-product="${product.product_id}" ${available ? "" : "disabled"}>${available ? "Add to cart" : "Unavailable"}</button>`
        : "";
      const quantityControls = canAddProductsToCart
        ? `<div class="product-quantity-control" aria-label="Select quantity">
            <button type="button" data-product-quantity-action="decrease" data-product-id="${product.product_id}" aria-label="Decrease ${escapeHtml(product.product_name)} quantity" ${!available || initialQuantity <= minimumQuantity ? "disabled" : ""}>−</button>
            <input type="number" min="${minimumQuantity}" step="${product.unit === "pcs" ? 1 : 0.01}" max="${product.stock_quantity}" value="${initialQuantity}" data-product-quantity="${product.product_id}" aria-label="Quantity of ${escapeHtml(product.product_name)}" ${available ? "" : "disabled"}>
            <button type="button" data-product-quantity-action="increase" data-product-id="${product.product_id}" aria-label="Increase ${escapeHtml(product.product_name)} quantity" ${!available || initialQuantity >= product.stock_quantity ? "disabled" : ""}>+</button>
          </div>`
        : "";
      const productActions = canAddProductsToCart
        ? `<div class="product-card-actions">${quantityControls}${addButton}</div>`
        : "";
      const detailsButton = `<button type="button" class="product-details-button" data-product-details="${product.product_id}">Details</button>`;
      const productImage = product.image_url
        ? `<img class="product-card-image" src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.product_name)}" loading="lazy">`
        : `<div class="product-icon">${escapeHtml(initial)}</div>`;
      return `<article class="product-card ${cart.has(product.product_id) ? "in-cart" : ""}" data-product-id="${product.product_id}" tabindex="0">
        <div class="product-card-image-wrap">${productImage}</div>
        <div class="product-card-heading"><h2>${escapeHtml(product.product_name)}</h2><p>${escapeHtml(product.category_name)}</p></div>
        <div class="product-card-footer"><strong>${peso(product.price)} / ${escapeHtml(product.unit)}</strong><span>${product.stock_quantity} ${escapeHtml(product.unit)} in stock</span></div>
        ${product.barcode ? `<span class="product-barcode">Barcode: ${escapeHtml(product.barcode)}</span>` : ""}
        ${product.is_active ? "" : '<span class="inactive-label">Inactive</span>'}
        ${productActions}
        <div class="product-details-action">${detailsButton}</div>
      </article>`;
    }).join("");
    productGrid.querySelectorAll(".product-card-image").forEach((image) => {
      image.addEventListener("error", () => {
        const product = products.find((item) => item.product_id === Number(image.closest(".product-card")?.dataset.productId));
        const placeholder = document.createElement("div");
        placeholder.className = "product-icon";
        placeholder.textContent = product?.product_name.trim().charAt(0).toUpperCase() || "P";
        image.replaceWith(placeholder);
      }, { once: true });
    });
    return products;
  } catch (error) {
    productGrid.innerHTML = `<div class="empty-products">${escapeHtml(error.message)}</div>`;
    return [];
  }
}

function getSubtotal() {
  const cents = [...cart.values()].reduce((sum, item) =>
    sum + Math.round(item.price * item.quantity * 100), 0);
  return cents / 100;
}

function updateChange() {
  if (!paymentAmount || !changeAmount) return;
  const subtotal = getSubtotal();
  const paid = Number(paymentAmount.value || 0);
  changeAmount.textContent = peso(paid >= subtotal && subtotal > 0 ? paid - subtotal : 0);
}

function renderCart() {
  if (!cartItems) return;
  if (!cart.size) {
    const emptyMessage = isCustomer ? "Add products to see them here" : "Search or scan a product to begin";
    cartItems.innerHTML = `<div class="empty-cart"><div>▣</div><strong>Your cart is empty</strong><span>${emptyMessage}</span></div>`;
  } else {
    cartItems.innerHTML = [...cart.values()].map((item) => isCustomer
      ? `<div class="cart-item customer-cart-item">
          <div class="cart-item-info"><strong>${escapeHtml(item.product_name)}</strong><span>${peso(item.price)} each · Qty ${item.quantity}</span></div>
          <div class="cart-item-side"><strong>${peso(item.price * item.quantity)}</strong>
            <div class="customer-cart-item-actions">
              <button type="button" data-action="${editingCustomerCartProductId === item.product_id ? "save" : "edit"}" data-id="${item.product_id}">${editingCustomerCartProductId === item.product_id ? "Save" : "Edit"}</button>
              ${editingCustomerCartProductId === item.product_id
                ? `<button type="button" data-action="cancel" data-id="${item.product_id}">Cancel</button>`
                : `<button type="button" class="customer-cart-delete" data-action="delete" data-id="${item.product_id}">Delete</button>`}
            </div>
          </div>
          ${editingCustomerCartProductId === item.product_id
            ? `<label class="customer-cart-quantity">Quantity
              <input type="number" min="${item.unit === "pcs" ? 1 : 0.01}" step="${item.unit === "pcs" ? 1 : 0.01}" max="${item.stock_quantity}" value="${item.quantity}" data-edit-quantity="${item.product_id}" aria-label="Edit quantity of ${escapeHtml(item.product_name)}">
              </label>`
            : ""}
        </div>`
      : `<div class="cart-item">
          <div class="cart-item-info"><strong>${escapeHtml(item.product_name)}</strong><span>${peso(item.price)} each</span></div>
          <div class="cart-item-side"><strong data-line-total="${item.product_id}">${peso(item.price * item.quantity)}</strong><div class="quantity-controls">
            <button type="button" data-action="decrease" data-id="${item.product_id}" aria-label="Decrease quantity">−</button>
            <input type="number" min="0.01" step="${item.unit === "pcs" ? 1 : 0.01}" max="${item.stock_quantity}" value="${item.quantity}" data-quantity="${item.product_id}" aria-label="Quantity of ${escapeHtml(item.product_name)}">
            <button type="button" data-action="increase" data-id="${item.product_id}" aria-label="Increase quantity">+</button>
            <button type="button" class="cart-item-remove" data-action="remove" data-id="${item.product_id}" aria-label="Remove ${escapeHtml(item.product_name)} from cart">×</button>
          </div></div>
        </div>`
    ).join("");
  }
  const quantity = [...cart.values()].reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = getSubtotal();
  if (cartCount) cartCount.textContent = `${quantity} ${quantity === 1 ? "item" : "items"}`;
  if (customerCartCount) customerCartCount.textContent = String(Number(quantity.toFixed(2)));
  if (subtotalAmount) subtotalAmount.textContent = peso(subtotal);
  if (totalAmount) totalAmount.textContent = peso(subtotal);
  if (checkoutButton) checkoutButton.disabled = subtotal <= 0;
  if (clearCustomerCart) clearCustomerCart.disabled = cart.size === 0;
  if (customerPurchaseButton) {
    customerPurchaseButton.disabled = cart.size === 0 || editingCustomerCartProductId !== null;
  }
  updateChange();
  productGrid?.querySelectorAll(".product-card").forEach((card) => {
    card.classList.toggle("in-cart", cart.has(Number(card.dataset.productId)));
  });
}

function addProductToCart(product, selectedQuantity) {
  if (!canAddProductsToCart || !product?.is_active || product.stock_quantity <= 0) return false;
  const productId = Number(product.product_id);
  const existing = cart.get(productId);
  const quantityToAdd = selectedQuantity === undefined
    ? (existing ? (product.unit === "pcs" ? 1 : 0.01) : Math.min(1, product.stock_quantity))
    : Number(selectedQuantity);
  if (!Number.isFinite(quantityToAdd) || quantityToAdd <= 0 ||
      Number(quantityToAdd.toFixed(2)) !== quantityToAdd ||
      (product.unit === "pcs" && !Number.isInteger(quantityToAdd))) {
    alert("Enter a quantity greater than zero with up to 2 decimal places");
    return false;
  }
  let added = false;
  if (existing) {
    if (existing.quantity + quantityToAdd <= existing.stock_quantity) {
      existing.quantity = Number((existing.quantity + quantityToAdd).toFixed(2));
      added = true;
    }
    else alert(`Only ${existing.stock_quantity} available in stock`);
  } else if (quantityToAdd <= product.stock_quantity) {
    cart.set(productId, { ...product, quantity: quantityToAdd });
    added = true;
  } else {
    alert(`Only ${product.stock_quantity} available in stock`);
  }
  if (!added) return false;
  if (customerPurchaseStatus) {
    customerPurchaseStatus.hidden = true;
    customerPurchaseStatus.classList.remove("is-error");
  }
  renderCart();
  return true;
}

productGrid?.addEventListener("focusin", (event) => {
  const card = event.target.closest(".product-card");
  if (card) activeCartProductId = Number(card.dataset.productId);
});

productGrid?.addEventListener("click", (event) => {
  const card = event.target.closest(".product-card");
  if (card) activeCartProductId = Number(card.dataset.productId);
  const addButton = event.target.closest("[data-add-product]");
  const quantityButton = event.target.closest("[data-product-quantity-action]");
  const detailsButton = event.target.closest("[data-product-details]");
  if (quantityButton) {
    const productId = Number(quantityButton.dataset.productId);
    const product = products.find((item) => item.product_id === productId);
    const input = productGrid.querySelector(`[data-product-quantity="${productId}"]`);
    if (!product || !input) return;
    const minimum = product.unit === "pcs" && Number(product.stock_quantity) >= 1 ? 1 : 0.01;
    const increment = product.unit === "pcs" ? 1 : 0.01;
    const currentQuantity = Number(input.value);
    const stockQuantity = Number(product.stock_quantity);
    const quantity = Number.isFinite(currentQuantity) && currentQuantity > 0
      ? Math.min(stockQuantity, Math.max(minimum, currentQuantity))
      : Math.min(1, stockQuantity);
    const nextQuantity = !(Number.isFinite(currentQuantity) && currentQuantity > 0)
      ? quantity
      : quantityButton.dataset.productQuantityAction === "increase"
      ? Math.min(stockQuantity, quantity + increment)
      : Math.max(minimum, quantity - increment);
    input.value = String(Number(nextQuantity.toFixed(2)));
    updateProductQuantityControls(productId);
  } else if (addButton) {
    const productId = Number(addButton.dataset.addProduct);
    const product = products.find((item) => item.product_id === productId);
    const quantityInput = productGrid.querySelector(`[data-product-quantity="${productId}"]`);
    if (addProductToCart(product, quantityInput ? Number(quantityInput.value) : undefined)) {
      addButton.textContent = "Added";
      addButton.classList.add("is-added");
      window.setTimeout(() => {
        if (addButton.isConnected) {
          addButton.textContent = "Add to cart";
          addButton.classList.remove("is-added");
        }
      }, 1000);
    }
  } else if (detailsButton) {
    showProductDetails(Number(detailsButton.dataset.productDetails));
  } else if (isCashier && card && !event.target.closest("button, input")) {
    const productId = Number(card.dataset.productId);
    const product = products.find((item) => item.product_id === productId);
    const quantityInput = productGrid.querySelector(`[data-product-quantity="${productId}"]`);
    addProductToCart(product, quantityInput ? Number(quantityInput.value) : undefined);
  }
});

productGrid?.addEventListener("keydown", (event) => {
  const card = event.target.closest(".product-card");
  if (!isCashier || !card || event.target !== card || !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  const productId = Number(card.dataset.productId);
  const product = products.find((item) => item.product_id === productId);
  const quantityInput = productGrid.querySelector(`[data-product-quantity="${productId}"]`);
  addProductToCart(product, quantityInput ? Number(quantityInput.value) : undefined);
});

function updateProductQuantityControls(productId) {
  const product = products.find((item) => item.product_id === productId);
  const input = productGrid?.querySelector(`[data-product-quantity="${productId}"]`);
  if (!product || !input) return;
  const quantity = Number(input.value);
  const stock = Number(product.stock_quantity);
  const minimum = product.unit === "pcs" && stock >= 1 ? 1 : 0.01;
  const available = Boolean(product.is_active) && stock > 0;
  const decrease = productGrid.querySelector(`[data-product-quantity-action="decrease"][data-product-id="${productId}"]`);
  const increase = productGrid.querySelector(`[data-product-quantity-action="increase"][data-product-id="${productId}"]`);
  const addButton = productGrid.querySelector(`[data-add-product="${productId}"]`);
  if (decrease) decrease.disabled = !available || !Number.isFinite(quantity) || quantity <= minimum;
  if (increase) increase.disabled = !available || !Number.isFinite(quantity) || quantity >= stock;
  if (addButton) {
    addButton.disabled = !available || !Number.isFinite(quantity) ||
      quantity < minimum || quantity > stock;
  }
}

productGrid?.addEventListener("input", (event) => {
  const input = event.target.closest("[data-product-quantity]");
  if (input) updateProductQuantityControls(Number(input.dataset.productQuantity));
});

cartItems?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const productId = Number(button.dataset.id);
  const item = cart.get(productId);
  if (!item) return;
  activeCartProductId = productId;
  if (isCustomer) {
    if (button.dataset.action === "edit") {
      editingCustomerCartProductId = productId;
      renderCart();
      cartItems.querySelector(`[data-edit-quantity="${productId}"]`)?.focus();
    } else if (button.dataset.action === "delete") {
      cart.delete(productId);
      editingCustomerCartProductId = null;
      renderCart();
    } else if (button.dataset.action === "cancel") {
      editingCustomerCartProductId = null;
      renderCart();
    } else if (button.dataset.action === "save") {
      const input = cartItems.querySelector(`[data-edit-quantity="${productId}"]`);
      const quantity = Number(input?.value);
      if (!Number.isFinite(quantity) || quantity <= 0 ||
          Number(quantity.toFixed(2)) !== quantity ||
          (item.unit === "pcs" && !Number.isInteger(quantity))) {
        alert("Enter a quantity greater than zero with up to 2 decimal places");
        input?.focus();
        return;
      }
      if (quantity > item.stock_quantity) {
        alert(`Only ${item.stock_quantity} available in stock`);
        input?.focus();
        return;
      }
      item.quantity = quantity;
      editingCustomerCartProductId = null;
      renderCart();
    }
    return;
  }
  if (button.dataset.action === "remove") {
    cart.delete(productId);
  } else if (button.dataset.action === "increase") {
    const increment = item.unit === "pcs" ? 1 : 0.01;
    if (item.quantity + increment <= item.stock_quantity) {
      item.quantity = Number((item.quantity + increment).toFixed(2));
    }
    else alert(`Only ${item.stock_quantity} available in stock`);
  } else {
    const decrement = item.unit === "pcs" ? 1 : 0.01;
    item.quantity = Number((item.quantity - decrement).toFixed(2));
    if (item.quantity <= 0) cart.delete(productId);
  }
  renderCart();
});

cartItems?.addEventListener("input", (event) => {
  const input = event.target.closest("[data-quantity]");
  if (!input) return;
  const item = cart.get(Number(input.dataset.quantity));
  if (!item) return;
  const quantity = Number(input.value);
  activeCartProductId = item.product_id;
  if (!Number.isFinite(quantity) || quantity <= 0 ||
      Number(quantity.toFixed(2)) !== quantity || quantity > item.stock_quantity ||
      (item.unit === "pcs" && !Number.isInteger(quantity))) return;
  item.quantity = quantity;
  const lineTotal = cartItems.querySelector(`[data-line-total="${item.product_id}"]`);
  if (lineTotal) lineTotal.textContent = peso(item.price * item.quantity);
  const total = getSubtotal();
  if (subtotalAmount) subtotalAmount.textContent = peso(total);
  if (totalAmount) totalAmount.textContent = peso(total);
  if (checkoutButton) checkoutButton.disabled = total <= 0;
  updateChange();
});

cartItems?.addEventListener("change", (event) => {
  const input = event.target.closest("[data-quantity]");
  if (!input) return;
  const item = cart.get(Number(input.dataset.quantity));
  if (!item) return;
  const quantity = Number(input.value);
  if (!Number.isFinite(quantity) || quantity <= 0 ||
      Number(quantity.toFixed(2)) !== quantity || quantity > item.stock_quantity ||
      (item.unit === "pcs" && !Number.isInteger(quantity))) {
    alert(`Enter a valid quantity up to ${item.stock_quantity}`);
    renderCart();
    return;
  }
  item.quantity = quantity;
  renderCart();
});

function setCustomerCartOpen(isOpen) {
  if (!customerCartDrawer || !customerCartBackdrop || !customerCartToggle) return;
  customerCartDrawer.hidden = !isOpen;
  customerCartBackdrop.hidden = !isOpen;
  customerCartDrawer.setAttribute("aria-hidden", String(!isOpen));
  customerCartToggle.setAttribute("aria-expanded", String(isOpen));
  if (isOpen) document.getElementById("closeCustomerCart")?.focus();
  else customerCartToggle.focus();
}

customerCartToggle?.addEventListener("click", () => {
  setCustomerCartOpen(customerCartDrawer.hidden);
});
document.getElementById("closeCustomerCart")?.addEventListener("click", () => setCustomerCartOpen(false));
customerCartBackdrop?.addEventListener("click", () => setCustomerCartOpen(false));
clearCustomerCart?.addEventListener("click", () => {
  cart.clear();
  editingCustomerCartProductId = null;
  customerPurchaseStatus.hidden = true;
  customerPurchaseStatus.classList.remove("is-error");
  renderCart();
});
customerPurchaseButton?.addEventListener("click", async () => {
  if (!cart.size) return;
  customerPurchaseButton.disabled = true;
  customerPurchaseButton.textContent = "Sending...";
  customerPurchaseStatus.hidden = true;
  try {
    const data = await apiRequest("/api/customer/purchase-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [...cart.values()].map((item) => ({
          product_id: item.product_id,
          quantity: item.quantity,
        })),
      }),
    });
    cart.clear();
    editingCustomerCartProductId = null;
    renderCart();
    customerPurchaseStatus.textContent =
      `Order #${data.request_id} was sent to the cashier. Please pay at checkout.`;
    customerPurchaseStatus.classList.remove("is-error");
    customerPurchaseStatus.hidden = false;
  } catch (error) {
    customerPurchaseStatus.textContent = error.message;
    customerPurchaseStatus.classList.add("is-error");
    customerPurchaseStatus.hidden = false;
  } finally {
    customerPurchaseButton.textContent = "Purchase";
    customerPurchaseButton.disabled = cart.size === 0 || editingCustomerCartProductId !== null;
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && customerCartDrawer && !customerCartDrawer.hidden) {
    setCustomerCartOpen(false);
  }
});

productSearch?.addEventListener("input", () => {
  if (addSearchResultButton) addSearchResultButton.disabled = !productSearch.value.trim();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadProducts, 250);
});
categoryFilter?.addEventListener("change", () => {
  categoryFilter.dataset.selected = categoryFilter.value;
  loadProducts();
});
paymentAmount?.addEventListener("input", updateChange);

function clearSale() {
  cart.clear();
  activePurchaseRequestId = null;
  if (paymentAmount) paymentAmount.value = "";
  renderCart();
}
document.getElementById("clearCart")?.addEventListener("click", clearSale);

async function addSearchedProductToCart() {
  if (!productSearch) return;
  const term = productSearch.value.trim();
  if (!term) return;
  clearTimeout(searchTimer);
  const matches = await loadProducts();
  const normalizedTerm = term.toLocaleLowerCase();
  const exactMatches = matches.filter((item) =>
    String(item.barcode || "").trim().toLocaleLowerCase() === normalizedTerm ||
    String(item.sku || "").trim().toLocaleLowerCase() === normalizedTerm ||
    item.product_name.trim().toLocaleLowerCase() === normalizedTerm
  );
  const selectedProduct = exactMatches.length === 1
    ? exactMatches[0]
    : exactMatches.length === 0 && matches.length === 1
      ? matches[0]
      : null;
  if (selectedProduct && addProductToCart(selectedProduct)) {
    activeCartProductId = selectedProduct.product_id;
    productSearch.value = "";
    if (addSearchResultButton) addSearchResultButton.disabled = true;
    await loadProducts();
  } else if (matches.length > 1) {
    productGrid.querySelector(".product-card")?.focus();
  }
}

addSearchResultButton?.addEventListener("click", addSearchedProductToCart);

productSearch?.addEventListener("keydown", async (event) => {
  if (event.key !== "Enter" || !canManageCart) return;
  event.preventDefault();
  await addSearchedProductToCart();
});

document.addEventListener("keydown", (event) => {
  if (!canManageCart) return;
  const target = event.target;
  const isTyping = target instanceof HTMLElement && (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
  if (isTyping && !["F2", "F4", "F6", "F7", "F8"].includes(event.key)) return;

  if (event.key === "F2") {
    event.preventDefault();
    productSearch?.focus();
    productSearch?.select();
  } else if (event.key === "F4") {
    event.preventDefault();
    addSearchedProductToCart();
  } else if (event.key === "F3") {
    event.preventDefault();
    const product = products.find((item) => item.product_id === activeCartProductId) || products[0];
    if (product && addProductToCart(product)) activeCartProductId = product.product_id;
  } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    const item = cart.get(activeCartProductId);
    if (!item) return;
    event.preventDefault();
    const step = item.unit === "pcs" ? 1 : 0.01;
    const next = event.key === "ArrowUp" ? item.quantity + step : item.quantity - step;
    if (next <= 0) cart.delete(item.product_id);
    else if (next <= item.stock_quantity) item.quantity = Number(next.toFixed(2));
    renderCart();
  } else if (event.key === "Delete" && activeCartProductId && cart.has(activeCartProductId)) {
    event.preventDefault();
    cart.delete(activeCartProductId);
    activeCartProductId = null;
    renderCart();
  } else if (event.ctrlKey && event.key === "Backspace") {
    event.preventDefault();
    if (cart.size && window.confirm("Clear all items from the cart?")) clearSale();
  } else if (event.key === "F6" || (event.ctrlKey && event.key === "Enter")) {
    event.preventDefault();
    paymentAmount?.focus();
    paymentAmount?.select();
  } else if (event.key === "F7") {
    event.preventDefault();
    checkoutButton?.click();
  } else if (event.key === "F8" && receiptOverlay && !receiptOverlay.hidden) {
    event.preventDefault();
    window.print();
  }
});

function renderReceipt(sale) {
  const items = sale.items || [];
  receiptContent.innerHTML = `<div class="receipt-store"><strong>QuickPOS</strong><span>Point of Sale</span></div>
    <div class="receipt-meta">
      <div><span>Transaction</span><strong>${escapeHtml(sale.transaction_number)}</strong></div>
      <div><span>Date</span><strong>${new Date(sale.sale_date).toLocaleString()}</strong></div>
      <div><span>Cashier</span><strong>${escapeHtml(sale.cashier?.name || sale.cashier?.username || "")}</strong></div>
      <div><span>Customer</span><strong>${escapeHtml(sale.customer?.name || sale.customer?.username || "Walk-in")}</strong></div>
      <div><span>Payment</span><strong>${escapeHtml(sale.payment_method || "cash")}</strong></div>
    </div>
    ${items.map((item) => `<div class="receipt-line"><div><strong>${escapeHtml(item.product_name)}</strong><span>${item.quantity} ${escapeHtml(item.unit || "pcs")} × ${peso(item.unit_price)}</span></div><strong>${peso(item.subtotal)}</strong></div>`).join("")}
    <div class="receipt-totals">
      <div class="total"><strong>Total</strong><strong>${peso(sale.total_amount)}</strong></div>
      <div><span>Amount paid</span><strong>${peso(sale.amount_paid)}</strong></div>
      <div><span>Change</span><strong>${peso(sale.change_amount)}</strong></div>
    </div>`;
}

checkoutButton?.addEventListener("click", async () => {
  const subtotal = getSubtotal();
  const paid = Number(paymentAmount.value || 0);
  if (paid <= 0) return alert("Enter the customer payment amount");
  if (paid < subtotal) return alert(`Payment is insufficient. Total due: ${peso(subtotal)}`);

  checkoutButton.disabled = true;
  checkoutButton.textContent = "Processing...";
  try {
    const data = await apiRequest("/api/pos/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [...cart.values()].map((item) => ({ product_id: item.product_id, quantity: item.quantity })),
        amount_paid: paid,
        payment_method: document.getElementById("paymentMethod")?.value || "cash",
        customer_id: document.getElementById("customerSelect")?.value || null,
        purchase_request_id: activePurchaseRequestId,
      }),
    });
    renderReceipt(data.sale);
    cart.clear();
    activePurchaseRequestId = null;
    paymentAmount.value = "";
    const customerSelect = document.getElementById("customerSelect");
    if (customerSelect) customerSelect.value = "";
    const paymentMethod = document.getElementById("paymentMethod");
    if (paymentMethod) paymentMethod.value = "cash";
    renderCart();
    await loadProducts();
    await loadCashierPurchaseRequests();
    receiptOverlay.hidden = false;
    window.clearTimeout(receiptHideTimer);
    receiptHideTimer = window.setTimeout(hideReceipt, 60000);
  } catch (error) {
    alert(error.message);
  } finally {
    checkoutButton.textContent = "Complete Sale";
    if (cart.size) checkoutButton.disabled = false;
  }
});

document.getElementById("printReceipt")?.addEventListener("click", () => window.print());
function hideReceipt() {
  window.clearTimeout(receiptHideTimer);
  receiptOverlay.hidden = true;
  productSearch?.focus();
}
document.getElementById("closeReceipt")?.addEventListener("click", hideReceipt);

if (isCashier) {
  const customerSelect = document.getElementById("customerSelect");
  apiRequest("/api/pos/customers")
    .then(({ customers }) => {
      customerSelect.innerHTML = '<option value="">Walk-in customer</option>' +
        customers.map((customer) =>
          `<option value="${customer.customer_id}">${escapeHtml(customer.name || customer.username)}</option>`
        ).join("");
    })
    .catch((error) => {
      customerSelect.innerHTML = `<option value="">${escapeHtml(error.message)}</option>`;
      customerSelect.disabled = true;
    });
}

function renderCashierPurchaseRequests(requests) {
  if (!purchaseRequestsList) return;
  if (purchaseRequestCount) {
    purchaseRequestCount.textContent = String(requests.length);
    purchaseRequestCount.hidden = requests.length === 0;
  }
  if (!requests.length) {
    purchaseRequestsList.innerHTML = '<div class="empty-cart"><strong>No customer orders</strong><span>New purchase requests will appear here</span></div>';
    return;
  }
  purchaseRequestsList.innerHTML = requests.map((request) => {
    const allAvailable = request.items.every((item) => item.available);
    const customerName = request.customer?.name || request.customer?.username || "Customer";
    return `<article class="purchase-request-card">
      <header><div><strong>Order #${request.request_id}</strong><span>${escapeHtml(customerName)} · ${escapeHtml(new Date(request.created_at).toLocaleString())}</span></div>
        <strong>${peso(request.estimated_total)}</strong>
      </header>
      <ul>${request.items.map((item) => `<li>
        <span>${escapeHtml(item.product_name)} × ${item.quantity} ${escapeHtml(item.unit)}</span>
        <strong>${peso(item.unit_price * item.quantity)}</strong>
        ${item.available ? "" : '<small>Currently unavailable or insufficient stock</small>'}
      </li>`).join("")}</ul>
      <button type="button" class="checkout-button" data-prepare-request="${request.request_id}" ${allAvailable ? "" : "disabled"}>
        ${request.status === "claimed" ? "Continue order" : "Prepare sale"}
      </button>
    </article>`;
  }).join("");
}

async function loadCashierPurchaseRequests() {
  if (!isCashier) return;
  try {
    const { requests } = await apiRequest("/api/cashier/purchase-requests");
    renderCashierPurchaseRequests(requests || []);
  } catch (error) {
    if (purchaseRequestCount) {
      purchaseRequestCount.textContent = "!";
      purchaseRequestCount.hidden = false;
    }
    if (purchaseRequestsList && !purchaseRequestsOverlay?.hidden) {
      purchaseRequestsList.innerHTML = `<div class="manager-empty">${escapeHtml(error.message)}</div>`;
    }
    console.error("Unable to refresh customer orders:", error);
  }
}

document.getElementById("openPurchaseRequests")?.addEventListener("click", () => {
  purchaseRequestsOverlay.hidden = false;
  loadCashierPurchaseRequests();
});
document.getElementById("closePurchaseRequests")?.addEventListener("click", () => {
  purchaseRequestsOverlay.hidden = true;
});
purchaseRequestsOverlay?.addEventListener("click", (event) => {
  if (event.target === purchaseRequestsOverlay) purchaseRequestsOverlay.hidden = true;
});
purchaseRequestsList?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-prepare-request]");
  if (!button) return;
  if (cart.size && !confirm("Replace the current sale cart with this customer order?")) return;

  button.disabled = true;
  try {
    const requestId = Number(button.dataset.prepareRequest);
    const { request } = await apiRequest(`/api/cashier/purchase-requests/${requestId}/claim`, {
      method: "POST",
    });
    if (request.items.some((item) => !item.available)) {
      throw new Error("Some items are no longer available or do not have enough stock. Review the order after stock is updated.");
    }

    const { products: currentProducts } = await apiRequest("/api/pos/products?include_out_of_stock=1");
    const currentProductsById = new Map(currentProducts.map((product) => [product.product_id, product]));
    const orderItems = request.items.map((item) => {
      const product = currentProductsById.get(item.product_id);
      if (!product || !product.is_active || product.stock_quantity < item.quantity) {
        throw new Error(`${item.product_name} is no longer available in the requested quantity`);
      }
      return { product, quantity: item.quantity };
    });

    cart.clear();
    for (const { product, quantity } of orderItems) {
      cart.set(product.product_id, { ...product, quantity });
    }
    activePurchaseRequestId = request.request_id;

    const customerSelect = document.getElementById("customerSelect");
    if (customerSelect) {
      const customerId = String(request.customer.user_id);
      if (![...customerSelect.options].some((option) => option.value === customerId)) {
        customerSelect.add(new Option(
          request.customer.name || request.customer.username,
          customerId
        ));
      }
      customerSelect.value = customerId;
    }
    if (paymentAmount) paymentAmount.value = "";
    renderCart();
    purchaseRequestsOverlay.hidden = true;
    paymentAmount?.focus();
    await loadCashierPurchaseRequests();
  } catch (error) {
    alert(error.message);
    await loadCashierPurchaseRequests();
  }
});

if (isCashier) {
  loadCashierPurchaseRequests();
  window.setInterval(loadCashierPurchaseRequests, 15000);
}

async function showProductDetails(productId) {
  try {
    const { product } = await apiRequest(`/api/pos/products/${productId}`);
    document.getElementById("productDetailContent").innerHTML = `<div class="receipt-store"><strong>${escapeHtml(product.product_name)}</strong><span>${escapeHtml(product.brand || product.category_name)}</span></div>
      <div class="product-detail-list">
        <div><span>Price</span><strong>${peso(product.price)} / ${escapeHtml(product.unit)}</strong></div>
        <div><span>Availability</span><strong>${product.stock_quantity} ${escapeHtml(product.unit)} in stock</strong></div>
        <div><span>SKU</span><strong>${escapeHtml(product.sku || "Not set")}</strong></div>
        <div><span>Barcode</span><strong>${escapeHtml(product.barcode || "Not set")}</strong></div>
        <div><span>Category</span><strong>${escapeHtml(product.category_name)}</strong></div>
      </div>`;
    document.getElementById("productDetailOverlay").hidden = false;
  } catch (error) {
    alert(error.message);
  }
}

document.getElementById("closeProductDetails")?.addEventListener("click", () => {
  document.getElementById("productDetailOverlay").hidden = true;
});

if (isAdmin) {
  const manager = document.getElementById("productManager");
  const categoryManager = document.getElementById("categoryManager");
  const productForm = document.getElementById("productForm");
  const categoryForm = document.getElementById("categoryForm");
  const editProductOverlay = document.getElementById("editProductOverlay");
  const editProductForm = document.getElementById("editProductForm");
  const editProductId = document.getElementById("editProductId");
  const editProductCategory = document.getElementById("editProductCategory");
  const productNameInput = document.getElementById("managerProductName");
  const productSkuInput = document.getElementById("managerSku");
  const productBarcodeInput = document.getElementById("managerBarcode");
  const productBrandInput = document.getElementById("managerBrand");
  const productExpiryInput = document.getElementById("managerExpiry");
  const productUnitInput = document.getElementById("managerUnit");
  const managerCategory = document.getElementById("managerCategory");
  const productPrice = document.getElementById("managerPrice");
  const productStock = document.getElementById("managerStock");
  const productIsActive = document.getElementById("managerIsActive");
  const managerList = document.getElementById("managerProductList");
  const categoryList = document.getElementById("managerCategoryList");
  const categoryInput = document.getElementById("newCategoryName");
  const editingCategoryId = document.getElementById("editingCategoryId");
  const saveCategoryButton = document.getElementById("addCategoryButton");
  const cancelCategoryEdit = document.getElementById("cancelCategoryEdit");

  async function loadManagerProducts() {
    const data = await apiRequest("/api/pos/products?include_out_of_stock=1&include_inactive=1");
    managerCategories = data.categories || [];
    managerProducts = data.products || [];
    managerCategory.innerHTML = managerCategories.map((item) =>
      `<option value="${item.category_id}">${escapeHtml(item.category_name)}</option>`).join("");
    editProductCategory.innerHTML = managerCategories.map((item) =>
      `<option value="${item.category_id}">${escapeHtml(item.category_name)}</option>`).join("");
    categoryList.innerHTML = managerCategories.map((item) =>
      `<div class="manager-row">
        <div><strong>${escapeHtml(item.category_name)}</strong></div>
        <div><button type="button" data-edit-category="${item.category_id}">Edit</button><button type="button" class="delete-product" data-delete-category="${item.category_id}">Delete</button></div>
      </div>`).join("") || '<div class="manager-empty">No categories</div>';
    managerList.innerHTML = managerProducts.map((item) =>
      `<div class="manager-row">
        <div><strong>${escapeHtml(item.product_name)}${item.is_active ? "" : " (Inactive)"}</strong><span>${escapeHtml(item.category_name)} · ${peso(item.price)} · ${item.stock_quantity} ${escapeHtml(item.unit)} in stock · ${escapeHtml(item.barcode || "No barcode")}</span></div>
        <div><button type="button" data-edit-product="${item.product_id}">Edit</button><button type="button" class="delete-product" data-delete-product="${item.product_id}">${item.is_active ? "Archive" : "Delete"}</button></div>
      </div>`).join("") || '<div class="manager-empty">No products</div>';
  }

  const openProductManager = () => {
    manager.hidden = false;
    loadManagerProducts().catch((error) => alert(error.message));
  };
  document.getElementById("openProductManager")?.addEventListener("click", openProductManager);
  if (window.location.hash === "#products") openProductManager();
  document.getElementById("closeProductManager")?.addEventListener("click", () => manager.hidden = true);
  document.getElementById("openCategoryManager")?.addEventListener("click", () => {
    categoryManager.hidden = false;
    loadManagerProducts().catch((error) => alert(error.message));
  });
  document.getElementById("closeCategoryManager")?.addEventListener("click", () => {
    categoryManager.hidden = true;
  });

  categoryForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const categoryName = categoryInput.value.trim();
    if (!categoryName) return alert("Enter a category name");
    const categoryId = editingCategoryId.value;
    try {
      await apiRequest(categoryId ? `/api/pos/categories/${categoryId}` : "/api/pos/categories", {
        method: categoryId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category_name: categoryName }),
      });
      categoryInput.value = "";
      editingCategoryId.value = "";
      saveCategoryButton.textContent = "Add Category";
      cancelCategoryEdit.hidden = true;
      await loadManagerProducts();
      await loadProducts();
    } catch (error) {
      alert(error.message);
    }
  });

  managerList?.addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit-product]");
    const deleteButton = event.target.closest("[data-delete-product]");
    if (editButton) {
      const item = managerProducts.find((product) =>
        product.product_id === Number(editButton.dataset.editProduct)
      );
      if (!item) return;
      editProductId.value = item.product_id;
      document.getElementById("editProductName").value = item.product_name;
      document.getElementById("editProductSku").value = item.sku || "";
      document.getElementById("editProductBarcode").value = item.barcode || "";
      document.getElementById("editProductBrand").value = item.brand || "";
      document.getElementById("editProductExpiry").value = item.expiry_date || "";
      document.getElementById("editProductUnit").value = item.unit || "pcs";
      editProductCategory.value = item.category_id;
      document.getElementById("editProductPrice").value = item.price;
      document.getElementById("editProductStock").value = item.stock_quantity;
      document.getElementById("editProductIsActive").value = String(item.is_active);
      editProductOverlay.hidden = false;
    }
    if (deleteButton && confirm("Delete this product?")) {
      try {
        await apiRequest(`/api/pos/products/${deleteButton.dataset.deleteProduct}`, { method: "DELETE" });
        await loadManagerProducts();
        await loadProducts();
      } catch (error) {
        alert(error.message);
      }
    }
  });

  categoryList?.addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit-category]");
    const deleteButton = event.target.closest("[data-delete-category]");
    if (editButton) {
      const category = managerCategories.find((item) =>
        item.category_id === Number(editButton.dataset.editCategory)
      );
      if (!category) return;
      editingCategoryId.value = category.category_id;
      categoryInput.value = category.category_name;
      saveCategoryButton.textContent = "Save Category";
      cancelCategoryEdit.hidden = false;
      categoryInput.focus();
    }
    if (deleteButton && confirm("Delete this category? Products in use must be reassigned first.")) {
      try {
        await apiRequest(`/api/pos/categories/${deleteButton.dataset.deleteCategory}`, { method: "DELETE" });
        await loadManagerProducts();
        await loadProducts();
      } catch (error) {
        alert(error.message);
      }
    }
  });
  cancelCategoryEdit?.addEventListener("click", () => {
    categoryForm.reset();
    editingCategoryId.value = "";
    saveCategoryButton.textContent = "Add Category";
    cancelCategoryEdit.hidden = true;
  });

  productForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = {
      product_name: productNameInput.value.trim(),
      sku: productSkuInput.value.trim(),
      barcode: productBarcodeInput.value.trim(),
      brand: productBrandInput.value.trim(),
      expiry_date: productExpiryInput.value,
      unit: productUnitInput.value.trim(),
      category_id: Number(managerCategory.value),
      price: Number(productPrice.value),
      stock_quantity: Number(productStock.value),
      is_active: productIsActive.value === "true",
    };
    try {
      await apiRequest("/api/pos/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      productForm.reset();
      await loadManagerProducts();
      await loadProducts();
    } catch (error) {
      alert(error.message);
    }
  });

  editProductForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = {
      product_name: document.getElementById("editProductName").value.trim(),
      sku: document.getElementById("editProductSku").value.trim(),
      barcode: document.getElementById("editProductBarcode").value.trim(),
      brand: document.getElementById("editProductBrand").value.trim(),
      expiry_date: document.getElementById("editProductExpiry").value,
      unit: document.getElementById("editProductUnit").value.trim(),
      category_id: Number(editProductCategory.value),
      price: Number(document.getElementById("editProductPrice").value),
      stock_quantity: Number(document.getElementById("editProductStock").value),
      is_active: document.getElementById("editProductIsActive").value === "true",
    };
    try {
      await apiRequest(`/api/pos/products/${editProductId.value}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      editProductForm.reset();
      editProductOverlay.hidden = true;
      await loadManagerProducts();
      await loadProducts();
    } catch (error) {
      alert(error.message);
    }
  });

  const closeEditProduct = () => {
    editProductOverlay.hidden = true;
    editProductForm.reset();
  };
  document.getElementById("closeEditProduct")?.addEventListener("click", closeEditProduct);
  document.getElementById("cancelEditProduct")?.addEventListener("click", closeEditProduct);

  const openAdminReport = (view, reload = true) => {
    activeAdminReportView = view;
    document.getElementById("reportsTitle").textContent =
      view === "cashier" ? "Cashier Performance Reports" : "Sales Reports";
    showAdminWorkspace(view === "cashier" ? "cashier-report" : "sales-reports");
    window.history.replaceState(null, "", view === "cashier" ? "#cashier-report" : "#sales-reports");
    if (reload) loadAdminReport().catch((error) => alert(error.message));
  };
  document.getElementById("openSalesReports")?.addEventListener("click", () => openAdminReport("sales"));
  document.getElementById("openCashierReports")?.addEventListener("click", () => openAdminReport("cashier"));
  if (window.location.hash === "#sales-reports") {
    openAdminReport("sales", false);
  } else if (window.location.hash === "#cashier-report") {
    openAdminReport("cashier", false);
  } else if (window.location.hash === "#audit-trail") {
    showAdminWorkspace("audit-trail");
  } else if (window.location.hash !== "#sales-transactions") {
    showAdminWorkspace("pos");
  }
  document.getElementById("filterReport")?.addEventListener("click", () => {
    loadAdminReport().catch((error) => alert(error.message));
  });
  loadAdminReport().catch((error) => alert(error.message));
}

function historyQuery() {
  const params = new URLSearchParams();
  const from = document.getElementById("historyFrom")?.value;
  const to = document.getElementById("historyTo")?.value;
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const search = document.getElementById("historySearch")?.value.trim();
  const paymentMethod = document.getElementById("historyPaymentMethod")?.value;
  const status = document.getElementById("historyStatus")?.value;
  const sort = document.getElementById("historySort")?.value || "sale_date:DESC";
  if (search) params.set("search", search);
  if (paymentMethod) params.set("payment_method", paymentMethod);
  if (status) params.set("status", status);
  const [sortField, sortDirection] = sort.split(":");
  params.set("sort", sortField);
  params.set("direction", sortDirection);
  params.set("limit", String(historyPageSize));
  params.set("offset", String(historyOffset));
  return params.toString();
}

async function loadHistory() {
  const historyRows = document.getElementById("historyRows");
  const columnCount = isAdmin ? 9 : 6;
  historyRows.innerHTML = `<tr><td colspan="${columnCount}">Loading transactions...</td></tr>`;
  try {
    const { sales, pagination } = await apiRequest(`/api/pos/sales?${historyQuery()}`);
    const pageCount = Math.max(1, Math.ceil(pagination.count / pagination.limit));
    const currentPage = Math.floor(historyOffset / pagination.limit) + 1;
    document.getElementById("historyPageInfo").textContent =
      `Page ${currentPage} of ${pageCount} · ${pagination.count} transactions`;
    document.getElementById("historyPrevious").disabled = historyOffset === 0;
    document.getElementById("historyNext").disabled = historyOffset + pagination.limit >= pagination.count;
    const pageNumber = document.getElementById("historyPageNumber");
    if (pageNumber) {
      pageNumber.max = String(pageCount);
      pageNumber.value = String(currentPage);
    }
    historyRows.innerHTML = sales.length ? sales.map((sale) =>
      `<tr>
        <td>${escapeHtml(sale.transaction_number)}</td>
        <td>${new Date(sale.sale_date).toLocaleString()}</td>
        <td>${escapeHtml(sale.cashier?.name || sale.cashier?.username || "")}</td>
        <td>${escapeHtml(sale.customer?.name || sale.customer?.username || "Walk-in")}</td>
        ${isAdmin ? `<td>${sale.items.map((item) => `${escapeHtml(item.product_name)} × ${item.quantity}`).join("<br>")}</td>
          <td>${escapeHtml(sale.payment_method || "cash")}</td>` : ""}
        <td>${peso(sale.total_amount)}</td>
        ${isAdmin ? `<td>${escapeHtml(sale.status || "completed")}</td>` : ""}
        <td><button type="button" data-view-receipt="${sale.sale_id}">Details</button>
          ${isAdmin && sale.status !== "cancelled" ? `<button type="button" data-cancel-sale="${sale.sale_id}">Cancel</button>` : ""}</td>
      </tr>`).join("") : `<tr><td colspan="${columnCount}">No transactions match these filters.</td></tr>`;
  } catch (error) {
    historyRows.innerHTML = `<tr><td colspan="${columnCount}">${escapeHtml(error.message)}</td></tr>`;
  }
}

const historyOverlay = document.getElementById("historyOverlay");
const openHistory = () => {
  historyOffset = 0;
  if (isAdmin) {
    showAdminWorkspace("sales-transactions");
    window.history.replaceState(null, "", "#sales-transactions");
  } else {
    document.getElementById("historyTitle").textContent = isCustomer ? "My Purchase History" : "Transaction History";
    historyOverlay.hidden = false;
  }
  loadHistory();
};
document.getElementById("openHistory")?.addEventListener("click", openHistory);
if (isAdmin && window.location.hash === "#sales-transactions") {
  showAdminWorkspace("sales-transactions");
  openHistory();
}
document.getElementById("closeHistory")?.addEventListener("click", () => {
  historyOverlay.hidden = true;
});
document.getElementById("filterHistory")?.addEventListener("click", () => {
  historyOffset = 0;
  historyPageSize = Number(document.getElementById("historyPageSize")?.value) || historyPageSize;
  loadHistory();
});
document.getElementById("clearHistoryFilters")?.addEventListener("click", () => {
  ["historySearch", "historyFrom", "historyTo", "historyPaymentMethod", "historyStatus"].forEach((id) => {
    const field = document.getElementById(id);
    if (field) field.value = "";
  });
  document.getElementById("historySort").value = "sale_date:DESC";
  historyOffset = 0;
  historyPageSize = Number(document.getElementById("historyPageSize").value) || 25;
  loadHistory();
});
document.getElementById("historyGoPage")?.addEventListener("click", () => {
  historyPageSize = Number(document.getElementById("historyPageSize")?.value) || historyPageSize;
  const page = Math.max(1, Number(document.getElementById("historyPageNumber").value) || 1);
  historyOffset = (page - 1) * historyPageSize;
  loadHistory();
});
document.getElementById("historyPrevious")?.addEventListener("click", () => {
  historyPageSize = Number(document.getElementById("historyPageSize")?.value) || historyPageSize;
  historyOffset = Math.max(0, historyOffset - historyPageSize);
  loadHistory();
});
document.getElementById("historyNext")?.addEventListener("click", () => {
  historyPageSize = Number(document.getElementById("historyPageSize")?.value) || historyPageSize;
  historyOffset += historyPageSize;
  loadHistory();
});
document.getElementById("historyRows")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-view-receipt]");
  const cancelButton = event.target.closest("[data-cancel-sale]");
  if (cancelButton) {
    if (!window.confirm("Cancel this sale and restore its items to stock?")) return;
    try {
      const result = await apiRequest(`/api/admin/sales/${cancelButton.dataset.cancelSale}/cancel`, { method: "POST" });
      await loadHistory();
      alert(result.message);
    } catch (error) {
      alert(error.message);
    }
    return;
  }
  if (!button) return;
  try {
    const { sale } = await apiRequest(`/api/pos/sales/${button.dataset.viewReceipt}/receipt`);
    renderReceipt(sale);
    receiptOverlay.hidden = false;
  } catch (error) {
    alert(error.message);
  }
});

let latestAdminReport;

async function loadAdminReport() {
  const params = new URLSearchParams();
  const from = document.getElementById("reportFrom")?.value;
  const to = document.getElementById("reportTo")?.value;
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const query = params.toString();
  const report = await apiRequest(`/api/admin/reports${query ? `?${query}` : ""}`);
  latestAdminReport = report;
  document.getElementById("summarySales").textContent = peso(report.summary.total_sales);
  document.getElementById("summaryTransactions").textContent = report.summary.transaction_count;
  document.getElementById("summaryAverage").textContent = peso(report.summary.average_sale);
  document.getElementById("summaryCashiers").textContent = report.cashiers.length;
  const content = document.getElementById("reportContent");
  const selectedPeriod = document.getElementById("reportPeriod").value;
  const periods = {
    daily: { label: "Daily sales", rows: report.daily_sales.map((row) => ({ period: row.sale_day, ...row })) },
    weekly: { label: "Weekly sales", rows: report.weekly_sales || [] },
    monthly: { label: "Monthly sales", rows: report.monthly_sales || [] },
  };
  const periodData = periods[selectedPeriod] || periods.daily;
  const maxSales = Math.max(1, ...periodData.rows.map((row) => Number(row.total_sales)));
  content.innerHTML = `<div class="report-summary report-content-summary">
      <article><span>Total sales</span><strong>${peso(report.summary.total_sales)}</strong></article>
      <article><span>Transactions</span><strong>${report.summary.transaction_count}</strong></article>
      <article><span>Average sale</span><strong>${peso(report.summary.average_sale)}</strong></article>
    </div>
    <section class="report-section">
      <h3>${periodData.label}</h3>
      <div class="report-chart" role="img" aria-label="${periodData.label} chart">
        ${periodData.rows.map((row) => `<div class="report-chart-column" title="${escapeHtml(row.period)}: ${peso(row.total_sales)}">
          <span>${peso(row.total_sales)}</span><i style="height:${Math.max(3, (Number(row.total_sales) / maxSales) * 100)}%"></i><small>${escapeHtml(row.period)}</small>
        </div>`).join("") || '<p class="report-empty">No sales recorded for this period.</p>'}
      </div>
      <div class="history-table-wrap"><table class="data-table"><thead><tr><th>Period</th><th>Transactions</th><th>Total sales</th></tr></thead><tbody>
      ${periodData.rows.map((row) => `<tr><td>${escapeHtml(row.period)}</td><td>${row.transaction_count}</td><td>${peso(row.total_sales)}</td></tr>`).join("") || '<tr><td colspan="3">No sales recorded</td></tr>'}
      </tbody></table></div>
    </section>
    ${activeAdminReportView === "cashier" ? `<section class="report-section"><h3>Cashier performance</h3>
      <div class="history-table-wrap"><table class="data-table"><thead><tr><th>Cashier</th><th>Transactions</th><th>Total sales</th></tr></thead><tbody>
      ${report.cashiers.map((cashier) => `<tr><td>${escapeHtml(cashier.name || cashier.username)}</td><td>${cashier.transaction_count}</td><td>${peso(cashier.total_sales)}</td></tr>`).join("") || '<tr><td colspan="3">No cashier transactions</td></tr>'}
      </tbody></table></div></section>` : `<section class="report-section"><h3>Best-selling products</h3>
      <div class="history-table-wrap"><table class="data-table"><thead><tr><th>Product</th><th>Quantity sold</th><th>Sales</th></tr></thead><tbody>
      ${report.best_sellers.map((product) => `<tr><td>${escapeHtml(product.product_name)}</td><td>${product.units_sold}</td><td>${peso(product.sales_total)}</td></tr>`).join("") || '<tr><td colspan="3">No sales recorded</td></tr>'}
      </tbody></table></div></section>`}`;
}

function auditQuery() {
      const params = new URLSearchParams();
      const search = document.getElementById("auditSearch").value.trim();
      const action = document.getElementById("auditAction").value;
      const from = document.getElementById("auditFrom").value;
      const to = document.getElementById("auditTo").value;
      const [sortField, sortDirection] = document.getElementById("auditSort").value.split(":");
      if (search) params.set("search", search);
      if (action) params.set("action", action);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("sort", sortField);
      params.set("direction", sortDirection);
      params.set("limit", String(auditPageSize));
      params.set("offset", String(auditOffset));
      return params.toString();
}

async function loadAuditTrail() {
      const rows = document.getElementById("auditRows");
      if (!rows) return;
      rows.innerHTML = '<tr><td colspan="5">Loading audit trail...</td></tr>';
      try {
        const data = await apiRequest(`/api/admin/audit?${auditQuery()}`);
        const logs = data.audit_logs || [];
        const pagination = data.pagination;
        const pageCount = Math.max(1, Math.ceil(pagination.count / pagination.limit));
        const currentPage = Math.floor(auditOffset / pagination.limit) + 1;
        document.getElementById("auditPageInfo").textContent =
          `Page ${currentPage} of ${pageCount} · ${pagination.count} activities`;
        document.getElementById("auditPageNumber").max = String(pageCount);
        document.getElementById("auditPageNumber").value = String(currentPage);
        document.getElementById("auditPrevious").disabled = auditOffset === 0;
        document.getElementById("auditNext").disabled = auditOffset + pagination.limit >= pagination.count;
        rows.innerHTML = logs.length ? logs.map((log) => `
          <tr>
            <td>${new Date(log.created_at).toLocaleString()}</td>
            <td>${escapeHtml(log.user?.name || log.user?.username || "Deleted user")}</td>
            <td><span class="inventory-badge">${escapeHtml(log.action)}</span></td>
            <td>${escapeHtml(log.description)}</td>
            <td>${escapeHtml(log.entity_type || "—")}${log.entity_id ? ` #${escapeHtml(log.entity_id)}` : ""}</td>
          </tr>`).join("") : '<tr><td colspan="5">No audit activities match these filters.</td></tr>';
      } catch (error) {
        rows.innerHTML = `<tr><td colspan="5">${escapeHtml(error.message)}</td></tr>`;
      }
}

const auditActions = [
      "auth.login", "auth.logout", "product.created", "product.updated",
      "product.archived", "product.deleted", "inventory.stock_adjusted",
      "category.created", "category.updated", "category.deleted",
      "sale.completed", "sale.cancelled", "user.created", "user.updated",
];
const auditActionSelect = document.getElementById("auditAction");
if (auditActionSelect) {
      auditActionSelect.innerHTML += auditActions.map((action) =>
        `<option value="${action}">${action.replaceAll(".", " ")}</option>`
      ).join("");
}
document.getElementById("filterAudit")?.addEventListener("click", () => {
      auditPageSize = Number(document.getElementById("auditPageSize").value) || 25;
      auditOffset = 0;
      loadAuditTrail();
});
document.getElementById("clearAuditFilters")?.addEventListener("click", () => {
      ["auditSearch", "auditFrom", "auditTo"].forEach((id) => {
        document.getElementById(id).value = "";
      });
      auditActionSelect.value = "";
      document.getElementById("auditSort").value = "createdAt:DESC";
      auditPageSize = Number(document.getElementById("auditPageSize").value) || 25;
      auditOffset = 0;
      loadAuditTrail();
});
document.getElementById("auditPrevious")?.addEventListener("click", () => {
      auditPageSize = Number(document.getElementById("auditPageSize").value) || auditPageSize;
      auditOffset = Math.max(0, auditOffset - auditPageSize);
      loadAuditTrail();
});
document.getElementById("auditNext")?.addEventListener("click", () => {
      auditPageSize = Number(document.getElementById("auditPageSize").value) || auditPageSize;
      auditOffset += auditPageSize;
      loadAuditTrail();
});
document.getElementById("auditGoPage")?.addEventListener("click", () => {
      auditPageSize = Number(document.getElementById("auditPageSize").value) || auditPageSize;
      const page = Math.max(1, Number(document.getElementById("auditPageNumber").value) || 1);
      auditOffset = (page - 1) * auditPageSize;
      loadAuditTrail();
});

document.getElementById("exportReport")?.addEventListener("click", () => {
  if (!latestAdminReport) return;
  const period = document.getElementById("reportPeriod").value;
  const rows = period === "weekly" ? latestAdminReport.weekly_sales
    : period === "monthly" ? latestAdminReport.monthly_sales
      : latestAdminReport.daily_sales.map((row) => ({ period: row.sale_day, ...row }));
  const csv = [
    ["Period", "Transactions", "Total sales"].join(","),
    ...(rows || []).map((row) =>
      [row.period || row.sale_day, row.transaction_count, row.total_sales].map((cell) =>
        `"${String(cell ?? "").replaceAll('"', '""')}"`
      ).join(",")
    ),
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `quickpos-${period}-sales-report.csv`;
  link.click();
  URL.revokeObjectURL(url);
});

if (isStaff) {
  const activityList = document.getElementById("activityList");
  const activityCount = document.getElementById("activityCount");
  apiRequest("/api/staff/activities")
    .then(({ activities }) => {
      activityCount.textContent = `${activities.length} ${activities.length === 1 ? "activity" : "activities"}`;
      activityList.innerHTML = activities.length ? activities.map((activity) =>
        `<div class="customer-row">
          <strong>${escapeHtml(activity.product?.product_name || "Product")} · ${escapeHtml(activity.type)}</strong>
          <span>${activity.quantity} ${escapeHtml(activity.product?.unit || "pcs")} · balance ${activity.balance_after} · ${escapeHtml(activity.note)}</span>
          <span>${new Date(activity.created_at).toLocaleString()}</span>
        </div>`).join("") : '<div class="manager-empty">No recorded stock activities</div>';
    })
    .catch((error) => {
      activityList.innerHTML = `<div class="manager-empty">${escapeHtml(error.message)}</div>`;
    });
  document.getElementById("openActivities")?.addEventListener("click", () => {
    document.getElementById("activityList").scrollIntoView({ behavior: "smooth" });
  });
}

window.addEventListener("hashchange", () => {
  if (!isAdmin) return;
  const views = {
    "": "pos",
    "#sales-reports": "sales-reports",
    "#cashier-report": "cashier-report",
    "#sales-transactions": "sales-transactions",
    "#audit-trail": "audit-trail",
  };
  const view = views[window.location.hash];
  if (!view) return;
  showAdminWorkspace(view);
  if (view === "sales-transactions") loadHistory();
  if (view === "audit-trail") loadAuditTrail();
  if (view === "sales-reports" || view === "cashier-report") {
    activeAdminReportView = view === "cashier-report" ? "cashier" : "sales";
    loadAdminReport().catch((error) => alert(error.message));
  }
});

if (isAdmin && window.location.hash === "#audit-trail") loadAuditTrail();
loadProducts();
