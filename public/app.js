"use strict";

const MAX_RUPEES = 1_000_000;

const form = document.getElementById("checkout-form");
const amountInput = document.getElementById("amount");
const receiptInput = document.getElementById("receipt");
const nameInput = document.getElementById("name");
const emailInput = document.getElementById("email");
const contactInput = document.getElementById("contact");
const payButton = document.getElementById("pay-button");
const refreshButton = document.getElementById("refresh-button");
const clearLogButton = document.getElementById("clear-log-button");

const amountError = document.getElementById("amount-error");
const receiptError = document.getElementById("receipt-error");
const emailError = document.getElementById("email-error");

const statusPanel = document.getElementById("status-panel");
const statusBadge = document.getElementById("status-badge");
const statusMessage = document.getElementById("status-message");
const detailsList = document.getElementById("details-list");
const activityLog = document.getElementById("activity-log");

let lastOrderId = null;

const formatINR = (paise) => {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(rupees);
};

const addLog = (message) => {
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString();
  li.textContent = `[${time}] ${message}`;
  activityLog.prepend(li);
};

const setFieldError = (input, errorEl, message) => {
  if (message) {
    input.setAttribute("aria-invalid", "true");
    errorEl.textContent = message;
    errorEl.hidden = false;
  } else {
    input.removeAttribute("aria-invalid");
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
};

const setStatus = (state, badgeText, message, details = null) => {
  statusPanel.hidden = false;
  statusPanel.dataset.state = state;
  statusBadge.textContent = badgeText;
  statusMessage.textContent = message;

  detailsList.replaceChildren();
  if (details && Object.keys(details).length > 0) {
    for (const [label, value] of Object.entries(details)) {
      if (value === undefined || value === null || value === "") {
        continue;
      }
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = String(value);
      detailsList.append(dt, dd);
    }
    detailsList.hidden = false;
  } else {
    detailsList.hidden = true;
  }

  refreshButton.hidden = !lastOrderId;
};

const parseWholeRupees = () => {
  const raw = amountInput.value.trim();
  if (!raw) {
    return { error: "Please enter an amount in rupees." };
  }
  if (!/^\d+$/.test(raw)) {
    return { error: "Enter whole rupees using digits only (e.g., 500)." };
  }
  const rupees = Number(raw);
  if (!Number.isSafeInteger(rupees) || rupees < 1) {
    return { error: "Minimum amount is ₹1." };
  }
  if (rupees > MAX_RUPEES) {
    return { error: `Maximum demo amount is ₹${MAX_RUPEES.toLocaleString("en-IN")}.` };
  }
  return { rupees, paise: rupees * 100 };
};

const updatePayButtonLabel = () => {
  const result = parseWholeRupees();
  payButton.textContent = result.error ? "Pay with Razorpay" : `Pay ${formatINR(result.paise)}`;
};

const validateAmountField = () => {
  const result = parseWholeRupees();
  setFieldError(amountInput, amountError, result.error || "");
  return !result.error;
};

const validateReceiptField = () => {
  const raw = receiptInput.value.trim();
  if (raw.length > 40) {
    setFieldError(receiptInput, receiptError, "Receipt ID must be 40 characters or fewer.");
    return false;
  }
  setFieldError(receiptInput, receiptError, "");
  return true;
};

const validateEmailField = () => {
  const raw = emailInput.value.trim();
  if (raw && !emailInput.validity.valid) {
    setFieldError(emailInput, emailError, "Please enter a valid email address.");
    return false;
  }
  setFieldError(emailInput, emailError, "");
  return true;
};

// Clear errors while typing; validate on blur (non-intrusive UX).
amountInput.addEventListener("input", () => {
  setFieldError(amountInput, amountError, "");
  updatePayButtonLabel();
});
amountInput.addEventListener("blur", () => {
  if (amountInput.value.trim() !== "") {
    validateAmountField();
  }
});

receiptInput.addEventListener("input", () => setFieldError(receiptInput, receiptError, ""));
receiptInput.addEventListener("blur", validateReceiptField);

emailInput.addEventListener("input", () => setFieldError(emailInput, emailError, ""));
emailInput.addEventListener("blur", () => {
  if (emailInput.value.trim() !== "") {
    validateEmailField();
  }
});

clearLogButton.addEventListener("click", () => {
  activityLog.replaceChildren();
});

const fetchJson = async (url, options = {}) => {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const details = Array.isArray(data.errors) ? ` (${data.errors.join(" ")})` : "";
    throw new Error(`${data.message || "Request failed"}${details}`);
  }
  return data;
};

