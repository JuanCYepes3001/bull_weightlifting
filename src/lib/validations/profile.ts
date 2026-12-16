import { z } from "zod";

export const updateProfileSchema = z.object({
  name: z.string().min(2, "El nombre debe tener al menos 2 caracteres"),
  phone: z.string().optional(),
});

export const addAddressSchema = z.object({
  label: z.string().min(1, "La etiqueta es requerida"),
  street: z.string().min(5, "Ingresa una dirección válida"),
  city: z.string().min(2, "La ciudad es requerida"),
  // Código del departamento/estado (ej. "ANT") o texto libre en países sin lista.
  state: z.string().min(1, "El departamento es requerido"),
  country: z.string().length(2, "El país es requerido"),
  zip_code: z.string().optional(),
  is_default: z.boolean().optional().default(false),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type AddAddressInput = z.infer<typeof addAddressSchema>;
