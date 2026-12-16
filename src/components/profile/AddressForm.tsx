"use client";

import { useState } from "react";
import { addAddressAction } from "@/app/actions/profile";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import {
  AddressForm as LocationFields,
  EMPTY_ADDRESS,
  type AddressValue,
} from "@/components/ui/AddressForm";

/**
 * Agregar dirección desde el perfil. Usa los mismos desplegables de país,
 * departamento y ciudad que el registro y el checkout, para que la dirección
 * guardada se pueda preseleccionar al comprar.
 */
export function AddressForm() {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [addr, setAddr] = useState<AddressValue>(EMPTY_ADDRESS);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const close = () => {
    setOpen(false);
    setLabel("");
    setIsDefault(false);
    setAddr(EMPTY_ADDRESS);
    setError(null);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!label.trim()) return setError("La etiqueta es requerida");
    if (!addr.country || !addr.state || !addr.city || !addr.address.trim()) {
      return setError("Completa país, departamento, ciudad y dirección");
    }

    const fd = new FormData();
    fd.append("label", label.trim());
    fd.append("street", addr.address.trim());
    fd.append("city", addr.city);
    fd.append("state", addr.state);
    fd.append("country", addr.country);
    if (addr.zip_code) fd.append("zip_code", addr.zip_code);
    fd.append("is_default", isDefault ? "true" : "false");

    setSubmitting(true);
    const result = await addAddressAction(fd);
    setSubmitting(false);
    if (result.error) setError(result.error);
    else close();
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="border border-dashed border-white/10 hover:border-crimson/50 text-white/30 hover:text-white/60 font-body text-xs tracking-widest uppercase px-6 py-4 w-full transition-colors text-left"
      >
        + Agregar dirección
      </button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="border border-white/10 p-6 space-y-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-heading text-sm text-white tracking-wider">NUEVA DIRECCIÓN</h3>
        <button
          type="button"
          onClick={close}
          className="font-body text-xs text-white/30 hover:text-white transition-colors"
        >
          Cancelar
        </button>
      </div>

      {error && (
        <div className="border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-400 font-body">
          {error}
        </div>
      )}

      <Input
        label="Etiqueta (ej. Casa)"
        placeholder="Casa"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        required
      />

      <LocationFields value={addr} onChange={setAddr} />

      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={isDefault}
          onChange={(e) => setIsDefault(e.target.checked)}
          className="accent-crimson"
        />
        <span className="font-body text-xs text-white/50">Establecer como dirección principal</span>
      </label>

      <Button type="submit" loading={submitting}>
        Guardar dirección
      </Button>
    </form>
  );
}
