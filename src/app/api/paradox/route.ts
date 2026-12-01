import { errorResponse, readJson, str } from "@/lib/api-errors";
import { clampCreativity, generateParadoxes } from "@/lib/paradox-engine";
import type { ParadoxResponse } from "@/lib/types";

// Node.js runtime: the only runtime with Cache Components on (a `runtime` export is rejected at build).
export const maxDuration = 60;

export async function POST(request: Request) {
  const body = await readJson(request);
  const blank = str(body?.blank, 80);
  if (!blank) {
    return Response.json({ error: "Enter your idea: a technology, theory, industry, etc. (1–80 characters)." }, { status: 400 });
  }
  const creativity = clampCreativity(Number(body?.creativity ?? 0));

  try {
    const { tier, combinations, noveltyTargetMet, candidatesChecked } = await generateParadoxes(blank, creativity);
    const payload: ParadoxResponse = { blank, creativity, tier, combinations, noveltyTargetMet, candidatesChecked };
    return Response.json(payload);
  } catch (error) {
    return errorResponse(error, "Could not generate paradox combinations.");
  }
}
