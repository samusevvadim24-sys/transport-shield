/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { JournalTools } from "./ui/MobileTools";
import { Notice } from "../../Modal";
import { useState, useEffect, useRef, useMemo } from "react";
import { Download, X, Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { Inspection } from "../../../../types/database.types";
import { CheckRow } from "../components/ui/CheckRow";
import { CheckCard } from "../components/ui/CheckCard";
import DeleteInspectionModal from "../components/ui/DeleteInspectionModal";
import RejectInspectionModal from "../components/ui/RejectInspectionModal";
import { supabase } from "@/lib/supabase";
import { Pager, Query, ResetFilters, Wait } from "../../Desk";
import {
  toISO,
  fromISO,
  formatDisplayDate,
  formatMonthLabel,
  getMonthMatrix,
  isSameDay,
} from "../../../utils/dates";
import { WEEKDAYS_RU } from "../../../utils/constants";
import {
  PAGE_SIZE,
  fetchInspectionsData,
  fetchStatusCounts,
  updateInspectionApprove,
  updateInspectionReject,
  updateInspectionReset,
  deleteInspectionRecord,
  updateInspectionSummon,
} from "../../../../services/customer-tab.service";

interface ChecksTabProps {
  onCustomerClick?: (customer: string) => void;
}

export default function ChecksTab({}: ChecksTabProps) {
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, reload] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>("Все");

  // Пагинация
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => {
      setSearch(query);
      setCurrentPage(1);
    }, 240);
    return () => clearTimeout(timer);
  }, [query, search]);

  // Счетчик по каждому статусу
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({
    Все: 0,
    Допущен: 0,
    "Не допущен": 0,
    Ожидание: 0,
    Явиться: 0,
  });

  const [startDateFilter, setStartDateFilter] = useState<string>("");
  const [endDateFilter, setEndDateFilter] = useState<string>("");
  const [activeQuickPeriod, setActiveQuickPeriod] = useState<"today" | "week" | "month" | null>(null);

  const [startPickerOpen, setStartPickerOpen] = useState(false);
  const [endPickerOpen, setEndPickerOpen] = useState(false);

  const [startCursor, setStartCursor] = useState(() =>
    startDateFilter ? fromISO(startDateFilter) : new Date(),
  );
  const [endCursor, setEndCursor] = useState(() => (endDateFilter ? fromISO(endDateFilter) : new Date()));

  const startPickerRef = useRef<HTMLDivElement>(null);
  const endPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: Event) {
      if (startPickerRef.current && !startPickerRef.current.contains(e.target as Node)) {
        setStartPickerOpen(false);
      }
      if (endPickerRef.current && !endPickerRef.current.contains(e.target as Node)) {
        setEndPickerOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const startWeeks = useMemo(
    () => getMonthMatrix(startCursor.getFullYear(), startCursor.getMonth()),
    [startCursor],
  );
  const endWeeks = useMemo(() => getMonthMatrix(endCursor.getFullYear(), endCursor.getMonth()), [endCursor]);

  const selectedStartDate = startDateFilter ? fromISO(startDateFilter) : null;
  const selectedEndDate = endDateFilter ? fromISO(endDateFilter) : null;
  const todayDateObj = new Date();

  function resetFilters() {
    setQuery("");
    setSearch("");
    setStatusFilter("Все");
    setStartDateFilter("");
    setEndDateFilter("");
    setActiveQuickPeriod(null);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
    setOpened(null);
    setCurrentPage(1);
  }

  const handleSelectToday = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const todayStr = `${year}-${month}-${day}`;

    setStartDateFilter(todayStr);
    setEndDateFilter(todayStr);
    setActiveQuickPeriod("today");
    setCurrentPage(1);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
  };

  const handleSelectCurrentWeek = () => {
    const now = new Date();
    const dayOfWeek = now.getDay();
    const distanceToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

    const monday = new Date(now);
    monday.setDate(now.getDate() + distanceToMonday);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    setStartDateFilter(toISO(monday));
    setEndDateFilter(toISO(sunday));
    setActiveQuickPeriod("week");
    setCurrentPage(1);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
  };

  const handleSelectCurrentMonth = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    setStartDateFilter(toISO(firstDay));
    setEndDateFilter(toISO(lastDay));
    setActiveQuickPeriod("month");
    setCurrentPage(1);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
  };

  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportingMechanic, setExportingMechanic] = useState(false);
  const [exportingMedical, setExportingMedical] = useState(false);
  const [exportProgress, setExportProgress] = useState({ current: 0, total: 0 });

  const [deleting, setDeleting] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [inspectionToDelete, setInspectionToDelete] = useState<Inspection | null>(null);

  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [inspectionToReject, setInspectionToReject] = useState<Inspection | null>(null);

  const [rawAlcoholDigits, setRawAlcoholDigits] = useState<string>("000");

  const [rejectReasons, setRejectReasons] = useState<{
    firstAidKit: boolean;
    extinguisher: boolean;
    baldTires: boolean;
    bodyDamage: boolean;
    lightsFault: boolean;
  }>({
    firstAidKit: false,
    extinguisher: false,
    baldTires: false,
    bodyDamage: false,
    lightsFault: false,
  });

  useEffect(() => {
    let current = true;
    setLoading(true);
    setFailed(false);
    fetchInspectionsData({ currentPage, statusFilter, startDateFilter, endDateFilter, search })
      .then(({ formatted, totalCount }) => {
        if (!current) return;
        setInspections(formatted);
        setTotalRecords(totalCount);
        if (currentPage > Math.max(1, Math.ceil(totalCount / PAGE_SIZE))) setCurrentPage(1);
      })
      .catch(() => {
        if (current) setFailed(true);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [currentPage, statusFilter, startDateFilter, endDateFilter, search, revision]);
  useEffect(() => {
    let current = true;
    fetchStatusCounts({ startDateFilter, endDateFilter, search })
      .then((counts) => {
        if (current) setStatusCounts(counts);
      })
      .catch(console.error);
    return () => {
      current = false;
    };
  }, [startDateFilter, endDateFilter, search, revision]);
  // Reapply the same server-side search, period and pagination after a burst of updates.
  useEffect(() => {
    let timer: number | undefined;
    const channel = supabase
      .channel("public:inspections")
      .on("postgres_changes", { event: "*", schema: "public", table: "inspections" }, () => {
        if (timer !== undefined) return;
        timer = window.setTimeout(() => {
          timer = undefined;
          reload((n) => n + 1);
        }, 200);
      })
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, []);
  useEffect(() => {
    setOpened(null);
  }, [currentPage, search, statusFilter, startDateFilter, endDateFilter]);

  const handleApprove = async (docId: string) => {
    const now = new Date().toISOString();
    try {
      const { error } = await updateInspectionApprove(docId, now);
      if (!error) reload((n) => n + 1);
      if (error) {
        setNotice(`Не удалось обновить статус: ${error.message}`);
      }
    } catch (err) {
      console.error("Ошибка:", err);
    }
  };

  const handleSummon = async (docId: string) => {
    const now = new Date().toISOString();
    try {
      const { error } = await updateInspectionSummon(docId, now);
      if (!error) reload((n) => n + 1);
      if (error) {
        setNotice(`Не удалось установить статус «Явиться»: ${error.message}`);
      }
    } catch (err) {
      console.error("Ошибка:", err);
    }
  };

  const openRejectModal = (item: Inspection) => {
    setInspectionToReject(item);
    setRawAlcoholDigits("000");
    setRejectReasons({
      firstAidKit: false,
      extinguisher: false,
      baldTires: false,
      bodyDamage: false,
      lightsFault: false,
    });
    setRejectModalOpen(true);
  };

  // The on-screen keypad and physical keyboard share one fixed-point value.
  const enterReading = (key: string) => {
    if (/^\d$/.test(key)) setRawAlcoholDigits((prev) => (prev + key).slice(-3));
    if (key === "Backspace") setRawAlcoholDigits((prev) => "0" + prev.slice(0, -1));
    if (key === "Clear") setRawAlcoholDigits("000");
  };

  const getFormattedAlcoholNumber = (): number => {
    const padded = rawAlcoholDigits.padStart(3, "0").slice(-3);
    const parsed = parseInt(padded, 10);
    return parsed / 100;
  };

  const handleRejectExecute = async () => {
    if (!inspectionToReject) return;

    const now = new Date().toISOString();
    const alcoholVal = getFormattedAlcoholNumber();

    const issuesList: string[] = [];
    if (rejectReasons.firstAidKit) issuesList.push("Отсутствие аптечки");
    if (rejectReasons.extinguisher) issuesList.push("Отсутствие огнетушителя");
    if (rejectReasons.baldTires) issuesList.push("Лысая резина");
    if (rejectReasons.bodyDamage) issuesList.push("Повреждение кузова или салона");
    if (rejectReasons.lightsFault) issuesList.push("Неисправность световых приборов");

    const medStatus = alcoholVal === 0 ? "Допущен" : "Не допущен";
    const mechStatus = issuesList.length === 0 ? "Допущен" : "Не допущен";
    const overallStatus = medStatus === "Допущен" && mechStatus === "Допущен" ? "Допущен" : "Не допущен";

    try {
      const { error } = await updateInspectionReject(
        inspectionToReject.docId,
        now,
        alcoholVal,
        issuesList,
        medStatus,
        mechStatus,
        overallStatus,
      );

      if (!error) reload((n) => n + 1);
      if (error) {
        setNotice(`Не удалось обновить статус: ${error.message}`);
      }
    } catch (err) {
      console.error("Ошибка:", err);
    } finally {
      setRejectModalOpen(false);
      setInspectionToReject(null);
    }
  };

  const handleResetStatus = async (docId: string) => {
    try {
      const { error } = await updateInspectionReset(docId);
      if (!error) reload((n) => n + 1);
      if (error) {
        setNotice(`Не удалось сбросить статус: ${error.message}`);
      }
    } catch (err) {
      console.error("Ошибка:", err);
    }
  };

  const confirmDelete = (check: Inspection) => {
    setInspectionToDelete(check);
    setDeleteModalOpen(true);
  };

  const handleDeleteExecute = async () => {
    if (!inspectionToDelete || deleting) return;
    setDeleting(true);

    try {
      const { error } = await deleteInspectionRecord(inspectionToDelete.docId);
      if (!error) reload((n) => n + 1);
      if (error) {
        setNotice(`Не удалось удалить запись: ${error.message}`);
        return;
      }
    } catch (err) {
      console.error("Ошибка:", err);
    } finally {
      setDeleting(false);
      setDeleteModalOpen(false);
      setInspectionToDelete(null);
    }
  };

  // Экспорт «Журнал медика»
  const handleExportMedical = async () => {
    if (exportingMedical) return;

    setExportingMedical(true);
    setExportProgress({ current: 0, total: 0 });

    try {
      const allInspections: any[] = [];
      let page = 1;
      let totalCount = 0;

      do {
        const { formatted, totalCount: fetchedTotal } = await fetchInspectionsData({
          currentPage: page,
          statusFilter: "Все",
          startDateFilter,
          endDateFilter,
          search,
        });

        totalCount = fetchedTotal ?? 0;
        allInspections.push(...(formatted ?? []));

        const totalPagesToFetch = Math.ceil(totalCount / PAGE_SIZE) || 1;
        setExportProgress({ current: Math.min(page, totalPagesToFetch), total: totalPagesToFetch });
        page += 1;
      } while (allInspections.length < totalCount);

      if (allInspections.length === 0) {
        setNotice("Нет данных для экспорта");
        return;
      }

      const filteredInspections = allInspections.filter((item: any) => {
        const medicalStatus = String(item.medicStatus ?? item.medicalStatus ?? "")
          .trim()
          .toLowerCase();
        const fallbackStatus = String(item.status ?? "")
          .trim()
          .toLowerCase();
        const status = medicalStatus || fallbackStatus;
        return status === "допущен" || status === "не допущен";
      });

      if (filteredInspections.length === 0) {
        setNotice("Нет записей со статусами «Допущен» или «Не допущен» за выбранный период");
        return;
      }

      const sortedInspections = [...filteredInspections].sort((a: any, b: any) => {
        const dateA = new Date(a.date || a.dateTime || 0).getTime();
        const dateB = new Date(b.date || b.dateTime || 0).getTime();
        return dateA - dateB;
      });

      const { default: XLSX } = await import("xlsx-js-style");
      const workbook = XLSX.utils.book_new();

      const headerRow = [
        "№ П/П",
        "Фамилия, собственное имя, Отчество (если таковое имеется) водителя механического транспортного средства",
        "Место работы водителя",
        "Дата и точное время проведения предрейсового и иного медицинского обследования водителя",
        "",
        "Результаты предрейсового и иного медицинского обследования (наличие/отсутствие паров алкоголя)",
        "кол-во проверок",
        "Решение, принятое по результатам медицинского осмотра",
        "Фамилия, собственное имя, отчество и подпись лица, проводившего медицинский осмотр",
        "ПОДПИСЬ",
        "Гос. Номер",
        "Автомобиль",
      ];

      const rows = sortedInspections.map((item: any, index: number) => {
        const rawDate = String(item.date ?? item.dateTime ?? "").trim();
        const parsedDate = rawDate ? new Date(rawDate.replace(" ", "T")) : null;
        const isValidDate = parsedDate && !Number.isNaN(parsedDate.getTime());

        let datePart = "";
        let timePart = "";

        if (isValidDate) {
          const d = String(parsedDate!.getDate()).padStart(2, "0");
          const m = String(parsedDate!.getMonth() + 1).padStart(2, "0");
          const y = parsedDate!.getFullYear();
          datePart = `${d}.${m}.${y}`;

          const hh = String(parsedDate!.getHours()).padStart(2, "0");
          const mm = String(parsedDate!.getMinutes()).padStart(2, "0");
          timePart = `${hh}:${mm}`;
        } else {
          datePart = rawDate.split(/[ T]/)[0]?.replace(/,/g, "") || "";
          timePart = rawDate.split(/[ T]/)[1]?.slice(0, 5) || "";
        }

        const medicalStatus = item.medicStatus ?? item.medicalStatus ?? item.status ?? "";
        const alcoholVal = item.alcohol !== null && item.alcohol !== undefined ? item.alcohol : 0.0;
        const carNumber = item.car?.number ?? item.carNumber ?? item.govNumber ?? "";
        const carBrand = item.car?.brand ?? item.carBrand ?? item.brand ?? "";

        return [
          index + 1,
          item.driver ?? "",
          item.customer ?? "",
          datePart,
          timePart,
          alcoholVal,
          1,
          medicalStatus,
          "Медицинский работник",
          "",
          carNumber,
          carBrand,
        ];
      });

      const emptyRow = ["", "", "", "", "", "", "", "", "", "", "", ""];

      const appRow = [...emptyRow];
      appRow[7] = "Приложение 2";

      const titleRow = [...emptyRow];
      titleRow[7] = "Журнал проведения предрейсовых и иных медицинских обследований водителей";

      const formRow = [...emptyRow];
      formRow[7] = "Форма";

      const startRowData = [...emptyRow];
      startRowData[7] = 'Начат "___" ____________ 2026г.';

      const endRowData = [...emptyRow];
      endRowData[7] = 'Окончен "___" ____________ 2026г.';

      const wsData = [appRow, titleRow, formRow, startRowData, endRowData, [], headerRow, ...rows];

      const worksheet = XLSX.utils.aoa_to_sheet(wsData);

      worksheet["!cols"] = [
        { wch: 5 }, // 1
        { wch: 16 }, // 2
        { wch: 17.5 }, // 3
        { wch: 9 }, // 4
        { wch: 9 }, // 5
        { wch: 8 }, // 6
        { wch: 8 }, // 7
        { wch: 8.5 }, // 8 (H)
        { wch: 15.5 }, // 9 (I)
        { wch: 6 }, // 10 (J)
        { wch: 8.5 }, // 11 (K)
        { wch: 18 }, // 12 (L)
      ];

      worksheet["!rows"] = [];
      worksheet["!rows"][1] = { hpt: 55 };
      worksheet["!rows"][6] = { hpt: 54 };

      worksheet["!merges"] = [
        { s: { r: 0, c: 7 }, e: { r: 0, c: 9 } },
        { s: { r: 1, c: 7 }, e: { r: 1, c: 9 } },
        { s: { r: 2, c: 7 }, e: { r: 2, c: 9 } },
        { s: { r: 3, c: 7 }, e: { r: 3, c: 9 } },
        { s: { r: 4, c: 7 }, e: { r: 4, c: 9 } },
        { s: { r: 6, c: 3 }, e: { r: 6, c: 4 } },
      ];

      const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1:L1");

      for (let R = 0; R <= range.e.r; ++R) {
        for (let C = 0; C <= 11; ++C) {
          const cellAddress = XLSX.utils.encode_cell({ r: R, c: C });

          if (!worksheet[cellAddress]) {
            worksheet[cellAddress] = { t: "s", v: "" };
          }

          if (R < 6) {
            if (R === 0 && C === 7) {
              worksheet[cellAddress].s = {
                font: { name: "Calibri", sz: 9 },
                alignment: { horizontal: "left", vertical: "center" },
              };
            } else if (R === 1 && C === 7) {
              worksheet[cellAddress].s = {
                font: { name: "Calibri", sz: 9, bold: false },
                alignment: { horizontal: "center", vertical: "center", wrapText: true },
              };
            } else if ((R === 2 || R === 3 || R === 4) && C === 7) {
              worksheet[cellAddress].s = {
                font: { name: "Calibri", sz: 9 },
                alignment: { horizontal: "center", vertical: "center" },
              };
            }
          } else if (R >= 6) {
            const fontSize = R === 6 ? 5 : 9;

            worksheet[cellAddress].s = {
              font: { name: "Calibri", sz: fontSize },
              alignment: { vertical: "center", horizontal: "center", wrapText: true },
              border: {
                top: { style: "thin" },
                bottom: { style: "thin" },
                left: { style: "thin" },
                right: { style: "thin" },
              },
            };
          }
        }
      }

      XLSX.utils.book_append_sheet(workbook, worksheet, "Журнал медика");

      const periodPart =
        startDateFilter || endDateFilter
          ? `${startDateFilter || "all"}_${endDateFilter || "all"}`
          : toISO(new Date());
      XLSX.writeFile(workbook, `Medical_Journal_${periodPart}.xlsx`);
    } catch (error) {
      console.error("Ошибка при экспорте:", error);
      setNotice("Не удалось сформировать журнал медика.");
    } finally {
      setExportingMedical(false);
      setExportProgress({ current: 0, total: 0 });
    }
  };

  // Экспорт «Журнал механика» (приведен к стилю и структуре журнала медика с сохранением специфики по механике)
  const handleExportMechanic = async () => {
    if (exportingMechanic) return;

    setExportingMechanic(true);
    setExportProgress({ current: 0, total: 0 });

    try {
      const allInspections: any[] = [];
      let page = 1;
      let totalCount = 0;

      do {
        const { formatted, totalCount: fetchedTotal } = await fetchInspectionsData({
          currentPage: page,
          statusFilter: "Все",
          startDateFilter,
          endDateFilter,
          search,
        });

        totalCount = fetchedTotal ?? 0;
        allInspections.push(...(formatted ?? []));

        const totalPagesToFetch = Math.ceil(totalCount / PAGE_SIZE) || 1;
        setExportProgress({ current: Math.min(page, totalPagesToFetch), total: totalPagesToFetch });
        page += 1;
      } while (allInspections.length < totalCount);

      if (allInspections.length === 0) {
        setNotice("Нет данных для экспорта");
        return;
      }

      const filteredInspections = allInspections.filter((item: any) => {
        const mechanicStatus = String(item.mechanicStatus ?? "")
          .trim()
          .toLowerCase();
        const fallbackStatus = String(item.status ?? "")
          .trim()
          .toLowerCase();
        const status = mechanicStatus || fallbackStatus;
        return status === "допущен" || status === "не допущен";
      });

      if (filteredInspections.length === 0) {
        setNotice("Нет записей со статусами «Допущен» или «Не допущен» за выбранный период");
        return;
      }

      const sortedInspections = [...filteredInspections].sort((a: any, b: any) => {
        const dateA = new Date(a.date || a.dateTime || 0).getTime();
        const dateB = new Date(b.date || b.dateTime || 0).getTime();
        return dateA - dateB;
      });

      const { default: XLSX } = await import("xlsx-js-style");
      const workbook = XLSX.utils.book_new();

      const headerRow = [
        "№ П/П",
        "Фамилия, собственное имя, Отчество (если таковое имеется) водителя механического транспортного средства",
        "Место работы водителя",
        "Дата и точное время проведения предрейсового и иного осмотра водителя и ТС",
        "",
        "Результаты осмотра транспортного средства",
        "кол-во проверок",
        "Решение, принятое по результатам осмотра",
        "Фамилия, собственное имя, отчество и подпись лица, проводившего осмотр",
        "ПОДПИСЬ",
        "Гос. Номер",
        "Автомобиль",
      ];

      const rows = sortedInspections.map((item: any, index: number) => {
        const rawDate = String(item.date ?? item.dateTime ?? "").trim();
        const parsedDate = rawDate ? new Date(rawDate.replace(" ", "T")) : null;
        const isValidDate = parsedDate && !Number.isNaN(parsedDate.getTime());

        let datePart = "";
        let timePart = "";

        if (isValidDate) {
          const d = String(parsedDate!.getDate()).padStart(2, "0");
          const m = String(parsedDate!.getMonth() + 1).padStart(2, "0");
          const y = parsedDate!.getFullYear();
          datePart = `${d}.${m}.${y}`;

          const hh = String(parsedDate!.getHours()).padStart(2, "0");
          const mm = String(parsedDate!.getMinutes()).padStart(2, "0");
          timePart = `${hh}:${mm}`;
        } else {
          datePart = rawDate.split(/[ T]/)[0]?.replace(/,/g, "") || "";
          timePart = rawDate.split(/[ T]/)[1]?.slice(0, 5) || "";
        }

        const mechanicStatus = item.mechanicStatus ?? item.status ?? "";
        const mechanicResult =
          item.mechanicResult ?? item.mechanicIssues ?? item.mechanicInspectionResult ?? "Исправно";
        const examiner = item.mechanicExaminer ?? item.mechanicInspector ?? item.inspector ?? "Механик";
        const carNumber = item.car?.number ?? item.carNumber ?? item.govNumber ?? "";
        const carBrand = item.car?.brand ?? item.carBrand ?? item.brand ?? "";

        return [
          index + 1,
          item.driver ?? "",
          item.customer ?? "",
          datePart,
          timePart,
          mechanicResult,
          1,
          mechanicStatus,
          examiner,
          "",
          carNumber,
          carBrand,
        ];
      });

      const emptyRow = ["", "", "", "", "", "", "", "", "", "", "", ""];

      const appRow = [...emptyRow];
      appRow[7] = "Приложение";

      const titleRow = [...emptyRow];
      titleRow[7] = "Журнал проведения предрейсовых и иных осмотров водителей и транспортных средств";

      const formRow = [...emptyRow];
      formRow[7] = "Форма";

      const startRowData = [...emptyRow];
      startRowData[7] = 'Начат "___" ____________ 2026г.';

      const endRowData = [...emptyRow];
      endRowData[7] = 'Окончен "___" ____________ 2026г.';

      const wsData = [appRow, titleRow, formRow, startRowData, endRowData, [], headerRow, ...rows];

      const worksheet = XLSX.utils.aoa_to_sheet(wsData);

      worksheet["!cols"] = [
        { wch: 5 }, // 1
        { wch: 16 }, // 2
        { wch: 17.5 }, // 3
        { wch: 9 }, // 4
        { wch: 9 }, // 5
        { wch: 14 }, // 6
        { wch: 8 }, // 7
        { wch: 8.5 }, // 8 (H)
        { wch: 15.5 }, // 9 (I)
        { wch: 6 }, // 10 (J)
        { wch: 8.5 }, // 11 (K)
        { wch: 18 }, // 12 (L)
      ];

      worksheet["!rows"] = [];
      worksheet["!rows"][1] = { hpt: 55 };
      worksheet["!rows"][6] = { hpt: 54 };

      worksheet["!merges"] = [
        { s: { r: 0, c: 7 }, e: { r: 0, c: 9 } },
        { s: { r: 1, c: 7 }, e: { r: 1, c: 9 } },
        { s: { r: 2, c: 7 }, e: { r: 2, c: 9 } },
        { s: { r: 3, c: 7 }, e: { r: 3, c: 9 } },
        { s: { r: 4, c: 7 }, e: { r: 4, c: 9 } },
        { s: { r: 6, c: 3 }, e: { r: 6, c: 4 } },
      ];

      const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1:L1");

      for (let R = 0; R <= range.e.r; ++R) {
        for (let C = 0; C <= 11; ++C) {
          const cellAddress = XLSX.utils.encode_cell({ r: R, c: C });

          if (!worksheet[cellAddress]) {
            worksheet[cellAddress] = { t: "s", v: "" };
          }

          if (R < 6) {
            if (R === 0 && C === 7) {
              worksheet[cellAddress].s = {
                font: { name: "Calibri", sz: 9 },
                alignment: { horizontal: "left", vertical: "center" },
              };
            } else if (R === 1 && C === 7) {
              worksheet[cellAddress].s = {
                font: { name: "Calibri", sz: 9, bold: false },
                alignment: { horizontal: "center", vertical: "center", wrapText: true },
              };
            } else if ((R === 2 || R === 3 || R === 4) && C === 7) {
              worksheet[cellAddress].s = {
                font: { name: "Calibri", sz: 9 },
                alignment: { horizontal: "center", vertical: "center" },
              };
            }
          } else if (R >= 6) {
            const fontSize = R === 6 ? 5 : 9;

            worksheet[cellAddress].s = {
              font: { name: "Calibri", sz: fontSize },
              alignment: { vertical: "center", horizontal: "center", wrapText: true },
              border: {
                top: { style: "thin" },
                bottom: { style: "thin" },
                left: { style: "thin" },
                right: { style: "thin" },
              },
            };
          }
        }
      }

      XLSX.utils.book_append_sheet(workbook, worksheet, "Журнал механика");

      const periodPart =
        startDateFilter || endDateFilter
          ? `${startDateFilter || "all"}_${endDateFilter || "all"}`
          : toISO(new Date());
      XLSX.writeFile(workbook, `Mechanic_Journal_${periodPart}.xlsx`);
    } catch (error) {
      console.error("Ошибка при экспорте:", error);
      setNotice("Не удалось сформировать журнал механика.");
    } finally {
      setExportingMechanic(false);
      setExportProgress({ current: 0, total: 0 });
    }
  };

  const active = failed ? undefined : inspections.find((i) => i.docId === opened);
  const exporting = exportingMedical || exportingMechanic;
  const labels = [
    ["Все", "Всего"],
    ["Допущен", "Допущены"],
    ["Ожидание", "Ожидают"],
    ["Явиться", "Явиться"],
    ["Не допущен", "Не допущены"],
  ];
  return (
    <div className="journal" data-split={!!active}>
      {notice && <Notice message={notice} onClose={() => setNotice("")} />}
      <div className="min-w-0">
        <div className="metrics" aria-label="Фильтр по статусу">
          {labels.map(([status, label]) => (
            <button
              key={status}
              aria-pressed={statusFilter === status}
              onClick={() => {
                setStatusFilter(status);
                setCurrentPage(1);
              }}
            >
              {status !== "Все" && <i className="dot" data-value={status} />}
              {label} <b>{statusCounts[status] ?? 0}</b>
            </button>
          ))}
        </div>
        <div className="tools journal-tools">
          <Query value={query} onChange={setQuery} hint="ФИО, госномер или ВУ" />
          <JournalTools
            start={startDateFilter}
            end={endDateFilter}
            apply={({ start, end }) => {
              setStartDateFilter(start);
              setEndDateFilter(end);
              setActiveQuickPeriod(null);
              setCurrentPage(1);
              setStartPickerOpen(false);
              setEndPickerOpen(false);
            }}
            today={handleSelectToday}
            week={handleSelectCurrentWeek}
            month={handleSelectCurrentMonth}
            progress={exporting ? `${exportProgress.current}/${exportProgress.total}` : ""}
            medical={handleExportMedical}
            mechanic={handleExportMechanic}
          />
          <details
            className="pop"
            name="journal-choices"
            onKeyDown={(e) => {
              if (e.key === "Escape") e.currentTarget.open = false;
            }}
          >
            <summary className="pill">
              <CalendarIcon size={18} />
              {!startDateFilter && !endDateFilter
                ? "Все даты"
                : startDateFilter === endDateFilter
                  ? formatDisplayDate(startDateFilter)
                  : `${startDateFilter ? formatDisplayDate(startDateFilter) : "…"} — ${endDateFilter ? formatDisplayDate(endDateFilter) : "…"}`}
            </summary>
            <div className="period">
              <div className="flex items-center justify-between sm:justify-start gap-1 shrink-0 relative">
                <div className="relative flex-1 sm:flex-initial" ref={startPickerRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!startPickerOpen)
                        setStartCursor(startDateFilter ? fromISO(startDateFilter) : new Date());
                      setStartPickerOpen((o) => !o);
                    }}
                    className={`w-full sm:w-auto flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-white px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors hover:bg-slate-100 border border-slate-200 ${
                      startDateFilter ? "text-[var(--ink)] font-semibold" : "text-slate-500"
                    }`}
                  >
                    <CalendarIcon size={14} className="text-slate-400 shrink-0" />
                    <span className="truncate">
                      {startDateFilter ? formatDisplayDate(startDateFilter) : "Дата с"}
                    </span>
                  </button>

                  {startPickerOpen && (
                    <div className="absolute left-0 top-full z-50 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl">
                      <div className="mb-2 flex items-center justify-between">
                        <button
                          type="button"
                          aria-label="Предыдущий месяц начала периода" title="Предыдущий месяц начала периода"
                          onClick={() =>
                            setStartCursor(new Date(startCursor.getFullYear(), startCursor.getMonth() - 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <span className="text-sm font-medium text-slate-800">
                          {formatMonthLabel(startCursor)}
                        </span>
                        <button
                          type="button"
                          aria-label="Следующий месяц начала периода" title="Следующий месяц начала периода"
                          onClick={() =>
                            setStartCursor(new Date(startCursor.getFullYear(), startCursor.getMonth() + 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>

                      <div className="grid grid-cols-7 gap-0.5 text-center text-xs font-medium text-slate-400">
                        {WEEKDAYS_RU.map((d: string) => (
                          <div key={d} className="py-1">
                            {d}
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-0.5">
                        {startWeeks.map((week, wi) =>
                          week.map((day, di) => {
                            if (!day) return <div key={`${wi}-${di}`} />;
                            const selected = isSameDay(day, selectedStartDate);
                            const isToday = isSameDay(day, todayDateObj);
                            return (
                              <button
                                type="button"
                                key={`${wi}-${di}`}
                                onClick={() => {
                                  setStartDateFilter(toISO(day));
                                  setCurrentPage(1);
                                  setActiveQuickPeriod(null);
                                  setStartPickerOpen(false);
                                }}
                                className={`cursor-pointer aspect-square rounded-md text-xs transition-colors ${
                                  selected
                                    ? "bg-[var(--ink)] font-semibold text-white"
                                    : isToday
                                      ? "bg-[var(--ink)]/10 text-[var(--ink)]"
                                      : "text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                {day.getDate()}
                              </button>
                            );
                          }),
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <span className="text-slate-400 text-sm px-0.5">-</span>

                <div className="relative flex-1 sm:flex-initial" ref={endPickerRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!endPickerOpen) setEndCursor(endDateFilter ? fromISO(endDateFilter) : new Date());
                      setEndPickerOpen((o) => !o);
                    }}
                    className={`w-full sm:w-auto flex cursor-pointer items-center justify-center gap-1 rounded-lg bg-white px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors hover:bg-slate-100 border border-slate-200 ${
                      endDateFilter ? "text-[var(--ink)] font-semibold" : "text-slate-500"
                    }`}
                  >
                    <span className="truncate">
                      {endDateFilter ? formatDisplayDate(endDateFilter) : "Дата по"}
                    </span>
                  </button>

                  {endPickerOpen && (
                    <div className="absolute right-0 xl:right-auto xl:left-0 top-full z-50 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl">
                      <div className="mb-2 flex items-center justify-between">
                        <button
                          type="button"
                          aria-label="Предыдущий месяц конца периода" title="Предыдущий месяц конца периода"
                          onClick={() =>
                            setEndCursor(new Date(endCursor.getFullYear(), endCursor.getMonth() - 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <span className="text-sm font-medium text-slate-800">
                          {formatMonthLabel(endCursor)}
                        </span>
                        <button
                          type="button"
                          aria-label="Следующий месяц конца периода" title="Следующий месяц конца периода"
                          onClick={() =>
                            setEndCursor(new Date(endCursor.getFullYear(), endCursor.getMonth() + 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>

                      <div className="grid grid-cols-7 gap-0.5 text-center text-xs font-medium text-slate-400">
                        {WEEKDAYS_RU.map((d: string) => (
                          <div key={d} className="py-1">
                            {d}
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-0.5">
                        {endWeeks.map((week, wi) =>
                          week.map((day, di) => {
                            if (!day) return <div key={`${wi}-${di}`} />;
                            const selected = isSameDay(day, selectedEndDate);
                            const isToday = isSameDay(day, todayDateObj);
                            return (
                              <button
                                type="button"
                                key={`${wi}-${di}`}
                                onClick={() => {
                                  setEndDateFilter(toISO(day));
                                  setCurrentPage(1);
                                  setActiveQuickPeriod(null);
                                  setEndPickerOpen(false);
                                }}
                                className={`cursor-pointer aspect-square rounded-md text-xs transition-colors ${
                                  selected
                                    ? "bg-[var(--ink)] font-semibold text-white"
                                    : isToday
                                      ? "bg-[var(--ink)]/10 text-[var(--ink)]"
                                      : "text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                {day.getDate()}
                              </button>
                            );
                          }),
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="hidden h-5 w-[1px] bg-slate-200 mx-0.5 sm:block" />

              <div className="flex items-center justify-between sm:justify-start gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleSelectToday}
                  className={`flex-1 sm:flex-initial cursor-pointer rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors border text-center ${
                    activeQuickPeriod === "today"
                      ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Сегодня
                </button>
                <button
                  type="button"
                  onClick={handleSelectCurrentWeek}
                  className={`flex-1 sm:flex-initial cursor-pointer rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors border text-center ${
                    activeQuickPeriod === "week"
                      ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Неделя
                </button>
                <button
                  type="button"
                  onClick={handleSelectCurrentMonth}
                  className={`flex-1 sm:flex-initial cursor-pointer rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors border text-center ${
                    activeQuickPeriod === "month"
                      ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Месяц
                </button>
                {(startDateFilter || endDateFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDateFilter("");
                      setEndDateFilter("");
                      setCurrentPage(1);
                      setActiveQuickPeriod(null);
                    }}
                    className="cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                    title="Сбросить даты" aria-label="Сбросить даты"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          </details>
          <ResetFilters
            active={Boolean(query || search || startDateFilter || endDateFilter || statusFilter !== "Все")}
            reset={resetFilters}
          />
          <details
            className="pop export"
            name="journal-choices"
            onKeyDown={(e) => {
              if (e.key === "Escape") e.currentTarget.open = false;
            }}
          >
            <summary className="pill solid">
              <Download size={17} />
              {exporting ? `${exportProgress.current}/${exportProgress.total}` : "Экспорт"}
            </summary>
            <div>
              <button disabled={exporting} onClick={handleExportMedical}>
                Журнал медика
              </button>
              <button disabled={exporting} onClick={handleExportMechanic}>
                Журнал механика
              </button>
            </div>
          </details>
        </div>
        <div aria-busy={loading}>
          {failed ? (
            <div className="wait" role="alert">
              Не удалось загрузить журнал
              <button className="pill" onClick={() => reload((n) => n + 1)}>
                Повторить
              </button>
            </div>
          ) : loading && !inspections.length ? (
            <Wait>Загрузка осмотров…</Wait>
          ) : !inspections.length ? (
            <p className="wait">Нет осмотров по выбранным условиям</p>
          ) : (
            <>
              <div className="entry captions">
                <span>Время</span>
                <span>Водитель / Заказчик</span>
                <span>Автомобиль</span>
                <span className="stage">Медик</span>
                <span className="stage">Механик</span>
                <span>Статус</span>
              </div>
              {inspections.map((item) => (
                <CheckRow
                  key={item.docId}
                  item={item}
                  selected={opened === item.docId}
                  open={() => setOpened(opened === item.docId ? null : item.docId)}
                />
              ))}
              <Pager
                page={currentPage}
                setPage={setCurrentPage}
                size={PAGE_SIZE}
                total={totalRecords}
                busy={loading}
              />
            </>
          )}
        </div>
      </div>
      {active && (
        <CheckCard
          key={active.docId}
          item={active}
          close={() => setOpened(null)}
          approve={() => handleApprove(active.docId)}
          summon={() => handleSummon(active.docId)}
          reset={() => handleResetStatus(active.docId)}
          reject={() => {
            setOpened(null);
            openRejectModal(active);
          }}
          remove={() => {
            setOpened(null);
            confirmDelete(active);
          }}
        />
      )}
      {/* МОДАЛЬНЫЕ ОКНА */}
      <DeleteInspectionModal
        loading={deleting}
        isOpen={deleteModalOpen}
        inspection={inspectionToDelete}
        onClose={() => {
          setDeleteModalOpen(false);
          setInspectionToDelete(null);
        }}
        onExecute={handleDeleteExecute}
      />

      {rejectModalOpen && (
        <RejectInspectionModal
          isOpen={rejectModalOpen}
          inspection={inspectionToReject}
          rejectReasons={rejectReasons}
          onClose={() => setRejectModalOpen(false)}
          enterReading={enterReading}
          getFormattedAlcoholNumber={getFormattedAlcoholNumber}
          setRejectReasons={setRejectReasons}
          onExecute={handleRejectExecute}
        />
      )}
    </div>
  );
}
