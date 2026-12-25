import { afterEach, expect, it, vi } from "vitest";
import { openMicrophone } from "@/live/microphone";

afterEach(() => vi.unstubAllGlobals());

/** A microphone whose question is answered by `allow`. */
function fakeMicrophone() {
  const track = { stop: vi.fn() };
  let allow = () => {};
  const getUserMedia = vi.fn(() => new Promise((resolve) => (allow = () => resolve({ getTracks: () => [track] }))));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  return { track, getUserMedia, allow: () => allow() };
}

it("is on until the signal is aborted", async () => {
  const { track, allow } = fakeMicrophone();
  const control = new AbortController();
  const opened = openMicrophone(control.signal);
  allow();
  await opened;
  expect(track.stop).not.toHaveBeenCalled();
  control.abort();
  expect(track.stop).toHaveBeenCalledOnce();
});

it("is turned off at once when it is allowed only after that, and nobody waits for it", async () => {
  const { track, allow } = fakeMicrophone();
  const control = new AbortController();
  const opened = openMicrophone(control.signal);
  control.abort();
  await expect(opened).rejects.toThrow();
  allow();
  await vi.waitFor(() => expect(track.stop).toHaveBeenCalledOnce());
});

it("is not asked for when it is already too late", async () => {
  const { getUserMedia } = fakeMicrophone();
  await expect(openMicrophone(AbortSignal.abort())).rejects.toThrow();
  expect(getUserMedia).not.toHaveBeenCalled();
});
