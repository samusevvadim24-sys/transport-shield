import type { NextRequest } from "next/server";
import { customerOperations } from "@/lib/customer-operations";

export function GET(request: NextRequest) {
  return customerOperations(request, "inspections");
}
