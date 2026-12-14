"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";

export type Values = Record<string, string | string[]>;
export type Errors = Record<string, string>;

export interface FormApi {
  values: Values;
  errors: Errors;
  /** Nilai string field (kosong bila belum ada). */
  str(name: string): string;
  set(name: string, value: string | string[]): void;
  patch(p: Values): void;
  close(): void;
}

export const FormContext = createContext<FormApi | null>(null);
export function useForm(): FormApi {
  const f = useContext(FormContext);
  if (!f) throw new Error("useForm must be used inside a form dialog");
  return f;
}

interface BaseProps {
  name: string;
  label: string;
  req?: boolean;
  hint?: ReactNode;
  placeholder?: string;
  /** Dipanggil setelah nilai berubah (mis. memuat ulang kategori). */
  onValueChange?: (value: string, form: FormApi) => void;
}

function Shell({ name, label, req, hint, children, err }: Pick<BaseProps, "name" | "label" | "req" | "hint"> & { children: ReactNode; err?: string }) {
  const id = `f_${name}`;
  return (
    <div className="fld">
      <label htmlFor={id}>{label}{req && <> <span className="req" aria-hidden="true">*</span></>}</label>
      {children}
      {hint && <div className="hint" id={`${id}_h`}>{hint}</div>}
      {err && <div className="err" id={`${id}_e`}><Icon name="alert" size={14} /><span>{err}</span></div>}
    </div>
  );
}

function aria(name: string, hint: unknown, err?: string) {
  const d = [hint ? `f_${name}_h` : "", err ? `f_${name}_e` : ""].filter(Boolean).join(" ");
  return { id: `f_${name}`, name, "aria-invalid": err ? true : undefined, "aria-describedby": d || undefined } as const;
}

export function TextField({ type = "text", num, ...p }: BaseProps & { type?: "text" | "date" | "time" | "email" | "password" | "search"; num?: boolean }) {
  const f = useForm();
  const err = f.errors[p.name];
  return (
    <Shell {...p} err={err}>
      <input className="in" type={type} {...aria(p.name, p.hint, err)} required={p.req} placeholder={p.placeholder}
        inputMode={num ? "decimal" : undefined} value={f.str(p.name)} autoComplete={type === "password" ? "off" : undefined}
        onChange={(e) => { f.set(p.name, e.target.value); p.onValueChange?.(e.target.value, f); }} />
    </Shell>
  );
}

export type Option = string | [value: string, label: string];
export function SelectField({ options, ...p }: BaseProps & { options: Option[] }) {
  const f = useForm();
  const err = f.errors[p.name];
  return (
    <Shell {...p} err={err}>
      <select className="in" {...aria(p.name, p.hint, err)} required={p.req} value={f.str(p.name)}
        onChange={(e) => { f.set(p.name, e.target.value); p.onValueChange?.(e.target.value, f); }}>
        {options.map((o) => {
          const [v, l] = Array.isArray(o) ? o : [o, o];
          return <option key={v} value={v}>{l}</option>;
        })}
      </select>
    </Shell>
  );
}

export function TextAreaField({ rows, ...p }: BaseProps & { rows?: number }) {
  const f = useForm();
  const err = f.errors[p.name];
  return (
    <Shell {...p} err={err}>
      <textarea className="in" rows={rows} {...aria(p.name, p.hint, err)} required={p.req} placeholder={p.placeholder}
        value={f.str(p.name)} onChange={(e) => { f.set(p.name, e.target.value); p.onValueChange?.(e.target.value, f); }} />
    </Shell>
  );
}

/** Kotak centang; nilai disimpan sebagai "1" (aktif) atau "" (nonaktif). */
export function CheckField({ name, label, hint, onValueChange }: Pick<BaseProps, "name" | "label" | "hint" | "onValueChange">) {
  const f = useForm();
  return (
    <div className="fld" style={{ marginBottom: 4 }}>
      <label className="chk" htmlFor={`f_${name}`} style={{ fontWeight: 500 }}>
        <input id={`f_${name}`} name={name} type="checkbox" checked={f.str(name) === "1"} aria-describedby={hint ? `f_${name}_h` : undefined}
          onChange={(e) => { f.set(name, e.target.checked ? "1" : ""); onValueChange?.(e.target.checked ? "1" : "", f); }} />
        {label}
      </label>
      {hint && <div className="hint" id={`f_${name}_h`} style={{ marginTop: -6 }}>{hint}</div>}
    </div>
  );
}

export function FormError({ name }: { name: string }) {
  const f = useForm();
  const e = f.errors[name];
  return e ? <div className="err" id={`f_${name}_e`}><Icon name="alert" size={14} /><span>{e}</span></div> : null;
}
