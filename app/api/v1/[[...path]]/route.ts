import { handleApi } from "@/lib/api/router";
import { productionApiDeps } from "@/lib/server/api-context";

/** Semua /api/v1/* dilayani satu router murni (lib/api/router.ts); ini hanya pengait Next. */
export const dynamic = "force-dynamic";

const run = (req: Request) => handleApi(req, productionApiDeps);
export const GET = run;
export const POST = run;
export const PUT = run;
export const PATCH = run;
export const DELETE = run;
