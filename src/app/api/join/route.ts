import { type NextRequest, NextResponse } from "next/server";

import {
  playerCookieName,
  setCredentialCookie,
} from "@/lib/server/auth-cookies";
import { GameStoreError } from "@/lib/server/errors";
import { takeRequestRateLimit } from "@/lib/server/rate-limit";
import {
  gameRouteError,
  privateResponseHeaders,
  rateLimitResponse,
} from "@/lib/server/route-errors";
import { getPlayerSnapshotByCode, joinGame } from "@/lib/server/store";
import { createSecretToken, hashToken } from "@/lib/server/tokens";
import { joinGameSchema, parseJsonBody } from "@/lib/server/validation";

const joinPath = "/api/join";

export async function POST(request: NextRequest) {
  const routeContext = { operation: "join_game", request };

  try {
    const claiming = request.nextUrl.searchParams.has("claim");
    const rateLimit = takeRequestRateLimit(
      request,
      claiming ? "games:claim" : "games:join",
      {
        limit: 60,
        windowMs: 10 * 60 * 1_000,
      },
    );
    if (!rateLimit.allowed) {
      return rateLimitResponse(rateLimit.retryAfterSeconds, routeContext);
    }

    const body = parseJsonBody(await request.text());
    const { joinCode, playerName } = joinGameSchema.parse(body);
    const normalizedName = playerName.toLocaleLowerCase();
    const pendingCookie = `botc_join_${hashToken(`${joinCode}:${normalizedName}`)}`;
    const credential = request.cookies.get(pendingCookie)?.value;

    if (claiming && credential) {
      const joined = await joinGame(joinCode, playerName, credential);
      const response = createJoinResponse(joined);
      setCredentialCookie(response, pendingCookie, "", {
        path: joinPath,
        maxAge: 0,
      });
      return response;
    }

    const existingPlayer = await findExistingPlayer(
      request,
      joinCode,
      normalizedName,
    );
    if (existingPlayer) return createJoinResponse(existingPlayer);
    if (claiming) {
      throw new GameStoreError(
        "invalid_input",
        "Enable cookies to join a game.",
      );
    }
    return prepareJoin(pendingCookie, credential);
  } catch (error) {
    return gameRouteError(error, "Unable to join game.", routeContext);
  }
}

// A 307 repeats the POST with the credential already in the browser.
// If the claim response is lost, the next attempt reuses that credential.
function prepareJoin(cookieName: string, credential = createSecretToken("pl")) {
  const response = new NextResponse(null, {
    status: 307,
    headers: { ...privateResponseHeaders, Location: `${joinPath}?claim` },
  });
  setCredentialCookie(response, cookieName, credential, {
    path: joinPath,
    maxAge: 10 * 60,
  });
  return response;
}

async function findExistingPlayer(
  request: NextRequest,
  joinCode: string,
  normalizedName: string,
) {
  const cookiePrefix = `botc_pl_${joinCode}_`;

  for (const cookie of request.cookies.getAll()) {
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
    } catch (error) {
      if (
        error instanceof GameStoreError &&
        (error.code === "not_found" || error.code === "unauthorized")
      ) {
        continue;
      }
      throw error;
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
