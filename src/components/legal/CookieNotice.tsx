"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";

const STORAGE_KEY = "bull-cookie-notice";
const CHANGE_EVENT = "bull-cookie-notice-change";

// Respaldo en memoria: si el navegador bloquea localStorage, el aviso igual
// se puede cerrar (reaparece al recargar).
let dismissedInMemory = false;

function isDismissed(): boolean {
  try {
    return dismissedInMemory || localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return dismissedInMemory;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function dismiss() {
  dismissedInMemory = true;
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// Aviso informativo: el sitio solo usa cookies necesarias. Si se agrega
// analítica o publicidad, hay que pedir consentimiento (aceptar/rechazar).
export function CookieNotice() {
  // En el servidor se asume cerrado para no mostrarlo antes de leer el navegador.
  const dismissed = useSyncExternalStore(subscribe, isDismissed, () => true);

  if (dismissed) return null;

  return (
    <aside
      aria-label="Aviso de cookies"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-3xl flex-col gap-4 border border-white/10 bg-carbon px-5 py-4 shadow-lg sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="font-body text-xs leading-relaxed text-white/70">
        Usamos solo las cookies necesarias para que la tienda funcione: inicio de
        sesión, carrito y pagos.{" "}
        <Link
          href="/legal/privacidad"
          className="text-white underline underline-offset-4 hover:text-crimson transition-colors"
        >
          Ver política de privacidad
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        className="shrink-0 bg-crimson px-6 py-2.5 font-heading text-xs uppercase tracking-widest text-white transition-opacity hover:opacity-85"
      >
        Entendido
      </button>
    </aside>
  );
}
