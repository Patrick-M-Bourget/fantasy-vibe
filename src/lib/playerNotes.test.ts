import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { usePlayerNotes } from "@/lib/playerNotes";

const PLAYER_NOTES_KEY = "playerNotes";

beforeEach(() => {
  localStorage.clear();
});

describe("usePlayerNotes", () => {
  it("starts empty when nothing is persisted", () => {
    const { result } = renderHook(() => usePlayerNotes());
    expect(result.current.notes).toEqual({});
  });

  it("setNote adds a note and persists it immediately", () => {
    const { result } = renderHook(() => usePlayerNotes());

    act(() => {
      result.current.setNote("player-a", "watch role after trade");
    });

    expect(result.current.notes).toEqual({ "player-a": "watch role after trade" });
    expect(JSON.parse(localStorage.getItem(PLAYER_NOTES_KEY)!)).toEqual({
      "player-a": "watch role after trade",
    });
  });

  it("trims whitespace before storing", () => {
    const { result } = renderHook(() => usePlayerNotes());

    act(() => {
      result.current.setNote("player-a", "  buy the dip  ");
    });

    expect(result.current.notes["player-a"]).toBe("buy the dip");
  });

  it("setNote with an empty (or whitespace-only) string clears the note entirely, not stores it as an empty string", () => {
    const { result } = renderHook(() => usePlayerNotes());

    act(() => {
      result.current.setNote("player-a", "a note");
    });
    expect(result.current.notes).toEqual({ "player-a": "a note" });

    act(() => {
      result.current.setNote("player-a", "   ");
    });

    expect(result.current.notes).toEqual({});
    expect(JSON.parse(localStorage.getItem(PLAYER_NOTES_KEY)!)).toEqual({});
  });

  it("tracks multiple players independently", () => {
    const { result } = renderHook(() => usePlayerNotes());

    act(() => {
      result.current.setNote("player-a", "note a");
      result.current.setNote("player-b", "note b");
    });

    expect(result.current.notes).toEqual({ "player-a": "note a", "player-b": "note b" });

    act(() => {
      result.current.setNote("player-a", "");
    });

    // Clearing one player's note leaves the other untouched.
    expect(result.current.notes).toEqual({ "player-b": "note b" });
  });

  it("persists across a fresh mount (simulating navigating between Cheat Sheet/Live Draft/Mock Draft)", () => {
    const { result, unmount } = renderHook(() => usePlayerNotes());
    act(() => {
      result.current.setNote("player-a", "sleeper pick");
    });
    unmount();

    const { result: remounted } = renderHook(() => usePlayerNotes());
    expect(remounted.current.notes).toEqual({ "player-a": "sleeper pick" });
  });

  it("falls back to empty when the stored value isn't valid JSON", () => {
    localStorage.setItem(PLAYER_NOTES_KEY, "{not valid json");
    const { result } = renderHook(() => usePlayerNotes());
    expect(result.current.notes).toEqual({});
  });

  it("falls back to empty when the stored value isn't a plain object (e.g. an array)", () => {
    localStorage.setItem(PLAYER_NOTES_KEY, JSON.stringify(["not", "an", "object"]));
    const { result } = renderHook(() => usePlayerNotes());
    expect(result.current.notes).toEqual({});
  });

  it("drops non-string or empty-string entries when reading malformed/external data", () => {
    localStorage.setItem(
      PLAYER_NOTES_KEY,
      JSON.stringify({ "player-a": "real note", "player-b": "", "player-c": 42 }),
    );
    const { result } = renderHook(() => usePlayerNotes());
    expect(result.current.notes).toEqual({ "player-a": "real note" });
  });
});
