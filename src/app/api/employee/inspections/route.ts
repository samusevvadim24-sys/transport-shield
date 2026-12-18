/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireEmployee } from "@/lib/employee-auth";
import { INSPECTION_BASE_SELECT, formatInspectionItem } from "@/lib/inspection-format";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const STATUSES = new Set([
  "Все",
  "Допущен",
  "Ожидание",
  "Не допущен",
  "Явиться",
  "Аннулирован",
  "Просрочен",
]);

function dateBoundary(value: string | null, endExclusive: boolean): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(check.getTime()) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return new Date(Date.UTC(year, month - 1, day + (endExclusive ? 1 : 0), -3, 0, 0)).toISOString();
}

function escapeForOrFilter(value: string): string {
  return value.replace(/[,.:()]/g, "\\$&");
}

function journalFilter(
  query: any,
  status: string,
  startIso: string | null,
  endIso: string | null,
) {
  const range = (target: any, column: string) => {
    if (startIso) target = target.gte(column, startIso);
    if (endIso) target = target.lt(column, endIso);
    return target;
  };
  if (["Допущен", "Не допущен", "Явиться"].includes(status)) {
    return range(query.eq("overall_status", status), "completed_at");
  }
  if (status === "Ожидание") return range(query.eq("overall_status", status), "requested_at");
  if (status === "Аннулирован") return range(query.eq("overall_status", status), "annulled_at");
  if (status !== "Все") return query.eq("overall_status", status);
  if (startIso && endIso) {
    return query.or(
      `and(completed_at.gte."${startIso}",completed_at.lt."${endIso}"),and(overall_status.eq.Ожидание,requested_at.gte."${startIso}",requested_at.lt."${endIso}"),and(overall_status.eq.Аннулирован,annulled_at.gte."${startIso}",annulled_at.lt."${endIso}")`,
    );
  }
  if (startIso) {
    return query.or(
      `completed_at.gte."${startIso}",and(overall_status.eq.Ожидание,requested_at.gte."${startIso}"),and(overall_status.eq.Аннулирован,annulled_at.gte."${startIso}")`,
    );
  }
  if (endIso) {
    return query.or(
      `completed_at.lt."${endIso}",and(overall_status.eq.Ожидание,requested_at.lt."${endIso}"),and(overall_status.eq.Аннулирован,annulled_at.lt."${endIso}")`,
    );
  }
  return query;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireEmployee(request);
    if (auth.error) return auth.error;
    const { sb, pointId } = auth.context;

    const params = request.nextUrl.searchParams;
    const rawPage = Number(params.get("page"));
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const rawStatus = String(params.get("status") ?? "Все").trim();
    const status = STATUSES.has(rawStatus) ? rawStatus : "Все";
    const startIso = dateBoundary(params.get("start"), false);
    const endIso = dateBoundary(params.get("end"), true);
    const search = String(params.get("search") ?? "").trim();

    const emptyCounts = {
      "Все": 0,
      "Допущен": 0,
      "Ожидание": 0,
      "Не допущен": 0,
      "Явиться": 0,
      "Аннулирован": 0,
    };

    let driverIds: number[] | null = null;
    if (search) {
      const clean = escapeForOrFilter(search);
      const { data, error } = await sb
        .from("drivers")
        .select("id")
        .or(
          `name.ilike.%${clean}%,car_number.ilike.%${clean}%,driver_id.ilike.%${clean}%,license_number.ilike.%${clean}%`,
        )
        .limit(5000);
      if (error) throw error;
      driverIds = (data ?? []).map((row: any) => Number(row.id));
      if (!driverIds.length) {
        return NextResponse.json({
          inspections: [],
          totalCount: 0,
          counts: emptyCounts,
          pageSize: PAGE_SIZE,
        });
      }
    }

    // Employees see every history record made at their point plus all active
    // incoming requests that have not started yet, regardless of the point the
    // request was originally bound to. Once the first stage is performed, the
    // inspection is bound to the employee's point and is no longer shared.
    const sharedActive = `and(completed_at.is.null,overall_status.in.("Ожидание","Явиться"),medical_status.in.("Ожидание","Явиться","Не требуется"),mechanic_status.in.("Ожидание","Явиться","Не требуется"))`;

    const scoped = () => {
      let query = sb.from("inspections").select(INSPECTION_BASE_SELECT, { count: "exact" });
      query = query.or(`inspection_point_id.eq.${pointId},${sharedActive}`);
      if (driverIds) query = query.in("driver_id", driverIds);
      return query;
    };

    let listQuery = scoped();
    listQuery = journalFilter(listQuery, status, startIso, endIso)
      .order("completed_at", { ascending: false, nullsFirst: true })
      .order("created_at", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

    const count = async (statusValue: string | null) => {
      let query = scoped();
      query = journalFilter(query, statusValue ?? "Все", startIso, endIso).select("id", {
        count: "exact",
        head: true,
      });
      const { count: value, error } = await query;
      if (error) throw error;
      return value ?? 0;
    };

    const [listResult, all, allowed, pending, denied, summoned, annulled] = await Promise.all([
      listQuery,
      count(null),
      count("Допущен"),
      count("Ожидание"),
      count("Не допущен"),
      count("Явиться"),
      count("Аннулирован"),
    ]);
    if (listResult.error) throw listResult.error;

    const inspections = (listResult.data ?? []).map(formatInspectionItem);
    return NextResponse.json({
      inspections,
      totalCount: listResult.count ?? 0,
      counts: {
        "Все": all,
        "Допущен": allowed,
        "Ожидание": pending,
        "Не допущен": denied,
        "Явиться": summoned,
        "Аннулирован": annulled,
      },
      pageSize: PAGE_SIZE,
    });
  } catch (error) {
    console.error("Ошибка загрузки журнала сотрудника:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось загрузить журнал осмотров" },
      { status: 500 },
    );
  }
}
