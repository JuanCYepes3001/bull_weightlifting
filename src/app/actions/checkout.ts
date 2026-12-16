"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendWhatsApp, buildOrderConfirmationMessage } from "@/lib/whatsapp";
import { sendOrderConfirmationEmail } from "@/lib/email";
import {
  createPayPalOrder,
  capturePayPalOrder,
  getPayPalOrderAmount,
  copToUSD,
} from "@/lib/paypal";
import { buildWompiCheckoutUrl, isWompiConfigured } from "@/lib/wompi";
import { expireStaleWompiOrders } from "@/lib/payments";
import { normalizeWhatsAppNumber } from "@/lib/phone";
import { isCustomizableProduct } from "@/lib/customization";

export interface CheckoutItem {
  variantId: string;
  productName: string;
  size: string;
  color: string;
  price: number;
  quantity: number;
}

export interface ShippingAddress {
  full_name: string;
  phone: string;
  country: string;
  state: string;
  city: string;
  address: string;
  zip_code?: string;
  notes?: string;
}

export type CheckoutResult = { error: string } | { orderId: string };

// All accepted payment methods — any other value is rejected before hitting the DB.
// "simulado" creates an "approved" order without charging anything, so it's
// excluded outside development — otherwise anyone could drain real stock
// without paying.
const VALID_PAYMENT_METHODS = new Set([
  "nequi", "daviplata", "dollar_app", "global66", "contraentrega",
  ...(process.env.NODE_ENV === "production" ? [] : ["simulado"]),
]);

// Payment methods that require manual verification before fulfillment
const MANUAL_METHODS = new Set(["nequi", "daviplata", "dollar_app", "global66"]);

const INVALID_WHATSAPP_ERROR =
  "Ingresa un número de WhatsApp válido (ej: 3001234567, o +1 5551234567 si es internacional).";

// The WhatsApp number is mandatory for every order: confirmation, order
// progress and trusa personalization are all handled through it. Stored
// normalized (E.164) so lib/whatsapp.ts can send to international numbers.
function withValidWhatsApp(shipping: ShippingAddress): ShippingAddress | null {
  const phone = normalizeWhatsAppNumber(shipping.phone ?? "");
  return phone ? { ...shipping, phone } : null;
}

/* ─── Shared: create DB order ──────────────────────────── */

// Resolved product type from the joined query
type VariantWithPrice = {
  id: string;
  stock: number;
  products: {
    price: number;
    is_on_sale: boolean;
    sale_price: number | null;
    slug?: string;
  } | null;
};

async function insertOrder(
  items: CheckoutItem[],
  shipping: ShippingAddress,
  paymentMethod: string,
  paymentId: string,
  paymentStatus: string,
  // false for gateway payments still awaiting a result — the confirmation is
  // sent by lib/payments.ts once the gateway approves the payment
  notify = true
): Promise<{ orderId: string; total: number; email: string | null } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Debes iniciar sesión para completar la compra" };

  // Fetch stock AND canonical prices from DB — client-supplied prices are never trusted
  const variantIds = items.map((i) => i.variantId);
  const { data: variants, error: stockError } = await supabase
    .from("product_variants")
    .select("id, stock, products(price, is_on_sale, sale_price, slug)")
    .in("id", variantIds);

  if (stockError || !variants) return { error: "Error al verificar disponibilidad" };

  // Manual transfers are still unverified here: their customization request is
  // sent by updateOrderStatusAction once the admin confirms the payment
  const needsCustomization =
    !MANUAL_METHODS.has(paymentMethod) &&
    (variants as VariantWithPrice[]).some((v) => isCustomizableProduct(v.products?.slug));

  // Build server-side price map from DB values
  const priceMap = new Map<string, number>();
  for (const v of variants as VariantWithPrice[]) {
    if (v.products) {
      const p = v.products;
      priceMap.set(v.id, p.is_on_sale && p.sale_price != null ? p.sale_price : p.price);
    }
  }

  for (const item of items) {
    const v = (variants as VariantWithPrice[]).find((v) => v.id === item.variantId);
    if (!v) return { error: `Variante no encontrada para ${item.productName}` };
    if (v.stock < item.quantity)
      return {
        error: `Sin stock suficiente para ${item.productName} (${item.size} / ${item.color})`,
      };
    if (!priceMap.has(item.variantId))
      return { error: `Precio no disponible para ${item.productName}` };
  }

  // Total computed exclusively from DB prices — client-supplied item.price is ignored
  const total = items.reduce((s, i) => s + (priceMap.get(i.variantId) ?? 0) * i.quantity, 0);

  // Single transactional RPC: inserts order + order_items + decrements stock
  // atomically. Any failure (network, insufficient stock, constraint) rolls back
  // everything — no orphan orders, no inconsistent stock (fixes #5 and #6).
  // Runs with the service role: create_order is not callable by end users
  // (migration 020), so nobody can forge an "approved" order from the browser.
  const { data: orderId, error: orderError } = await createAdminClient().rpc("create_order", {
    p_user_id: user.id,
    p_status: "pending",
    p_total: total,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    p_shipping_address: shipping as any,
    p_payment_id: paymentId,
    p_payment_status: paymentStatus,
    p_notes: shipping.notes || null,
    p_items: items.map((i) => ({
      variant_id: i.variantId,
      quantity: i.quantity,
      unit_price: priceMap.get(i.variantId) ?? 0,  // DB price, not client price
    })),
  });

  if (orderError || !orderId) {
    const isStockError = orderError?.message?.includes("insufficient_stock");
    return {
      error: isStockError
        ? "Sin stock suficiente para uno o más productos del carrito"
        : "Error al crear la orden. Intenta de nuevo.",
    };
  }

  const order = { id: orderId as string };
  const email = user.email ?? null;
  if (!notify) return { orderId: order.id, total, email };

  // Non-blocking notifications — after() ensures these run after the response/redirect
  after(async () => {
    await sendWhatsApp(
      shipping.phone,
      buildOrderConfirmationMessage({ orderId: order.id, items, total, paymentMethod, shipping, needsCustomization })
    );
    if (user && "email" in user && user.email) {
      await sendOrderConfirmationEmail({
        to: user.email,
        orderId: order.id,
        items,
        total,
        paymentMethod,
        shipping,
      });
    }
  });

  return { orderId: order.id, total, email };
}

