import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { usePlayerRatings } from "@/lib/playerRatings";

const PLAYER_RATINGS_KEY = "playerRatings";

beforeEach(() => {
  localStorage.clear();
});

describe("usePlayerRatings", () => {
  it("starts empty when nothing is persisted", () => {
    const { result } = renderHook(() => usePlayerRatings());
    expect(result.current.ratings).toEqual({});
  });

  it("setRating adds a rating and persists it immediately", () => {
    const { result } = renderHook(() => usePlayerRatings());

    act(() => {
      result.current.setRating("player-a", 3);
    });

    expect(result.current.ratings).toEqual({ "player-a": 3 });
    expect(JSON.parse(localStorage.getItem(PLAYER_RATINGS_KEY)!)).toEqual({ "player-a": 3 });
  });

  it("setRating with 0 clears the rating entirely, not stores it as 0", () => {
    const { result } = renderHook(() => usePlayerRatings());

    act(() => {
      result.current.setRating("player-a", 4);
    });
    expect(result.current.ratings).toEqual({ "player-a": 4 });

    act(() => {
      result.current.setRating("player-a", 0);
    });

    expect(result.current.ratings).toEqual({});
    expect(JSON.parse(localStorage.getItem(PLAYER_RATINGS_KEY)!)).toEqual({});
  });

  it("tracks multiple players independently", () => {
    const { result } = renderHook(() => usePlayerRatings());

    act(() => {
      result.current.setRating("player-a", 2);
      result.current.setRating("player-b", 4);
    });

    expect(result.current.ratings).toEqual({ "player-a": 2, "player-b": 4 });

    act(() => {
      result.current.setRating("player-a", 0);
    });

    // Clearing one player's rating leaves the other untouched.
    expect(result.current.ratings).toEqual({ "player-b": 4 });
  });

  it("persists across a fresh mount (simulating navigating between Cheat Sheet/Live Draft/Mock Draft)", () => {
    const { result, unmount } = renderHook(() => usePlayerRatings());
    act(() => {
      result.current.setRating("player-a", 1);
    });
    unmount();

    const { result: remounted } = renderHook(() => usePlayerRatings());
    expect(remounted.current.ratings).toEqual({ "player-a": 1 });
  });

  it("falls back to empty when the stored value isn't valid JSON", () => {
    localStorage.setItem(PLAYER_RATINGS_KEY, "{not valid json");
    const { result } = renderHook(() => usePlayerRatings());
    expect(result.current.ratings).toEqual({});
  });

  it("falls back to empty when the stored value isn't a plain object (e.g. an array)", () => {
    localStorage.setItem(PLAYER_RATINGS_KEY, JSON.stringify(["not", "an", "object"]));
    const { result } = renderHook(() => usePlayerRatings());
    expect(result.current.ratings).toEqual({});
  });

  it("drops out-of-range/non-integer/non-numeric entries when reading malformed/external data", () => {
    localStorage.setItem(
      PLAYER_RATINGS_KEY,
      JSON.stringify({
        "player-a": 3, // valid
        "player-b": 0, // out of range -- setRating never persists this
        "player-c": 5, // out of range
        "player-d": 2.5, // not an integer
        "player-e": "3", // not a number
      }),
    );
    const { result } = renderHook(() => usePlayerRatings());
    expect(result.current.ratings).toEqual({ "player-a": 3 });
  });
});
