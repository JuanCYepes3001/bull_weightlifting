"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { LegalModal } from "@/components/legal/LegalModal";

const STORAGE_KEY = "bull-terms-accepted";
const CHANGE_EVENT = "bull-terms-accepted-change";

// En estas rutas el usuario ya está leyendo o aceptando los documentos.
const EXCLUDED_PREFIXES = ["/legal", "/accept-legal"];

// Respaldo en memoria por si el navegador bloquea localStorage.
let acceptedInMemory: string | null = null;

function readAccepted(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? acceptedInMemory;
  } catch {
    return acceptedInMemory;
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

function accept(version: string) {
  acceptedInMemory = version;
  try {
    localStorage.setItem(STORAGE_KEY, version);
  } catch {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// Ventana de entrada. Guarda la aceptación solo en este navegador: la
// evidencia legal sigue siendo la del registro (tabla legal_acceptances).
// `version` cambia cuando cambian los documentos y la ventana vuelve a salir.
export function TermsGate({ version }: { version: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  // En el servidor se asume aceptado para no pintar la ventana antes de leer el navegador.
  const accepted = useSyncExternalStore(
    subscribe,
    () => readAccepted() === version,
    () => true
  );
  const open = !accepted && !EXCLUDED_PREFIXES.some((p) => pathname.startsWith(p));

  useEffect(() => {
    if (open && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [open]);

  if (!open) return null;

  const linkClass =
    "text-white underline underline-offset-4 hover:text-crimson transition-colors";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="terms-gate-title"
      // Esc no cierra la ventana; los eventos de los modales anidados se ignoran.
      onCancel={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
      onClose={(e) => {
        // Chrome permite cerrar con un segundo Esc: se vuelve a abrir.
        if (e.target === e.currentTarget) dialogRef.current?.showModal();
      }}
      className="m-auto w-[90vw] max-w-md border border-white/10 bg-carbon/90 p-0 text-white backdrop:bg-black/50 backdrop:backdrop-blur-sm"
    >
      <div className="space-y-5 px-6 py-7 text-center">
        <h2
          id="terms-gate-title"
          className="font-heading text-sm uppercase tracking-widest text-white"
        >
          Términos y Condiciones
        </h2>
        {/* div y no p: LegalModal renderiza un <dialog> con bloques adentro */}
        <div className="font-body text-sm leading-relaxed text-white/70">
          Para navegar en la tienda, lee y acepta nuestros{" "}
          <LegalModal slug="terminos" className={linkClass}>
            Términos y Condiciones
          </LegalModal>{" "}
          y la{" "}
          <LegalModal slug="privacidad" className={linkClass}>
            Política de Privacidad
          </LegalModal>
          .
        </div>
        <button
          type="button"
          onClick={() => accept(version)}
          className="w-full bg-crimson px-6 py-3 font-heading text-xs uppercase tracking-widest text-white transition-opacity hover:opacity-85"
        >
          Acepto
        </button>
      </div>
    </dialog>
  );
}