/* ─── Standard checkout (Nequi / Daviplata / COD / Simulado) */

export async function createOrderAction(
  items: CheckoutItem[],
  shipping: ShippingAddress,
  paymentMethod: string
): Promise<CheckoutResult> {
  if (!items.length) return { error: "El carrito está vacío" };
  if (!VALID_PAYMENT_METHODS.has(paymentMethod))
    return { error: "Método de pago no válido." };
  const validShipping = withValidWhatsApp(shipping);
  if (!validShipping) return { error: INVALID_WHATSAPP_ERROR };

  const isManual = MANUAL_METHODS.has(paymentMethod);
  const paymentStatus = isManual
    ? "pending_verification"
    : paymentMethod === "contraentrega"
    ? "cod_pending"
    : "approved"; // simulado

  const result = await insertOrder(
    items,
    validShipping,
    paymentMethod,
    `${paymentMethod.toUpperCase()}-${Date.now()}`,
    paymentStatus
  );

  if ("error" in result) return result;

  redirect(
    `/checkout/success?order=${result.orderId}${isManual ? `&method=${paymentMethod}` : ""}`
  );
}

/** Current total of a cart from DB prices, verifying there is enough stock. */
async function quoteCart(items: CheckoutItem[]): Promise<{ total: number } | { error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_variants")
    .select("id, stock, products(price, is_on_sale, sale_price)")
    .in("id", items.map((i) => i.variantId));
  if (error || !data) return { error: "Error al verificar disponibilidad" };

  let total = 0;
  for (const item of items) {
    const v = (data as VariantWithPrice[]).find((row) => row.id === item.variantId);
    if (!v?.products) return { error: `Precio no disponible para ${item.productName}` };
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || v.stock < item.quantity) {
      return { error: `Sin stock suficiente para ${item.productName}` };
    }
    const p = v.products;
    total += (p.is_on_sale && p.sale_price != null ? p.sale_price : p.price) * item.quantity;
  }
  return { total };
}

/* ─── PayPal: step 1 — create order + store pending data ── */

export async function createPayPalOrderAction(
  items: CheckoutItem[],
  shipping: ShippingAddress
): Promise<{ approvalUrl: string } | { error: string }> {
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET) {
    return { error: "PayPal no está configurado en este servidor." };
  }
  // Validated before charging: a bad number must never surface after capture
  const validShipping = withValidWhatsApp(shipping);
  if (!validShipping) return { error: INVALID_WHATSAPP_ERROR };

  // Re-fetch canonical prices from DB — client-supplied prices are never trusted
  const supabase = await createClient();
  const variantIds = items.map((i) => i.variantId);
  const { data: pricingVariants, error: priceError } = await supabase
    .from("product_variants")
    .select("id, products(price, is_on_sale, sale_price)")
    .in("id", variantIds);

  if (priceError || !pricingVariants) return { error: "Error al verificar precios." };

  const paypalPriceMap = new Map<string, number>();
  for (const v of pricingVariants as VariantWithPrice[]) {
    if (v.products) {
      const p = v.products;
      paypalPriceMap.set(v.id, p.is_on_sale && p.sale_price != null ? p.sale_price : p.price);
    }
  }

  const total = items.reduce((s, i) => s + (paypalPriceMap.get(i.variantId) ?? 0) * i.quantity, 0);
  const siteUrl = process.env.SITE_URL ?? "http://localhost:3000";

  try {
    const { paypalOrderId, approvalUrl } = await createPayPalOrder(
      total,
      `bull-${Date.now()}`,
      `${siteUrl}/checkout/paypal-return`,
      `${siteUrl}/checkout`
    );

    // Store pending checkout in a short-lived cookie. The customer can edit their
    // own cookies, so amounts are recomputed from the DB when finalizing.
    const jar = await cookies();
    jar.set(
      "paypal_pending",
      JSON.stringify({ items, shipping: validShipping, paypalOrderId }),
      { maxAge: 60 * 15, httpOnly: true, sameSite: "lax", path: "/" }
    );

    return { approvalUrl };
  } catch {
    return { error: "Error al conectar con PayPal. Intenta de nuevo." };
  }
}

