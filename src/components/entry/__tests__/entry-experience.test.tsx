// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EntryExperience } from "@/components/entry/entry-experience";
import { createGame, joinGame } from "@/lib/api";
import { AppError } from "@/lib/app-error";

const { appError, push } = vi.hoisted(() => ({
  appError: vi.fn(),
  push: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/api", () => ({ createGame: vi.fn(), joinGame: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notify: { appError } }));
vi.mock("@/lib/observability/client", () => ({ trackEvent: vi.fn() }));

const button = (name: string | RegExp) => screen.getByRole("button", { name });

function pendingRequest() {
  let reject!: (error: AppError) => void;
  const promise = new Promise<never>((_, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

describe("EntryExperience", () => {
  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
  });

  it("keeps both drafts when switching modes but clears field errors", async () => {
    const user = userEvent.setup();
    render(<EntryExperience />);
    await user.click(button(/^Player/));
    const code = screen.getByLabelText("Game code");
    await user.type(code, "a-i2o");
    await user.type(screen.getByLabelText("Your name"), "Alex");
    expect(code).toHaveAccessibleDescription(
      "Enter a six-character game code.",
    );
    expect(button("Join game")).toBeDisabled();
    await user.click(button("Back to game options"));

    await user.click(button(/^Storyteller/));
    await user.click(button("Bad Moon Rising"));
    await user.click(button("Add a Player"));
    await user.click(button("Back to game options"));

    await user.click(button(/^Player/));
    expect(screen.getByLabelText("Game code")).toHaveValue("A2");
    expect(
      screen.getByLabelText("Game code"),
    ).not.toHaveAccessibleDescription();
    expect(screen.getByLabelText("Your name")).toHaveValue("Alex");
    await user.click(button("Back to game options"));
    await user.click(button(/^Storyteller/));
    expect(button("Bad Moon Rising")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Player Count")).toHaveValue(8);
  });

  it("lets the Storyteller clear, retype and submit the player count", async () => {
    vi.mocked(createGame).mockReturnValueOnce(pendingRequest().promise);
    const user = userEvent.setup();
    render(<EntryExperience />);
    await user.click(button(/^Storyteller/));
    const count = screen.getByLabelText("Player Count");
    const open = button("Open grimoire");

    await user.click(count);
    await user.keyboard("{Control>}a{/Control}{Backspace}");
    expect(count).toHaveValue(null);
    expect(open).toBeDisabled();
    await user.keyboard("12");
    await user.tab();
    expect(count).toHaveValue(12);
    await user.click(open);
    expect(createGame).toHaveBeenCalledWith("tb", 12);
  });

  it("restores the default count when left empty and respects the stepper bounds", async () => {
    const user = userEvent.setup();
    render(<EntryExperience />);
    await user.click(button(/^Storyteller/));
    const count = screen.getByLabelText("Player Count");
    const open = button("Open grimoire");
    const add = button("Add a Player");
    const remove = button("Remove a Player");

    await user.clear(count);
    await user.tab();
    expect(count).toHaveValue(7);
    expect(open).toBeEnabled();

    await user.clear(count);
    await user.keyboard("4");
    expect(open).toBeDisabled();
    await user.tab();
    expect(count).toHaveValue(5);
    expect(remove).toBeDisabled();
    await user.click(add);
    expect(count).toHaveValue(6);

    await user.clear(count);
    await user.keyboard("21");
    expect(open).toBeDisabled();
    await user.tab();
    expect(count).toHaveValue(20);
    expect(add).toBeDisabled();
    await user.click(remove);
    expect(count).toHaveValue(19);
  });

  it("restores keyboard focus after dismissing or choosing a custom script", async () => {
    const user = userEvent.setup();
    render(<EntryExperience />);
    await user.click(button(/^Storyteller/));
    await user.click(button("Custom scripts"));
    await user.keyboard("{Escape}");
    expect(button("Custom scripts")).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.click(button(/^No Greater Joy/));
    expect(button("Custom scripts")).toHaveFocus();
    const count = screen.getByLabelText("Player Count");
    expect(count).toHaveAccessibleDescription(/5–6 players/);
    await user.click(button("Remove a Player"));
    expect(count).not.toHaveAccessibleDescription();
  });

  it("keeps manual join errors editable and clears them on correction", async () => {
    vi.mocked(joinGame)
      .mockRejectedValueOnce(new AppError("not_found", "Missing"))
      .mockRejectedValueOnce(new AppError("no_open_seats", "Full"));
    const user = userEvent.setup();
    render(<EntryExperience />);
    await user.click(button(/^Player/));
    const code = screen.getByLabelText("Game code");
    const name = screen.getByLabelText("Your name");
    await user.type(code, "abc");
    await user.type(name, "  ");
    await user.tab();
    expect(code).toBeInvalid();
    expect(code).toHaveAccessibleName("Game code");
    expect(code).toHaveAccessibleDescription(
      "Enter a six-character game code.",
    );
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleName("Your name");
    expect(name).toHaveAccessibleDescription("Enter your name.");
    await user.type(code, "234");
    expect(code).not.toHaveAccessibleDescription();
    expect(name).toHaveAccessibleDescription("Enter your name.");
    await user.clear(name);
    await user.type(name, "Alex");
    expect(name).not.toHaveAccessibleDescription();
    await user.click(button("Join game"));
    expect(joinGame).toHaveBeenCalledWith("ABC234", "Alex");
    expect(code).toHaveAccessibleDescription(/Game not found/);
    await user.clear(code);
    await user.type(code, "abc235");
    expect(code).toBeValid();
    await user.click(button("Join game"));
    expect(screen.getByRole("alert")).toHaveTextContent(/no open seats/);
    await user.type(name, "a");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("accepts a name entered on the invitation before hydration", () => {
    const invitation = <EntryExperience initialJoinCode="ABC234" />;
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(invitation);
    screen.getByLabelText<HTMLInputElement>("Your name").value = "Alex";

    render(invitation, { container, hydrate: true });
    expect(screen.getByLabelText("Your name")).toHaveValue("Alex");
    expect(button("Join game")).toBeEnabled();
  });

  it("locks an invitation during submission and offers recovery if the game ended", async () => {
    const request = pendingRequest();
    vi.mocked(joinGame).mockReturnValueOnce(request.promise);
    const user = userEvent.setup();
    render(<EntryExperience initialJoinCode="ABC234" />);
    await user.type(screen.getByLabelText("Your name"), "Alex");
    await user.click(button("Join game"));
    expect(button("Join game")).toBeDisabled();
    await user.click(button("Use a different code"));
    expect(push).not.toHaveBeenCalled();
    request.reject(new AppError("not_found", "Missing"));
    await screen.findByRole("heading", { name: "Invitation unavailable" });
    await user.click(button("Back to game options"));
    expect(push).toHaveBeenCalledWith("/");
  });

  it("prevents leaving setup during creation and unlocks it on failure", async () => {
    const request = pendingRequest();
    vi.mocked(createGame).mockReturnValueOnce(request.promise);
    const user = userEvent.setup();
    render(<EntryExperience />);
    await user.click(button(/^Storyteller/));
    await user.click(button("Open grimoire"));
    expect(button("Back to game options")).toBeDisabled();
    expect(button("Custom scripts")).toBeDisabled();
    expect(button("Open grimoire")).toBeDisabled();
    const error = new AppError("network", "Offline");
    request.reject(error);
    await screen.findByRole("button", { name: "Open grimoire", busy: false });
    expect(appError).toHaveBeenCalledWith(error);
    expect(button("Back to game options")).toBeEnabled();
    expect(button("Open grimoire")).toBeEnabled();
  });
});
