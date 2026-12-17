const pendingKey = "botc:storyteller-guide:created-game";
const seenKey = "botc:storyteller-guide:seen";

let pendingGame: string | null = null;
let dismissed = false;

export function offerStorytellerGuide(gameCode: string) {
  try {
    sessionStorage.setItem(pendingKey, gameCode);
  } catch {
    pendingGame = gameCode;
  }
}

export function takeStorytellerGuideOffer(gameCode: string) {
  let offeredGame = pendingGame;
  pendingGame = null;
  try {
    offeredGame ??= sessionStorage.getItem(pendingKey);
    sessionStorage.removeItem(pendingKey);
    if (localStorage.getItem(seenKey) === "1") return false;
  } catch {
    // Fall back to this tab's offer and dismissal.
  }
  return offeredGame === gameCode && !dismissed;
}

export function dismissStorytellerGuide() {
  dismissed = true;
  try {
    localStorage.setItem(seenKey, "1");
  } catch {
    // The preference lasts until this tab reloads.
  }
}