/* ─── PayPal: step 2 — capture + create DB order ────────── */

export async function finalizePayPalOrderAction(
  paypalOrderId: string
): Promise<{ orderId: string } | { error: string }> {
  const jar = await cookies();
  const raw = jar.get("paypal_pending")?.value;
  if (!raw) return { error: "Sesión de pago expirada. Intenta de nuevo desde el carrito." };

  let pending: { items: CheckoutItem[]; shipping: ShippingAddress; paypalOrderId: string };
  try {
    pending = JSON.parse(raw);
  } catch {
    return { error: "Datos de pago inválidos." };
  }

  if (pending.paypalOrderId !== paypalOrderId) {
    return { error: "El token de PayPal no coincide con la sesión." };
  }

  try {
    // Checked BEFORE capturing: the cart must still be available and cost
    // exactly what the customer approved in PayPal, so nobody pays for one cart
    // and receives another, and nobody is charged for an order that can't exist
    const quote = await quoteCart(pending.items);
    if ("error" in quote) return quote;
    const expectedUSD = copToUSD(quote.total);
    const matchesCart = (amount: string) =>
      Math.abs(parseFloat(amount) - parseFloat(expectedUSD)) <= 0.02;

    const approvedAmount = await getPayPalOrderAmount(paypalOrderId);
    if (!matchesCart(approvedAmount)) {
      console.error(`[PayPal] Cart mismatch: approved=${approvedAmount} expected=${expectedUSD}`);
      return { error: "El total del carrito cambió. No se realizó ningún cobro; intenta de nuevo." };
    }

    const { status, captureId, capturedAmount } = await capturePayPalOrder(paypalOrderId);
    if (status !== "COMPLETED") {
      return { error: `Pago no completado (estado: ${status}). Intenta de nuevo.` };
    }
    if (!matchesCart(capturedAmount)) {
      console.error(`[PayPal] Amount mismatch: captured=${capturedAmount} expected=${expectedUSD}`);
      return { error: "El monto capturado no coincide con el total. Contacta soporte." };
    }

    const result = await insertOrder(
      pending.items,
      pending.shipping,
      "paypal",
      captureId,
      "approved"
    );

    if ("error" in result) return result;

    jar.delete("paypal_pending");
    return { orderId: result.orderId };
  } catch {
    return { error: "Error al capturar el pago de PayPal." };
  }
}

/* ─── Wompi (tarjeta / PSE / Nequi) ─────────────────────────
 * 1. Creates the order with stock reserved and payment_status "wompi_pending".
 * 2. Returns the signed Wompi checkout URL; the customer pays there.
 * 3. Wompi redirects to /checkout/wompi-return and notifies
 *    /api/webhooks/wompi — both apply the result via lib/payments.ts.
 */

const WOMPI_LINK_TTL_MS = 60 * 60 * 1000;

export async function createWompiCheckoutAction(
  items: CheckoutItem[],
  shipping: ShippingAddress
): Promise<{ checkoutUrl: string } | { error: string }> {
  if (!items.length) return { error: "El carrito está vacío" };
  if (!isWompiConfigured()) {
    return { error: "El pago con tarjeta / PSE no está configurado en este servidor." };
  }
  const validShipping = withValidWhatsApp(shipping);
  if (!validShipping) return { error: INVALID_WHATSAPP_ERROR };

  const reference = `WOMPI-${crypto.randomUUID()}`;
  const result = await insertOrder(items, validShipping, "wompi", reference, "wompi_pending", false);
  if ("error" in result) return result;

  // Housekeeping: release stock held by abandoned Wompi checkouts
  after(async () => {
    try {
      await expireStaleWompiOrders();
    } catch (err) {
      console.error("[Wompi] Expiry job failed:", err);
    }
  });

  const siteUrl = process.env.SITE_URL ?? "http://localhost:3000";
  const checkoutUrl = buildWompiCheckoutUrl({
    reference,
    amountInCents: Math.round(result.total * 100),
    redirectUrl: `${siteUrl}/checkout/wompi-return`,
    expiresAt: new Date(Date.now() + WOMPI_LINK_TTL_MS),
    customer: {
      email: result.email ?? undefined,
      fullName: validShipping.full_name,
      phone: validShipping.phone,
    },
  });

  return { checkoutUrl };
}
