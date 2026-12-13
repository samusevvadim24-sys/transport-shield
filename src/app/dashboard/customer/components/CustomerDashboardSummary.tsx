"use client";

import { AlertTriangle, CheckCircle2, Clock3, XCircle } from "lucide-react";
import type { CustomerDriver } from "@/services/customer-dashboard.service";
import type { CheckData } from "../types";
import type { ElementType } from "react";

interface Props {
  drivers: CustomerDriver[];
  checks: CheckData[];
  stats: { approved: number; rejected: number; pending: number };
  formatted: string;
}

export default function CustomerDashboardSummary({ drivers, checks, stats, formatted }: Props) {
  const cards: Array<[string, number, ElementType, string]> = [
    ["Допущено", stats.approved, CheckCircle2, "text-emerald-500"],
    ["Не допущено", stats.rejected, XCircle, "text-red-500"],
    ["Ожидание", stats.pending, Clock3, "text-amber-500"],
    [
      "Без осмотра",
      Math.max(0, drivers.length - new Set(checks.map((c) => c.driver_id)).size),
      AlertTriangle,
      "text-slate-400",
    ],
  ];

  return (
    <section className="daily">
      <strong>{formatted}</strong>
      <div className="metrics">
        {cards.map(([label, value, Icon, iconClass]) => (
          <span key={label}>
            <Icon className={iconClass} size={16} />
            {label} <b>{value}</b>
          </span>
        ))}
      </div>
    </section>
  );
}
