import { COUNTRIES, STATES_BY_COUNTRY } from "@/lib/locationData";
import type { AddressValue } from "@/components/ui/AddressForm";
import type { Address } from "@/types";

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Nombre legible del departamento/estado ("ANT" → "Antioquia"). Si no hay lista para ese país, devuelve el valor tal cual. */
export function stateName(countryCode: string | undefined, state: string | undefined): string {
  if (!state) return "";
  return STATES_BY_COUNTRY[countryCode ?? ""]?.find((s) => s.code === state)?.name ?? state;
}

export function countryName(countryCode: string | undefined): string {
  return COUNTRIES.find((c) => c.code === countryCode)?.name ?? countryCode ?? "";
}

/**
 * Convierte una dirección guardada en el valor que usan los desplegables de
 * AddressForm. Las direcciones antiguas del perfil se guardaban con texto
 * libre ("cundinamarca", "bogota") y sin país: aquí se emparejan por nombre,
 * sin importar tildes ni mayúsculas, con el código del departamento y la
 * ciudad de la lista, para que el checkout las preseleccione.
 */
export function addressToValue(addr: Address): AddressValue {
  const country = addr.country ?? "CO";
  const rawState = addr.state ?? addr.department ?? "";
  const states = STATES_BY_COUNTRY[country] ?? [];

  const stateData =
    states.find((s) => s.code === rawState) ??
    states.find((s) => normalize(s.name) === normalize(rawState));

  const rawCity = addr.city ?? "";
  const city = stateData?.cities.find((c) => normalize(c) === normalize(rawCity)) ?? rawCity;

  return {
    country,
    state: stateData?.code ?? rawState,
    city,
    address: addr.street ?? "",
    zip_code: addr.zip_code ?? "",
  };
}
