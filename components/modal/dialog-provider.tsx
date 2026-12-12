"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { userMessage } from "@/lib/repositories/errors";
import { FormContext, type Errors, type FormApi, type Values } from "./form";

export type SubmitResult = Errors | void | "keep";

export interface DialogConfig {
  title: string;
  submit?: string;
  danger?: boolean;
  wide?: boolean;
  /** Tanpa tombol Batal/Simpan bawaan (isi dialog menyediakan tombolnya). */
  nofoot?: boolean | ((f: FormApi) => boolean);
  initial?: Values;
  render: (f: FormApi) => ReactNode;
  /** Mengembalikan error per-field (dialog tetap terbuka), "keep" (tetap terbuka), atau kosong (tutup). */
  onSubmit?: (values: Values, f: FormApi) => SubmitResult | Promise<SubmitResult>;
}

interface DialogApi {
  open(cfg: DialogConfig): void;
  close(): void;
  /** Dialog konfirmasi untuk tindakan destruktif. */
  confirm(title: string, message: ReactNode, label: string, onConfirm: () => void | Promise<void>): void;
}
const Ctx = createContext<DialogApi | null>(null);
export function useDialog(): DialogApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("DialogProvider not found");
  return c;
}

const FOCUSABLE = 'button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])';

export function DialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ id: number; cfg: DialogConfig } | null>(null);
  const idRef = useRef(0);
  const currentRef = useRef(0);
  const openerRef = useRef<HTMLElement | null>(null);

  const close = useCallback(() => {
    currentRef.current = 0;
    setState(null);
    const o = openerRef.current;
    if (o && document.body.contains(o)) setTimeout(() => o.focus(), 0);
  }, []);

  const open = useCallback((cfg: DialogConfig) => {
    if (currentRef.current === 0) openerRef.current = document.activeElement as HTMLElement | null;
    const id = ++idRef.current;
    currentRef.current = id;
    setState({ id, cfg });
  }, []);

  const confirm = useCallback<DialogApi["confirm"]>((title, message, label, onConfirm) => {
    open({
      title, submit: label, danger: true,
      render: () => <p style={{ marginBottom: 14, color: "#d9d1e4" }}>{message}</p>,
      onSubmit: async () => { await onConfirm(); },
    });
  }, [open]);

  const api = useMemo<DialogApi>(() => ({ open, close, confirm }), [open, close, confirm]);

  return (
    <Ctx.Provider value={api}>
      {children}
      {state && <DialogView key={state.id} id={state.id} cfg={state.cfg} currentRef={currentRef} close={close} />}
    </Ctx.Provider>
  );
}

function DialogView({ id, cfg, currentRef, close }: { id: number; cfg: DialogConfig; currentRef: React.RefObject<number>; close: () => void }) {
  const [values, setValues] = useState<Values>(cfg.initial ?? {});
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [errVersion, setErrVersion] = useState(0);
  const dlgRef = useRef<HTMLDivElement>(null);

  const form = useMemo<FormApi>(() => ({
    values, errors,
    str: (n) => {
      const v = values[n];
      return Array.isArray(v) ? v.join(",") : (v ?? "");
    },
    set: (n, v) => setValues((s) => ({ ...s, [n]: v })),
    patch: (p) => { setValues((s) => ({ ...s, ...p })); setErrors({}); },
    close,
  }), [values, errors, close]);

  // Fokus awal: field bermasalah → field pertama → tombol kirim.
  const errCount = Object.keys(errors).length;
  useEffect(() => {
    const el = dlgRef.current;
    if (!el) return;
    const f = el.querySelector<HTMLElement>("[aria-invalid=true]") ?? el.querySelector<HTMLElement>("form input:not([type=hidden]),form select,form textarea");
    (f ?? el.querySelector<HTMLElement>("button[type=submit]") ?? el.querySelector<HTMLElement>(FOCUSABLE))?.focus();
  }, [errVersion]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (currentRef.current !== id) return;
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      const el = dlgRef.current;
      if (!el) return;
      const f = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !(x as HTMLButtonElement).disabled && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [id, close, currentRef]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!cfg.onSubmit) { close(); return; }
    setBusy(true);
    setSubmitError("");
    try {
      const r = await cfg.onSubmit(values, form);
      if (r === "keep") return;
      if (r && Object.keys(r).length) { setErrors(r); setErrVersion((v) => v + 1); return; }
      if (currentRef.current === id) close();
    } catch (e) {
      // Gagal menyimpan: dialog tetap terbuka dan pesan jelas ditampilkan (tidak pernah "tersimpan" palsu).
      setSubmitError(userMessage(e));
      setErrVersion((v) => v + 1);
    } finally {
      setBusy(false);
    }
  }

  const nofoot = typeof cfg.nofoot === "function" ? cfg.nofoot(form) : cfg.nofoot;
  return (
    <FormContext.Provider value={form}>
      <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div ref={dlgRef} className={`dlg ${cfg.wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={`dlg-t-${id}`}>
          <div className="dh">
            <h2 id={`dlg-t-${id}`}>{cfg.title}</h2>
            <button className="ibtn" type="button" onClick={close} aria-label="Close dialog"><Icon name="x" size={18} /></button>
          </div>
          {errCount > 0 && (
            <div className="al" role="alert">
              <Icon name="alert" size={16} />
              <div>Check the {errCount} highlighted {errCount === 1 ? "field" : "fields"} before saving. Nothing has been saved.</div>
            </div>
          )}
          {submitError && (
            <div className="al" role="alert">
              <Icon name="alert" size={16} />
              <div><b>Not saved.</b> {submitError}</div>
            </div>
          )}
          <form onSubmit={submit} noValidate>
            {cfg.render(form)}
            {!nofoot && (
              <div className="df">
                <button type="button" className="btn" onClick={close}>Cancel</button>
                <button type="submit" className={`btn ${cfg.danger ? "dng" : "pri"}`} disabled={busy}>{cfg.submit ?? "Save"}</button>
              </div>
            )}
          </form>
        </div>
      </div>
    </FormContext.Provider>
  );
}
