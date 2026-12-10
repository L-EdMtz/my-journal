"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getLocalTodayString } from "@/lib/entries";

interface MiniCalendarProps {
  entryDates: Set<string>;
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
}

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

export default function MiniCalendar({
  entryDates,
  selectedDate,
  onSelectDate,
}: MiniCalendarProps) {
  const today = useMemo(() => getLocalTodayString(), []);
  const [viewDate, setViewDate] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const monthLabel = useMemo(() => {
    const label = new Intl.DateTimeFormat("es-ES", {
      month: "long",
      year: "numeric",
    }).format(new Date(viewDate.year, viewDate.month, 1));
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, [viewDate]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewDate.year, viewDate.month, 1);
    const daysInMonth = new Date(
      viewDate.year,
      viewDate.month + 1,
      0
    ).getDate();
    // Monday-first offset (0 = Mon, 6 = Sun)
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: ({ day: number; dateStr: string } | null)[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const m = String(viewDate.month + 1).padStart(2, "0");
      const d = String(day).padStart(2, "0");
      cells.push({
        day,
        dateStr: `${viewDate.year}-${m}-${d}`,
      });
    }
    return cells;
  }, [viewDate]);

  function prevMonth() {
    setViewDate((prev) =>
      prev.month === 0
        ? { year: prev.year - 1, month: 11 }
        : { year: prev.year, month: prev.month - 1 }
    );
  }

  function nextMonth() {
    setViewDate((prev) =>
      prev.month === 11
        ? { year: prev.year + 1, month: 0 }
        : { year: prev.year, month: prev.month + 1 }
    );
  }

  return (
    <div
      className="rounded-xl p-3 border"
      style={{
        backgroundColor: "var(--paper-bg)",
        borderColor: "var(--rule-color)",
      }}
    >
      <div className="flex items-center justify-between mb-2.5">
        <span
          className="text-xs font-medium font-serif-paper"
          style={{ color: "var(--ink-primary)" }}
        >
          {monthLabel}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Mes anterior"
            className="p-1 rounded-md transition-colors cursor-pointer hover:opacity-80"
            style={{ color: "var(--ink-secondary)" }}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Mes siguiente"
            className="p-1 rounded-md transition-colors cursor-pointer hover:opacity-80"
            style={{ color: "var(--ink-secondary)" }}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center mb-1">
        {WEEKDAYS.map((wd) => (
          <span
            key={wd}
            className="text-[10px] font-medium"
            style={{ color: "var(--ink-muted)" }}
          >
            {wd}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {calendarCells.map((cell, idx) => {
          if (!cell) {
            return <div key={`empty-${idx}`} className="h-7" />;
          }

          const hasEntry = entryDates.has(cell.dateStr);
          const isSelected = selectedDate === cell.dateStr;
          const isToday = today === cell.dateStr;

          return (
            <button
              key={cell.dateStr}
              type="button"
              onClick={() =>
                onSelectDate(isSelected ? null : cell.dateStr)
              }
              title={
                hasEntry
                  ? `Ver entradas del ${cell.dateStr}`
                  : `Filtrar por ${cell.dateStr}`
              }
              className="relative h-7 w-7 mx-auto rounded-full flex flex-col items-center justify-center text-[11px] transition-colors cursor-pointer"
              style={{
                backgroundColor: isSelected
                  ? "var(--accent)"
                  : isToday
                    ? "var(--accent-soft)"
                    : "transparent",
                color: isSelected
                  ? "#fff"
                  : isToday
                    ? "var(--accent)"
                    : "var(--ink-primary)",
                fontWeight: isToday || isSelected ? 600 : 400,
              }}
            >
              <span>{cell.day}</span>
              {hasEntry && (
                <span
                  className="w-1 h-1 rounded-full absolute bottom-0.5"
                  style={{
                    backgroundColor: isSelected ? "#fff" : "var(--accent)",
                  }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
