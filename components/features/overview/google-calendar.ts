"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/providers/app-provider";
import type { CalendarEvent } from "@/lib/calendar/ics";

export interface GoogleCalendar { events: CalendarEvent[]; failed: boolean }
const NONE: GoogleCalendar = { events: [], failed: false };

/** Acara Google untuk satu bulan. Hanya mode supabase; tanpa secret hasilnya kosong (fitur tak terlihat). */
export function useGoogleCalendar(month: string): GoogleCalendar {
  const { mode } = useApp();
  const [state, setState] = useState<GoogleCalendar & { month: string }>({ ...NONE, month: "" });
  useEffect(() => {
    if (mode !== "supabase") return;
    let live = true;
    fetch(`/api/v1/calendar/events?month=${month}`, { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const { data } = (await r.json()) as { data: { configured: boolean; events?: CalendarEvent[]; failed?: boolean } };
        if (live) setState({ month, events: data.events ?? [], failed: !!data.failed });
      })
      .catch(() => { if (live) setState({ month, events: [], failed: true }); });
    return () => { live = false; };
  }, [mode, month]);
  return state.month === month ? state : NONE;
}