const refreshOrderStatus = async () => {
  if (!lastOrderId) {
    return;
  }
  refreshButton.disabled = true;
  try {
    const result = await fetchJson(`/api/payments/orders/${encodeURIComponent(lastOrderId)}/payments`);
    const { order, payments } = result.data;
    const latestPayment = payments[0];

    const state =
      order.status === "paid"
        ? "success"
        : order.status === "failed"
          ? "error"
          : "pending";

    setStatus(
      state,
      order.status.toUpperCase(),
      `Order status refreshed from MongoDB (${payments.length} payment record(s)).`,
      {
        "Order ID": order.razorpayOrderId,
        "Order Status": order.status,
        "Amount": formatINR(order.amount),
        "Payment ID": latestPayment?.razorpayPaymentId,
        "Payment Status": latestPayment?.status,
        "Signature Verified": latestPayment ? String(latestPayment.signatureVerified) : "N/A"
      }
    );
    addLog(`Refreshed ${order.razorpayOrderId}: order=${order.status}, payment=${latestPayment?.status || "none"}`);
  } catch (err) {
    setStatus("error", "ERROR", err.message);
    addLog(`Refresh failed: ${err.message}`);
  } finally {
    refreshButton.disabled = false;
  }
};

refreshButton.addEventListener("click", refreshOrderStatus);

const setSubmitting = (isSubmitting) => {
  payButton.disabled = isSubmitting;
  if (isSubmitting) {
    payButton.textContent = "Processing...";
  } else {
    updatePayButtonLabel();
  }
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const okAmount = validateAmountField();
  const okReceipt = validateReceiptField();
  const okEmail = validateEmailField();

  if (!okAmount) {
    amountInput.focus();
    return;
  }
  if (!okReceipt) {
    receiptInput.focus();
    return;
  }
  if (!okEmail) {
    emailInput.focus();
    return;
  }

  if (typeof window.Razorpay !== "function") {
    setStatus("error", "ERROR", "Razorpay Checkout SDK failed to load. Check your internet connection or CSP settings.");
    addLog("Razorpay SDK not loaded.");
    return;
  }

  const { paise } = parseWholeRupees();
  const receipt = receiptInput.value.trim();

  setSubmitting(true);
  setStatus("pending", "CREATING ORDER", "Creating order on backend...");
  addLog(`Creating order for ${formatINR(paise)} (${paise} paise)...`);

  try {
    const createPayload = {
      amount: paise,
      currency: "INR",
      ...(receipt ? { receipt } : {})
    };

    const created = await fetchJson("/api/payments/create-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(createPayload)
    });

    const order = created.data;
    lastOrderId = order.razorpayOrderId;
    addLog(`Order created: ${order.razorpayOrderId} (receipt: ${order.receipt})`);

    setStatus("pending", "CHECKOUT OPEN", "Complete the payment in the Razorpay Test Checkout popup.", {
      "Order ID": order.razorpayOrderId,
      "Receipt": order.receipt,
      "Amount": formatINR(order.amount),
      "Order Status": order.status
    });

    const options = {
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: "Razorpay Demo App",
      description: `Test order ${order.receipt}`,
      order_id: order.razorpayOrderId,
      prefill: {
        name: nameInput.value.trim() || undefined,
        email: emailInput.value.trim() || undefined,
        contact: contactInput.value.trim() || undefined
      },
      theme: {
        color: "#1a56db"
      },
      modal: {
        ondismiss: () => {
          setSubmitting(false);
          setStatus("pending", "CANCELLED", "Checkout popup was closed before completing payment.", {
            "Order ID": order.razorpayOrderId,
            "Amount": formatINR(order.amount)
          });
          addLog(`Checkout dismissed for ${order.razorpayOrderId}.`);
        }
      },
      handler: async (response) => {
        setStatus("pending", "VERIFYING", "Verifying payment signature with backend...");
        addLog(`Payment returned by Checkout (${response.razorpay_payment_id}). Verifying...`);

        try {
          const verified = await fetchJson("/api/payments/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            })
          });

          const verifiedOrder = verified.data.order;
          const verifiedPayment = verified.data.payment;

          setStatus("success", "VERIFIED", verified.message || "Payment verified successfully!", {
            "Order ID": verifiedOrder.razorpayOrderId,
            "Order Status": verifiedOrder.status,
            "Payment ID": verifiedPayment.razorpayPaymentId,
            "Payment Status": verifiedPayment.status,
            "Signature Verified": String(verifiedPayment.signatureVerified),
            "Amount": formatINR(verifiedPayment.amount)
          });
          addLog(`Payment verified! order=${verifiedOrder.status}, payment=${verifiedPayment.status}`);
        } catch (verifyError) {
          setStatus("error", "VERIFY FAILED", verifyError.message, {
            "Order ID": order.razorpayOrderId,
            "Payment ID": response.razorpay_payment_id
          });
          addLog(`Verification failed: ${verifyError.message}`);
        } finally {
          setSubmitting(false);
        }
      }
    };

    const rzp = new window.Razorpay(options);
    rzp.on("payment.failed", (failure) => {
      const desc = failure?.error?.description || "Payment failed in Razorpay Checkout.";
      const code = failure?.error?.code || "UNKNOWN";
      setStatus("error", "FAILED", `${desc} (${code})`, {
        "Order ID": order.razorpayOrderId,
        "Error Code": code
      });
      addLog(`Payment failed: ${code} - ${desc}`);
      setSubmitting(false);
    });

    rzp.open();
  } catch (err) {
    setStatus("error", "ERROR", err.message);
    addLog(`Error: ${err.message}`);
    setSubmitting(false);
  }
});

updatePayButtonLabel();
