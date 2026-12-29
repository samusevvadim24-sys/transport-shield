import type { NextRequest } from "next/server";
import { writeDriver } from "@/lib/admin-driver-write";

export function POST(request: NextRequest) {
  return writeDriver(request, { create: false });
}
