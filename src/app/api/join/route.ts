import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import {
  playerCookieName,
  setCredentialCookie,
} from "@/lib/server/auth-cookies";
import { takeRequestRateLimit } from "@/lib/server/rate-limit";
import {
  gameRouteError,
  privateResponseHeaders,
  rateLimitResponse,
} from "@/lib/server/route-errors";
import { getPlayerSnapshotByCode, joinGame } from "@/lib/server/store";
import { joinGameSchema, parseJsonBody } from "@/lib/server/validation";

export async function POST(request: Request) {
  const routeContext = { operation: "join_game", request };

  try {
    const rateLimit = takeRequestRateLimit(request, "games:join", {
      limit: 60,
      windowMs: 10 * 60 * 1_000,
    });
    if (!rateLimit.allowed) {
      return rateLimitResponse(rateLimit.retryAfterSeconds, routeContext);
    }

    const body = parseJsonBody(await request.text());
    const input = joinGameSchema.parse(body);
    const existingPlayer = await findExistingPlayer(
      input.joinCode,
      input.playerName,
    );
    if (existingPlayer) return createJoinResponse(existingPlayer);

    const joined = await joinGame(input.joinCode, input.playerName);
    return createJoinResponse(joined);
  } catch (error) {
    return gameRouteError(error, "Unable to join game.", routeContext);
  }
}

async function findExistingPlayer(joinCode: string, playerName: string) {
  const cookieStore = await cookies();
  const cookiePrefix = `botc_pl_${joinCode}_`;
  const normalizedName = playerName.trim().toLocaleLowerCase();

  for (const cookie of cookieStore.getAll()) {
    if (!cookie.name.startsWith(cookiePrefix)) continue;
    const seatId = cookie.name.slice(cookiePrefix.length);
    if (!seatId) continue;

    try {
      const snapshot = await getPlayerSnapshotByCode(
        joinCode,
        seatId,
        cookie.value,
      );
      if (
        snapshot.seat.playerName.trim().toLocaleLowerCase() === normalizedName
      ) {
        return { credential: cookie.value, seatId, snapshot };
      }
    } catch {
      // Ignore expired player cookies and continue looking for a valid seat.
    }
  }

  return null;
}

function createJoinResponse(joined: Awaited<ReturnType<typeof joinGame>>) {
  const response = NextResponse.json(
    {
      seatId: joined.seatId,
      snapshot: joined.snapshot,
    },
    { headers: privateResponseHeaders },
  );

  setCredentialCookie(
    response,
    playerCookieName(joined.snapshot.game.joinCode, joined.seatId),
    joined.credential,
  );

  return response;
}
