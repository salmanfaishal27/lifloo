"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/icon";

type ToastFn = (message: string, icon?: IconName) => void;
const Ctx = createContext<ToastFn>(() => {});
export const useToast = (): ToastFn => useContext(Ctx);

interface Item { id: number; message: string; icon: IconName }
let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const toast = useCallback<ToastFn>((message, icon = "check") => {
    const id = ++seq;
    setItems((x) => [...x, { id, message, icon }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3600);
  }, []);
  const value = useMemo(() => toast, [toast]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toast" role="status" aria-live="polite">
        {items.map((i) => (
          <div key={i.id}><Icon name={i.icon} size={16} /><span>{i.message}</span></div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
